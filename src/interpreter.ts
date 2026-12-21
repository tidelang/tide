// Stage 3: the interpreter walks the syntax tree and runs it.
//
// This is a *tree-walking* interpreter: `evaluate` looks at a node, works out
// its children's values (recursively), and combines them. Statements are
// run by `execute`. That's the whole idea; everything else is the details
// of each kind of node.
//
// Why is everything `async`?
// --------------------------
// Some things a program does have to *wait*: `input()` waits for the user to
// type, and (later) `fetch` waits for the network. In the browser, Tidepool
// runs the interpreter in a Web Worker, where blocking to wait isn't
// possible. Making every evaluate/execute step an async function means the
// interpreter can pause in the middle of any expression with `await` and
// pick up exactly where it left off when the answer arrives. JavaScript
// keeps track of "where we were" for us, so no special machinery is needed.
//
// The cost is speed (every step goes through a Promise). That's fine for
// learning and everyday scripts; a bytecode VM is on the roadmap if speed
// ever matters. (Tidepool's Stop button ends the whole Web Worker, so it
// needs nothing here.) A runaway-loop guard for the CLI would hook in later:
// the loops below are the natural place to count steps.

import type * as ast from "./ast.js";
import { BUILTINS, type Builtin, type BuiltinCall } from "./builtins.js";
import { Environment, type Binding, type BindingKind } from "./environment.js";
import { TideError, countRange, didYouMean, type Span } from "./errors.js";
import type { Host } from "./host.js";
import { applyBinary } from "./operators.js";
import {
  NONE,
  bool,
  copyValue,
  describeType,
  display,
  hasType,
  int,
  list,
  showValue,
  str,
  stringLength,
  typeName,
  withArticle,
  decimal,
  decimalFromText,
  type FunctionValue,
  type ListValue,
  type Value,
} from "./values.js";

/**
 * How many function calls can run one inside another before Tide stops
 * with a friendly error. Python stops at 1,000; Tide allows more, so
 * learners' recursive exercises have room.
 */
export const MAX_CALL_DEPTH = 10_000;

/** The most numbers a range can have when it's made into a List (about 90 MB). */
export const MAX_RANGE_ITEMS = 1_000_000n;

/**
 * How `return` leaves a function: it's thrown, which jumps straight out of
 * any loops and blocks in between, and caught by the call it belongs to
 * (`callFunction`). It isn't an error, so it doesn't extend TideError. A
 * `return` outside any function reaches `run`, which ends the program there.
 */
class ReturnSignal {
  constructor(readonly value: Value) {}
}

export interface InterpreterOptions {
  /**
   * Let `let x = …` replace an existing `x` in the top-level scope. The REPL
   * turns this on so you can retype a line; programs keep the stricter rule.
   */
  allowRedeclare?: boolean;
}

/** The values a call passes: in order, then by name. */
interface CallArgs {
  values: Value[];
  named: { arg: ast.NamedArg; value: Value }[];
}

/**
 * Where a call to a Tide function happens, for its error messages: the
 * call's span, where each value was written, and how to name the function
 * ("'greet'", or "The function given to map").
 */
interface CallSite {
  span: Span;
  argSpans: Span[];
  who: string;
}

/** Values like `true` aren't variables, but are worth suggesting for typos like `True`. */
const LITERAL_WORDS = ["true", "false", "none"];

/** Words from other languages that mean "nothing". Tide has only `none`. */
const NULL_WORDS = new Set(["null", "nil", "undefined", "None", "NULL", "Nothing"]);

export class Interpreter {
  private readonly globals = new Environment(null);
  /** How many function calls are running right now, one inside another. */
  private callDepth = 0;

  constructor(
    private readonly host: Host,
    private readonly options: InterpreterOptions = {},
  ) {}

