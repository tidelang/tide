// The syntax tree (AST: abstract syntax tree).
//
// The parser turns tokens into these plain objects, and the interpreter walks
// them. `1 + 2 * 3` becomes:
//
//   Binary(+)
//   ├── Int 1
//   └── Binary(*)
//       ├── Int 2
//       └── Int 3
//
// The tree already encodes precedence (the * is deeper, so it runs first), so
// the interpreter never has to think about it.
//
// Every node has a `kind` string so TypeScript can narrow the union in a
// `switch`, and a `span` so errors can point at the right place.

import type { SourceFile, Span } from "./errors.js";

// ---------------------------------------------------------------------------
// Expressions: things that produce a value
// ---------------------------------------------------------------------------

export type Expr =
  | IntLiteral
  | DecimalLiteral
  | StringLiteral
  | BoolLiteral
  | NoneLiteral
  | ListLiteral
  | MapLiteral
  | NameExpr
  | UnaryExpr
  | BinaryExpr
  | RangeExpr
  | IndexExpr
  | MemberExpr
  | CallExpr
  | IfExpr
  | ArrowExpr
  | PipeExpr
  | MatchExpr
  | WithExpr
  | ElseExpr
  | StartExpr
  | TogetherExpr;

/**
 * `start fetch(url)`: begins the call in the background and gives a Task
 * right away; `task.result` gives the call's value, waiting if needed.
 */
export interface StartExpr {
  kind: "Start";
  call: CallExpr;
  span: Span;
}

/**
 * `together for url in urls { fetch(url) }`: runs every iteration at the
 * same time and gives a List of each one's last line, in the loop's order.
 */
export interface TogetherExpr {
  kind: "Together";
  loop: ForStmt;
  span: Span;
}

export interface IntLiteral {
  kind: "Int";
  value: bigint;
  span: Span;
}

export interface DecimalLiteral {
  kind: "Decimal";
  /** Kept as text so no precision is lost before Decimal.fromText (src/decimal) reads it. */
  text: string;
  span: Span;
}

/** `"Hi, {name}!"` is parts ["Hi, ", Name(name), "!"]. */
export interface StringLiteral {
  kind: "String";
  parts: (string | Expr)[];
  span: Span;
}

export interface BoolLiteral {
  kind: "Bool";
  value: boolean;
  span: Span;
}

export interface NoneLiteral {
  kind: "None";
  span: Span;
}

export interface ListLiteral {
  kind: "List";
  items: Expr[];
  span: Span;
}

/** `["Sam": 30, "Ana": 28]`, or `[:]` for an empty map. */
export interface MapLiteral {
  kind: "Map";
  entries: { key: Expr; value: Expr }[];
  span: Span;
}

export interface NameExpr {
  kind: "Name";
  name: string;
  span: Span;
}

export interface UnaryExpr {
  kind: "Unary";
  op: "-" | "not";
  operand: Expr;
  span: Span;
}

export type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "//"
  | "%"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or"
  // `count ?? 0`: the left side, or the right side if the left is none.
  | "??";

export interface BinaryExpr {
  kind: "Binary";
  op: BinaryOp;
  left: Expr;
  right: Expr;
  /** The whole expression. */
  span: Span;
  /** Just the operator: errors like "Can't add a String and an Int" point here. */
  opSpan: Span;
}

/** `1 to 10` (inclusive) or `1 until 10` (stops before 10). */
export interface RangeExpr {
  kind: "Range";
  start: Expr;
  end: Expr;
  inclusive: boolean;
  span: Span;
}

/** `items[1]` */
export interface IndexExpr {
  kind: "Index";
  target: Expr;
  index: Expr;
  span: Span;
}

/** `items.length`: reading a fact about a value. */
export interface MemberExpr {
  kind: "Member";
  target: Expr;
  name: string;
  /** The whole `items.length`. */
  span: Span;
  /** Just `length`: "Unknown property" errors point here. */
  nameSpan: Span;
}

/**
 * `print(x)` or a method call like `items.add(4)` (callee is a MemberExpr).
 * Values given in order are `args`; values given by name, like the
 * `width: 800` in `resize(img, width: 800)`, are `named`.
 */
export interface CallExpr {
  kind: "Call";
  callee: Expr;
  args: Expr[];
  named: NamedArg[];
  span: Span;
}

/** `width: 800` in a call. */
export interface NamedArg {
  name: string;
  value: Expr;
  /** The whole `width: 800`. */
  span: Span;
}

