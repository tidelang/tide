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
import { BUILTINS, withResponse, type Builtin, type BuiltinCall } from "./builtins.js";
import { MOST_PLACES } from "./decimal/decimal.js";
import { Environment, type Binding, type BindingKind } from "./environment.js";
import { TideError, TideFailure, type Span } from "./errors.js";
import type { Host } from "./host.js";
import { Turns } from "./tasks.js";
import { applyBinary, type ValueOp } from "./operators.js";
import {
  alreadyExists,
  builtinSpans,
  byPosition,
  calledAs,
  equalsCase,
  fieldOf,
  fileAlone,
  fromFile,
  mapKey,
  matchArgs,
  methodArgs,
  needs,
  fitsRange,
  givenBy,
  heldBy,
  named,
  negate,
  noCase,
  notAMethod,
  readProperty,
  requireBool,
  requireCallable,
  requireField,
  requireList,
  requireLoopable,
  requireMutable,
  requireNotProperty,
  requirePosition,
  requireRangeEnd,
  requireRecordToChange,
  requireRecordToCopy,
  requireRepeatCount,
  requireStep,
  requireType,
  rootName,
  takeApart,
  unknownFunction,
  unknownName,
  unknownTarget,
  type Asked,
  type CallSite,
  type Given,
} from "./rules.js";
import {
  NONE,
  bool,
  copyValue,
  withHolds,
  type MadeTypes,
  display,
  int,
  list,
  str,
  decimalFromText,
  isCallable,
  repr,
  type Callable,
  type FunctionValue,
  type ListValue,
  type MapValue,
  type BoolValue,
  type TaskState,
  type TaskValue,
  type RecordValue,
  type TypeValue,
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

/**
 * How `break` and `continue` leave the middle of a loop's body: thrown, like
 * a ReturnSignal, and caught by the loop (`runRound`). The parser only
 * allows them inside one, so there's always a loop to catch them.
 */
class LoopSignal {
  /** Whether the loop goes on to its next round: true for `continue`, false for `break`. */
  constructor(readonly goesOn: boolean) {}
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

/** The values a call passes, already worked out. */
type CallArgs = Given<Value>;

/** How one `test` block went: `error` is what stopped it, or null if it passed. */
export interface TestResult {
  name: string;
  error: TideError | null;
}

export class Interpreter {
  private readonly globals = new Environment(null);
  /** The names in each file the program has used so far. */
  private readonly files = new Map<ast.UsedFile, Environment>();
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
    const value = await this.runFile(program, this.globals);
    await this.finishTasks();
    return value;
  }

  /** Runs one file from top to bottom, making its names in `scope`. */
  private async runFile(program: ast.Program, scope: Environment): Promise<Value> {
    try {
      return await this.executeAll(program.statements, scope);
    } catch (signal) {
      // A `return` outside any function ends the file quietly. Its value,
      // if it has one, goes nowhere: there's no caller to give it to.
      if (!(signal instanceof ReturnSignal)) throw signal;
      return NONE;
    }
  }

  /**
   * What's in a file the program uses, once it has run. It runs the first
   * time something uses it, and only then: two files that use a third share
   * its `var`s, as two functions in one file would.
   *
   * Its tests aren't collected. They check that file, and `tide test` runs
   * them when it's given that file.
   */
  private async usedFile(file: ast.UsedFile): Promise<Environment> {
    const before = this.files.get(file);
    if (before) return before;
    const scope = new Environment(null);
    await this.runFile(file.program, scope);
    this.files.set(file, scope);
    return scope;
  }

  /** The used file a name stands for, as `shapes` does in `shapes.area`, or null. */
  private fileNamed(expr: ast.Expr, env: Environment): Environment | null {
    return expr.kind === "Name" ? (env.lookup(expr.name)?.file ?? null) : null;
  }

  /**
   * Runs every `test` block, in order, after `run` has run the program.
   * Each runs in its own scope inside the program's, so it can use the
   * program's functions and values. A test passes when it finishes without
   * an error; a failing `assert` (or any other error) fails it, and the
   * next test still runs.
   *
   * Tests run after the whole program, in order; a change a test makes to a
   * program `var` is seen by the tests after it.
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
   * Tasks can't change each other's data: values are copied in and out, and
   * tasks take turns: one runs until it waits (wait, fetch, a result), so
   * code between two waits is never interrupted. A function started as a task
   * can still change the outer vars it sees, as any function can.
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
   * Stopping tasks that are still running would lose what they were about
   * to print, so the program waits for them.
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
      return true;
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
        const stored = this.toStore(value, stmt.type, named(stmt.name, stmt.value.span), env);
        this.declare(env, stmt.name, stored, stmt.mutable ? "var" : "let", stmt.span, stmt.type);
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
          returns: stmt.returns,
          body: stmt.body,
          closure: env,
        };
        this.declare(env, stmt.name, fn, "function", stmt.span);
        return NONE;
      }

      case "Use": {
        const names = await this.usedFile(stmt.file!); // readProgram has found it
        this.requireNew(env, stmt.name, stmt.span);
        env.declareFile(stmt.name, NONE, names);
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
          methods.set(m.name, { ...m, kind: "function", closure: env });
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
        while (requireBool(await this.evaluate(stmt.condition, env), stmt.condition, "A while condition")) {
          if (!(await this.runRound(() => this.executeBlock(stmt.body, env)))) break;
        }
        return NONE;

      case "Repeat": {
        const count = requireRepeatCount(await this.evaluate(stmt.count, env), stmt.count);
        for (let i = 0n; i < count; i++) {
          if (!(await this.runRound(() => this.executeBlock(stmt.body, env)))) break;
        }
        return NONE;
      }

      case "Break":
        throw new LoopSignal(false);

      case "Continue":
        throw new LoopSignal(true);

      case "For":
        await this.executeFor(stmt, env);
        return NONE;
    }
  }

  private async executeFor(stmt: ast.ForStmt, env: Environment): Promise<void> {
    await this.forEachItem(stmt, env, (item, second) =>
      this.runRound(() => this.executeAll(stmt.body.statements, this.loopScope(stmt, env, item, second))),
    );
  }

  /** Runs a loop's body once, and gives whether the loop goes on. */
  private async runRound(body: () => Promise<Value>): Promise<boolean> {
    try {
      await body();
      return true;
    } catch (signal) {
      if (!(signal instanceof LoopSignal)) throw signal;
      return signal.goesOn;
    }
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

  /** Calls `runIteration` with each item a for loop goes through (and its position, or a map value), until it gives false. */
  private async forEachItem(
    stmt: ast.ForStmt,
    env: Environment,
    runIteration: (item: Value, second: Value) => Promise<boolean>,
  ): Promise<void> {
    // A range is counted on the fly instead of building a list, so
    // `for i in 1 to 1_000_000` doesn't make a million-item list first.
    if (stmt.iterable.kind === "Range") {
      const { from, to } = await this.rangeBounds(stmt.iterable, env);
      let position = 1n;
      for (let i = from; i <= to; i++) {
        if (!(await runIteration(int(i), int(position++)))) return;
      }
      return;
    }

    const iterable = requireLoopable(await this.evaluate(stmt.iterable, env), stmt.iterable);
    // Loop over a snapshot, so changing the list or map inside the loop
    // can't confuse the loop itself.
    if (iterable.kind === "map") {
      // `for name, age in ages`: each key, and its value. The order is the
      // order the keys were added.
      //
      // The first name is the key and the second the value, like the item and
      // position of a list.
      for (const { key, value } of [...iterable.entries.values()]) {
        if (!(await runIteration(key, value))) return;
      }
      return;
    }
    const items = [...iterable.items];
    for (let i = 0; i < items.length; i++) {
      if (!(await runIteration(items[i], int(BigInt(i + 1))))) return;
    }
  }

  /** The first and last whole numbers a range covers (`until` stops one early). */
  private async rangeBounds(range: ast.RangeExpr, env: Environment): Promise<{ from: bigint; to: bigint }> {
    const start = await this.evaluate(range.start, env);
    const end = await this.evaluate(range.end, env);
    const from = requireRangeEnd(start, range.start);
    const last = requireRangeEnd(end, range.end);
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
    this.requireNew(env, name, span);
    env.declare(name, value, kind, type);
  }

  private requireNew(env: Environment, name: string, span: Span): void {
    const existing = env.own(name);
    const redeclareOk = this.options.allowRedeclare && env === this.globals;
    // The REPL allows making a name again, so retyping a line stays pleasant.
    if (existing && !redeclareOk) throw alreadyExists(name, existing.kind, span);
  }

  private async assign(stmt: ast.AssignStmt, env: Environment): Promise<void> {
    const value = await this.evaluate(stmt.value, env);
    const target = stmt.target;

    if (target.kind === "Name") {
      const binding = env.lookup(target.name);
      if (!binding) throw unknownTarget(target, env.allNames());
      requireMutable(target.name, binding.kind, target.span);
      // A `var count: Int` stays an Int: every change is checked too.
      binding.value = this.toStore(value, binding.type, named(target.name, stmt.value.span), env);
      return;
    }

    if (target.kind === "Member") {
      // point.x = 5: change a field of a record stored in a var, in place.
      //
      // A record in a var can be changed in place, like a list (`var` values
      // can change); in a let it can't, and `self` can't change inside a
      // method.
      this.requireMutableRoot(target.target, env);
      const record = requireRecordToChange(await this.evaluate(target.target, env), target);
      const field = fieldOf(record.type, target.name, target.nameSpan);
      const asked = named(target.name, stmt.value.span);
      record.fields.set(target.name, this.toStore(value, field.type, asked, record.type.closure));
      return;
    }

    // items[i] = value or ages["Sam"] = 31: change the list or map stored in
    // the variable, in place. That's safe because every variable owns its
    // own copy (see copyValue). A map key that isn't there yet is added.
    this.requireMutableRoot(target.target, env);
    const container = await this.evaluate(target.target, env);
    const index = await this.evaluate(target.index, env);
    if (container.kind === "map") {
      const id = mapKey(index, target.index.span);
      if (container.holds) {
        const { type, made } = container.holds;
        requireType(index, type.of[0], made, heldBy(type, "key", target.index.span));
      }
      container.entries.set(id, { key: index, value: this.toHold(value, container, "value", stmt.value.span) });
      return;
    }
    const list = requireList(container, target.target, "change an item of");
    const position = listPosition(list, index, target.index);
    list.items[position] = this.toHold(value, list, "item", stmt.value.span);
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
          const id = mapKey(key, entry.key.span);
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
        if (this.fileNamed(expr, env)) throw fileAlone(expr);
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
        if (target.kind === "map") return target.entries.get(mapKey(index, expr.index.span))?.value ?? NONE;
        const list = requireList(target, expr.target, "index");
        return list.items[listPosition(list, index, expr.index)];
      }

      case "Member": {
        const file = this.fileNamed(expr.target, env);
        if (file) return fromFile(expr, (name) => file.own(name), file.ownNames()).value;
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

      // let n = int(text) else err { … }: a failure is caught anywhere inside
      // the value, even deep in functions it calls; the block's last line is
      // the value, so `int(text) else { 0 }` gives a fallback.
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
        const target = requireRecordToCopy(await this.evaluate(expr.target, env), expr.target);
        const copy = copyValue(target) as RecordValue;
        for (const change of expr.changes) {
          const field = fieldOf(copy.type, change.name, change.span);
          const value = await this.evaluate(change.value, env);
          const asked = named(change.name, change.value.span);
          copy.fields.set(change.name, this.toStore(value, field.type, asked, copy.type.closure));
        }
        return copy;
      }

      case "If": {
        const condition = await this.evaluate(expr.condition, env);
        if (requireBool(condition, expr.condition, "An if condition")) {
          return this.executeBlock(expr.then, env);
        }
        return expr.otherwise ? this.executeBlock(expr.otherwise, env) : NONE;
      }

      case "Arrow":
        // An arrow is a function value made on the spot. Like a named
        // function, it remembers the scope it was made in.
        return { kind: "function", name: null, params: expr.params, returns: null, body: expr.body, closure: env };
    }
  }

  private async evaluateUnary(expr: ast.UnaryExpr, env: Environment): Promise<Value> {
    const operand = await this.evaluate(expr.operand, env);
    if (expr.op === "not") {
      return bool(!requireBool(operand, expr.operand, "'not'"));
    }
    return negate(operand, expr.span);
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
      const left = requireBool(await this.evaluate(expr.left, env), expr.left, `The left side of '${expr.op}'`);
      if (expr.op === "and" ? !left : left) return bool(left);
      return bool(requireBool(await this.evaluate(expr.right, env), expr.right, `The right side of '${expr.op}'`));
    }
    const left = await this.evaluate(expr.left, env);
    const right = await this.evaluate(expr.right, env);
    return applyBinary(expr.op, left, right, expr.opSpan);
  }

  /** Facts about a value (`items.length`) and the fields of a record (`item.price`). */
  private evaluateMember(expr: ast.MemberExpr, target: Value): Value {
    if (target.kind !== "record") return readProperty(expr, target);
    // A record has a value for every field, so a missing one isn't a field: that always throws.
    return target.fields.get(expr.name) ?? (requireField(target.type, expr) as never);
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
    if (callee.kind === "Member" && !this.fileNamed(callee.target, env)) {
      const args = await this.evaluateArgs(call, env, piped);
      const target = await this.evaluate(callee.target, env);
      const site = { span: call.span, argSpans, who: `'${callee.name}'`, piped: !!piped };
      return () => this.callMethod(callee, target, args, env, site);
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
    const who = calledAs(fn, callee);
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

    const fn = requireStep(await this.evaluate(expr.step, env), expr.step);
    const who = calledAs(fn, expr.step);
    return this.callValue(
      fn,
      { values: [piped.value], named: [] },
      { span: expr.step.span, argSpans: [piped.span], who },
    );
  }

  /**
   * Tries each case in order; the first that fits runs, and its value is
   * the match's value. No case fitting is an error, not a silent `none`:
   * a forgotten case is a bug worth hearing about (`tide check` warns
   * about it before the program even runs).
   */
  private async evaluateMatch(expr: ast.MatchExpr, env: Environment): Promise<Value> {
    const value = await this.evaluate(expr.value, env);
    for (const matchCase of expr.cases) {
      for (const pattern of matchCase.patterns) {
        // Fresh for each pattern, since one that fits only halfway may have named something already.
        const scope = new Environment(env);
        if (await this.fits(value, pattern, env, scope)) return this.executeAll(matchCase.body.statements, scope);
      }
    }
    throw noCase(value, expr.value.span);
  }

  /**
   * Whether a value fits one pattern of a match case. The new names it makes
   * go in `scope`, the one the case's code runs in.
   *
   * A name on its own is a value to compare with (`limit => …` fits when the
   * value == limit), and a range of whole numbers also fits the decimals
   * inside it. Only the names inside `Circle(…)` are new.
   */
  private async fits(value: Value, pattern: ast.Pattern, env: Environment, scope: Environment): Promise<boolean> {
    if (pattern.kind === "Wildcard") return true;
    if (pattern.kind === "NewName") {
      // A copy, like every stored value: changing the record later doesn't change it.
      scope.declare(pattern.name, copyValue(value), "case name");
      return true;
    }
    if (pattern.kind === "TakeApart") {
      const { type, fields } = takeApart(pattern, typesFrom(env));
      if (value.kind !== "record" || value.type !== type) return false;
      for (const { field, pattern: inside } of fields) {
        if (!(await this.fits(value.fields.get(field.name)!, inside, env, scope))) return false;
      }
      return true;
    }
    if (pattern.kind === "Range") {
      const { from, to } = await this.rangeBounds(pattern, env);
      return fitsRange(value, from, pattern.inclusive ? to : to + 1n, pattern.inclusive);
    }
    return equalsCase(value, await this.evaluate(pattern, env), pattern.span);
  }

  /** Calls any function value: one made in Tide, a built-in, or a type (which makes a record). */
  private callValue(fn: Callable, args: CallArgs, call: CallSite): Promise<Value> {
    if (fn.kind === "builtin") return this.callBuiltin(fn, args, call);
    if (fn.kind === "type") return this.construct(fn, args, call);
    return this.callFunction(fn, args, call);
  }

  /** Runs a built-in, with each value moved to its parameter's position. */
  private callBuiltin(fn: Builtin, args: CallArgs, call: CallSite): Promise<Value> {
    const values = byPosition(fn.params, args, fn.name);
    const argSpans = builtinSpans(fn.params, args, call);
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
    fn.check(values, context);
    return fn.run(values as Value[], context);
  }

  /** Works out a call's values, left to right: first those given in order, then those given by name. */
  private async evaluateArgs(call: ast.CallExpr, env: Environment, piped?: Piped): Promise<CallArgs> {
    const values: Value[] = piped ? [piped.value] : [];
    for (const arg of call.args) values.push(await this.evaluate(arg, env));
    const named: CallArgs["named"] = [];
    for (const arg of call.named) named.push({ arg, value: await this.evaluate(arg.value, env) });
    return { values, named };
  }

  /** The function a call refers to: one made in Tide, or a built-in like `print`. */
  private async resolveCallee(callee: ast.Expr, env: Environment): Promise<Callable> {
    // `make_counter()()`, `actions[1](x)`, `(x => x * 2)(4)`
    if (callee.kind !== "Name") return requireCallable(await this.evaluate(callee, env), callee);

    // Names made in Tide come first, so a program may use a built-in's name
    // for its own things: `var sum = 0` is a common name for a running total.
    const binding = env.lookup(callee.name);
    if (binding?.file) throw fileAlone(callee);
    if (binding) return requireCallable(binding.value, callee);
    const builtin = BUILTINS.get(callee.name);
    if (builtin) return builtin;
    throw unknownFunction(callee, env.allNames());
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
      await this.bindArgs(fn.params, args, call, scope, needs(fn.name, fn.params));
      // A method gets the value it was called on as `self`, without
      // listing it as a parameter. It's a copy, like any argument.
      if (self) scope.declare("self", copyValue(self), "parameter");
      inside = true;
      let result: Value;
      let span = fn.body.statements.at(-1)?.span ?? fn.body.span;
      try {
        result = await this.executeAll(fn.body.statements, scope);
      } catch (signal) {
        if (!(signal instanceof ReturnSignal)) throw signal;
        ({ value: result, span } = signal);
      }
      if (fn.returns) requireType(result, fn.returns, typesFrom(fn.closure), givenBy(fn, span));
      // The result is copied too: `get_items().add(4)` must not reach into
      // a list the function holds on to.
      return copyValue(result);
    } catch (signal) {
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
   * Every side of a comparison that isn't written out as a value is shown; a
   * call or pipeline "gave" its value, anything else "is" it. assert works
   * outside tests too, where a failure stops the program.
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
    const value = requireBool(await this.evaluate(condition, env), condition, "What assert checks");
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
    hint: string,
  ): Promise<void> {
    const { values, spans } = matchArgs(params, args, call, hint);
    for (const [i, param] of params.entries()) {
      let value = values[i];
      if (value === undefined) {
        // A default is worked out fresh on each call, inside the call's
        // scope, so it can use the parameters before it: `area(w, h = w)`.
        const fallback = param.default as ast.Expr;
        try {
          value = await this.evaluate(fallback, scope);
          value = this.toStore(value, param.type, named(param.name, fallback.span, hint), scope);
        } catch (error) {
          // The default is written with the function, away from the call.
          noteCall(error, call);
          throw error;
        }
      } else {
        value = this.toStore(value, param.type, named(param.name, spans[i], hint), scope);
      }
      scope.declare(param.name, value, "parameter", param.type);
    }
  }

  /**
   * Makes a record: `Item(name: "Coffee", price: 4.50)`. The fields are
   * filled like a function's parameters, defaults and type checks
   * included, so the rules are the same ones learners already know.
   *
   * So values can be named or in order (`Point(1, 2)`), as for any call.
   */
  private async construct(type: TypeValue, args: CallArgs, call: CallSite): Promise<RecordValue> {
    const scope = new Environment(type.closure);
    await this.bindArgs(type.fields, args, call, scope, needs(type.name, type.fields));
    const fields = new Map(type.fields.map((field) => [field.name, (scope.own(field.name) as Binding).value]));
    return { kind: "record", type, fields };
  }

  /** Methods change or ask something of a value: `items.add(4)`. */
  private async callMethod(
    callee: ast.MemberExpr,
    target: Value,
    given: CallArgs,
    env: Environment,
    site: CallSite,
  ): Promise<Value> {
    requireNotProperty(target, callee);
    if (target.kind === "record") return this.callRecordMethod(target, callee, given, site);
    const { values, spans } = methodArgs(target, callee, given, site);
    const [arg] = values;

    if (target.kind === "list") {
      this.requireMutableRoot(callee.target, env);
      if (callee.name === "add") {
        target.items.push(this.toHold(arg, target, "item", spans[0]));
      } else if (callee.name === "insert_at") {
        const position = insertPosition(target, arg, spans[0]);
        target.items.splice(position, 0, this.toHold(values[1], target, "item", spans[1]));
      } else {
        target.items.splice(listPosition(target, arg, { span: spans[0] }), 1);
      }
      return NONE;
    }

    // A map has .length, .is_empty, .keys and .values like a list's facts,
    // and the methods has(key) and remove(key).
    const { entries } = target as MapValue; // methodArgs only lets lists and maps through
    const id = mapKey(arg, spans[0]);
    if (callee.name === "has") return bool(entries.has(id));
    this.requireMutableRoot(callee.target, env);
    entries.delete(id);
    return NONE;
  }

  /**
   * `rect.area()`: a method of the record's type, which gets the record as
   * `self`. A field holding a function can be called the same way.
   *
   * `self` is a copy that can't change, so a method gives back a new value
   * (`self with { … }`) instead. The checker warns when nothing keeps it.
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
    throw notAMethod(record.type, callee);
  }

  // -------------------------------------------------------------------------
  // Checks with friendly errors
  // -------------------------------------------------------------------------

  private lookupOrFail(expr: ast.NameExpr, env: Environment): Binding {
    const binding = env.lookup(expr.name);
    if (binding) return binding;

    throw unknownName(expr, env.allNames());
  }

  /** A copy of a value, ready to store in a place that may have a type. Stops with an error if it doesn't fit. */
  private toStore(value: Value, type: ast.TypeAnnotation | null, asked: Asked, env: Environment): Value {
    const copy = copyValue(value);
    if (!type) return copy;
    const made = typesFrom(env);
    requireType(copy, type, made, asked);
    return withHolds(copy, type, made);
  }

  /** The same, for something put in a list or map, which may say what it holds. */
  private toHold(value: Value, container: ListValue | MapValue, what: "item" | "value", span: Span): Value {
    const copy = copyValue(value);
    if (!container.holds) return copy;
    const { type, made } = container.holds;
    const held = type.of.at(-1)!;
    requireType(copy, held, made, heldBy(type, what, span));
    return withHolds(copy, held, made);
  }

  /**
   * Before changing a list in place (`items.add(4)`, `grid[1][2] = 0`), find
   * the variable it lives in and check that it was made with `var`.
   */
  private requireMutableRoot(expr: ast.Expr, env: Environment): void {
    const root = rootName(expr);
    if (root) requireMutable(root.name, this.lookupOrFail(root, env).kind, root.span);
  }
}