  /**
   * Runs a whole program in the global scope and returns the value of its
   * last line (the REPL shows it). Calling `run` again keeps the variables
   * from before, which is how the REPL remembers things between lines.
   */
  async run(program: ast.Program): Promise<Value> {
    try {
      return await this.executeAll(program.statements, this.globals);
    } catch (signal) {
      // A `return` outside any function ends the program quietly. Its value,
      // if it has one, goes nowhere: there's no caller to give it to.
      if (signal instanceof ReturnSignal) return NONE;
      throw signal;
    }
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  /** Runs statements in order. The value of the last one is the block's value. */
  private async executeAll(statements: ast.Stmt[], env: Environment): Promise<Value> {
    let last: Value = NONE;
    for (const statement of statements) {
      last = await this.execute(statement, env);
    }
    return last;
  }

  private async executeBlock(block: ast.Block, env: Environment): Promise<Value> {
    return this.executeAll(block.statements, new Environment(env));
  }

  private async execute(stmt: ast.Stmt, env: Environment): Promise<Value> {
    try {
      return await this.executeStatement(stmt, env);
    } catch (error) {
      // The innermost statement that was running reports it, so the
      // message points at the line that asked for too much.
      if (error instanceof RangeError) throw tooBigError(error, stmt.span);
      throw error;
    }
  }

  private async executeStatement(stmt: ast.Stmt, env: Environment): Promise<Value> {
    switch (stmt.kind) {
      case "ExprStmt":
        return this.evaluate(stmt.expr, env);

      case "Let": {
        const value = await this.evaluate(stmt.value, env);
        if (stmt.type) this.requireType(value, stmt.type, stmt.value.span, stmt.name);
        this.declare(env, stmt.name, copyValue(value), stmt.mutable ? "var" : "let", stmt.span, stmt.type);
        return NONE;
      }

      case "Function": {
        // Defining a function makes a value and stores it under its name,
        // like `let`. The value remembers `env`, the scope it was made in;
        // because the name is stored in that same scope, the body can find
        // its own name and call itself (recursion).
        const fn: FunctionValue = {
          kind: "function",
          name: stmt.name,
          params: stmt.params,
          body: stmt.body,
          closure: env,
        };
        this.declare(env, stmt.name, fn, "function", stmt.span);
        return NONE;
      }

      case "Return":
        throw new ReturnSignal(stmt.value ? await this.evaluate(stmt.value, env) : NONE);

      case "Assign":
        await this.assign(stmt, env);
        return NONE;

      case "While":
        while (this.requireBool(await this.evaluate(stmt.condition, env), stmt.condition, "A while condition")) {
          await this.executeBlock(stmt.body, env);
        }
        return NONE;

      case "Repeat": {
        const count = await this.evaluate(stmt.count, env);
        if (count.kind !== "int" || count.value < 0n) {
          throw new TideError(
            `repeat needs a whole number that isn't negative, but this is ${showValue(count)}.`,
            stmt.count.span,
            "For example: repeat 3 { … }",
          );
        }
        for (let i = 0n; i < count.value; i++) {
          await this.executeBlock(stmt.body, env);
        }
        return NONE;
      }

      case "For":
        await this.executeFor(stmt, env);
        return NONE;
    }
  }

  private async executeFor(stmt: ast.ForStmt, env: Environment): Promise<void> {
    // Each iteration gets a brand-new scope holding the loop variables, so
    // anything that remembers "this iteration's x" (closures, later) gets its
    // own copy instead of sharing one variable.
    const runIteration = async (item: Value, position: bigint) => {
      const scope = new Environment(env);
      // Loop variables can't be reassigned (they behave like let): changing
      // one would never change the list, so an error beats a silent no-op.
      // Make a var inside the loop to change a copy.
      scope.declare(stmt.item, copyValue(item), "loop variable");
      if (stmt.position !== null) scope.declare(stmt.position, int(position), "loop variable");
      await this.executeAll(stmt.body.statements, scope);
    };

    // A range is counted on the fly instead of building a list, so
    // `for i in 1 to 1_000_000` doesn't make a million-item list first.
    if (stmt.iterable.kind === "Range") {
      const { from, to } = await this.rangeBounds(stmt.iterable, env);
      let position = 1n;
      for (let i = from; i <= to; i++) await runIteration(int(i), position++);
      return;
    }

    const iterable = await this.evaluate(stmt.iterable, env);
    if (iterable.kind !== "list") {
      throw new TideError(
        `A for loop can go through a List or a range, but this is ${describeType(iterable)}.`,
        stmt.iterable.span,
        "For example: for x in [1, 2, 3] { … } or for i in 1 to 10 { … }",
      );
    }
    // Loop over a snapshot, so changing the list inside the loop can't
    // confuse the loop itself.
    const items = [...iterable.items];
    for (let i = 0; i < items.length; i++) await runIteration(items[i], BigInt(i + 1));
  }

  /** The first and last whole numbers a range covers (`until` stops one early). */
  private async rangeBounds(range: ast.RangeExpr, env: Environment): Promise<{ from: bigint; to: bigint }> {
    const start = await this.evaluate(range.start, env);
    const end = await this.evaluate(range.end, env);
    for (const [value, node] of [
      [start, range.start],
      [end, range.end],
    ] as const) {
      if (value.kind !== "int") {
        throw new TideError(`A range needs whole numbers (Int), but this is ${showValue(value)}.`, node.span);
      }
    }
    const from = (start as { value: bigint }).value;
    const last = (end as { value: bigint }).value;
    return { from, to: range.inclusive ? last : last - 1n };
  }

  /** Makes a new name in this scope, unless it already exists here. */
  private declare(
    env: Environment,
    name: string,
    value: Value,
    kind: BindingKind,
    span: Span,
    type: ast.TypeAnnotation | null = null,
  ): void {
    const existing = env.own(name);
    const redeclareOk = this.options.allowRedeclare && env === this.globals;
    if (existing && !redeclareOk) {
      // Making the same name twice in one block is an error (usually a typo
      // or a missing var); an inner block may reuse a name. The REPL allows
      // it so retyping a line stays pleasant.
      throw new TideError(`'${name}' already exists in this block.`, span, REDECLARE_HINTS[existing.kind](name));
    }
    env.declare(name, value, kind, type);
  }

  private async assign(stmt: ast.AssignStmt, env: Environment): Promise<void> {
    const value = copyValue(await this.evaluate(stmt.value, env));
    const target = stmt.target;

    if (target.kind === "Name") {
      if (!env.lookup(target.name)) {
        // `x = 1` with no x yet: almost always a missing `var`.
        const similar = didYouMean(target.name, env.allNames());
        throw new TideError(
          `Unknown name '${target.name}'.`,
          target.span,
          similar ?? `To make a new variable, write: var ${target.name} = …`,
        );
      }
      const binding = this.lookupOrFail(target, env);
      this.requireMutable(target.name, binding, target.span);
      // A `var count: Int` stays an Int: every change is checked too.
      if (binding.type) this.requireType(value, binding.type, stmt.value.span, target.name);
      binding.value = value;
      return;
    }

    // items[i] = value: change the list stored in the variable, in place.
    // That's safe because every variable owns its own copy (see copyValue).
    this.requireMutableRoot(target.target, env);
    const container = await this.evaluate(target.target, env);
    const list = this.requireList(container, target.target, "change an item of");
    const position = this.listPosition(list, await this.evaluate(target.index, env), target.index);
    list.items[position] = value;
  }

  // -------------------------------------------------------------------------
  // Expressions
  // -------------------------------------------------------------------------

  private async evaluate(expr: ast.Expr, env: Environment): Promise<Value> {
    switch (expr.kind) {
      case "Int":
        return int(expr.value);
      case "Decimal":
        return decimalFromText(expr.text);
      case "Bool":
        return bool(expr.value);
      case "None":
        return NONE;

      case "String": {
        let text = "";
        for (const part of expr.parts) {
          text += typeof part === "string" ? part : display(await this.evaluate(part, env));
        }
        return str(text);
      }

      case "List": {
        const items: Value[] = [];
        for (const item of expr.items) items.push(copyValue(await this.evaluate(item, env)));
        return { kind: "list", items };
      }

      case "Name":
        return this.lookupOrFail(expr, env).value;

      case "Unary":
        return this.evaluateUnary(expr, env);

      case "Binary":
        return this.evaluateBinary(expr, env);

      case "Range": {
        // A range used as a value is just a List: `1 to 5` is [1, 2, 3, 4, 5].
        // (A for loop counts through a range without building it; see
        // executeFor.) A typo like `1 to 1_000_000_000` would freeze while
        // building a billion items, so huge ranges stop with an error.
        const { from, to } = await this.rangeBounds(expr, env);
        if (to - from + 1n > MAX_RANGE_ITEMS) {
          throw new TideError(
            `This range has ${(to - from + 1n).toLocaleString("en-US")} numbers, too many to make into a List (the most is ${MAX_RANGE_ITEMS.toLocaleString("en-US")}).`,
            expr.span,
            "To go through a big range one number at a time, use it in a for loop: for i in 1 to …",
          );
        }
        const items: Value[] = [];
        for (let i = from; i <= to; i++) items.push(int(i));
        return list(items);
      }

      case "Index": {
        const target = await this.evaluate(expr.target, env);
        const list = this.requireList(target, expr.target, "index");
        const position = this.listPosition(list, await this.evaluate(expr.index, env), expr.index);
        return list.items[position];
      }

      case "Member":
        return this.evaluateMember(expr, await this.evaluate(expr.target, env));

      case "Call":
        return this.evaluateCall(expr, env);

      case "If": {
        const condition = await this.evaluate(expr.condition, env);
        if (this.requireBool(condition, expr.condition, "An if condition")) {
          return this.executeBlock(expr.then, env);
        }
        return expr.otherwise ? this.executeBlock(expr.otherwise, env) : NONE;
      }

      case "Arrow":
        // An arrow is a function value made on the spot. Like a named
        // function, it remembers the scope it was made in.
        return { kind: "function", name: null, params: expr.params, body: expr.body, closure: env };
    }
  }

  private async evaluateUnary(expr: ast.UnaryExpr, env: Environment): Promise<Value> {
    const operand = await this.evaluate(expr.operand, env);
    if (expr.op === "not") {
      return bool(!this.requireBool(operand, expr.operand, "'not'"));
    }
    if (operand.kind === "int") return int(-operand.value);
    if (operand.kind === "decimal") return decimal(operand.value.neg(), operand.places);
    throw new TideError(`Can't make ${describeType(operand)} negative.`, expr.span);
  }

  private async evaluateBinary(expr: ast.BinaryExpr, env: Environment): Promise<Value> {
    // `and` / `or` short-circuit: the right side only runs if it's needed,
    // so `i <= items.length and items[i] > 0` never reads past the end.
    if (expr.op === "and" || expr.op === "or") {
      const left = this.requireBool(await this.evaluate(expr.left, env), expr.left, `The left side of '${expr.op}'`);
      if (expr.op === "and" ? !left : left) return bool(left);
      return bool(this.requireBool(await this.evaluate(expr.right, env), expr.right, `The right side of '${expr.op}'`));
    }
    const left = await this.evaluate(expr.left, env);
    const right = await this.evaluate(expr.right, env);
    return applyBinary(expr.op, left, right, expr.opSpan);
  }

  /** Facts about a value, read without parentheses: `items.length`, `name.is_empty`. */
  private evaluateMember(expr: ast.MemberExpr, target: Value): Value {
    const properties = PROPERTIES[target.kind];
    const read = properties?.get(expr.name);
    if (read) return read(target);

    const known = [...(properties?.keys() ?? [])];
    const typeLabel = typeName(target);
    if (known.length === 0) {
      throw new TideError(`${capitalize(describeType(target))} has no properties.`, expr.nameSpan);
    }
    throw new TideError(
      `Unknown property '${expr.name}' on ${describeType(target)}.`,
      expr.nameSpan,
      didYouMean(expr.name, [...known, ...(METHODS[target.kind] ?? [])]) ??
        `${typeLabel} values have: ${known.join(", ")}.`,
    );
  }

  private async evaluateCall(call: ast.CallExpr, env: Environment): Promise<Value> {
    const callee = call.callee;
    if (callee.kind === "Member") return this.callMethod(call, callee, await this.evaluateArgs(call, env), env);

    // Work out what's being called, then its arguments, left to right.
    //
    // This `await` also keeps deep recursion safe. Each `await` pauses and
    // hands control back to JavaScript, which resumes later with an empty
    // call stack, so a Tide function calling itself 10,000 times doesn't
    // pile up 10,000 nested JavaScript calls (which could overflow
    // JavaScript's own stack before Tide's friendlier limit is reached).
    const fn = await this.resolveCallee(callee, env);
    const args = await this.evaluateArgs(call, env);
    if (fn.kind === "builtin") {
      // Built-ins are only ever found by name, so the callee is a Name.
      return this.callBuiltin(fn, (callee as ast.NameExpr).name, args, call);
    }
    const who = callee.kind === "Name" ? `'${callee.name}'` : fn.name ? `'${fn.name}'` : "This function";
    return this.callFunction(fn, args, { span: call.span, argSpans: call.args.map((arg) => arg.span), who });
  }

  /** Runs a built-in, with each value moved to its parameter's position. */
  private callBuiltin(fn: Builtin, name: string, args: CallArgs, call: ast.CallExpr): Promise<Value> {
    const values = this.byPosition(fn.params, args, name);
    const argSpans = fn.params.map(
      (param, i) => call.args[i]?.span ?? call.named.find((arg) => arg.name === param)?.value.span ?? call.span,
    );
    const context: BuiltinCall = {
      span: call.span,
      argSpans,
      host: this.host,
      // map and filter call Tide functions. Each item is one value given in
      // order, and errors in the call point at the list it came from.
      callFunction: (f, items, who) =>
        this.callFunction(f, { values: items, named: [] }, { span: call.span, argSpans: [argSpans[0]], who }),
    };
    return fn.run(values, context);
  }

  /** Works out a call's values, left to right: first those given in order, then those given by name. */
  private async evaluateArgs(call: ast.CallExpr, env: Environment): Promise<CallArgs> {
    const values: Value[] = [];
    for (const arg of call.args) values.push(await this.evaluate(arg, env));
    const named: CallArgs["named"] = [];
    for (const arg of call.named) named.push({ arg, value: await this.evaluate(arg.value, env) });
    return { values, named };
  }

  /**
   * For built-ins and methods: puts each value given by name in its
   * parameter's place, so `split(text, by: ",")` is the same as
   * `split(text, ",")`. A place left empty is `undefined`. Counting and
   * checking the values is left to the built-in, which knows the
   * friendliest message.
   */
  private byPosition(params: string[], args: CallArgs, who: string): (Value | undefined)[] {
    const values: (Value | undefined)[] = [...args.values];
    for (const { arg, value } of args.named) values[this.namedPosition(params, arg, values, who)] = value;
    return values;
  }

  /** Where a value given by name goes, or a friendly error if it has nowhere to go. */
  private namedPosition(params: string[], arg: ast.NamedArg, given: unknown[], who: string): number {
    const position = params.indexOf(arg.name);
    if (position === -1) {
      throw new TideError(
        `${who} has no parameter named '${arg.name}'.`,
        arg.span,
        didYouMean(arg.name, params) ?? `Its parameters: (${params.join(", ")})`,
      );
    }
    if (given[position] !== undefined) {
      throw new TideError(
        `'${arg.name}' is given twice: once in order and once by name.`,
        arg.span,
        "Give each value once.",
      );
    }
    return position;
  }

  /** The function a call refers to: one made in Tide, or a built-in like `print`. */
  private async resolveCallee(callee: ast.Expr, env: Environment): Promise<FunctionValue | Builtin> {
    if (callee.kind !== "Name") {
      // `make_counter()()`, `actions[1](x)`, `(x => x * 2)(4)`
      const value = await this.evaluate(callee, env);
      if (value.kind === "function") return value;
      throw new TideError(`${capitalize(describeType(value))} can't be called like a function.`, callee.span);
    }

    // Names made in Tide come first, so a program may use a built-in's name
    // for its own things: `var sum = 0` is a common name for a running total.
    const binding = env.lookup(callee.name);
    if (binding?.value.kind === "function") return binding.value;
    if (binding) {
      throw new TideError(
        `'${callee.name}' is ${describeType(binding.value)}, not a function.`,
        callee.span,
        BUILTINS.has(callee.name)
          ? `This '${callee.name}' hides the built-in ${callee.name}. Give it a different name.`
          : undefined,
      );
    }
    const builtin = BUILTINS.get(callee.name);
    if (builtin) return builtin;
    throw new TideError(
      `Unknown function '${callee.name}'.`,
      callee.span,
      didYouMean(callee.name, [...env.allNames(), ...BUILTINS.keys()]) ??
        "Tide reads from top to bottom: define a function, like greet(name) { … }, above the line that calls it.",
    );
  }

  /** Runs a function made in Tide (named or arrow) with argument values already worked out. */
  private async callFunction(fn: FunctionValue, args: CallArgs, call: CallSite): Promise<Value> {
    const who = call.who;
    const needs = `It needs: ${signature(fn)}`;
    const params = fn.params;
    const required = params.filter((p) => p.default === null).length;
    const given = args.values.length;
    if (given > params.length || (given < required && args.named.length === 0)) {
      const takes = countRange(required, params.length);
      throw new TideError(`${who} takes ${takes}, but got ${given}.`, call.span, needs);
    }

    // Match every value to its parameter: in order first, then by name.
    // Where each value came from is kept, so a type error can point at it.
    const values: (Value | undefined)[] = [...args.values];
    const spans: Span[] = [...call.argSpans];
    const names = params.map((p) => p.name);
    for (const { arg, value } of args.named) {
      const position = this.namedPosition(names, arg, values, who);
      values[position] = value;
      spans[position] = arg.value.span;
    }
    const missing = params.find((p, i) => values[i] === undefined && p.default === null);
    if (missing) throw new TideError(`${who} is missing a value for '${missing.name}'.`, call.span, needs);

    if (this.callDepth >= MAX_CALL_DEPTH) {
      throw new TideError(
        `Too many function calls inside each other (more than ${MAX_CALL_DEPTH.toLocaleString("en-US")}).`,
        call.span,
        "A function that calls itself needs a case where it stops, like: if n == 0 { return 1 }",
      );
    }

    // The call's own scope sits inside the scope where the function was
    // *made* (its closure), not where it's being called from. That's the
    // heart of closures: the body sees the variables around its definition.
    // A function holds on to those variables themselves, not copies: it
    // sees later changes and can change outer vars (`score = score + 1`),
    // like Swift and JavaScript, so counters and game state work as
    // learners expect. It's the one place Tide shares instead of copying.
    // Arguments are copies, like every other stored value, and parameters
    // can't be reassigned (see "parameter" in requireMutable).
    const scope = new Environment(fn.closure);
    this.callDepth++;
    try {
      for (const [i, param] of params.entries()) {
        let value = values[i];
        let span = spans[i];
        if (value === undefined) {
          // A default is worked out fresh on each call, inside the call's
          // scope, so it can use the parameters before it: `area(w, h = w)`.
          value = await this.evaluate(param.default as ast.Expr, scope);
          span = (param.default as ast.Expr).span;
        }
        if (param.type) this.requireType(value, param.type, span, param.name, needs);
        scope.declare(param.name, copyValue(value), "parameter", param.type);
      }
      const result = await this.executeAll(fn.body.statements, scope);
      // The result is copied too: `get_items().add(4)` must not reach into
      // a list the function holds on to.
      return copyValue(result);
    } catch (signal) {
      if (signal instanceof ReturnSignal) return copyValue(signal.value);
      throw signal;
    } finally {
      this.callDepth--;
    }
  }

  /** Methods change or ask something of a value: `items.add(4)`. */
  private async callMethod(
    call: ast.CallExpr,
    callee: ast.MemberExpr,
    given: CallArgs,
    env: Environment,
  ): Promise<Value> {
    const target = await this.evaluate(callee.target, env);

    if (PROPERTIES[target.kind]?.has(callee.name)) {
      throw new TideError(
        `'${callee.name}' is a property, not a method.`,
        callee.nameSpan,
        `Read it without parentheses: .${callee.name}`,
      );
    }

    if (target.kind === "list" && callee.name === "add") {
      const args = this.byPosition(["item"], given, "add");
      if (args.length !== 1) {
        throw new TideError(
          `add takes exactly one value, but got ${args.length}.`,
          call.span,
          "For example: items.add(4)",
        );
      }
      this.requireMutableRoot(callee.target, env);
      target.items.push(copyValue(args[0] as Value));
      return NONE;
    }

    const methods = METHODS[target.kind] ?? [];
    throw new TideError(
      `Unknown method '${callee.name}' on ${describeType(target)}.`,
      callee.nameSpan,
      didYouMean(callee.name, methods) ??
        (methods.length > 0 ? `${typeName(target)} methods: ${methods.join(", ")}.` : undefined),
    );
  }

  // -------------------------------------------------------------------------
  // Checks with friendly errors
  // -------------------------------------------------------------------------

  private lookupOrFail(expr: ast.NameExpr, env: Environment): Binding {
    const binding = env.lookup(expr.name);
    if (binding) return binding;

    let hint: string | undefined;
    if (NULL_WORDS.has(expr.name)) {
      hint = 'Tide has no null. Use none for "nothing here".';
    } else if (BUILTINS.has(expr.name)) {
      // Built-ins aren't values yet, so `map(words, upper)` lands here.
      hint = `${expr.name} is a built-in function. Call it with parentheses, like ${expr.name}(…), or to pass it to another function, wrap it in an arrow: x => ${expr.name}(x)`;
    } else {
      hint = didYouMean(expr.name, [...env.allNames(), ...LITERAL_WORDS, ...BUILTINS.keys()]);
    }
    throw new TideError(`Unknown name '${expr.name}'.`, expr.span, hint);
  }

  /**
   * Checks a value against a type annotation like `: Int`, while the
   * program runs. `fallbackHint` is shown when there's no more specific one.
   */
  private requireType(value: Value, type: ast.TypeAnnotation, span: Span, name: string, fallbackHint?: string): void {
    if (hasType(value, type.name)) return;
    let hint = fallbackHint;
    if (value.kind === "string" && type.name === "Int") {
      hint = `To turn text into a whole number, use int: int(…)`;
    } else if (type.name === "String") {
      hint = 'To put a value inside text, use interpolation: "{…}"';
    }
    throw new TideError(`'${name}' should be ${withArticle(type.name)}, but this is ${showValue(value)}.`, span, hint);
  }

  /** No truthiness: conditions must be real Bools. */
  private requireBool(value: Value, node: ast.Expr, what: string): boolean {
    if (value.kind === "bool") return value.value;
    throw new TideError(
      `${what} must be true or false, but this is ${showValue(value)}.`,
      node.span,
      value.kind === "function"
        ? `To use the answer a function gives, call it with brackets: ${node.kind === "Name" ? node.name : "f"}()`
        : 'Tide doesn\'t treat 0, "" or [] as false. Compare instead, like count > 0 or items.is_empty.',
    );
  }

  /** Only `var`s can change. The message says why this name can't. */
  private requireMutable(name: string, binding: Binding, span: Span): void {
    const copyHint = `To change a copy, make one with a new name: var my_${name} = ${name}`;
    switch (binding.kind) {
      case "var":
        return;
      case "let":
        throw new TideError(
          `'${name}' was made with let, so it can't change.`,
          span,
          `If it needs to change, make it with var: var ${name} = …`,
        );
      case "parameter":
        // Parameters behave like let. They're copies, so changing one could
        // never change the caller's value; an error says so instead of
        // letting the change silently vanish.
        throw new TideError(
          `'${name}' is a parameter, so it can't change.`,
          span,
          `${copyHint}. To change the caller's value, return the new value instead.`,
        );
      case "loop variable":
        throw new TideError(`'${name}' is a loop variable, so it can't change.`, span, copyHint);
      case "function":
        throw new TideError(`'${name}' is a function, so it can't change.`, span, "Give the new value its own name.");
    }
  }

  /**
   * Before changing a list in place (`items.add(4)`, `grid[1][2] = 0`), find
   * the variable it lives in and check that it was made with `var`.
   */
  private requireMutableRoot(expr: ast.Expr, env: Environment): void {
    let root = expr;
    while (root.kind === "Index" || root.kind === "Member") root = root.target;
    if (root.kind !== "Name") return; // a temporary value; changing it affects nothing
    this.requireMutable(root.name, this.lookupOrFail(root, env), root.span);
  }

  private requireList(value: Value, node: ast.Expr, action: string): ListValue {
    if (value.kind === "list") return value;
    throw new TideError(`Can only ${action} a List, but this is ${describeType(value)}.`, node.span);
  }

  /**
   * Turns a Tide position (1-based, negatives count from the end) into a
   * JavaScript array index (0-based), or explains what's wrong.
   */
  private listPosition(list: ListValue, index: Value, node: ast.Expr): number {
    if (index.kind !== "int") {
      throw new TideError(`A list position must be a whole number (Int), but this is ${showValue(index)}.`, node.span);
    }
    const n = index.value;
    if (n === 0n) {
      throw new TideError(
        "There is no item 0.",
        node.span,
        "Lists start at 1 in Tide: items[1] is the first item and items[-1] is the last.",
      );
    }
    const length = BigInt(list.items.length);
    const position = n > 0n ? n - 1n : length + n;
    if (position < 0n || position >= length) {
      const size = length === 1n ? "1 item" : `${length} items`;
      throw new TideError(
        `There is no item ${n}: the list has ${size}.`,
        node.span,
        length === 0n ? "The list is empty." : `Use a position from 1 to ${length}, or -1 to -${length} from the end.`,
      );
    }
    return Number(position);
  }
}

// ---------------------------------------------------------------------------
// Properties and methods of each kind of value
// ---------------------------------------------------------------------------

// Maps, like BUILTINS, so names such as `constructor` are never found by accident.
const PROPERTIES: Partial<Record<Value["kind"], Map<string, (v: any) => Value>>> = {
  list: new Map<string, (v: ListValue) => Value>([
    ["length", (v: ListValue) => int(BigInt(v.items.length))],
    ["is_empty", (v: ListValue) => bool(v.items.length === 0)],
  ]),
  string: new Map<string, (v: { value: string }) => Value>([
    ["length", (v: { value: string }) => int(BigInt(stringLength(v.value)))],
    ["is_empty", (v: { value: string }) => bool(v.value.length === 0)],
  ]),
};

const METHODS: Partial<Record<Value["kind"], string[]>> = {
  list: ["add"],
};

/** What to suggest when a name already exists in a block, by how it was made. */
const REDECLARE_HINTS: Record<BindingKind, (name: string) => string> = {
  let: (name) => `To change it, make it with var and then write ${name} = …`,
  var: (name) => `To change it, leave out var: ${name} = …`,
  parameter: (name) => `It's a parameter. Give the new one its own name, like: var my_${name} = ${name}`,
  "loop variable": (name) => `It's the loop variable. Give the new one its own name, like: var my_${name} = ${name}`,
  function: () => "It's a function. Give one of them a different name.",
};

/**
 * JavaScript throws a RangeError when a program asks for more than the
 * computer can give: something nested thousands of levels deep (like a
 * list inside a list inside a list…), a number with around a billion
 * digits, or text around a billion characters long. Those are limits of the
 * machine, not bugs in Tide, so they become friendly errors. Any other
 * RangeError would be a bug in Tide, so it's passed on unchanged.
 */
export function tooBigError(error: RangeError, span: Span): Error {
  if (error.message.includes("call stack")) {
    return new TideError(
      "This goes too deep for Tide to follow.",
      span,
      "Something here is nested thousands of levels deep, like a list inside a list inside a list.",
    );
  }
  if (error.message.includes("BigInt")) {
    return new TideError(
      "This number is too big for Tide to work with.",
      span,
      "It would have more digits than fit in memory.",
    );
  }
  if (error.message.includes("string length")) {
    return new TideError(
      "This text is too long for Tide to work with.",
      span,
      "It would be longer than fits in memory.",
    );
  }
  return error;
}

/** How a function is called, for hints: `resize(img, width: Int = …)`. */
function signature(fn: FunctionValue): string {
  const params = fn.params.map((p) => p.name + (p.type ? `: ${p.type.name}` : "") + (p.default === null ? "" : " = …"));
  return `${fn.name ?? ""}(${params.join(", ")})`;
}

function capitalize(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}