/**
 * A type written after a name: the `Int` in `let count: Int = 0`. The
 * checker reads it before the program runs, and the interpreter while it runs.
 */
export interface TypeAnnotation {
  /** A built-in type (a TypeName) or one made with `type`, like "Item", or "shapes.Circle" for one from another file. */
  name: string;
  /** What it holds: the `Int` in `List[Int]`, or the key and value in `Map[String, Int]`. Empty when it isn't said. */
  of: TypeAnnotation[];
  /** `Int?`: the value may also be none. */
  optional: boolean;
  span: Span;
}

/** The built-in types a program can name. */
export type TypeName =
  "Int" | "Decimal" | "String" | "Bool" | "List" | "Map" | "Function" | "Date" | "DateTime" | "Error" | "Task";

/**
 * One parameter of a function or arrow: `width`, `width: Int`,
 * `width = 800` or `width: Int = 800`. A default is worked out again on
 * every call that leaves the parameter out.
 */
export interface Param {
  name: string;
  type: TypeAnnotation | null;
  default: Expr | null;
  span: Span;
}

/** `if` is an expression: `let label = if score > 90 { "A" } else { "B" }`. */
export interface IfExpr {
  kind: "If";
  condition: Expr;
  then: Block;
  /** The else block. `else if` is stored as a block holding one IfExpr. */
  otherwise: Block | null;
  span: Span;
}

/**
 * A quick function with no name: `x => x * 2`, `(a, b) => a + b`,
 * `() => { … }`. A body written as a single expression is stored as a block
 * holding that one expression, so every function body is a Block.
 */
export interface ArrowExpr {
  kind: "Arrow";
  params: Param[];
  body: Block;
  span: Span;
}

/**
 * `text then trim`: a pipeline step. The value on the left goes into the
 * step as its first value, so `text then split(",")` means
 * `split(text, ",")`. A chain `a then f then g` is stored as
 * Pipe(Pipe(a, f), g), so it runs left to right.
 */
export interface PipeExpr {
  kind: "Pipe";
  value: Expr;
  /** A call (`split(",")`) or anything that gives a function (`trim`, `x => x * 2`). */
  step: Expr;
  span: Span;
}

/**
 * `int(text) else err { 0 }`: if working out `value` fails in an expected
 * way (see TideFailure), the block runs instead, with the error as `err`,
 * and its last line is the value. The name is optional: `… else { 0 }`.
 */
export interface ElseExpr {
  kind: "Else";
  value: Expr;
  name: string | null;
  body: Block;
  span: Span;
}

/**
 * `point with { x: 5 }`: a copy of a record with some fields changed. The
 * original is left as it was.
 */
export interface WithExpr {
  kind: "With";
  target: Expr;
  changes: NamedArg[];
  span: Span;
}

/**
 * `match score { 90 to 100 => "A" … _ => "Keep going!" }`. The cases are
 * tried in order and the first one that fits gives the value.
 */
export interface MatchExpr {
  kind: "Match";
  value: Expr;
  cases: MatchCase[];
  span: Span;
}

/** One case of a match: `"Sat", "Sun" => "weekend"`. Like any body, `=> expr` is stored as a one-line block. */
export interface MatchCase {
  patterns: Pattern[];
  /** The new names its patterns make, like the `r` of `Circle(r)`. Each pattern makes them all. */
  names: string[];
  body: Block;
  span: Span;
}

/**
 * What a case checks for. `_` fits anything; a range (`90 to 100`) fits
 * numbers inside it; `Circle(r)` fits a Circle, and names its field; anything
 * else is a value compared with `==`.
 */
export type Pattern = { kind: "Wildcard"; span: Span } | TakeApartPattern | NewNamePattern | Expr;

/**
 * `Circle(r)` or `Item(name: n, qty: 1)` in a case: fits a record of that
 * type whose fields fit the patterns inside. It's written like the call that
 * makes the record, values in order first and then by name.
 */
export interface TakeApartPattern {
  kind: "TakeApart";
  /** Looked up like the type in an annotation. */
  type: TypeAnnotation;
  inOrder: Pattern[];
  named: { name: string; pattern: Pattern; span: Span }[];
  span: Span;
}

/** The `r` in `Circle(r)`: fits anything, and gives it a name. Only found inside a TakeApartPattern. */
export interface NewNamePattern {
  kind: "NewName";
  name: string;
  span: Span;
}

