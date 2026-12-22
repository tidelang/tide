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
import { BUILTINS, PIPED_HINT, type Builtin, type BuiltinCall } from "./builtins.js";
import { Environment, type Binding, type BindingKind } from "./environment.js";
import { TideError, TideFailure, countRange, didYouMean, type Span } from "./errors.js";
import type { Host } from "./host.js";
import { Turns } from "./tasks.js";
import { NONE_HINT, applyBinary, type ValueOp } from "./operators.js";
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
  isCallable,
  isNumber,
  mapKeyId,
  repr,
  TideDecimal,
  toDecimal,
  valuesEqual,
  type Callable,
  type FunctionValue,
  type ListValue,
  type MapValue,
  type BoolValue,
  type TaskState,
  type TaskValue,
  type ErrorValue,
  type RecordValue,
  type TypeValue,
  BUILTIN_TYPES,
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
  /** `span` is where the `return` is, for the error when it can't be used. */
  constructor(
    readonly value: Value,
    readonly span: Span,
  ) {}
}

export interface InterpreterOptions {
  /**
   * Let `let x = …` replace an existing `x` in the top-level scope. The REPL
   * turns this on so you can retype a line; programs keep the stricter rule.
   */
  allowRedeclare?: boolean;
}

/** The value a `then` pipeline passes into its next step, and where it was written. */
interface Piped {
  value: Value;
  span: Span;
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
  /** True when a `then` pipeline put the first value in, so a count error can say so. */
  piped?: boolean;
}

/** Values like `true` aren't variables, but are worth suggesting for typos like `True`. */
const LITERAL_WORDS = ["true", "false", "none"];

/** Words from other languages that mean "nothing". Tide has only `none`. */
const NULL_WORDS = new Set(["null", "nil", "undefined", "None", "NULL", "Nothing"]);

/** How one `test` block went: `error` is what stopped it, or null if it passed. */
export interface TestResult {
  name: string;
  error: TideError | null;
}

