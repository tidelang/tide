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

import type { Span } from "./errors.js";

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
  | NameExpr
  | UnaryExpr
  | BinaryExpr
  | RangeExpr
  | IndexExpr
  | MemberExpr
  | CallExpr
  | IfExpr
  | ArrowExpr;

export interface IntLiteral {
  kind: "Int";
  value: bigint;
  span: Span;
}

export interface DecimalLiteral {
  kind: "Decimal";
  /** Kept as text so no precision is lost before decimal.js reads it. */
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

export type BinaryOp = "+" | "-" | "*" | "/" | "//" | "%" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "and" | "or";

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
 * A type written after a name: the `Int` in `let count: Int = 0`. In v0.1
 * it's checked while the program runs; the v0.3 type checker will read the
 * same annotations before running anything.
 */
export interface TypeAnnotation {
  name: TypeName;
  span: Span;
}

/** The types a program can name in v0.1. */
export type TypeName = "Int" | "Decimal" | "String" | "Bool" | "List" | "Function";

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

// ---------------------------------------------------------------------------
// Statements: things that do something
// ---------------------------------------------------------------------------

export type Stmt = LetStmt | AssignStmt | ExprStmt | WhileStmt | RepeatStmt | ForStmt | FunctionStmt | ReturnStmt;

/**
 * `add(a, b) = a + b` or `greet(name) { … }`: Tide has no function keyword.
 * Like ArrowExpr, an `= expression` body is stored as a one-line block.
 */
export interface FunctionStmt {
  kind: "Function";
  name: string;
  params: Param[];
  body: Block;
  span: Span;
}

/** `return` or `return value`: leave the function now. Only allowed inside a function. */
export interface ReturnStmt {
  kind: "Return";
  value: Expr | null;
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

/** `x = 2` or `items[1] = 2`. The target is a NameExpr or an IndexExpr. */
export interface AssignStmt {
  kind: "Assign";
  target: NameExpr | IndexExpr;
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