// ---------------------------------------------------------------------------
// Statements: things that do something
// ---------------------------------------------------------------------------

export type Stmt =
  | LetStmt
  | AssignStmt
  | ExprStmt
  | WhileStmt
  | RepeatStmt
  | ForStmt
  | FunctionStmt
  | ReturnStmt
  | BreakStmt
  | ContinueStmt
  | TypeStmt
  | TestStmt
  | AssertStmt
  | UseStmt;

/**
 * `use "./shapes.tide"`: runs the code in another file, and makes what it
 * has available as `shapes.area(…)`. Only at the top level of a file.
 */
export interface UseStmt {
  kind: "Use";
  path: string;
  /** The file's name without `.tide`: what goes before the dot. */
  name: string;
  /** Null until readProgram (src/files.ts) has found it. */
  file: UsedFile | null;
  span: Span;
  pathSpan: Span;
}

/** Another file of the program. */
export interface UsedFile extends SourceFile {
  program: Program;
}

/**
 * `test "adds numbers" { assert add(2, 3) == 5 }`: code that checks the
 * code around it. `tide run` skips tests; `tide test` runs the program,
 * then each test. Tests only go at the top level of a file.
 */
export interface TestStmt {
  kind: "Test";
  name: string;
  body: Block;
  span: Span;
}

/**
 * `assert total(cart) == 9.00`: stops with a message if the condition is
 * false. The source text is kept so the message can show what was checked:
 * "assert total(cart) == 9.00, but total(cart) gave 8.50". For a
 * comparison, `sides` holds the text of each side, so each can be shown
 * with its value.
 */
export interface AssertStmt {
  kind: "Assert";
  condition: Expr;
  text: string;
  sides: { left: string; right: string } | null;
  span: Span;
}

/**
 * `type Item { name, price, qty = 1 }`: a new kind of value with named
 * fields, and methods that can use `self`. Fields are written like
 * parameters (a type and a default are optional), since making an Item is
 * like calling a function: `Item(name: "Coffee", price: 4.50)`.
 */
export interface TypeStmt {
  kind: "Type";
  name: string;
  fields: Param[];
  methods: FunctionStmt[];
  span: Span;
}

/**
 * `add(a, b) = a + b` or `greet(name) { … }`: Tide has no function keyword.
 * Like ArrowExpr, an `= expression` body is stored as a one-line block.
 */
export interface FunctionStmt {
  kind: "Function";
  name: string;
  params: Param[];
  /** The `Int` in `add(a, b): Int = a + b`: what it has to give back. */
  returns: TypeAnnotation | null;
  body: Block;
  span: Span;
}

/** `return` or `return value`: leave the function now. Only allowed inside a function. */
export interface ReturnStmt {
  kind: "Return";
  value: Expr | null;
  span: Span;
}

/** `break`: leave the loop now. The parser only allows it, and `continue`, inside a loop. */
export interface BreakStmt {
  kind: "Break";
  span: Span;
}

/** `continue`: skip the rest of this round of the loop. */
export interface ContinueStmt {
  kind: "Continue";
  span: Span;
}

/** `let x = 1` (frozen) or `var x: Int = 1` (can change; the type is optional). */
export interface LetStmt {
  kind: "Let";
  name: string;
  mutable: boolean;
  type: TypeAnnotation | null;
  value: Expr;
  span: Span;
}

/** `x = 2`, `items[1] = 2` or `point.x = 2`. */
export interface AssignStmt {
  kind: "Assign";
  target: NameExpr | IndexExpr | MemberExpr;
  value: Expr;
  span: Span;
}

/** An expression used as a statement, like `print("hi")`. */
export interface ExprStmt {
  kind: "ExprStmt";
  expr: Expr;
  span: Span;
}

export interface WhileStmt {
  kind: "While";
  condition: Expr;
  body: Block;
  span: Span;
}

/** `repeat 3 { … }` */
export interface RepeatStmt {
  kind: "Repeat";
  count: Expr;
  body: Block;
  span: Span;
}

/** `for x in items { … }` or `for x, n in items { … }` (n counts from 1). */
export interface ForStmt {
  kind: "For";
  item: string;
  position: string | null;
  iterable: Expr;
  body: Block;
  span: Span;
}

/** `{ … }`: a list of statements with its own scope. Its value is its last line's value. */
export interface Block {
  statements: Stmt[];
  span: Span;
}

export interface Program {
  statements: Stmt[];
}