export class Interpreter {
  private readonly globals = new Environment(null);
  /** How many function calls are running right now, one inside another. */
  private callDepth = 0;
  /** The program's `test` blocks, kept for runTests. */
  private readonly tests: ast.TestStmt[] = [];
  /** Whose turn it is to run, among the program and its tasks (see src/tasks.ts). */
  private readonly turns = new Turns();
  /** Tasks started by the program (or test) that's running, to wait for at its end. */
  private tasks: TaskValue[] = [];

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
    // Tests are collected before anything runs, so a test after an early
    // `return` (like the spec's tour program has) is still found.
    for (const stmt of program.statements) if (stmt.kind === "Test") this.tests.push(stmt);
    this.turns.reset();
    this.tasks = [];
    let value: Value = NONE;
    try {
      value = await this.executeAll(program.statements, this.globals);
    } catch (signal) {
      // A `return` outside any function ends the program quietly. Its value,
      // if it has one, goes nowhere: there's no caller to give it to.
      if (!(signal instanceof ReturnSignal)) throw signal;
    }
    await this.finishTasks();
    return value;
  }

  /**
   * Runs every `test` block, in order, after `run` has run the program.
   * Each runs in its own scope inside the program's, so it can use the
   * program's functions and values. A test passes when it finishes without
   * an error; a failing `assert` (or any other error) fails it, and the
   * next test still runs.
   *
   * SPEC-GAP: test-blocks — the spec doesn't say what a test can see or
   * when it runs. Tests run after the whole program, in order; a change a
   * test makes to a program `var` is seen by the tests after it.
   */
  async runTests(): Promise<TestResult[]> {
    const results: TestResult[] = [];
    for (const test of this.tests) {
      let error: TideError | null = null;
      this.turns.reset();
      this.tasks = [];
      try {
        try {
          await this.executeAll(test.body.statements, new Environment(this.globals));
        } catch (signal) {
          // `return` ends a test early, and it passes.
          if (!(signal instanceof ReturnSignal)) throw signal;
        }
        await this.finishTasks();
      } catch (signal) {
        if (!(signal instanceof TideError)) throw signal;
        error = signal;
      }
      results.push({ name: test.name, error });
    }
    return results;
  }

  // -------------------------------------------------------------------------
  // Tasks: start and together
  // -------------------------------------------------------------------------

  /**
   * Runs `work` as a task: it waits for its turn (see src/tasks.ts), so it
   * begins once the code that started it pauses to wait for something.
   * Whatever it gives, or whatever stops it, is kept in the task's state
   * for `.result` to hand over later.
   *
   * SPEC-GAP: task-turns — the spec says tasks can't change each other's
   * data but not how. Values are copied in and out, and tasks take turns:
   * one runs until it waits (wait, fetch, a result), so code between two
   * waits is never interrupted. A function started as a task can still
   * change the outer vars it sees, as any function can.
   */
  private startTask(work: () => Promise<Value>): TaskValue {
    const state: TaskState = {
      done: false,
      value: NONE,
      failed: false,
      error: null,
      read: false,
      settled: Promise.resolve(),
    };
    state.settled = (async () => {
      await this.turns.take();
      try {
        state.value = copyValue(await work());
      } catch (error) {
        state.failed = true;
        state.error = error;
      } finally {
        state.done = true;
        this.turns.give();
      }
    })();
    const task: TaskValue = { kind: "task", state };
    this.tasks.push(task);
    return task;
  }

  /** `task.result`: the task's value, after waiting for it if it isn't done. A failure is passed on here, for `else err`. */
  private async taskResult(task: TaskValue): Promise<Value> {
    if (!task.state.done) await this.turns.whileWaiting(task.state.settled);
    task.state.read = true;
    if (task.state.failed) {
      const { error } = task.state;
      throw error instanceof TideError ? error.copy() : error;
    }
    return copyValue(task.state.value);
  }

  /**
   * At the end of a program (or a test), waits for every task still
   * running, including tasks those tasks start. A task that failed with
   * nobody reading its result then stops the program with its error, so a
   * failure is never lost silently.
   *
   * SPEC-GAP: unfinished-tasks — the spec doesn't say what happens to
   * tasks still running when a program ends. The program waits for them
   * (the owner's choice), so nothing they print is lost.
   */
  private async finishTasks(): Promise<void> {
    let running = this.tasks.filter((t) => !t.state.done);
    while (running.length > 0) {
      await this.turns.whileWaiting(Promise.all(running.map((t) => t.state.settled)));
      running = this.tasks.filter((t) => !t.state.done);
    }
    const lost = this.tasks.find((t) => t.state.failed && !t.state.read);
    this.tasks = [];
    if (lost) throw lost.state.error;
  }

  /**
   * `together for x in xs { … }`: every iteration becomes a task, all at
   * once, and the answer is the List of their last lines, in the loop's
   * order (not the order they finished). If any iteration fails, the first
   * failure in the loop's order is passed on, after all have finished.
   */
  private async evaluateTogether(expr: ast.TogetherExpr, env: Environment): Promise<Value> {
    const loop = expr.loop;
    const tasks: TaskValue[] = [];
    await this.forEachItem(loop, env, async (item, second) => {
      tasks.push(
        this.startTask(async () => {
          const scope = this.loopScope(loop, env, item, second);
          try {
            return await this.executeAll(loop.body.statements, scope);
          } catch (signal) {
            if (!(signal instanceof ReturnSignal)) throw signal;
            // Each iteration runs on its own, so there's no function for
            // `return` to leave: it would be ambiguous, so it's refused.
            throw new TideError(
              "E222",
              "return can't be used inside together.",
              signal.span,
              "The last line of the block is each iteration's value.",
            );
          }
        }),
      );
    });
    await this.turns.whileWaiting(Promise.all(tasks.map((t) => t.state.settled)));
    const results: Value[] = [];
    for (const task of tasks) task.state.read = true;
    for (const task of tasks) results.push(await this.taskResult(task));
    return list(results);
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
        if (stmt.type) this.requireType(value, stmt.type, stmt.value.span, stmt.name, env);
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

      // Tests were collected by run, and only run when asked (runTests).
      case "Test":
        return NONE;

      case "Assert":
        await this.executeAssert(stmt, env);
        return NONE;

      case "Type": {
        // A type is a value stored under its name, like a function. Its
        // methods are functions that remember the scope the type was made
        // in; `self` is added each time one is called (see callMethod).
        const methods = new Map<string, FunctionValue>();
        for (const m of stmt.methods) {
          methods.set(m.name, { kind: "function", name: m.name, params: m.params, body: m.body, closure: env });
        }
        const type: TypeValue = { kind: "type", name: stmt.name, fields: stmt.fields, methods, closure: env };
        this.declare(env, stmt.name, type, "type", stmt.span);
        return NONE;
      }

      case "Return":
        throw new ReturnSignal(stmt.value ? await this.evaluate(stmt.value, env) : NONE, stmt.span);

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
            "E211",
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
    await this.forEachItem(stmt, env, async (item, second) => {
      await this.executeAll(stmt.body.statements, this.loopScope(stmt, env, item, second));
    });
  }

  /**
   * A brand-new scope for one iteration, holding its loop variables, so
   * anything that remembers "this iteration's x" (a closure, a task) gets
   * its own copy instead of sharing one variable.
   */
  private loopScope(stmt: ast.ForStmt, env: Environment, item: Value, second: Value): Environment {
    const scope = new Environment(env);
    // Loop variables can't be reassigned (they behave like let): changing
    // one would never change the list, so an error beats a silent no-op.
    // Make a var inside the loop to change a copy.
    scope.declare(stmt.item, copyValue(item), "loop variable");
    if (stmt.position !== null) scope.declare(stmt.position, copyValue(second), "loop variable");
    return scope;
  }

  /** Calls `runIteration` with each item a for loop goes through (and its position, or a map value). */
  private async forEachItem(
    stmt: ast.ForStmt,
    env: Environment,
    runIteration: (item: Value, second: Value) => Promise<void>,
  ): Promise<void> {
    // A range is counted on the fly instead of building a list, so
    // `for i in 1 to 1_000_000` doesn't make a million-item list first.
    if (stmt.iterable.kind === "Range") {
      const { from, to } = await this.rangeBounds(stmt.iterable, env);
      let position = 1n;
      for (let i = from; i <= to; i++) await runIteration(int(i), int(position++));
      return;
    }

    const iterable = await this.evaluate(stmt.iterable, env);
    // Loop over a snapshot, so changing the list or map inside the loop
    // can't confuse the loop itself.
    if (iterable.kind === "map") {
      // `for name, age in ages`: each key, and its value. The order is the
      // order the keys were added.
      //
      // SPEC-GAP: map-loops — the spec doesn't say how a for loop goes
      // through a map. The first name is the key and the second the value,
      // like the item and position of a list.
      for (const { key, value } of [...iterable.entries.values()]) await runIteration(key, value);
      return;
    }
    if (iterable.kind !== "list") {
      throw new TideError(
        "E211",
        `A for loop can go through a List, a Map or a range, but this is ${describeType(iterable)}.`,
        stmt.iterable.span,
        "For example: for x in [1, 2, 3] { … } or for i in 1 to 10 { … }",
      );
    }
    const items = [...iterable.items];
    for (let i = 0; i < items.length; i++) await runIteration(items[i], int(BigInt(i + 1)));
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
        throw new TideError("E211", `A range needs whole numbers (Int), but this is ${showValue(value)}.`, node.span);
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
      throw new TideError(
        "E215",
        `'${name}' already exists in this block.`,
        span,
        REDECLARE_HINTS[existing.kind](name),
      );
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
          "E201",
          `Unknown name '${target.name}'.`,
          target.span,
          similar ?? `To make a new variable, write: var ${target.name} = …`,
        );
      }
      const binding = this.lookupOrFail(target, env);
      this.requireMutable(target.name, binding, target.span);
      // A `var count: Int` stays an Int: every change is checked too.
      if (binding.type) this.requireType(value, binding.type, stmt.value.span, target.name, env);
      binding.value = value;
      return;
    }

    if (target.kind === "Member") {
      // point.x = 5: change a field of a record stored in a var, in place.
      //
      // SPEC-GAP: record-fields — the spec has `with` for changed copies
      // but doesn't say whether fields can change. A record in a var can be
      // changed in place, like a list (`var` values can change); in a let
      // it can't, and `self` can't change inside a method.
      this.requireMutableRoot(target.target, env);
      const record = await this.evaluate(target.target, env);
      if (record.kind !== "record") {
        throw new TideError(
          "E211",
          `Only the fields of a record can be changed with =, but this is ${describeType(record)}.`,
          target.span,
        );
      }
      const field = this.fieldOf(record.type, target.name, target.nameSpan);
      if (field.type) this.requireType(value, field.type, stmt.value.span, target.name, env);
      record.fields.set(target.name, value);
      return;
    }

    // items[i] = value or ages["Sam"] = 31: change the list or map stored in
    // the variable, in place. That's safe because every variable owns its
    // own copy (see copyValue). A map key that isn't there yet is added.
    this.requireMutableRoot(target.target, env);
    const container = await this.evaluate(target.target, env);
    const index = await this.evaluate(target.index, env);
    if (container.kind === "map") {
      container.entries.set(this.mapKey(index, target.index), { key: index, value });
      return;
    }
    const list = this.requireList(container, target.target, "change an item of");
    list.items[this.listPosition(list, index, target.index)] = value;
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

      case "Map": {
        const entries: MapValue["entries"] = new Map();
        for (const entry of expr.entries) {
          const key = await this.evaluate(entry.key, env);
          const id = this.mapKey(key, entry.key);
          if (entries.has(id)) {
            throw new TideError(
              "E217",
              `${repr(key)} is in this map twice.`,
              entry.key.span,
              "Each key can be in a map once.",
            );
          }
          entries.set(id, { key, value: copyValue(await this.evaluate(entry.value, env)) });
        }
        return { kind: "map", entries };
      }

      case "Name":
        // A program's own names come first; then the built-ins, which are
        // values too, so `map(words, upper)` passes the built-in upper.
        return env.lookup(expr.name)?.value ?? BUILTINS.get(expr.name) ?? this.lookupOrFail(expr, env).value;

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
            "E219",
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
        const index = await this.evaluate(expr.index, env);
        // A key that isn't in a map gives none, so `ages["Kim"] ?? 0` can
        // give a fallback. (A list position past the end is an error
        // instead: that's a bug, not a value that might be missing.)
        if (target.kind === "map") return target.entries.get(this.mapKey(index, expr.index))?.value ?? NONE;
        const list = this.requireList(target, expr.target, "index");
        return list.items[this.listPosition(list, index, expr.index)];
      }

      case "Member": {
        const target = await this.evaluate(expr.target, env);
        // Reading a task's result may wait, so it can't be an ordinary
        // property (those are read straight away).
        if (target.kind === "task" && expr.name === "result") return this.taskResult(target);
        return this.evaluateMember(expr, target);
      }

      case "Start": {
        // The function and its values are worked out now, so the task gets
        // the values as they are at the `start` (copies, like any call).
        const call = await this.prepareCall(expr.call, env);
        return this.startTask(call);
      }

      case "Together":
        return this.evaluateTogether(expr, env);

      case "Call":
        return this.evaluateCall(expr, env);

      case "Pipe":
        return this.evaluatePipe(expr, env);

      case "Match":
        return this.evaluateMatch(expr, env);

      // SPEC-GAP: else-err — the spec shows `let n = int(text) else err { … }`
      // but not how far a failure travels. It's caught anywhere inside the
      // value, even deep in functions it calls; the block's last line is the
      // value, so `int(text) else { 0 }` gives a fallback.
      case "Else":
        try {
          return await this.evaluate(expr.value, env);
        } catch (failure) {
          // Only expected failures are handled here; a bug (a TideError
          // that isn't a TideFailure) still stops the program.
          if (!(failure instanceof TideFailure)) throw failure;
          const scope = new Environment(env);
          if (expr.name !== null) scope.declare(expr.name, { kind: "error", message: failure.message }, "let");
          return this.executeAll(expr.body.statements, scope);
        }

      case "With": {
        // A changed copy: the original record is left as it was.
        const target = await this.evaluate(expr.target, env);
        if (target.kind !== "record") {
          throw new TideError(
            "E211",
            `with makes a changed copy of a record, but this is ${describeType(target)}.`,
            expr.target.span,
            "For example: point with { x: 5 }",
          );
        }
        const copy = copyValue(target) as RecordValue;
        for (const change of expr.changes) {
          const field = this.fieldOf(copy.type, change.name, change.span);
          const value = await this.evaluate(change.value, env);
          if (field.type) this.requireType(value, field.type, change.value.span, change.name, env);
          copy.fields.set(change.name, copyValue(value));
        }
        return copy;
      }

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
    throw new TideError("E202", `Can't make ${describeType(operand)} negative.`, expr.span);
  }

  private async evaluateBinary(expr: ast.BinaryExpr, env: Environment): Promise<Value> {
    // `count ?? 0` gives the left side unless it's none. The right side only
    // runs when it's needed, like `and` and `or` below.
    if (expr.op === "??") {
      const left = await this.evaluate(expr.left, env);
      return left.kind === "none" ? this.evaluate(expr.right, env) : left;
    }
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
    if (target.kind === "record") {
      const field = target.fields.get(expr.name);
      if (field !== undefined) return field;
      if (target.type.methods.has(expr.name)) {
        throw new TideError(
          "E214",
          `'${expr.name}' is a method, so it needs brackets.`,
          expr.nameSpan,
          `Call it: .${expr.name}()`,
        );
      }
      this.fieldOf(target.type, expr.name, expr.nameSpan); // always throws: there's no such field
    }
    const properties = PROPERTIES[target.kind];
    const read = properties?.get(expr.name);
    if (read) return read(target);

    const known = [...(properties?.keys() ?? [])];
    const typeLabel = typeName(target);
    if (known.length === 0) {
      throw new TideError(
        "E213",
        `${capitalize(describeType(target))} has no properties.`,
        expr.nameSpan,
        target.kind === "none" ? NONE_HINT : undefined,
      );
    }
    throw new TideError(
      "E213",
      `Unknown property '${expr.name}' on ${describeType(target)}.`,
      expr.nameSpan,
      didYouMean(expr.name, [...known, ...(METHODS[target.kind] ?? [])]) ??
        `${typeLabel} values have: ${known.join(", ")}.`,
    );
  }

  /**
   * A call like `greet("Sam")`. `piped` is the value a `then` pipeline
   * passes in: `name then greet("Hi")` calls `greet(name, "Hi")`, so the
   * piped value goes first, before the values written in the brackets.
   */
  private async evaluateCall(call: ast.CallExpr, env: Environment, piped?: Piped): Promise<Value> {
    const run = await this.prepareCall(call, env, piped);
    return run();
  }

  /**
   * Works out what a call calls and the values it passes, and gives back
   * the call itself, ready to run. `start` runs it later as a task; every
   * other call runs it straight away.
   */
  private async prepareCall(call: ast.CallExpr, env: Environment, piped?: Piped): Promise<() => Promise<Value>> {
    const callee = call.callee;
    const argSpans = [...(piped ? [piped.span] : []), ...call.args.map((arg) => arg.span)];
    if (callee.kind === "Member") {
      const args = await this.evaluateArgs(call, env, piped);
      const target = await this.evaluate(callee.target, env);
      const site = { span: call.span, argSpans, who: `'${callee.name}'`, piped: !!piped };
      return () => this.callMethod(call, callee, target, args, env, site);
    }

    // Work out what's being called, then its arguments, left to right.
    //
    // This `await` also keeps deep recursion safe. Each `await` pauses and
    // hands control back to JavaScript, which resumes later with an empty
    // call stack, so a Tide function calling itself 10,000 times doesn't
    // pile up 10,000 nested JavaScript calls (which could overflow
    // JavaScript's own stack before Tide's friendlier limit is reached).
    const fn = await this.resolveCallee(callee, env);
    const args = await this.evaluateArgs(call, env, piped);
    const who = callee.kind === "Name" ? `'${callee.name}'` : fn.name ? `'${fn.name}'` : "This function";
    return () => this.callValue(fn, args, { span: call.span, argSpans, who, piped: piped !== undefined });
  }

  /**
   * `value then step`: the value on the left becomes the first value of the
   * step. A step written as a call, `then split(",")`, gets it in front of
   * its own values; any other step must be a function, `then trim` or
   * `then x => x * 2`, and gets it as its only value.
   */
  private async evaluatePipe(expr: ast.PipeExpr, env: Environment): Promise<Value> {
    const piped: Piped = { value: await this.evaluate(expr.value, env), span: expr.value.span };
    if (expr.step.kind === "Call") return this.evaluateCall(expr.step, env, piped);

    const fn = await this.evaluate(expr.step, env);
    if (!isCallable(fn)) {
      throw new TideError(
        "E212",
        `then needs a function after it, but this is ${showValue(fn)}.`,
        expr.step.span,
        "For example: text then trim, or items then map(x => x * 2)",
      );
    }
    const who = expr.step.kind === "Name" ? `'${expr.step.name}'` : fn.name ? `'${fn.name}'` : "This function";
    return this.callValue(
      fn,
      { values: [piped.value], named: [] },
      { span: expr.step.span, argSpans: [piped.span], who },
    );
  }

  /**
   * Tries each case in order; the first that fits runs, and its value is
   * the match's value. No case fitting is an error, not a silent `none`:
   * a forgotten case is a bug worth hearing about (v0.3's type checker
   * will warn about it before the program even runs).
   */
  private async evaluateMatch(expr: ast.MatchExpr, env: Environment): Promise<Value> {
    const value = await this.evaluate(expr.value, env);
    for (const matchCase of expr.cases) {
      for (const pattern of matchCase.patterns) {
        if (await this.fits(value, pattern, env)) return this.executeBlock(matchCase.body, env);
      }
    }
    throw new TideError(
      "E216",
      `No case in this match fits ${showValue(value)}.`,
      expr.value.span,
      "Add a last case with _ to catch everything else: _ => …",
    );
  }

  /**
   * Whether a value fits one pattern of a match case.
   *
   * SPEC-GAP: match-patterns — the spec shows values, ranges and `_` but
   * not names or decimals. A name in a case is a value to compare with
   * (`limit => …` fits when the value == limit), never a new variable, and
   * a range of whole numbers also fits the decimals inside it.
   */
  private async fits(value: Value, pattern: ast.Pattern, env: Environment): Promise<boolean> {
    if (pattern.kind === "Wildcard") return true;
    if (pattern.kind === "Range") {
      // A range fits the numbers inside it, decimals too: 89.5 fits
      // `80 until 90`. Like ==, a value of another type just doesn't fit.
      const { from, to } = await this.rangeBounds(pattern, env);
      if (!isNumber(value)) return false;
      const n = toDecimal(value);
      const end = new TideDecimal((pattern.inclusive ? to : to + 1n).toString());
      return n.gte(from.toString()) && (pattern.inclusive ? n.lte(end) : n.lt(end));
    }
    return valuesEqual(value, await this.evaluate(pattern, env));
  }

  /** Calls any function value: one made in Tide, a built-in, or a type (which makes a record). */
  private callValue(fn: Callable, args: CallArgs, call: CallSite): Promise<Value> {
    if (fn.kind === "builtin") return this.callBuiltin(fn, args, call);
    if (fn.kind === "type") return this.construct(fn, args, call);
    return this.callFunction(fn, args, call);
  }

  /** Runs a built-in, with each value moved to its parameter's position. */
  private callBuiltin(fn: Builtin, args: CallArgs, call: CallSite): Promise<Value> {
    const values = this.byPosition(fn.params, args, fn.name);
    // Where each value was written, by parameter: in order, by name, or
    // (for one left out) the call as a whole.
    const argSpans = fn.params.map(
      (param, i) => call.argSpans[i] ?? args.named.find(({ arg }) => arg.name === param)?.arg.value.span ?? call.span,
    );
    const context: BuiltinCall = {
      span: call.span,
      argSpans,
      piped: call.piped === true,
      host: this.host,
      waitFor: (promise) => this.turns.whileWaiting(promise),
      // map and filter call functions. Each item is one value given in
      // order, and errors in the call point at the list it came from.
      callFunction: (f, items, who) =>
        this.callValue(f, { values: items, named: [] }, { span: call.span, argSpans: [argSpans[0]], who }),
    };
    return fn.run(values, context);
  }

  /** Works out a call's values, left to right: first those given in order, then those given by name. */
  private async evaluateArgs(call: ast.CallExpr, env: Environment, piped?: Piped): Promise<CallArgs> {
    const values: Value[] = piped ? [piped.value] : [];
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
        "E209",
        `${who} has no parameter named '${arg.name}'.`,
        arg.span,
        didYouMean(arg.name, params) ?? `Its parameters: (${params.join(", ")})`,
      );
    }
    if (given[position] !== undefined) {
      throw new TideError(
        "E209",
        `'${arg.name}' is given twice: once in order and once by name.`,
        arg.span,
        "Give each value once.",
      );
    }
    return position;
  }

  /** The function a call refers to: one made in Tide, or a built-in like `print`. */
  private async resolveCallee(callee: ast.Expr, env: Environment): Promise<Callable> {
    if (callee.kind !== "Name") {
      // `make_counter()()`, `actions[1](x)`, `(x => x * 2)(4)`
      const value = await this.evaluate(callee, env);
      if (isCallable(value)) return value;
      throw new TideError("E212", `${capitalize(describeType(value))} can't be called like a function.`, callee.span);
    }

    // Names made in Tide come first, so a program may use a built-in's name
    // for its own things: `var sum = 0` is a common name for a running total.
    const binding = env.lookup(callee.name);
    if (binding && isCallable(binding.value)) return binding.value;
    if (binding) {
      throw new TideError(
        "E212",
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
      "E201",
      `Unknown function '${callee.name}'.`,
      callee.span,
      didYouMean(callee.name, [...env.allNames(), ...BUILTINS.keys()]) ??
        "Tide reads from top to bottom: define a function, like greet(name) { … }, above the line that calls it.",
    );
  }

  /** Runs a function made in Tide (named or arrow) with argument values already worked out. */
  private async callFunction(fn: FunctionValue, args: CallArgs, call: CallSite, self?: RecordValue): Promise<Value> {
    if (this.callDepth >= MAX_CALL_DEPTH) {
      throw new TideError(
        "E218",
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
    let inside = false;
    this.callDepth++;
    try {
      await this.bindArgs(fn.params, args, call, scope, `It needs: ${signature(fn.name ?? "", fn.params)}`);
      // A method gets the value it was called on as `self`, without
      // listing it as a parameter. It's a copy, like any argument.
      if (self) scope.declare("self", copyValue(self), "parameter");
      inside = true;
      const result = await this.executeAll(fn.body.statements, scope);
      // The result is copied too: `get_items().add(4)` must not reach into
      // a list the function holds on to.
      return copyValue(result);
    } catch (signal) {
      if (signal instanceof ReturnSignal) return copyValue(signal.value);
      // A mistake in the call itself (too few values, a wrong type) already
      // points at the call. One from inside notes where the call was.
      if (inside) noteCall(signal, call);
      throw signal;
    } finally {
      this.callDepth--;
    }
  }

  /**
   * `assert total(cart) == 9.00`. When it fails, the message shows the
   * check and what each side gave, so a failing test explains itself:
   * "assert total(cart) == 9.00, but total(cart) gave 8.50".
   *
   * SPEC-GAP: assert-messages — the spec shows one failure message
   * ("assert is_even(4) == true, but is_even(4) gave false"). The rule:
   * every side of a comparison that isn't written out as a value is shown;
   * a call or pipeline "gave" its value, anything else "is" it. assert
   * works outside tests too, where a failure stops the program.
   */
  private async executeAssert(stmt: ast.AssertStmt, env: Environment): Promise<void> {
    const condition = stmt.condition;
    if (condition.kind === "Binary" && stmt.sides) {
      // Each side is worked out once, so the message shows the values the
      // check actually used.
      const left = await this.evaluate(condition.left, env);
      const right = await this.evaluate(condition.right, env);
      // The parser only sets `sides` for a comparison, so the op is one of
      // == != < <= > >= and the answer is a Bool.
      const op = condition.op as ValueOp;
      if ((applyBinary(op, left, right, condition.opSpan) as BoolValue).value) return;
      const shown = [
        [condition.left, stmt.sides.left, left],
        [condition.right, stmt.sides.right, right],
      ] as const;
      const parts = shown
        .filter(([expr]) => !isWrittenValue(expr))
        .map(
          ([expr, text, value]) =>
            `${text} ${expr.kind === "Call" || expr.kind === "Pipe" ? "gave" : "is"} ${repr(value)}`,
        );
      const but = parts.length > 0 ? parts.join(" and ") : "it was false";
      throw new TideError("E220", `assert ${stmt.text}, but ${but}.`, stmt.span);
    }
    const value = this.requireBool(await this.evaluate(condition, env), condition, "What assert checks");
    if (!value) throw new TideError("E220", `assert ${stmt.text}, but it was false.`, stmt.span);
  }

  /**
   * Gives each parameter its value in `scope`: values in order first, then
   * by name, then defaults for any left out. Checks the count and the type
   * annotations along the way. Making a record does the same with the
   * type's fields, since `Item(name: "Tea")` works just like a call.
   */
  private async bindArgs(
    params: ast.Param[],
    args: CallArgs,
    call: CallSite,
    scope: Environment,
    needs: string,
  ): Promise<void> {
    const who = call.who;
    const required = params.filter((p) => p.default === null).length;
    const given = args.values.length;
    if (given > params.length || (given < required && args.named.length === 0)) {
      const takes = countRange(required, params.length);
      throw new TideError(
        "E208",
        `${who} takes ${takes}, but got ${given}.`,
        call.span,
        call.piped ? PIPED_HINT : needs,
      );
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
    if (missing) throw new TideError("E208", `${who} is missing a value for '${missing.name}'.`, call.span, needs);

    for (const [i, param] of params.entries()) {
      let value = values[i];
      if (value === undefined) {
        // A default is worked out fresh on each call, inside the call's
        // scope, so it can use the parameters before it: `area(w, h = w)`.
        const fallback = param.default as ast.Expr;
        try {
          value = await this.evaluate(fallback, scope);
          if (param.type) this.requireType(value, param.type, fallback.span, param.name, scope, needs);
        } catch (error) {
          // The default is written with the function, away from the call.
          noteCall(error, call);
          throw error;
        }
      } else if (param.type) {
        this.requireType(value, param.type, spans[i], param.name, scope, needs);
      }
      scope.declare(param.name, copyValue(value), "parameter", param.type);
    }
  }

  /**
   * Makes a record: `Item(name: "Coffee", price: 4.50)`. The fields are
   * filled like a function's parameters, defaults and type checks
   * included, so the rules are the same ones learners already know.
   *
   * SPEC-GAP: record-construction — the spec makes records with named
   * values. Values in order work too (`Point(1, 2)`), as for any call.
   */
  private async construct(type: TypeValue, args: CallArgs, call: CallSite): Promise<RecordValue> {
    const scope = new Environment(type.closure);
    await this.bindArgs(type.fields, args, call, scope, `It needs: ${signature(type.name, type.fields)}`);
    const fields = new Map(type.fields.map((field) => [field.name, (scope.own(field.name) as Binding).value]));
    return { kind: "record", type, fields };
  }

  /** The field `name` of a type, or a friendly error naming the fields it does have. */
  private fieldOf(type: TypeValue, name: string, span: Span): ast.Param {
    const field = type.fields.find((f) => f.name === name);
    if (field) return field;
    const fields = type.fields.map((f) => f.name);
    throw new TideError(
      "E213",
      `${type.name} has no field '${name}'.`,
      span,
      didYouMean(name, [...fields, ...type.methods.keys()]) ??
        (fields.length > 0 ? `Its fields: ${fields.join(", ")}.` : `${type.name} has no fields.`),
    );
  }

  /** Methods change or ask something of a value: `items.add(4)`. */
  private async callMethod(
    call: ast.CallExpr,
    callee: ast.MemberExpr,
    target: Value,
    given: CallArgs,
    env: Environment,
    site: CallSite,
  ): Promise<Value> {
    if (PROPERTIES[target.kind]?.has(callee.name)) {
      throw new TideError(
        "E214",
        `'${callee.name}' is a property, not a method.`,
        callee.nameSpan,
        `Read it without parentheses: .${callee.name}`,
      );
    }

    if (target.kind === "record") return this.callRecordMethod(target, callee, given, site);

    if (target.kind === "list" && callee.name === "add") {
      const args = this.byPosition(["item"], given, "add");
      if (args.length !== 1) {
        throw new TideError(
          "E208",
          `add takes exactly one value, but got ${args.length}.`,
          call.span,
          "For example: items.add(4)",
        );
      }
      this.requireMutableRoot(callee.target, env);
      target.items.push(copyValue(args[0] as Value));
      return NONE;
    }

    // SPEC-GAP: map-methods — the spec names no map methods or properties.
    // A map has .length, .is_empty, .keys and .values like a list's facts,
    // and the methods has(key) and remove(key).
    if (target.kind === "map" && (callee.name === "has" || callee.name === "remove")) {
      const args = this.byPosition(["key"], given, callee.name);
      if (args.length !== 1) {
        throw new TideError(
          "E208",
          `${callee.name} takes exactly one value, but got ${args.length}.`,
          call.span,
          `For example: ages.${callee.name}("Sam")`,
        );
      }
      const keyNode = call.args[0] ?? call.named[0].value;
      const id = this.mapKey(args[0] as Value, keyNode);
      if (callee.name === "has") return bool(target.entries.has(id));
      this.requireMutableRoot(callee.target, env);
      target.entries.delete(id);
      return NONE;
    }

    const methods = METHODS[target.kind] ?? [];
    throw new TideError(
      "E213",
      `Unknown method '${callee.name}' on ${describeType(target)}.`,
      callee.nameSpan,
      didYouMean(callee.name, methods) ??
        (methods.length > 0 ? `${typeName(target)} methods: ${methods.join(", ")}.` : undefined),
    );
  }

  /**
   * `rect.area()`: a method of the record's type, which gets the record as
   * `self`. A field holding a function can be called the same way.
   *
   * SPEC-GAP: record-methods — the spec shows `self` in methods but not
   * what a method may do with it. `self` is a copy that can't change, so a
   * method gives back a new value (`self with { … }`) instead.
   */
  private callRecordMethod(
    record: RecordValue,
    callee: ast.MemberExpr,
    args: CallArgs,
    site: CallSite,
  ): Promise<Value> {
    const method = record.type.methods.get(callee.name);
    if (method) return this.callFunction(method, args, site, record);
    const field = record.fields.get(callee.name);
    if (field !== undefined && isCallable(field)) return this.callValue(field, args, site);
    if (field !== undefined) {
      throw new TideError(
        "E214",
        `'${callee.name}' is a field, not a method.`,
        callee.nameSpan,
        `Read it without brackets: .${callee.name}`,
      );
    }
    const methods = [...record.type.methods.keys()];
    throw new TideError(
      "E213",
      `${record.type.name} has no method '${callee.name}'.`,
      callee.nameSpan,
      didYouMean(callee.name, [...methods, ...record.fields.keys()]) ??
        (methods.length > 0 ? `Its methods: ${methods.join(", ")}.` : `${record.type.name} has no methods.`),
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
      // `print = 5` with no variable named print: built-ins can't be changed.
      hint = `${expr.name} is a built-in function, so it can't change. To make a variable, give it its own name: var my_${expr.name} = …`;
    } else {
      hint = didYouMean(expr.name, [...env.allNames(), ...LITERAL_WORDS, ...BUILTINS.keys()]);
    }
    throw new TideError("E201", `Unknown name '${expr.name}'.`, expr.span, hint);
  }

  /**
   * Checks a value against a type annotation like `: Int`, while the
   * program runs. `fallbackHint` is shown when there's no more specific one.
   */
  private requireType(
    value: Value,
    type: ast.TypeAnnotation,
    span: Span,
    name: string,
    env: Environment,
    fallbackHint?: string,
  ): void {
    if (type.optional && value.kind === "none") return;
    const builtin = BUILTIN_TYPES.find((t) => t === type.name);
    if (builtin) {
      if (hasType(value, builtin)) return;
    } else {
      // A type made with `type`: look it up now, since it may be defined
      // after the annotation was written. Types match by name: an Item fits
      // `: Item`, but a Product with the same fields doesn't.
      const made = env.lookup(type.name)?.value;
      if (made?.kind !== "type") {
        const types = env.allNames().filter((n) => env.lookup(n)?.value.kind === "type");
        throw new TideError(
          "E221",
          `Unknown type '${type.name}'.`,
          type.span,
          didYouMean(type.name, [...BUILTIN_TYPES, ...types]) ??
            `Make it with type, like: type ${type.name} { … }, above the line that uses it.`,
        );
      }
      if (value.kind === "record" && value.type === made) return;
    }
    let hint = fallbackHint;
    if (value.kind === "none") {
      hint = `If it may be missing, add ? to its type: ${type.name}?`;
    } else if (value.kind === "string" && type.name === "Int") {
      hint = `To turn text into a whole number, use int: int(…)`;
    } else if (type.name === "String") {
      hint = 'To put a value inside text, use interpolation: "{…}"';
    }
    const expected = withArticle(type.name) + (type.optional ? " or none" : "");
    throw new TideError("E210", `'${name}' should be ${expected}, but this is ${showValue(value)}.`, span, hint);
  }

  /** No truthiness: conditions must be real Bools. */
  private requireBool(value: Value, node: ast.Expr, what: string): boolean {
    if (value.kind === "bool") return value.value;
    throw new TideError(
      "E203",
      `${what} must be true or false, but this is ${showValue(value)}.`,
      node.span,
      isCallable(value)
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
          "E204",
          `'${name}' was made with let, so it can't change.`,
          span,
          `If it needs to change, make it with var: var ${name} = …`,
        );
      case "parameter":
        if (name === "self") {
          // A method gets a copy of the record, so changing it would vanish.
          throw new TideError(
            "E204",
            "self can't change inside a method.",
            span,
            "To give back a changed copy, use with: self with { x: 5 }",
          );
        }
        // Parameters behave like let. They're copies, so changing one could
        // never change the caller's value; an error says so instead of
        // letting the change silently vanish.
        throw new TideError(
          "E204",
          `'${name}' is a parameter, so it can't change.`,
          span,
          `${copyHint}. To change the caller's value, return the new value instead.`,
        );
      case "loop variable":
        throw new TideError("E204", `'${name}' is a loop variable, so it can't change.`, span, copyHint);
      case "function":
        throw new TideError(
          "E204",
          `'${name}' is a function, so it can't change.`,
          span,
          "Give the new value its own name.",
        );
      case "type":
        throw new TideError(
          "E204",
          `'${name}' is a type, so it can't change.`,
          span,
          "Give the new value its own name.",
        );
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
    throw new TideError(
      "E206",
      `Can only ${action} a List or a Map, but this is ${describeType(value)}.`,
      node.span,
      value.kind === "none" ? NONE_HINT : undefined,
    );
  }

  /** The text a map stores this key under, or an error for a value that can't be a key. */
  private mapKey(key: Value, node: ast.Expr): string {
    const id = mapKeyId(key);
    if (id !== null) return id;
    throw new TideError(
      "E206",
      `A map key must be a String or an Int, but this is ${showValue(key)}.`,
      node.span,
      'For example: ages["Sam"] or squares[3]',
    );
  }

  /**
   * Turns a Tide position (1-based, negatives count from the end) into a
   * JavaScript array index (0-based), or explains what's wrong.
   */
  private listPosition(list: ListValue, index: Value, node: ast.Expr): number {
    if (index.kind !== "int") {
      throw new TideError(
        "E206",
        `A list position must be a whole number (Int), but this is ${showValue(index)}.`,
        node.span,
      );
    }
    const n = index.value;
    if (n === 0n) {
      throw new TideError(
        "E205",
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
        "E205",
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
  error: new Map<string, (v: ErrorValue) => Value>([["message", (v: ErrorValue) => str(v.message)]]),
  map: new Map<string, (v: MapValue) => Value>([
    ["length", (v: MapValue) => int(BigInt(v.entries.size))],
    ["is_empty", (v: MapValue) => bool(v.entries.size === 0)],
    // Copies, so changing the list can't reach into the map.
    ["keys", (v: MapValue) => list([...v.entries.values()].map(({ key }) => key))],
    ["values", (v: MapValue) => list([...v.entries.values()].map(({ value }) => copyValue(value)))],
  ]),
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
  map: ["has", "remove"],
};

/** What to suggest when a name already exists in a block, by how it was made. */
const REDECLARE_HINTS: Record<BindingKind, (name: string) => string> = {
  let: (name) => `To change it, make it with var and then write ${name} = …`,
  var: (name) => `To change it, leave out var: ${name} = …`,
  parameter: (name) => `It's a parameter. Give the new one its own name, like: var my_${name} = ${name}`,
  "loop variable": (name) => `It's the loop variable. Give the new one its own name, like: var my_${name} = ${name}`,
  function: () => "It's a function. Give one of them a different name.",
  type: () => "It's a type. Give one of them a different name.",
};

/** Adds a call to the ones an error shows it came through (see formatCalls in src/errors.ts). */
function noteCall(error: unknown, { who, span }: CallSite): void {
  if (!(error instanceof TideError)) return;
  error.calls.push({ who: who === "This function" ? "A function without a name" : who, line: span.line });
}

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
      "E219",
      "This goes too deep for Tide to follow.",
      span,
      "Something here is nested thousands of levels deep, like a list inside a list inside a list.",
    );
  }
  if (error.message.includes("BigInt")) {
    return new TideError(
      "E219",
      "This number is too big for Tide to work with.",
      span,
      "It would have more digits than fit in memory.",
    );
  }
  if (error.message.includes("string length")) {
    return new TideError(
      "E219",
      "This text is too long for Tide to work with.",
      span,
      "It would be longer than fits in memory.",
    );
  }
  return error;
}

/** True for a value written out in the code, like `5`, `"hi"` or `true`: showing what it "is" would just repeat it. */
function isWrittenValue(expr: ast.Expr): boolean {
  if (expr.kind === "String") return expr.parts.every((part) => typeof part === "string");
  return ["Int", "Decimal", "Bool", "None"].includes(expr.kind);
}

/** How a function is called (or a record made), for hints: `resize(img, width: Int = …)`. */
function signature(name: string, params: ast.Param[]): string {
  const shown = params.map(
    (p) =>
      p.name + (p.type ? `: ${p.type.name}${p.type.optional ? "?" : ""}` : "") + (p.default === null ? "" : " = …"),
  );
  return `${name}(${shown.join(", ")})`;
}

function capitalize(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}
