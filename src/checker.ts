// The type checker: finds mistakes before the program runs.
//
//   source text → tokenize → parse → CHECK → run
//
// `print(totl)` on the last line of a long program is a mistake whether or
// not the program ever gets there. The checker walks the whole tree, works
// out what kind of value each piece could be, and reports what can't work.
//
// How it works
// ------------
// It does what the interpreter does, but with *possible* values in place of
// real ones. `1 + 2` is "some Int", `input("? ")` is "some String", and
// `if ready { 1 } else { "one" }` could be either. What an expression could
// be is a list of Values, one for each kind; a stand-in like SOME.int means
// "an Int, but only running the program tells which".
//
// To check an operation, it tries every combination of possible values with
// the interpreter's own rules (src/rules.ts and src/operators.ts):
//
//   "5" + 1          a String and an Int: the rule for + throws. A mistake!
//   parameter + 1    could be anything, and an Int would work. Not a mistake.
//
// So something is a mistake only when *nothing* it could be would work. That
// makes the checker quiet when unsure: it misses some mistakes (the
// interpreter still catches those), but it never stops a line that works.
//
// Lists, maps and functions
// -------------------------
// The checker remembers what a list or map could hold (`Inside`), and what
// each function could give back. A `var` can change anywhere, so what it
// holds is everything the whole program ever puts in it.
//
// There are three kinds of finding, and only the first keeps a program from
// starting, so a program that would have worked is never stopped:
//   "stops"    a mistake on a line that's sure to run: the program would fail
//   "mistake"  can't work, but its line may never run (in a function, an if)
//   "warning"  a value here might be none and that wouldn't work, a match
//              might get a value it has no case for, or a changed copy of a
//              record is thrown away
// `tide check` shows them all. `tide run` shows only a mistake that stops it.
//
// Warnings about none are careful. Asking about it anywhere before (`x ==
// none`, `ages.has("Kim")`) or giving it a value is enough to end them, and a
// key held in a var, a parameter or a loop variable gets the benefit of the
// doubt: a warning that's usually wrong teaches people to ignore them.
//
// Most of its mistakes are the interpreter's, found earlier, so they keep
// the same codes and words (E201, E202, …): one mistake has one code. E3xx
// codes are for what only the checker can find.

import type * as ast from "./ast.js";
import {
  BUILTINS,
  RESPONSE,
  eachWho,
  requireAnswer,
  requireGroupKey,
  requireSortKey,
  withResponse,
  type Builtin,
  type BuiltinSite,
} from "./builtins.js";
import { namesInFile, type BindingKind } from "./environment.js";
import { TideError, type Span } from "./errors.js";
import { applyBinary } from "./operators.js";
import {
  alreadyExists,
  builtinSpans,
  byPosition,
  calledAs,
  fieldOf,
  fileAlone,
  fromFile,
  equalsCase,
  fitsRange,
  noCase,
  NO_CASE_HINT,
  givenBy,
  heldBy,
  isFirstOrLast,
  mapKey,
  matchArgs,
  methodArgs,
  named,
  needs,
  negate,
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
  partsOf,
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
  NOWHERE,
  UNLIKELY_NONE,
  SOME,
  bool,
  decimalFromText,
  int,
  list,
  mapKeyId,
  isCallable,
  isStandIn,
  anotherStandIn,
  isNumber,
  repr,
  typeName,
  valuesEqual,
  str,
  type Callable,
  type FunctionValue,
  type ListValue,
  type MapValue,
  type MadeTypes,
  type TypeValue,
  type Value,
  type DateValue,
} from "./values.js";

/**
 * What an expression could be, with at most one value of each kind (records
 * and functions are told apart further). Empty means it never gives a value
 * at all, like `fail("…")`.
 */
type Possible = Value[];

const SOME_BOOL: Possible = [SOME.bool];

/**
 * Could be anything: what's known of a parameter, or of a list's items. Its
 * record (SOME.record) and function (SOME.function) are ones nothing is
 * known about, so any field, method or call may be right for them.
 */
const ANYTHING: Possible = [
  SOME.int,
  SOME.decimal,
  SOME.string,
  SOME.bool,
  SOME.date,
  SOME.datetime,
  SOME.list,
  SOME.map,
  SOME.record,
  SOME.function,
  SOME.error,
  SOME.task,
  UNLIKELY_NONE,
];

/** What a list, a map or a task could hold. */
interface Inside {
  /** The items of a list, the values of a map, or the result of a task. */
  items: Possible;
  keys: Possible;
  /** The keys the program puts in a map, or null when they can't all be known. */
  put: ReadonlySet<string> | null;
}

/**
 * What the checker knows about the lists, maps and tasks it has seen. When
 * a list is written out (`[1, "a"]`) and each item is one possibility, its
 * Value has those items too, so rules like sum's can look at them.
 * Otherwise the Value is empty: it may have any number of items.
 */
const INSIDE = new WeakMap<Value, Inside>();
const UNKNOWN_INSIDE: Inside = { items: ANYTHING, keys: [SOME.string, SOME.int], put: null };

/** Lists in lists in lists: past this many, the checker stops keeping track. (It also has to end for `x = [x]`.) */
const DEEPEST = 3;

/** How often to look again for what vars and functions could be (see `check`), before settling for "anything". */
const MOST_ROUNDS = 12;

/** A name the checker has seen made: how it was made, and what it could hold. */
interface Known {
  kind: BindingKind;
  /** When it was made, compared with other names and functions: 1st, 2nd, … */
  order: number;
  could: () => Possible;
  type: ast.TypeAnnotation | null;
  /** The `var` it was made by, when it can change without a type to keep to. */
  loose: ast.LetStmt | null;
  /** For a file the program uses: what's in it. */
  file: Scope | null;
}

/**
 * The names made in one block, like the interpreter's Environment.
 *
 * A function's body runs later, when names made after the function exist
 * too. So a function's scope remembers `madeAt`, when the function was
 * made: names from outside it are there *for sure* only if they're older.
 */
class Scope {
  readonly names = new Map<string, Known>();

  constructor(
    readonly parent: Scope | null,
    readonly madeAt = Infinity,
  ) {}

  /**
   * Everything a name could stand for, the nearest first. It's one thing,
   * except inside a function that uses a name made again after it: then
   * the answer depends on when the function is called, so it's all of them.
   */
  find(name: string): { all: Known[]; sure: boolean } {
    const all: Known[] = [];
    let before = Infinity;
    for (let scope: Scope | null = this; scope; scope = scope.parent) {
      const known = scope.names.get(name);
      if (known) {
        all.push(known);
        if (known.order <= before) return { all, sure: true };
      }
      before = Math.min(before, scope.madeAt);
    }
    return { all, sure: false };
  }

  allNames(): string[] {
    const inFiles = [...this.names].flatMap(([name, { file }]) => namesInFile(name, [...(file?.names.keys() ?? [])]));
    return [...this.names.keys(), ...inFiles, ...(this.parent?.allNames() ?? [])];
  }
}

/** For a file that wasn't found, or not looked for: there's no telling what's in it. */
const UNREAD = new Scope(null);

export interface CheckOptions {
  /** Check inside `test` blocks too. `tide run` skips them, so by default they're left out. */
  tests?: boolean;
}

export interface Finding {
  /** What to show, and where. It's worded like the error the program would stop with. */
  error: TideError;
  /** How sure it is (see the top of this file). Only "stops" keeps a program from running. */
  kind: "stops" | "mistake" | "warning";
}

/** Finds the mistakes in a program, in the order they appear. None means it's fine as far as can be told without running it. */
export function check(program: ast.Program, options: CheckOptions = {}): Finding[] {
  // A `var` can hold different kinds of value over time, and what it's given
  // can depend on itself (`total = total + price`). So the whole program is
  // checked again until nothing new turns up: the first round sees what each
  // var starts as, the next what it's changed to, and so on. What functions
  // give back is found the same way. Only the last round has the whole
  // picture, so only its findings count.
  const learned = new Learned();
  let checker: Checker;
  do {
    learned.nextRound();
    checker = new Checker(learned);
    checker.program(program, options.tests === true);
  } while (learned.somethingNew);
  return checker.findings();
}

/** Something whose possible values are found over several rounds: a var, what a function gives back, or a parameter. */
type Source = ast.LetStmt | Callable | ast.Param;

/** What the rounds before this one found out. */
class Learned {
  somethingNew = false;
  private rounds = 0;
  private readonly could = new Map<Source, Possible>();
  /** One stand-in for each function and type in the code, the same every round. */
  readonly functions = new Map<ast.Expr | ast.FunctionStmt | ast.TypeStmt, Callable>();
  /** Functions written right inside a map, filter or sort, like `n => n * 2`: they only ever get the list's items. */
  readonly forItems = new Set<Callable>();
  /** Methods that can give back something other than the very record they were called on. */
  readonly makesNew = new Set<FunctionValue>();
  /** Where each function and type was made: their annotations look names up from there. */
  readonly homes = new Map<Callable, Scope>();

  nextRound(): void {
    this.somethingNew = false;
    this.rounds++;
  }