/**
 * Turns a Tide position (1-based, negatives count from the end) into a
 * JavaScript array index (0-based), or explains what's wrong.
 */
function listPosition(list: ListValue, index: Value, node: { span: Span }): number {
  const n = requirePosition(index, node);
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

/**
 * Where `items.insert_at(position, item)` puts the new item: it ends up *at*
 * that position. So a list of 3 takes 1 to 4 (4 is after the last), and -1
 * makes it the last item, as items[-1] then reads it.
 */
function insertPosition(list: ListValue, index: Value, span: Span): number {
  const n = requirePosition(index, { span });
  const places = BigInt(list.items.length) + 1n;
  const position = n > 0n ? n - 1n : places + n;
  if (position >= 0n && position < places) return Number(position);
  const size = places === 2n ? "1 item" : `${places - 1n} items`;
  throw new TideError(
    "E205",
    `Can't insert at position ${n}: the list has ${size}.`,
    span,
    places === 1n ? "The list is empty, so use position 1." : `Use a position from 1 to ${places}.`,
  );
}

/** Adds a call to the ones an error shows it came through (see formatCalls in src/errors.ts). */
function noteCall(error: unknown, { who, span }: CallSite): void {
  if (!(error instanceof TideError)) return;
  error.calls.push({ who: who === "This function" ? "A function without a name" : who, from: span });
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
  if (error.message.includes("Decimal")) {
    return new TideError(
      "E219",
      "This number is too big for Tide to work with.",
      span,
      `A Decimal can have up to ${MOST_PLACES.toLocaleString("en-US")} digits before the point.`,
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

/** True for a value written out in the code, like `-5`, `"hi"` or `[1, 2]`: showing what it "is" would just repeat it. */
function isWrittenValue(expr: ast.Expr): boolean {
  switch (expr.kind) {
    case "String":
      return expr.parts.every((part) => typeof part === "string");
    case "Unary":
      return expr.op === "-" && isWrittenValue(expr.operand);
    case "List":
      return expr.items.every(isWrittenValue);
    case "Map":
      return expr.entries.every(({ key, value }) => isWrittenValue(key) && isWrittenValue(value));
    default:
      return ["Int", "Decimal", "Bool", "None"].includes(expr.kind);
  }
}

/** The record types that can be seen from `env`. */
function typesFrom(env: Environment): MadeTypes {
  return withResponse({
    find: (name) => env.lookupIn(name)?.value,
    names: () => env.allNames().filter((n) => env.lookupIn(n)?.value.kind === "type"),
  });
}