  /** What a var has been changed to, or a function gives back, as far as is known. */
  about(source: Source): Possible {
    // A long chain of functions could take a round for each. After a few,
    // it's enough to say it could be anything: quieter, but still right.
    return this.rounds > MOST_ROUNDS ? ANYTHING : (this.could.get(source) ?? []);
  }

  /** Adds something it could be. If that's news, another round is needed. */
  add(source: Source, value: Possible): void {
    if (this.rounds > MOST_ROUNDS) return;
    const before = this.could.get(source) ?? [];
    const after = merge(before, value.map(some));
    if (same(before, after)) return;
    this.could.set(source, after);
    this.somethingNew = true;
  }
}

/** A type that says what a list or map holds, and where to look its names up. */
interface Holding {
  type: ast.TypeAnnotation;
  scope: Scope;
}

/** What happens in a loop's body, as far as `break` and `continue` go. */
interface Rounds {
  /** How many of them there are. The lines after each may not run, up to the end of the loop. */
  exits: number;
  /** Whether one is a `break`, so even `while true` can end. */
  breaks: boolean;
}

/** What declaring a name needs to say about it. */
type NewName = Pick<Known, "kind" | "could"> & Partial<Known>;

/** For a type that's built in: its annotations never need looking up. */
const NO_NAMES = new Scope(null);

class Checker {
  private readonly found: Finding[] = [];
  private readonly annotations = new Map<ast.TypeAnnotation, Possible>();
  /** The type that each `Circle(…)` in a match case takes apart. */
  private readonly taken = new Map<ast.TakeApartPattern, TypeValue>();
  /** What each expression could be, for `changeInside`. */
  private readonly seen = new Map<ast.Expr, Possible>();
  /** Function bodies, checked once everything around them has been read. */
  private readonly later: (() => void)[] = [];
  private made = 0;
  /** The function whose body is being checked. */
  private inside: FunctionValue | null = null;
  /** Whether the code being checked is sure to run: 0 means it isn't inside anything that might be skipped. */
  private maybes = 0;
  /** The loop whose body is being checked. */
  private rounds: Rounds = { exits: 0, breaks: false };
  /** The names, keys and fields the program has asked about, or given a value (see the top of this file). */
  private readonly trusted = new Set<string>();
  /** Statements that make a changed copy of a record, with the warning to give if nothing uses it. */
  private readonly copies = new Map<ast.Stmt, TideError>();
  /** What's in each file the program uses, in the order they're finished. */
  private readonly files = new Map<ast.UsedFile, Scope>();

  constructor(private readonly learned: Learned) {}

  program(program: ast.Program, tests: boolean): void {
    const globals = new Scope(null);
    this.statements(program.statements, globals);
    this.unused(program.statements.at(-1));
    // Tests run after the whole program, so they come after it here too.
    this.maybes++;
    for (const stmt of program.statements) {
      if (tests && stmt.kind === "Test") this.unusedBlock(stmt.body, globals);
    }
    for (let body = this.later.shift(); body; body = this.later.shift()) body();
  }

  /** Checks a file the program uses, the first time something uses it, and gives the names in it. */
  private usedFile(file: ast.UsedFile): Scope {
    const before = this.files.get(file);
    if (before) return before;
    const names = new Scope(null);
    const { maybes } = this;
    this.statements(file.program.statements, names);
    this.unused(file.program.statements.at(-1));
    this.maybes = maybes; // a `return` in it ends only that file
    this.files.set(file, names);
    return names;
  }

  /** In the order they appear, without repeats. Files the program uses come first, since they run first. */
  findings(): Finding[] {
    const paths = [...this.files.keys()].map((file) => file.path);
    const place = ({ file }: Span) => (file ? paths.indexOf(file.path) : paths.length);
    const inOrder = this.found.sort(({ error: { span: a } }, { error: { span: b } }) => {
      return place(a) - place(b) || a.line - b.line || a.column - b.column;
    });
    // A misspelled name is one mistake however often it's used, so it's given
    // once: where it stops the program, or else where it's first used.
    const shown = new Map<string, Finding>();
    for (const finding of inOrder) {
      const { message, span } = finding.error;
      const at = message.startsWith("Unknown") ? "" : `${span.line}:${span.column}`;
      const id = `${place(span)}:${at} ${message}`;
      const before = shown.get(id);
      if (!before || (finding.kind === "stops" && before.kind !== "stops")) shown.set(id, finding);
    }
    return inOrder.filter((finding) => [...shown.values()].includes(finding));
  }

  private report(error: unknown): void {
    if (!(error instanceof TideError)) throw error;
    this.found.push({ error, kind: this.maybes === 0 ? "stops" : "mistake" });
  }

  /** Something here might be none, and `ifNone` is what would go wrong. */
  private warn(ifNone: unknown): void {
    if (!(ifNone instanceof TideError)) throw ifNone;
    const error = new TideError(
      ifNone.code,
      `A value here might be none, and that would stop the program: ${ifNone.message}`,
      ifNone.span,
      "Use ?? to say what to use instead, like: count ?? 0. Or check first: if count != none { … }",
    );
    this.found.push({ error, kind: "warning" });
  }

  /** Checks code that might be skipped when the program runs. */
  private maybe<T>(work: () => T): T {
    this.maybes++;
    try {
      return work();
    } finally {
      this.maybes--;
    }
  }

  // -------------------------------------------------------------------------
  // Trying every possibility
  // -------------------------------------------------------------------------

  /**
   * Tries a rule on each possibility, and gives what it gave for those it
   * allows. If it allows none of them, it throws the first one's error.
   */
  private tryEach<T>(options: Iterable<T>, rule: (option: T) => Possible | void): Possible {
    let could: Possible = [];
    let first: unknown = null;
    let allowed = false;
    let ifNone: unknown = null;
    for (const option of options) {
      try {
        could = merge(could, rule(option) ?? []);
        allowed = true;
      } catch (error) {
        first ??= error;
        if (option === NONE) ifNone = error;
      }
    }
    // With no possibilities at all (after `fail("…")`), nothing goes wrong here.
    if (first !== null && !allowed) throw first;
    if (ifNone !== null) this.warn(ifNone);
    return could;
  }

  /** Runs a check, and reports what it throws. The answer is then ANYTHING, so one mistake doesn't cause more. */
  private guard(work: () => Possible): Possible {
    try {
      return work();
    } catch (error) {
      this.report(error);
      return ANYTHING;
    }
  }

  private each<T>(options: Iterable<T>, rule: (option: T) => Possible | void): Possible {
    return this.guard(() => this.tryEach(options, rule));
  }

  // -------------------------------------------------------------------------
  // Names
  // -------------------------------------------------------------------------

  private declare(scope: Scope, name: string, known: NewName, span: Span): void {
    const existing = scope.names.get(name);
    if (existing) this.report(alreadyExists(name, existing.kind, span));
    this.set(scope, name, known);
  }

  private set(scope: Scope, name: string, known: NewName): void {
    scope.names.set(name, { type: null, loose: null, file: null, ...known, order: ++this.made });
  }

  /** The used file a name stands for, as `shapes` does in `shapes.area`, or null. */
  private fileNamed(expr: ast.Expr, scope: Scope): Scope | null {
    if (expr.kind !== "Name") return null;
    const { all } = scope.find(expr.name);
    const file = all.find((known) => known.file)?.file ?? null;
    return file && all.length > 1 ? UNREAD : file;
  }

  /** What `shapes.area` could be, when `shapes` is a file. */
  private inFile(expr: ast.MemberExpr, file: Scope): Possible {
    this.seen.set(expr.target, []); // the file's name isn't a value
    if (file === UNREAD) return ANYTHING;
    return this.guard(() => fromFile(expr, (name) => file.names.get(name), [...file.names.keys()]).could());
  }

  /** Everything the name of a type could stand for: "Circle", or "shapes.Circle" in a used file. */
  private typesNamed(name: string, scope: Scope): Known[] {
    const [first, inside] = name.split(".");
    const { all } = scope.find(first);
    return inside === undefined ? all : all.flatMap(({ file }) => file?.names.get(inside) ?? []);
  }

  /** Whether there's no telling which type a name means: there are two in reach, or it's in a file that wasn't found. */
  private isUnclear(name: string, scope: Scope): boolean {
    const { all } = scope.find(name.split(".")[0]);
    return all.length > 1 || all[0]?.file === UNREAD;
  }

  private name(expr: ast.NameExpr, scope: Scope, unknown = unknownName): Possible {
    const { all, sure } = scope.find(expr.name);
    const builtin = BUILTINS.get(expr.name);
    if (all.length === 0 && !builtin) {
      this.report(unknown(expr, scope.allNames()));
      return ANYTHING;
    }
    if (this.fileNamed(expr, scope)) {
      this.report(fileAlone(expr));
      return ANYTHING;
    }
    const could = all.map((known) => known.could());
    if (!sure && builtin) could.push([builtin]);
    return could.reduce(merge, []);
  }

  /** The record types that can be seen from `scope`. */
  private madeTypes(scope: Scope): MadeTypes {
    const typeNamed = (name: string) =>
      this.typesNamed(name, scope)
        .flatMap((known) => known.could())
        .find((value) => value.kind === "type");
    return withResponse({ find: typeNamed, names: () => scope.allNames().filter(typeNamed) });
  }

  /** Checks a value against an annotation and gives what it could still be, or throws. */
  private fit(value: Possible, type: ast.TypeAnnotation, asked: Asked, scope: Scope): Possible {
    if (namesIn(type).some((name) => this.isUnclear(name, scope))) return value;
    const made = this.madeTypes(scope);
    return this.tryEach(value, (v) => {
      const itsType = made.find(type.name);
      if (v === SOME.record && itsType) return [someRecord(itsType as TypeValue)];
      requireType(v, type, made, asked);
      // With `?`, a none is expected, so what uses it should be ready for one.
      if (v.kind === "none") return [NONE];
      // A list written out keeps its items: they say more than the type.
      if (type.of.length === 0 || (v.kind === "list" && v.items.length > 0)) return [v];
      const held = type.of.map((inside) => this.annotated(inside, scope));
      return [holding(v.kind as "list" | "map", held.at(-1)!, held[0])];
    });
  }

  /** What something with this annotation could be: `: Decimal` is a Decimal or an Int. */
  private annotated(type: ast.TypeAnnotation | null, scope: Scope): Possible {
    if (!type) return ANYTHING;
    let could = this.annotations.get(type);
    if (!could) {
      try {
        could = this.fit(ANYTHING, type, named("", type.span), scope);
      } catch {
        could = ANYTHING; // an unknown type, which is reported where it's written
      }
      // Messages name the first possibility, so put the type's own name first.
      if (type.name === "Decimal") could = [...could].sort((a, b) => +(b.kind === "decimal") - +(a.kind === "decimal"));
      this.annotations.set(type, could);
    }
    return could;
  }

  /** Before changing something in place: the variable it lives in must be a `var`. */
  private mutableRoot(expr: ast.Expr, scope: Scope): void {
    const root = rootName(expr);
    if (root) this.mutable(root, scope, unknownName);
  }

  private mutable(target: ast.NameExpr, scope: Scope, unknown: typeof unknownName): Known[] {
    const { all } = scope.find(target.name);
    if (all.length === 0) this.report(unknown(target, scope.allNames()));
    else {
      this.each(all, ({ kind }) => requireMutable(target.name, kind, target.span));
    }
    return all;
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  /** Checks statements in order, and gives what the last one could give, like executeAll in the interpreter. */
  private statements(statements: ast.Stmt[], scope: Scope): Possible {
    let last: Possible = [NONE];
    for (const [i, stmt] of statements.entries()) {
      last = this.statement(stmt, scope);
      // Only the last one's value goes anywhere.
      if (i < statements.length - 1) this.unused(stmt);
    }
    return last;
  }

  private block(block: ast.Block, scope: Scope): Possible {
    return this.statements(block.statements, new Scope(scope));
  }

  /** A block whose value goes nowhere, like a loop's body. */
  private unusedBlock(block: ast.Block, scope: Scope): void {
    this.block(block, scope);
    this.unused(block.statements.at(-1));
  }

  /**
   * Nothing uses the value of this statement. That's fine for most, but not
   * for one that only makes a changed copy: `cart.add("tea")` looks as if
   * it changes the cart, and quietly does nothing.
   */
  private unused(stmt: ast.Stmt | undefined): void {
    if (stmt?.kind !== "ExprStmt") return;
    const copy = this.copies.get(stmt);
    if (copy) this.found.push({ error: copy, kind: "warning" });
    for (const block of branches(stmt.expr)) this.unused(block.statements.at(-1));
  }

  /** The warning for a statement that makes a changed copy of a record, or null if it's not sure to be one. */
  private changedCopy(expr: ast.Expr, scope: Scope): TideError | null {
    const made = expr.kind === "Pipe" ? expr.step : expr;
    let target: ast.Expr;
    let word = "with";
    let example = " with { … }";
    if (made.kind === "With") target = made.target;
    else if (made.kind === "Call" && made.callee.kind === "Member") {
      target = made.callee.target;
      word = made.callee.name;
      example = `.${word}(${made.args.length + made.named.length > 0 ? "…" : ""})`;
    } else return null;

    const [before, ...others] = this.seen.get(target)!;
    const [after, ...more] = this.seen.get(expr)!;
    if (before?.kind !== "record" || after?.kind !== "record" || others.length + more.length > 0) return null;
    if (before.type !== after.type) return null;
    // A method that ends with `self` hands back the same record, so there's nothing to lose.
    if (made.kind === "Call" && !this.learned.makesNew.has(before.type.methods.get(word)!)) return null;

    const it = `gives back a new ${after.type.name}, and nothing keeps it.`;
    if (target.kind !== "Name") {
      return new TideError("E301", `'${word}' ${it}`, expr.span, "Give the new one a name to keep it: let changed = …");
    }
    const { name } = target;
    const isVar = scope.find(name).all.every(({ kind }) => kind === "var");
    return new TideError(
      "E301",
      `'${word}' doesn't change ${name}: it ${it}`,
      expr.span,
      `To keep it, write: ${isVar ? name : "let changed"} = ${name}${example}`,
    );
  }

  private statement(stmt: ast.Stmt, scope: Scope): Possible {
    switch (stmt.kind) {
      case "ExprStmt": {
        const could = this.expr(stmt.expr, scope);
        const copy = this.changedCopy(stmt.expr, scope);
        if (copy) this.copies.set(stmt, copy);
        return could;
      }

      case "Let": {
        let start = this.expr(stmt.value, scope);
        if (stmt.type) {
          const { type } = stmt;
          const value = start;
          start = this.guard(() => this.fit(value, type, named(stmt.name, stmt.value.span), scope));
        }
        const kind = stmt.mutable ? "var" : "let";
        const loose = stmt.mutable && !stmt.type ? stmt : null;
        const known = start;
        let could = () => known;
        // A var with a type stays that type; one without could be anything it's changed to.
        if (loose) could = () => merge(known.map(some), this.learned.about(loose));
        else if (stmt.mutable) could = () => this.annotated(stmt.type, scope);
        this.declare(scope, stmt.name, { kind, could, type: stmt.type, loose }, stmt.span);
        return [NONE];
      }

      case "Function": {
        const fn = this.functionValue(stmt, stmt);
        this.declare(scope, stmt.name, { kind: "function", could: () => [fn] }, stmt.span);
        this.functionBody(fn, scope);
        return [NONE];
      }

      case "Type":
        this.declareType(stmt, scope);
        return [NONE];

      case "Use": {
        const file = stmt.file ? this.usedFile(stmt.file) : UNREAD;
        this.declare(scope, stmt.name, { kind: "file", could: () => [NONE], file }, stmt.span);
        return [NONE];
      }

      case "Assign":
        this.assign(stmt, scope);
        return [NONE];

      case "Return":
        this.givesBack(stmt.value ? this.expr(stmt.value, scope) : [NONE], stmt.span, scope);
        if (this.inside && stmt.value && !isSelf(stmt.value)) this.learned.makesNew.add(this.inside);
        this.maybes++; // the lines after it may not run
        return []; // and they don't get a value from it

      case "Assert":
        this.condition(stmt.condition, scope, "What assert checks");
        return [NONE];

      case "Test": // checked at the end, by program
        return [NONE];

      case "While":
        this.condition(stmt.condition, scope, "A while condition");
        // `while true` never gets past its last line: only break or return
        // leaves it, and there's no telling whether a break is reached.
        if (stmt.condition.kind === "Bool" && stmt.condition.value) {
          const { breaks } = this.inLoop(() => this.unusedBlock(stmt.body, scope));
          this.maybes++;
          return breaks ? [NONE] : [];
        }
        this.maybe(() => this.inLoop(() => this.unusedBlock(stmt.body, scope)));
        return [NONE];

      case "Break":
      case "Continue":
        this.rounds.exits++;
        if (stmt.kind === "Break") this.rounds.breaks = true;
        this.maybes++; // the rest of the round may not run…
        return []; // …and doesn't get a value from it: `int(text) else { continue }`

      case "Repeat":
        this.each(this.expr(stmt.count, scope), (count) => void requireRepeatCount(count, stmt.count));
        this.body(stmt.count.kind === "Int" && stmt.count.value > 0n, () =>
          this.inLoop(() => this.unusedBlock(stmt.body, scope)),
        );
        return [NONE];

      case "For":
        this.loop(stmt, scope);
        this.unused(stmt.body.statements.at(-1));
        return [NONE];
    }
  }

  /** Checks a loop's body, which is sure to run only if the loop goes around at least once. */
  private body<T>(runs: boolean, work: () => T): T {
    return runs ? work() : this.maybe(work);
  }

  /** Checks a for loop, and gives what its body's last line could give (for `together`). */
  private loop(stmt: ast.ForStmt, scope: Scope): Possible {
    const { iterable } = stmt;
    let item: Possible = [];
    let second: Possible = [];
    let runs = false;
    const values = this.expr(iterable, scope);
    if (iterable.kind === "Range") {
      const { start, end } = iterable;
      runs = start.kind === "Int" && end.kind === "Int" && start.value < end.value;
    }
    this.each(values, (value) => {
      const loopable = requireLoopable(value, iterable);
      const { items, keys } = insideOf(loopable);
      const isMap = loopable.kind === "map";
      item = merge(item, isMap ? keys : items);
      second = merge(second, isMap ? items : [SOME.int]);
      if (loopable.kind === "list" && loopable.items.length > 0) runs = values.length === 1;
      return [];
    });
    const inside = new Scope(scope);
    this.set(inside, stmt.item, { kind: "loop variable", could: () => item });
    if (stmt.position !== null) this.set(inside, stmt.position, { kind: "loop variable", could: () => second });
    let last: Possible = [];
    this.body(runs, () => this.inLoop(() => (last = this.statements(stmt.body.statements, inside))));
    return last;
  }

  /** Checks a loop's body. What `break` and `continue` put in doubt is only the rest of that body, so it ends here. */
  private inLoop(work: () => void): Rounds {
    const outer = this.rounds;
    const rounds = { exits: 0, breaks: false };
    this.rounds = rounds;
    work();
    this.rounds = outer;
    this.maybes -= rounds.exits;
    return rounds;
  }

  private assign({ target, value: expr }: ast.AssignStmt, scope: Scope): void {
    const value = this.expr(expr, scope);
    if (!value.includes(NONE)) this.trust(target, scope);

    if (target.kind === "Name") {
      const all = this.mutable(target, scope, unknownTarget);
      for (const { loose } of all) if (loose) this.learned.add(loose, value);
      const type = all.length === 1 ? all[0].type : null;
      if (type) this.guard(() => this.fit(value, type, named(target.name, expr.span), scope));
      return;
    }

    this.mutableRoot(target.target, scope);
    if (this.fileNamed(target.target, scope)) return; // never right, and mutableRoot has said why
    const container = this.expr(target.target, scope);
    if (target.kind === "Member") {
      this.each(container, (record) => {
        const { type } = requireRecordToChange(record, target);
        if (record === SOME.record) return;
        const field = fieldOf(type, target.name, target.nameSpan);
        if (field.type) this.fit(value, field.type, named(target.name, expr.span), this.homeOf(type));
      });
      return;
    }
    const { index } = this.position(container, target, scope, "change an item of");
    const holds = this.holds(target.target, scope);
    if (holds?.type.name === "Map") {
      this.guard(() => this.fit(index, holds.type.of[0], heldBy(holds.type, "key", target.index.span), holds.scope));
    }
    this.fitsIn(holds, value, holds?.type.name === "Map" ? "value" : "item", expr.span);
    this.changeInside(target.target, value, index, scope);
  }

  /** `container[index]`, read or changed: the containers that work, and what the index could be. */
  private position(
    container: Possible,
    expr: ast.IndexExpr,
    scope: Scope,
    action: string,
  ): { could: Possible; index: Possible } {
    const index = this.expr(expr.index, scope);
    const could = this.each(container, (value) => {
      if (value.kind !== "map") requireList(value, expr.target, action);
      return [value];
    });
    this.each(index, (at) => {
      // If it could be a list or a map, either kind of index may be right.
      if (could.every(({ kind }) => kind === "list")) requirePosition(at, expr.index);
      else if (could.every(({ kind }) => kind === "map")) mapKey(at, expr.index.span);
    });
    return { could, index };
  }

  /**
   * Warns about values a match has no case for. A case for everything else
   * (`_`) is needed unless every value it could be is known: true and
   * false, the ones written in the code (`var screen = "menu"`), or a
   * record whose type has a case.
   *
   * It's a warning, not a mistake, because the other values may never turn up.
   */
  private missingCases(expr: ast.MatchExpr, value: Possible): void {
    const patterns = expr.cases.flatMap((matchCase) => matchCase.patterns);
    if (patterns.some((pattern) => pattern.kind === "Wildcard")) return;
    // A case with a mistake in it, or one there's no telling about, could be for anything.
    if (patterns.some((pattern) => pattern.kind === "TakeApart" && !this.taken.has(pattern))) return;
    const cases = patterns.map((pattern) => this.caseFor(pattern as ast.Expr | ast.TakeApartPattern));

    const [only, ...others] = value;
    if (only && others.length === 0 && !isStandIn(only) && writtenIn(only)) {
      if (!cases.some(({ mayFit }) => mayFit(only))) this.report(noCase(only, expr.value.span));
      return;
    }
    // When it could be anything, the cases show what the program expects.
    const expected = new Set(cases.flatMap(({ kinds }) => kinds));
    const types = [...new Set(cases.flatMap(({ type }) => type ?? []))];
    const possible = value.includes(SOME.record)
      ? value
          .filter(({ kind }) => expected.has(kind))
          .flatMap((option) => (option === SOME.record && types.length > 0 ? types.map(someRecord) : [option]))
      : value;
    const missing: string[] = [];
    const open = new Set<string>();
    for (const option of possible) {
      if (option === UNLIKELY_NONE) continue;
      if (option.kind === "record") {
        if (cases.some(({ type, mayFit }) => type && mayFit(option))) continue;
        const some = cases.some(({ type, kinds }) => (type ? type === option.type : kinds.includes("record")));
        open.add(`${some ? "other " : ""}${typeName(option)}s`);
        continue;
      }
      const written = option === NONE ? [NONE] : [...(writtenIn(option)?.values() ?? [])];
      for (const one of written) if (!cases.some(({ mayFit }) => mayFit(one))) missing.push(repr(one));
      // Any String, or any Int: no list of cases can have them all.
      if (written.length === 0) open.add(`${expected.has(option.kind) ? "other " : ""}${typeName(option)}s`);
    }
    if (open.size > 0) missing.unshift(...open);
    if (missing.length === 0) return;
    const shown = missing.length > MOST_SHOWN ? [...missing.slice(0, MOST_SHOWN), "more"] : missing;
    const list = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}`;
    const error = new TideError(
      "E216",
      `This match has no case for ${list}, and that would stop the program.`,
      expr.value.span,
      NO_CASE_HINT,
    );
    this.found.push({ error, kind: "warning" });
  }

  /** What one pattern of a match is for: the kinds of value, the type it takes apart, and whether it may fit one that's known. */
  private caseFor(pattern: ast.Expr | ast.TakeApartPattern): {
    kinds: Value["kind"][];
    type?: TypeValue;
    mayFit: (value: Value) => boolean;
  } {
    if (pattern.kind === "TakeApart") {
      const type = this.taken.get(pattern)!;
      const fitsAll = this.mayFitAll(pattern);
      return { kinds: ["record"], type, mayFit: (value) => fitsAll && value.kind === "record" && value.type === type };
    }
    if (pattern.kind === "Range") {
      const from = this.exactInt(pattern.start);
      const to = this.exactInt(pattern.end);
      const mayFit = (value: Value) =>
        from === null || to === null ? isNumber(value) : fitsRange(value, from, to, pattern.inclusive);
      return { kinds: ["int"], mayFit };
    }
    const could = this.seen.get(pattern)!;
    return {
      kinds: could.map(({ kind }) => kind),
      // If only running tells what it is, give it the benefit of the doubt.
      mayFit: (value) =>
        could.some((v) => (isStandIn(v) && v.kind !== "none" ? v.kind === value.kind : valuesEqual(v, value))),
    };
  }

  /** The number an expression is sure to be, or null when only running tells. */
  private exactInt(expr: ast.Expr): bigint | null {
    const [only, ...others] = this.seen.get(expr)!;
    return only?.kind === "int" && others.length === 0 && !isStandIn(only) ? only.value : null;
  }

  /** What `container[index]` could give. A map gives none for a key it doesn't have. */
  private index(expr: ast.IndexExpr, scope: Scope): Possible {
    const { could, index } = this.position(this.expr(expr.target, scope), expr, scope, "index");
    return could.reduce<Possible>((all, container) => {
      const { items, put } = insideOf(container);
      if (container.kind !== "map") return merge(all, items);
      const id = writtenKey(index);
      const missing = id === null ? this.isChosen(expr.index, scope) : !put?.has(id);
      return merge(merge(all, items), [put !== null && missing ? NONE : UNLIKELY_NONE]);
    }, []);
  }

  /** A key that isn't in a loop or a parameter was probably typed or worked out, so it may well be missing. */
  private isChosen(key: ast.Expr, scope: Scope): boolean {
    return key.kind === "Name" && scope.find(key.name).all.every(({ kind }) => kind === "let");
  }

  /** The type of a list or map that says what it holds, like the `List[Int]` of `var ages: List[Int]`. */
  private holds(expr: ast.Expr, scope: Scope): Holding | null {
    let place: { type: ast.TypeAnnotation | null; scope: Scope } | null = null;
    if (expr.kind === "Name") {
      const { all } = scope.find(expr.name);
      if (all.length === 1) place = { type: all[0].type, scope };
    } else if (expr.kind === "Member") {
      const [record, ...others] = this.seen.get(expr.target)!;
      if (record?.kind === "record" && others.length === 0) {
        const field = record.type.fields.find((f) => f.name === expr.name);
        place = { type: field?.type ?? null, scope: this.homeOf(record.type) };
      }
    }
    if (!place && isItem(expr)) {
      const outer = this.holds(expr.target, scope);
      place = outer && { type: outer.type.of.at(-1)!, scope: outer.scope };
    }
    return place?.type && place.type.of.length > 0 ? { type: place.type, scope: place.scope } : null;
  }

  /** Checks something put in a list or map against what it says it holds. */
  private fitsIn(holds: Holding | null, value: Possible, what: "item" | "value", span: Span): void {
    if (holds) this.guard(() => this.fit(value, holds.type.of.at(-1)!, heldBy(holds.type, what, span), holds.scope));
  }

  /**
   * Something was put in a list or map: `items.add(4)`, `grid[1][2] = 0`.
   * That changes what the variable it lives in could hold, so a change to
   * `grid[1]` is a change to `grid`. Fields need nothing: one with a type
   * keeps to it, and one without could already hold anything.
   */
  private changeInside(container: ast.Expr, value: Possible, index: Possible, scope: Scope): void {
    const id = writtenKey(index);
    const put = id === null ? null : new Set([id]);
    const changed = this.seen.get(container)!.flatMap((c) => {
      if (c.kind === "list") return [holding("list", value.map(some))];
      return c.kind === "map" ? [holding("map", value.map(some), index.map(some), put)] : [];
    });
    if (container.kind === "Name") {
      for (const { loose } of scope.find(container.name).all) if (loose) this.learned.add(loose, changed);
    } else if (isItem(container)) {
      const at = container.kind === "Index" ? this.seen.get(container.index)! : [SOME.int];
      this.changeInside(container.target, changed, at, scope);
    }
  }

  // -------------------------------------------------------------------------
  // Values that might be none
  // -------------------------------------------------------------------------

  /**
   * A name for the place an expression reads, like `ages["Kim"]` or
   * `sam.age`, or null if it isn't one. The number stands for the
   * variable, so two with the same name aren't mixed up.
   */
  private place(expr: ast.Expr, scope: Scope): string | null {
    if (expr.kind === "Name") return `${scope.find(expr.name).all[0]?.order}`;
    if (expr.kind === "String") {
      const parts = expr.parts.map((part) =>
        typeof part === "string" ? JSON.stringify(part) : this.place(part, scope),
      );
      return parts.includes(null) ? null : parts.join("+");
    }
    if (expr.kind === "Int") return `int ${expr.value}`;
    if (expr.kind !== "Member" && expr.kind !== "Index") return null;
    const target = this.place(expr.target, scope);
    const part = expr.kind === "Member" ? `.${expr.name}` : this.place(expr.index, scope);
    return target === null || part === null ? null : `${target}[${part}]`;
  }

  /** The program has asked whether this is none, or given it a value: no more warnings about it. */
  private trust(expr: ast.Expr, scope: Scope): void {
    const place = this.place(expr, scope);
    if (place !== null) this.trusted.add(place);
  }

  // -------------------------------------------------------------------------
  // Functions and types
  // -------------------------------------------------------------------------

  /** The stand-in for a function in the code. */
  private functionValue(node: ast.ArrowExpr | ast.FunctionStmt, named: ast.FunctionStmt | null): FunctionValue {
    const made = this.learned.functions.get(node) as FunctionValue | undefined;
    if (made) return made;
    const { params, body } = node;
    const fn: FunctionValue = {
      kind: "function",
      name: named?.name ?? null,
      params,
      returns: named?.returns ?? null,
      body,
      closure: NOWHERE,
    };
    this.learned.functions.set(node, fn);
    return fn;
  }

  /** Checks a function's body later, when every name it could use has been read. `self` is what a method is called on. */
  private functionBody(fn: FunctionValue, home: Scope, self?: Value): void {
    this.learned.homes.set(fn, home);
    const scope = new Scope(home, this.made);
    this.later.push(() => {
      this.inside = fn;
      // As for a parameter, a type nobody made is a mistake even if nothing calls this.
      if (fn.returns) this.knownType(fn.returns, scope);
      this.params(fn.params, scope);
      const [item] = fn.params;
      if (item && !item.type && this.learned.forItems.has(fn)) {
        this.set(scope, item.name, { kind: "parameter", could: () => this.learned.about(item) });
      }
      if (self) this.set(scope, "self", { kind: "parameter", could: () => [self] });
      const { statements, span } = fn.body;
      if (!endsWithSelf(fn.body)) this.learned.makesNew.add(fn);
      this.givesBack(this.statements(statements, scope), statements.at(-1)?.span ?? span, home);
    });
  }

  /** What the function being checked gives back, at its end or with return. (Outside one, return ends the program.) */
  private givesBack(value: Possible, span: Span, scope: Scope): void {
    const fn = this.inside;
    if (!fn) return;
    this.learned.add(fn, value);
    const { returns } = fn;
    if (returns) this.guard(() => this.fit(value, returns, givenBy(fn, span), scope));
  }

  private knownType(type: ast.TypeAnnotation, scope: Scope): void {
    if (!type.optional) this.guard(() => this.fit(ANYTHING, type, named("", type.span), scope));
  }

  /** Parameters, or a type's fields: a default can use the ones before it. */
  private params(params: ast.Param[], scope: Scope): void {
    for (const { name, type, default: fallback } of params) {
      if (fallback) {
        const value = this.expr(fallback, scope);
        if (type) this.guard(() => this.fit(value, type, named(name, fallback.span), scope));
      }
      // A type nobody made is a mistake even if nothing calls this. (With
      // `?`, a call that gives none still works.)
      if (type) this.knownType(type, scope);
      this.set(scope, name, { kind: "parameter", could: () => this.annotated(type, scope) });
    }
  }

  private declareType(stmt: ast.TypeStmt, scope: Scope): void {
    let type = this.learned.functions.get(stmt) as TypeValue | undefined;
    if (!type) {
      type = { kind: "type", name: stmt.name, fields: stmt.fields, methods: new Map(), closure: NOWHERE };
      for (const m of stmt.methods) type.methods.set(m.name, this.functionValue(m, m));
      this.learned.functions.set(stmt, type);
    }
    const made = type;
    this.learned.homes.set(made, scope);
    this.declare(scope, stmt.name, { kind: "type", could: () => [made] }, stmt.span);
    const fields = new Scope(scope, this.made);
    this.later.push(() => this.params(stmt.fields, fields));
    for (const m of stmt.methods) {
      this.functionBody(made.methods.get(m.name) as FunctionValue, scope, someRecord(made));
    }
  }

  private homeOf(fn: Callable): Scope {
    return this.learned.homes.get(fn) ?? NO_NAMES;
  }

  // -------------------------------------------------------------------------
  // Expressions
  // -------------------------------------------------------------------------

  /** Checks an expression, and gives what it could be. */
  private expr(expr: ast.Expr, scope: Scope): Possible {
    let could = this.work(expr, scope);
    if (could.includes(NONE) && this.trusted.has(this.place(expr, scope) ?? "")) {
      could = could.map((value) => (value === NONE ? UNLIKELY_NONE : value));
    }
    this.seen.set(expr, could);
    return could;
  }

  private work(expr: ast.Expr, scope: Scope): Possible {
    switch (expr.kind) {
      case "Int":
        return [int(expr.value)];
      case "Decimal":
        return [decimalFromText(expr.text)];
      case "Bool":
        return [bool(expr.value)];
      case "None":
        return [NONE];

      case "String": {
        for (const part of expr.parts) if (typeof part !== "string") this.expr(part, scope);
        const plain = expr.parts.every((part) => typeof part === "string");
        return [plain ? str(expr.parts.join("")) : SOME.string];
      }

      case "List": {
        const items = expr.items.map((item) => this.expr(item, scope));
        const known = items.every((item) => item.length === 1) ? items.map(([item]) => item) : [];
        return [holding(list(known), items.reduce(merge, []))];
      }

      case "Map": {
        const entries = expr.entries.map(({ key, value }) => {
          const keys = this.expr(key, scope);
          this.each(keys, (k) => void mapKey(k, key.span));
          return { keys, values: this.expr(value, scope) };
        });
        const ids = entries.map(({ keys }) => writtenKey(keys));
        const put = ids.includes(null) ? null : new Set(ids as string[]);
        const map: MapValue = { kind: "map", entries: new Map() };
        if (put && entries.every(({ values }) => values.length === 1)) {
          entries.forEach(({ keys, values }, i) => map.entries.set(ids[i]!, { key: keys[0], value: values[0] }));
        }
        const all = (part: "keys" | "values") => entries.map((entry) => entry[part]).reduce(merge, []);
        return [holding(map, all("values"), all("keys"), put)];
      }

      case "Name":
        return this.name(expr, scope);

      case "Unary": {
        if (expr.op === "not") return this.condition(expr.operand, scope, "'not'");
        return this.each(this.expr(expr.operand, scope), (value) => {
          const result = negate(value, expr.span);
          return [isStandIn(value) ? anyOf(value) : result];
        });
      }

      case "Binary":
        return this.binary(expr, scope);

      case "Range":
        for (const end of [expr.start, expr.end]) {
          this.each(this.expr(end, scope), (value) => void requireRangeEnd(value, end));
        }
        return [holding("list", [this.rangeItem(expr)])];

      case "Index":
        return this.index(expr, scope);

      case "Member": {
        const file = this.fileNamed(expr.target, scope);
        if (file) return this.inFile(expr, file);
        return this.each(this.expr(expr.target, scope), (target) => this.member(expr, target));
      }

      case "Start":
        // A mistake in a task shows only when its result is read.
        return [
          holding(
            "task",
            this.maybe(() => this.call(expr.call, scope)),
          ),
        ];

      case "Together":
        return [
          holding(
            "list",
            this.maybe(() => this.loop(expr.loop, scope)),
          ),
        ];

      case "Call":
        return this.call(expr, scope);

      case "Pipe":
        return this.pipe(expr, scope);

      case "Match": {
        const value = this.expr(expr.value, scope);
        const asked = expr.cases.some(({ patterns }) => patterns.some(asksForNone));
        const given = this.maybe(() => {
          let could: Possible = [];
          for (const { patterns, names, body } of expr.cases) {
            const named = new Map<string, Possible>(names.map((name) => [name, []]));
            for (const pattern of patterns) {
              this.pattern(pattern, value, scope, named);
              if (pattern.kind === "None") this.trust(expr.value, scope);
            }
            const inside = new Scope(scope);
            for (const [name, could] of named) {
              // With `Order(none) => …` among the cases, a name for that field is for the rest.
              const known = asked ? could.map((v) => (v === NONE ? UNLIKELY_NONE : v)) : could;
              this.set(inside, name, { kind: "case name", could: () => known });
            }
            could = merge(could, this.statements(body.statements, inside));
          }
          return could;
        });
        this.missingCases(expr, value);
        return given;
      }

      case "Else": {
        // Even the value may not be worked out to the end: `f(fail("x"), 1 / 0) else { 0 }`.
        const value = this.maybe(() => this.expr(expr.value, scope));
        const inside = new Scope(scope);
        if (expr.name !== null) this.set(inside, expr.name, { kind: "let", could: () => [SOME.error] });
        return merge(
          value,
          this.maybe(() => this.statements(expr.body.statements, inside)),
        );
      }

      case "With": {
        const target = this.expr(expr.target, scope);
        const changes = expr.changes.map((change) => ({ change, value: this.expr(change.value, scope) }));
        return this.each(target, (record) => {
          const { type } = requireRecordToCopy(record, expr.target);
          for (const { change, value } of record === SOME.record ? [] : changes) {
            const field = fieldOf(type, change.name, change.span);
            if (field.type) this.fit(value, field.type, named(change.name, change.value.span), this.homeOf(type));
          }
          return [record];
        });
      }

      case "If": {
        this.condition(expr.condition, scope, "An if condition");
        return this.maybe(() => {
          const then = this.block(expr.then, scope);
          return merge(then, expr.otherwise ? this.block(expr.otherwise, scope) : [NONE]);
        });
      }

      case "Arrow": {
        const fn = this.functionValue(expr, null);
        this.functionBody(fn, scope);
        return [fn];
      }
    }
  }

  /** Checks one pattern of a match case, and adds what its new names could be to `named`. */
  private pattern(pattern: ast.Pattern, value: Possible, scope: Scope, named: Map<string, Possible>): void {
    if (pattern.kind === "Wildcard") return;
    if (pattern.kind === "NewName") {
      named.set(pattern.name, merge(named.get(pattern.name)!, value));
      return;
    }
    if (pattern.kind !== "TakeApart") {
      const against = this.expr(pattern, scope);
      if (pattern.kind === "Range") return;
      this.each(against, (one) => this.tryEach(value, (v) => void equalsCase(v, one, pattern.span)));
      return;
    }
    const taken = this.takenApart(pattern, scope);
    for (const [i, inside] of partsOf(pattern).entries()) {
      const field = taken?.fields[i].field;
      this.pattern(inside, field ? this.annotated(field.type, this.homeOf(taken.type)) : ANYTHING, scope, named);
    }
  }

  /** What a pattern like `Circle(r)` takes apart, or null when it can't work or there's no telling. */
  private takenApart(pattern: ast.TakeApartPattern, scope: Scope): ReturnType<typeof takeApart> | null {
    if (this.isUnclear(pattern.type.name, scope)) return null;
    try {
      const taken = takeApart(pattern, this.madeTypes(scope));
      this.taken.set(pattern, taken.type);
      return taken;
    } catch (error) {
      this.report(error);
      return null;
    }
  }

  /**
   * Whether a pattern could fit every record of its type, or could together
   * with other cases: `Door(true)` and `Door(false)` do. A number or some
   * text never does, however many cases there are.
   */
  private mayFitAll(pattern: ast.Pattern): boolean {
    if (pattern.kind === "Wildcard" || pattern.kind === "NewName") return true;
    if (pattern.kind === "TakeApart") return partsOf(pattern).every((part) => this.mayFitAll(part));
    if (pattern.kind === "Range") return false;
    return this.seen.get(pattern)!.some(({ kind }) => kind === "bool" || kind === "none");
  }

  /** What the items of a range could be. A short one, like 1 to 6, has only a few. */
  private rangeItem(range: ast.RangeExpr): Value {
    const from = this.exactInt(range.start);
    const to = this.exactInt(range.end);
    if (from === null || to === null) return SOME.int;
    const count = to - from + (range.inclusive ? 1n : 0n);
    if (count < 1n || count > MOST_WRITTEN) return SOME.int;
    return Array.from({ length: Number(count) }, (_, i) => int(from + BigInt(i))).reduce<Value>(either, int(from));
  }

  /** Something that must be true or false. */
  private condition(node: ast.Expr, scope: Scope, what: string): Possible {
    this.each(this.expr(node, scope), (value) => void requireBool(value, node, what));
    return SOME_BOOL;
  }

  private binary(expr: ast.BinaryExpr, scope: Scope): Possible {
    const { op, left, right } = expr;
    if (op === "and" || op === "or") {
      this.condition(left, scope, `The left side of '${op}'`);
      return this.maybe(() => this.condition(right, scope, `The right side of '${op}'`));
    }
    const a = this.expr(left, scope);
    const b = this.body(op !== "??", () => this.expr(right, scope));
    if (op === "??") {
      const known = a.filter((value) => value.kind !== "none");
      return known.length === a.length ? a : merge(known, b);
    }
    // == and != work on any two values, so there's nothing to try.
    if (op === "==" || op === "!=") {
      if (right.kind === "None") this.trust(left, scope);
      if (left.kind === "None") this.trust(right, scope);
      return SOME_BOOL;
    }
    const pairs = a.flatMap((x) => b.map((y): [Value, Value] => [x, y]));
    // Two unknowns make over a hundred pairs, and most can't work. Making an
    // error for each is slow, so pairs of stand-ins known to fail are
    // skipped, unless they're all there is.
    const hopeful = pairs.filter(([x, y]) => !NEVER_WORKS.has(pairId(op, x, y)));
    const worked: [Value, Value][] = [];
    const could = this.each(hopeful.length > 0 ? hopeful : pairs, ([x, y]) => {
      try {
        const result = applyBinary(op, x, y, expr.opSpan);
        worked.push([x, y]);
        if (x.kind === "list" && y.kind === "list") {
          return [holding("list", merge(insideOf(x).items, insideOf(y).items))];
        }
        return [anyOf(result)];
      } catch (error) {
        const id = pairId(op, x, y);
        if (id) NEVER_WORKS.add(id);
        throw error;
      }
    });
    if (worked.length > 0) {
      const [x, y] = worked[0];
      if (a.includes(NONE)) this.ifNone(() => applyBinary(op, NONE, y, expr.opSpan));
      if (b.includes(NONE)) this.ifNone(() => applyBinary(op, x, NONE, expr.opSpan));
    }
    return could;
  }

  /** Warns if something that works with another value wouldn't with none. */
  private ifNone(work: () => void): void {
    try {
      work();
    } catch (error) {
      this.warn(error);
    }
  }

  private member(expr: ast.MemberExpr, target: Value): Possible {
    if (target.kind === "record") {
      if (target === SOME.record) return ANYTHING;
      return this.annotated(requireField(target.type, expr).type, this.homeOf(target.type));
    }
    if (target.kind === "task" && expr.name === "result") return insideOf(target).items;
    const value = readProperty(expr, target);
    if (target.kind === "list" && isFirstOrLast(expr)) {
      // Written out in the code, so it's known. Otherwise any item, or none
      // for an empty list: too rarely forgotten by accident to warn about.
      return target.items.length > 0 ? [value] : merge(insideOf(target).items, [UNLIKELY_NONE]);
    }
    if (target.kind === "map" && value.kind === "list") {
      const { keys, items } = insideOf(target);
      return [holding("list", expr.name === "keys" ? keys : items)];
    }
    return [anyOf(value)];
  }

  // -------------------------------------------------------------------------
  // Calls
  // -------------------------------------------------------------------------

  private pipe(expr: ast.PipeExpr, scope: Scope): Possible {
    const piped = { value: this.expr(expr.value, scope), span: expr.value.span };
    const { step } = expr;
    if (step.kind === "Call") return this.call(step, scope, piped);
    return this.each(this.expr(step, scope), (value) => {
      const fn = requireStep(value, step);
      return this.callValue(
        fn,
        { values: [piped.value], named: [] },
        { span: step.span, argSpans: [piped.span], who: calledAs(fn, step) },
      );
    });
  }

  private call(call: ast.CallExpr, scope: Scope, piped?: { value: Possible; span: Span }): Possible {
    const { callee } = call;
    const given: Given<Possible> = {
      values: [...(piped ? [piped.value] : []), ...call.args.map((arg) => this.expr(arg, scope))],
      named: call.named.map((arg) => ({ arg, value: this.expr(arg.value, scope) })),
    };
    const argSpans = [...(piped ? [piped.span] : []), ...call.args.map((arg) => arg.span)];
    const site = { span: call.span, argSpans, piped: piped !== undefined };

    if (callee.kind === "Member" && !this.fileNamed(callee.target, scope)) {
      const target = this.expr(callee.target, scope);
      return this.each(target, (value) =>
        this.method(call, callee, value, given, scope, { ...site, who: `'${callee.name}'` }, target.length === 1),
      );
    }
    const fns = callee.kind === "Name" ? this.name(callee, scope, unknownFunction) : this.expr(callee, scope);
    const [only, ...others] = fns;
    if (
      others.length === 0 &&
      only?.kind === "builtin" &&
      ["map", "filter", "find", "sort", "any", "all", "group_by"].includes(only.name)
    ) {
      for (const value of [...given.values, ...given.named.map((arg) => arg.value)].flat()) {
        if (isCallable(value) && isOwnArrow(call, value)) this.learned.forItems.add(value);
      }
    }
    return this.each(fns, (value) => {
      const fn = requireCallable(value, callee);
      return this.callValue(fn, given, { ...site, who: calledAs(fn, callee) });
    });
  }

  private method(
    call: ast.CallExpr,
    callee: ast.MemberExpr,
    target: Value,
    given: Given<Possible>,
    scope: Scope,
    site: CallSite,
    sure: boolean,
  ): Possible {
    requireNotProperty(target, callee);
    if (target.kind === "record") {
      if (target === SOME.record) return ANYTHING;
      const method = target.type.methods.get(callee.name);
      if (method) return this.callValue(method, given, site);
      // A field can hold a function, and then it's called like a method.
      const field = target.type.fields.find((f) => f.name === callee.name);
      if (field && this.annotated(field.type, this.homeOf(target.type)).some(isCallable)) return ANYTHING;
      throw notAMethod(target.type, callee);
    }
    const { values, spans } = methodArgs(target, callee, given, site);
    const [arg] = values;
    const [argSpan] = spans;
    if (target.kind === "map") this.tryEach(arg, (key) => void mapKey(key, argSpan));
    if (callee.name === "has") {
      // After asking for a key, reading it is fine: ages.has("Kim") and ages["Kim"].
      const keys = [...call.args, ...call.named.map(({ value }) => value)];
      for (const index of keys) this.trust({ kind: "Index", target: callee.target, index, span: call.span }, scope);
      return SOME_BOOL;
    }
    if (sure) this.mutableRoot(callee.target, scope);
    if (callee.name.endsWith("_at")) this.tryEach(arg, (at) => void requirePosition(at, { span: argSpan }));
    if (callee.name === "add" || callee.name === "insert_at") {
      const holds = this.holds(callee.target, scope);
      if (holds?.type.name === "List") this.fitsIn(holds, values.at(-1)!, "item", spans.at(-1)!);
      this.changeInside(callee.target, values.at(-1)!, [], scope);
    }
    return [NONE];
  }

  /** Calls a function with possible values, or throws if that can't work. */
  private callValue(fn: Callable, given: Given<Possible>, site: CallSite): Possible {
    if (fn === SOME.function) return ANYTHING;
    if (fn.kind === "builtin") return this.callBuiltin(fn, given, site);

    const params = fn.kind === "type" ? fn.fields : fn.params;
    const hint = needs(fn.name, params);
    const { values, spans } = matchArgs(params, given, site, hint);
    for (const [i, param] of params.entries()) {
      const value = values[i];
      if (value && param.type) this.fit(value, param.type, named(param.name, spans[i], hint), this.homeOf(fn));
    }
    if (fn.kind === "type") return [someRecord(fn)];
    return fn.returns ? this.annotated(fn.returns, this.homeOf(fn)) : this.learned.about(fn);
  }

  /** Built-ins check their own values, so it's enough to find one combination of values they accept. */
  private callBuiltin(fn: Builtin, given: Given<Possible>, site: CallSite): Possible {
    const values = byPosition(fn.params, given, fn.name);
    const context = { span: site.span, argSpans: builtinSpans(fn.params, given, site), piped: site.piped === true };
    // Whether it accepts a value never depends on the others, so this stops
    // at the first combination it accepts.
    let accepted: (Value | undefined)[] | null = null;
    this.tryEach(
      untilFound(combinations(values), () => accepted !== null),
      (combination) => {
        fn.check(combination, context);
        accepted = combination;
      },
    );
    if (!accepted) return []; // a value it needs never arrives, like in upper(fail("…"))
    for (const [i, value] of values.entries()) {
      if (!value?.includes(NONE)) continue;
      const withNone = [...(accepted as (Value | undefined)[])];
      withNone[i] = NONE;
      this.ifNone(() => {
        try {
          fn.check(withNone, context);
        } catch (error) {
          // None can still be fine next to another of the possible values:
          // contains(x, none) works if x is a List, but not if it's a String.
          const others = combinations(values.map((all, place) => (place === i ? [NONE] : all)));
          if (![...others].some((combination) => accepts(fn, combination, context))) throw error;
        }
      });
    }
    return this.builtinGives(fn, values, context);
  }

  /** What a built-in gives. For the ones that work on lists, that depends on what the list holds. */
  private builtinGives(fn: Builtin, values: (Possible | undefined)[], context: BuiltinSite): Possible {
    // Most built-ins need their first value, but list_folder() and arguments() can go without.
    const lists = (values[0] ?? []).filter((value) => value.kind === "list");
    const items = lists.map((value) => insideOf(value).items).reduce(merge, []);
    switch (fn.name) {
      case "pick":
        return items;
      case "random":
        return items.filter(isNumber);
      case "split":
      case "list_folder":
      case "arguments":
        return [holding("list", [SOME.string])];
      case "sort":
        if (values[1]) this.eachItem(fn, lists, items, values[1], context);
        return [holding("list", items)];
      case "reverse":
      case "unique":
      case "shuffle":
        return [holding("list", items)];
      case "find":
        this.eachItem(fn, lists, items, values[1]!, context);
        return merge(items, [NONE]);
      case "slice":
        return [
          ...(lists.length > 0 ? [holding("list", items)] : []),
          ...(values[0]!.some(({ kind }) => kind === "string") ? [SOME.string] : []),
        ];
      case "any":
      case "all":
        this.eachItem(fn, lists, items, values[1]!, context);
        break; // a Bool, as its `gives` says
      case "group_by":
        return [holding("map", [holding("list", items)], this.eachItem(fn, lists, items, values[1]!, context))];
      case "csv":
        return [holding("list", [holding("map", [SOME.string], [SOME.string])])];
      case "average":
        return lists.every((value) => value.items.length > 0) ? [SOME.decimal] : [SOME.decimal, UNLIKELY_NONE];
      case "min":
      case "max":
        // As with .first: none for an empty list, but too rarely to warn about.
        return lists.every((value) => value.items.length > 0) ? items : merge(items, [UNLIKELY_NONE]);
      case "round":
        return [values[1] ? SOME.decimal : SOME.int];
      case "map":
        return [holding("list", this.eachItem(fn, lists, items, values[1]!, context))];
      case "filter":
        this.eachItem(fn, lists, items, values[1]!, context);
        return [holding("list", items)];
    }
    if (fn.gives === "any") return ANYTHING;
    return fn.gives.map((kind) => (kind === "record" ? someRecord(RESPONSE) : SOME[kind]));
  }

  /** What the function given to map, filter or sort gives for the items of a list. */
  private eachItem(
    builtin: Builtin,
    lists: ListValue[],
    items: Possible,
    fns: Possible,
    context: BuiltinSite,
  ): Possible {
    const work = () =>
      this.tryEach(fns.filter(isCallable), (fn) => {
        if (this.learned.forItems.has(fn) && fn.kind === "function" && fn.params[0]) {
          this.learned.add(fn.params[0], items);
        }
        const who = eachWho(builtin.name, fn);
        const site = { span: context.span, argSpans: [context.argSpans[0]], who };
        const could = this.callValue(fn, { values: [items], named: [] }, site);
        if (["filter", "find", "any", "all"].includes(builtin.name)) {
          this.tryEach(could, (answer) => void requireAnswer(builtin.name, answer, context));
        }
        if (builtin.name === "sort") this.tryEach(could, (key) => requireSortKey(key, context));
        if (builtin.name === "group_by") this.tryEach(could, (key) => void requireGroupKey(key, context));
        return could;
      });
    if (lists.every((value) => value.items.length > 0)) return work();
    // With no items, the function never runs, so nothing about it is a mistake.
    try {
      return work();
    } catch {
      return ANYTHING;
    }
  }
}

/** Pairs of stand-ins an operator has already turned down, like "string + int". */
const NEVER_WORKS = new Set<string>();

function pairId(op: ast.BinaryOp, x: Value, y: Value): string {
  // Real values (5, not "some Int") get their own answer: 1 / 0 fails where 1 / 1 works.
  const anyOfItsKind = (value: Value) => isStandIn(value) || value.kind === "list" || value.kind === "map";
  return anyOfItsKind(x) && anyOfItsKind(y) ? `${x.kind} ${op} ${y.kind}` : "";
}

/** Whether a built-in's check lets these values through. */
function accepts(fn: Builtin, values: (Value | undefined)[], context: BuiltinSite): boolean {
  try {
    fn.check(values, context);
    return true;
  } catch {
    return false; // the caller already has the error to show
  }
}

/** Every way to choose one possible value for each place; a place with no value stays undefined. */
function* combinations(values: (Possible | undefined)[]): Generator<(Value | undefined)[]> {
  if (values.length === 0) {
    yield [];
    return;
  }
  const last = values.at(-1);
  for (const before of combinations(values.slice(0, -1))) {
    for (const value of last ?? [undefined]) yield [...before, value];
  }
}

function* untilFound<T>(options: Iterable<T>, found: () => boolean): Generator<T> {
  for (const option of options) {
    yield option;
    if (found()) return;
  }
}

// ---------------------------------------------------------------------------
// Possible values
// ---------------------------------------------------------------------------

/** The most values written in the code to keep track of for one place; with more, it's just "some Int". */
const MOST_WRITTEN = 20;

/** The most missing cases to name in a warning. */
const MOST_SHOWN = 3;

/**
 * For a stand-in that can only be a few values, all written in the code:
 * a var that's "menu", then "play", is never any other String. They're
 * kept by how they're written.
 */
const WRITTEN = new WeakMap<Value, ReadonlyMap<string, Value>>();

/** The only values this could be, or null if there's no telling. */
function writtenIn(value: Value): ReadonlyMap<string, Value> | null {
  if (value === SOME.bool) return EVERY_BOOL;
  if (isStandIn(value)) return WRITTEN.get(value) ?? null;
  return isPlain(value) ? new Map([[repr(value), value]]) : null;
}

const EVERY_BOOL = new Map([true, false].map((value) => [String(value), bool(value)]));

type Plain = Extract<Value, { kind: "int" | "decimal" | "string" | "bool" }>;

function isPlain(value: Value): value is Plain {
  return isNumber(value) || value.kind === "string" || value.kind === "bool";
}

/** A stand-in for one of these values. */
function oneOf(kind: Plain["kind"], written: ReadonlyMap<string, Value>): Value {
  if (written.size > MOST_WRITTEN) return SOME[kind];
  const value = anotherStandIn(kind);
  WRITTEN.set(value, written);
  return value;
}

/** Only the kind of what an operator or a property gave: 5 becomes "some Int". */
function anyOf(value: Value): Value {
  return SOME[(value as Plain | DateValue).kind];
}

/** What a var that was given this value holds: "some Int", noting that 5 is one it could be. */
function some(value: Value): Value {
  const inside = INSIDE.get(value);
  if (inside) {
    return holding(value.kind as "list" | "map" | "task", inside.items.map(some), inside.keys.map(some), inside.put);
  }
  // Functions, types and records stay as they are, and so do stand-ins.
  return isPlain(value) && !isStandIn(value) ? oneOf(value.kind, new Map([[repr(value), value]])) : value;
}

/** A record of this type, whose fields' values aren't known. */
function someRecord(type: TypeValue): Value {
  return { kind: "record", type, fields: new Map() };
}

/** A list, map or task holding these. Give its kind, or a list or map whose items are known. */
function holding(
  container: "list" | "map" | "task" | ListValue | MapValue,
  items: Possible,
  keys: Possible = [],
  put: Inside["put"] = null,
): Value {
  const kind = typeof container === "string" ? container : container.kind;
  if (depth(items) >= DEEPEST) return SOME[kind];
  const value = typeof container === "string" ? { ...SOME[container] } : container;
  INSIDE.set(value, { items, keys, put });
  return value;
}

function insideOf(value: Value): Inside {
  return INSIDE.get(value) ?? UNKNOWN_INSIDE;
}

/** How many lists, maps and tasks deep these go. */
function depth(could: Possible): number {
  return Math.max(
    0,
    ...could.map((value) => {
      const inside = INSIDE.get(value);
      return inside ? 1 + depth(inside.items) : 0;
    }),
  );
}

/** How a map stores a key that's written in the code, or null if only running tells which key it is. */
function writtenKey(could: Possible): string | null {
  const [key, ...others] = could;
  return key && others.length === 0 && !isStandIn(key) ? mapKeyId(key) : null;
}

/** Whether a function is written as one of a call's own values, so nothing else can call it. */
function isOwnArrow(call: ast.CallExpr, fn: Callable): boolean {
  const written = [...call.args, ...call.named.map((arg) => arg.value)];
  return fn.kind === "function" && written.some((arg) => arg.kind === "Arrow" && arg.body === fn.body);
}

/** Whether an expression reads one item of a list or map: `grid[1]`, `ages["Sam"]` or `grid.first`. */
function isItem(expr: ast.Expr): expr is ast.IndexExpr | ast.MemberExpr {
  return expr.kind === "Index" || (expr.kind === "Member" && isFirstOrLast(expr));
}

/** Every type named in an annotation: List and Item in `List[Item]`. */
function namesIn(type: ast.TypeAnnotation): string[] {
  return [type.name, ...type.of.flatMap(namesIn)];
}

/** Whether two values count as the same possibility: the same kind, and for records the same type. */
function sameKind(a: Value, b: Value): boolean {
  if (a.kind === "record" && b.kind === "record") return a.type === b.type;
  if (isCallable(a) || isCallable(b)) return a === b;
  return a.kind === b.kind;
}

/** What something could be when it could be either of two things. */
function merge(a: Possible, b: Possible): Possible {
  if (a === b) return a;
  const both = [...a];
  for (const value of b) {
    const i = both.findIndex((other) => sameKind(other, value));
    if (i === -1) both.push(value);
    else if (both[i] !== value) both[i] = either(both[i], value);
  }
  return both;
}

/** One value for two of the same kind. 1 or 2: some Int that's one of those. [1] or ["a"]: a list of Ints and Strings. */
function either(a: Value, b: Value): Value {
  if (a.kind === "none") return NONE; // one of them is more than unlikely
  const x = INSIDE.get(a);
  const y = INSIDE.get(b);
  if (isPlain(a)) {
    const all = writtenIn(a);
    const more = writtenIn(b);
    return all && more ? oneOf(a.kind, new Map([...all, ...more])) : SOME[a.kind];
  }
  // A list nothing is known about, or not a list at all.
  if (!x || !y) return some(x ? b : a);
  const put = x.put && y.put && new Set([...x.put, ...y.put]);
  return holding(a.kind as "list" | "map" | "task", merge(x.items, y.items), merge(x.keys, y.keys), put);
}

/** Whether a case that takes a record apart asks if a field is none. */
function asksForNone(pattern: ast.Pattern): boolean {
  if (pattern.kind !== "TakeApart") return false;
  return partsOf(pattern).some((part) => part.kind === "None" || asksForNone(part));
}

/** The blocks an expression gets its value from: those of an if or a match. */
function branches(expr: ast.Expr): ast.Block[] {
  if (expr.kind === "If") return expr.otherwise ? [expr.then, expr.otherwise] : [expr.then];
  return expr.kind === "Match" ? expr.cases.map(({ body }) => body) : [];
}

/** Whether it's sure to be the record a method was called on: `self`, or an if or match that always ends with it. */
function isSelf(expr: ast.Expr): boolean {
  if (expr.kind === "Name") return expr.name === "self";
  const blocks = branches(expr);
  return blocks.length > 0 && blocks.every(endsWithSelf);
}

function endsWithSelf(block: ast.Block): boolean {
  const last = block.statements.at(-1);
  // What a return gives back is looked at where it's written.
  return last?.kind === "Return" || (last?.kind === "ExprStmt" && isSelf(last.expr));
}

/** Whether `after`, which has everything in `before`, has nothing more. */
function same(before: Possible, after: Possible): boolean {
  if (before.length !== after.length) return false;
  return before.every((a, i) => {
    const b = after[i];
    if (a === b) return true;
    const x = INSIDE.get(a);
    const y = INSIDE.get(b);
    if (!x || !y) return !x && !y && a.kind !== "none" && writtenIn(a)?.size === writtenIn(b)?.size;
    return same(x.items, y.items) && same(x.keys, y.keys) && x.put?.size === y.put?.size;
  });
}
