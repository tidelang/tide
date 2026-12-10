// Stage 2: the parser turns tokens into a syntax tree (see ast.ts).
//
// This is a *recursive descent* parser: one function per kind of grammar
// rule, each calling the next. For expressions, each function handles one
// precedence level and calls the next-tighter level for its operands, from
// loosest to tightest:
//
//   arrow (x => …) → or → and → not → comparison (== < …) → range (to, until)
//      → + - → * / // % → unary - → postfix (calls, [index], .name) → primary
//
// So in `a + b * c`, parseAdditive asks parseMultiplicative for its right
// side, which grabs all of `b * c` first. That's how precedence falls out of
// the call structure with no tables needed.

import type * as ast from "./ast.js";
import { TideError, didYouMean, type Span } from "./errors.js";
import { MAX_NESTING, tokenize, type Token } from "./lexer.js";

/** Convenience: source text → syntax tree. */
export function parseSource(source: string): ast.Program {
  return parse(tokenize(source));
}

export function parse(tokens: Token[]): ast.Program {
  return new Parser(tokens).parseProgram();
}

/** Keywords the parser recognizes but that aren't built yet. */
const NOT_YET: Record<string, string> = {
  match: "match is planned for v0.2.",
  type: "Types are planned for v0.2.",
  use: "Imports with use are planned for later.",
  test: "Built-in tests are planned for v0.2.",
  then: "then pipelines are planned for v0.3.",
};

const COMPARISONS = new Set(["==", "!=", "<", "<=", ">", ">="]);

/** The types a program can write after a `:`. */
const TYPE_NAMES: readonly ast.TypeName[] = ["Int", "Decimal", "String", "Bool", "List", "Function"];

/**
 * Type names from other languages, and what Tide calls them. A Map, so a
 * name like `constructor` isn't found among a plain object's inherited ones.
 */
const OTHER_TYPE_WORDS = new Map<string, ast.TypeName>([
  ["int", "Int"],
  ["integer", "Int"],
  ["float", "Decimal"],
  ["double", "Decimal"],
  ["number", "Decimal"],
  ["str", "String"],
  ["string", "String"],
  ["bool", "Bool"],
  ["boolean", "Bool"],
  ["list", "List"],
  ["array", "List"],
]);

class Parser {
  private readonly tokens: Token[];
  private pos = 0;
  /** How many function bodies we're inside, so `return` outside one is caught early. */
  private functionDepth = 0;

  /** `nesting` starts above 0 for the code inside a string's `{…}`, which is parsed separately. */
  constructor(
    tokens: Token[],
    private nesting = 0,
  ) {
    // Doc comments matter to future tools (generated docs, `tide explain`),
    // not to running code, so the parser simply skips them.
    this.tokens = tokens.filter((t) => t.kind !== "doc");
  }

  parseProgram(): ast.Program {
    const statements: ast.Stmt[] = [];
    this.skipNewlines();
    while (!this.check("eof")) {
      statements.push(this.parseStatement());
      this.endStatement();
      this.skipNewlines();
    }
    return { statements };
  }

  /** Used for the code inside `{…}` in a string: exactly one expression. */
  parseInterpolation(): ast.Expr {
    const expr = this.parseExpression();
    if (!this.check("eof")) {
      throw this.error(this.current(), "Expected } after the expression in this string.");
    }
    return expr;
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  private parseStatement(): ast.Stmt {
    const token = this.current();

    if (this.checkKeyword("let") || this.checkKeyword("var")) return this.parseLet();
    if (this.checkKeyword("while")) return this.parseWhile();
    if (this.checkKeyword("repeat")) return this.parseRepeat();
    if (this.checkKeyword("for")) return this.parseFor();
    if (this.checkKeyword("return")) return this.parseReturn();

    if (this.checkKeyword("else")) {
      throw this.error(token, "else has to be on the same line as the } that closes the if.", "Write: } else {");
    }
    if (token.kind === "keyword" && token.text in NOT_YET) {
      throw this.error(token, `'${token.text}' isn't supported yet.`, NOT_YET[token.text]);
    }
    // Some languages put { on its own line. In Tide a new line ends the
    // statement before it, so the { would be cut off from its function.
    if (this.checkOp("{")) {
      throw this.error(
        token,
        "A { block can't start on a line of its own.",
        "Put the { at the end of the line before it, like: greet(name) {",
      );
    }

    // A function definition starts out looking exactly like a call:
    // `add(a, b)`. Only the `=` or `{` after the `)` shows it's a definition,
    // so look ahead for it before reading anything. (The spec guarantees a
    // call never has a block after it, which keeps this safe.)
    const afterParams = this.definitionFollows();
    if (afterParams) return this.parseFunction(afterParams.text === "{");

    // Anything else starts with an expression. If an `=` follows, it was
    // the left side of an assignment.
    const expr = this.parseExpression();

    if (expr.kind === "Call" && this.checkOp("{")) {
      throw this.error(
        this.current(),
        "A call can't have a block after it.",
        "To define a function, start with its name: greet(name) { … }",
      );
    }

    if (this.checkOp("=")) {
      const equals = this.advance();
      if (expr.kind !== "Name" && expr.kind !== "Index") {
        throw this.error(equals, "Only a name or a list item can be changed with =.", "For example: count = count + 1");
      }
      const value = this.parseExpression();
      return { kind: "Assign", target: expr, value, span: join(expr.span, value.span) };
    }

    return { kind: "ExprStmt", expr, span: expr.span };
  }

  private parseLet(): ast.LetStmt {
    const keyword = this.advance();
    const name = this.expectName("a name", keyword.text === "let" ? "let max = 10" : "var count = 0");
    const type = this.checkOp(":") ? this.parseType() : null;
    if (!this.checkOp("=")) {
      throw this.error(
        this.current(),
        `Expected = after '${name.text}'.`,
        `Give it a starting value: ${keyword.text} ${name.text} = …`,
      );
    }
    this.advance();
    const value = this.parseExpression();
    return {
      kind: "Let",
      name: name.text,
      mutable: keyword.text === "var",
      type,
      value,
      span: join(spanOf(keyword), value.span),
    };
  }

  private parseWhile(): ast.WhileStmt {
    const keyword = this.advance();
    const condition = this.parseExpression();
    const body = this.parseBlock("while");
    return { kind: "While", condition, body, span: join(spanOf(keyword), body.span) };
  }

  private parseRepeat(): ast.RepeatStmt {
    const keyword = this.advance();
    const count = this.parseExpression();
    const body = this.parseBlock("repeat");
    return { kind: "Repeat", count, body, span: join(spanOf(keyword), body.span) };
  }

  private parseFor(): ast.ForStmt {
    const keyword = this.advance();
    const item = this.expectName("a name for each item", "for x in items { … }");
    let position: string | null = null;
    if (this.checkOp(",")) {
      this.advance();
      position = this.expectName("a name for the position", "for x, n in items { … }").text;
    }
    if (!this.checkKeyword("in")) {
      throw this.error(this.current(), "Expected 'in' in this for loop.", "Write: for x in items { … }");
    }
    this.advance();
    const iterable = this.parseExpression();
    const body = this.parseBlock("for");
    return { kind: "For", item: item.text, position, iterable, body, span: join(spanOf(keyword), body.span) };
  }

  /**
   * If a function definition starts here (`name(…) =` or `name(…) {`),
   * returns the `=` or `{` after its `)`, without moving.
   */
  private definitionFollows(): Token | null {
    if (!this.check("name") || !this.isOpAt(this.pos + 1, "(")) return null;
    const after = this.tokenAfterParens(this.pos + 1);
    return isOpToken(after, "=", "{") ? after : null;
  }

  /** `add(a, b) = a + b` or `greet(name) { … }`. */
  private parseFunction(usesBlock: boolean): ast.FunctionStmt {
    const name = this.advance();
    this.advance(); // the (
    const params = this.parseParams((token) => {
      // `square(5) = 25` or `print("hi") { }`: probably not meant as a definition.
      const shape = usesBlock ? `${name.text}(x) { … }` : `${name.text}(x) = …`;
      return this.error(
        token,
        "A function's parameters must be names.",
        (usesBlock ? "A call can't have a block after it." : "To compare two values, use ==.") +
          ` To define a function, list names: ${shape}`,
      );
    });
    const body = this.inFunction(() => {
      if (usesBlock) return this.parseBlock("function");
      this.advance(); // the =
      return this.expressionBody();
    });
    return { kind: "Function", name: name.text, params, body, span: join(spanOf(name), body.span) };
  }

  /**
   * The parameters of a function or arrow, after its `(` and up to and
   * including its `)`: `(a, b: Int, c = 1)`. `notAName` makes the error for
   * something that isn't a name, since the best hint depends on what's
   * being defined.
   */
  private parseParams(notAName: (token: Token) => TideError): ast.Param[] {
    const params: ast.Param[] = [];
    while (!this.checkOp(")")) {
      const token = this.current();
      this.rejectKeyword(token);
      if (token.kind !== "name") throw notAName(token);
      const name = this.advance();
      const type = this.checkOp(":") ? this.parseType() : null;
      let fallback: ast.Expr | null = null;
      if (this.checkOp("=")) {
        this.advance();
        fallback = this.parseExpression();
      } else if (params.some((p) => p.default !== null)) {
        // Values given in order fill parameters from the left, so a
        // parameter without a default after one with a default could never
        // be skipped. Python and Kotlin have the same rule.
        throw this.error(
          name,
          `'${name.text}' needs a default value, because a parameter before it has one.`,
          "Put the parameters with defaults last, like: resize(image, width = 800)",
        );
      }
      if (params.some((p) => p.name === name.text)) {
        throw this.error(
          name,
          `'${name.text}' is already a parameter of this function.`,
          "Give each parameter its own name.",
        );
      }
      const end = fallback?.span ?? type?.span ?? spanOf(name);
      params.push({ name: name.text, type, default: fallback, span: join(spanOf(name), end) });
      this.commaOr(")", "parameter");
    }
    this.advance(); // the )
    return params;
  }

  /**
   * A type after a `:`, like the `Int` in `let count: Int = 0`. Only the
   * built-in type names exist in v0.1, so anything else is caught here,
   * before the program runs.
   */
  private parseType(): ast.TypeAnnotation {
    this.advance(); // the :
    const token = this.current();
    const known = `Types you can use: ${TYPE_NAMES.join(", ")}.`;
    if (token.kind !== "name") throw this.error(token, "Expected a type after the colon.", known);
    this.advance();
    const name = TYPE_NAMES.find((t) => t === token.text);
    if (!name) {
      const other = OTHER_TYPE_WORDS.get(token.text.toLowerCase());
      throw this.error(
        token,
        `Unknown type '${token.text}'.`,
        other ? `Tide calls it ${other}.` : (didYouMean(token.text, TYPE_NAMES) ?? known),
      );
    }
    if (this.checkOp("?")) {
      throw this.error(this.current(), "Optional types like Int? are planned for v0.2.", `Write just ${name} for now.`);
    }
    if (this.checkOp("[")) {
      throw this.error(
        this.current(),
        "Types for the items in a list aren't supported yet.",
        `Write just ${name} for now.`,
      );
    }
    return { name, span: spanOf(token) };
  }

  private parseReturn(): ast.ReturnStmt {
    const keyword = this.advance();
    if (this.functionDepth === 0) {
      // SPEC-GAP: top-level-return — the spec's tour uses `return` outside a
      // function to stop the program inside `else err`; that arrives with
      // errors-as-values in v0.2. Until then it's only allowed in functions.
      throw this.error(
        keyword,
        "return only works inside a function.",
        "It leaves a function early, like: sign(n) { if n < 0 { return -1 } … }",
      );
    }
    // A bare `return` (nothing after it on the line) gives back none.
    if (this.check("newline") || this.checkOp("}") || this.check("eof")) {
      return { kind: "Return", value: null, span: spanOf(keyword) };
    }
    const value = this.parseExpression();
    return { kind: "Return", value, span: join(spanOf(keyword), value.span) };
  }

  /** `{ statements }`. `owner` names what the block belongs to, for error messages. */
  private parseBlock(owner: string): ast.Block {
    return this.nested(() => this.parseBlockInside(owner));
  }

  private parseBlockInside(owner: string): ast.Block {
    if (!this.checkOp("{")) {
      const token = this.current();
      let hint = `Write: ${owner} … { … }`;
      if (token.text === "=") hint = "To compare two values, use ==.";
      if (token.text === ":") hint = "Tide uses { } around blocks instead of a colon.";
      throw this.error(token, `Expected { to start the ${owner} block.`, hint);
    }
    const open = this.advance();
    const statements: ast.Stmt[] = [];
    this.skipNewlines();
    while (!this.checkOp("}")) {
      if (this.check("eof")) throw this.error(this.current(), "This block is never closed.", "Add a }.");
      statements.push(this.parseStatement());
      this.endStatement();
      this.skipNewlines();
    }
    const close = this.advance();
    return { statements, span: join(spanOf(open), spanOf(close)) };
  }

  /** After a statement we need a new line, a `}` or the end of the code. */
  private endStatement(): void {
    if (this.check("newline")) {
      this.advance();
    } else if (!this.checkOp("}") && !this.check("eof")) {
      const token = this.current();
      throw this.error(token, `Unexpected '${token.text}' here.`, "Put each statement on its own line.");
    }
  }

  // -------------------------------------------------------------------------
  // Expressions, loosest to tightest
  // -------------------------------------------------------------------------

  private parseExpression(): ast.Expr {
    // Arrows are the loosest of all: in `x => x + 1` the body is all of `x + 1`.
    return this.nested(() => (this.isArrowStart() ? this.parseArrow() : this.parseOr()));
  }

  /**
   * Counts one more operator in a row, like the next `+` in `1 + 2 + 3`.
   * A long chain makes a deep tree (`(1 + 2) + 3` …), and running a tree
   * thousands deep would overflow JavaScript's stack, so chains stop at
   * MAX_NESTING too.
   */
  private link(count: number): number {
    if (count >= MAX_NESTING) {
      throw this.error(
        this.current(),
        `This expression is too long (more than ${MAX_NESTING} operators in a row).`,
        "Split it into steps, giving each part a name: let part = …",
      );
    }
    return count + 1;
  }

  /** Parses one level deeper, stopping with a friendly error past MAX_NESTING. */
  private nested<T>(parse: () => T): T {
    this.nesting++;
    try {
      if (this.nesting > MAX_NESTING) {
        throw this.error(
          this.current(),
          `This code is nested too deeply (more than ${MAX_NESTING} levels of brackets, blocks, - or not).`,
          "Split it into steps, giving each part a name: let part = …",
        );
      }
      return parse();
    } finally {
      this.nesting--;
    }
  }

  /**
   * Does an arrow function start here? `x =>` is easy to spot, but
   * `(a, b) => …` starts just like a value in brackets, `(a + b)`. The only
   * difference is the `=>` after the `)`, so look ahead for it without
   * moving. (New lines inside brackets never reach the parser, so the
   * matching `)` is always followed directly by whatever comes next.)
   */
  private isArrowStart(): boolean {
    if (this.check("name")) return this.isOpAt(this.pos + 1, "=>");
    if (!this.checkOp("(")) return false;
    return isOpToken(this.tokenAfterParens(this.pos), "=>");
  }

  /**
   * The token right after the `)` that closes the `(` at `open`, or null if
   * it's never closed (then the normal "never closed" error happens later).
   */
  private tokenAfterParens(open: number): Token | null {
    let depth = 0;
    for (let i = open; i < this.tokens.length; i++) {
      const token = this.tokens[i];
      if (token.kind !== "op") continue;
      if (token.text === "(") depth++;
      // The last token is always eof, so there's always a token after a ).
      if (token.text === ")" && --depth === 0) return this.tokens[i + 1];
    }
    return null;
  }

  /** `x => x * 2`, `(a, b) => a + b` or `() => { … }`. */
  private parseArrow(): ast.ArrowExpr {
    const start = this.current();
    let params: ast.Param[];
    if (start.kind === "name") {
      this.advance();
      params = [{ name: start.text, type: null, default: null, span: spanOf(start) }];
    } else {
      this.advance(); // the (
      params = this.parseParams((token) =>
        this.error(token, "Expected a parameter name.", "For example: (a, b) => a + b"),
      );
    }
    this.advance(); // the =>
    // `x => { … }` is allowed too, for arrows that need several lines.
    const body = this.inFunction(() => (this.checkOp("{") ? this.parseBlock("function") : this.expressionBody()));
    return { kind: "Arrow", params, body, span: join(spanOf(start), body.span) };
  }

  /** The body `= a + b` or `=> a + b`: one expression, stored as a one-line block. */
  private expressionBody(): ast.Block {
    const expr = this.parseExpression();
    return { statements: [{ kind: "ExprStmt", expr, span: expr.span }], span: expr.span };
  }

  /** Parses a function body, keeping count so `return` knows it's inside one. */
  private inFunction(parseBody: () => ast.Block): ast.Block {
    this.functionDepth++;
    try {
      return parseBody();
    } finally {
      this.functionDepth--;
    }
  }

  private parseOr(): ast.Expr {
    let left = this.parseAnd();
    let links = 0;
    while (this.checkKeyword("or")) {
      links = this.link(links);
      const op = this.advance();
      const right = this.parseAnd();
      left = binary("or", left, right, op);
    }
    return left;
  }

  private parseAnd(): ast.Expr {
    let left = this.parseNot();
    let links = 0;
    while (this.checkKeyword("and")) {
      links = this.link(links);
      const op = this.advance();
      const right = this.parseNot();
      left = binary("and", left, right, op);
    }
    return left;
  }

  /** `not` sits below comparisons so `not a == b` means `not (a == b)`. */
  private parseNot(): ast.Expr {
    if (this.checkKeyword("not")) {
      const op = this.advance();
      const operand = this.nested(() => this.parseNot());
      return { kind: "Unary", op: "not", operand, span: join(spanOf(op), operand.span) };
    }
    return this.parseComparison();
  }

  private parseComparison(): ast.Expr {
    const left = this.parseRange();
    if (!this.isComparison()) return left;
    const op = this.advance();
    const right = this.parseRange();
    if (this.isComparison()) {
      // `a < b < c` means different things in different languages, so Tide
      // refuses to guess.
      throw this.error(this.current(), "Comparisons can't be chained.", "Join them with and: a < b and b < c");
    }
    return binary(op.text as ast.BinaryOp, left, right, op);
  }

  private parseRange(): ast.Expr {
    const start = this.parseAdditive();
    if (!this.checkKeyword("to") && !this.checkKeyword("until")) return start;
    const op = this.advance();
    const end = this.parseAdditive();
    return { kind: "Range", start, end, inclusive: op.text === "to", span: join(start.span, end.span) };
  }

  private parseAdditive(): ast.Expr {
    let left = this.parseMultiplicative();
    let links = 0;
    while (this.checkOp("+") || this.checkOp("-")) {
      links = this.link(links);
      const op = this.advance();
      const right = this.parseMultiplicative();
      left = binary(op.text as ast.BinaryOp, left, right, op);
    }
    return left;
  }

  private parseMultiplicative(): ast.Expr {
    let left = this.parseUnary();
    let links = 0;
    while (this.checkOp("*") || this.checkOp("/") || this.checkOp("//") || this.checkOp("%")) {
      links = this.link(links);
      const op = this.advance();
      const right = this.parseUnary();
      left = binary(op.text as ast.BinaryOp, left, right, op);
    }
    return left;
  }

  private parseUnary(): ast.Expr {
    if (this.checkOp("-")) {
      const op = this.advance();
      const operand = this.nested(() => this.parseUnary());
      return { kind: "Unary", op: "-", operand, span: join(spanOf(op), operand.span) };
    }
    return this.parsePostfix();
  }

  /** Calls `f(x)`, indexes `xs[1]` and properties `xs.length`, in any order. */
  private parsePostfix(): ast.Expr {
    let expr = this.parsePrimary();
    let links = 0;
    while (true) {
      if (this.checkOp("(") || this.checkOp("[") || this.checkOp(".")) links = this.link(links);
      if (this.checkOp("(")) {
        this.advance();
        const { args, named } = this.parseCallArgs();
        const close = this.advance();
        expr = { kind: "Call", callee: expr, args, named, span: join(expr.span, spanOf(close)) };
      } else if (this.checkOp("[")) {
        this.advance();
        const index = this.parseExpression();
        if (!this.checkOp("]")) throw this.error(this.current(), "Expected ] after the index.");
        const close = this.advance();
        expr = { kind: "Index", target: expr, index, span: join(expr.span, spanOf(close)) };
      } else if (this.checkOp(".")) {
        this.advance();
        const name = this.expectName("a property name after the dot", "items.length");
        expr = {
          kind: "Member",
          target: expr,
          name: name.text,
          span: join(expr.span, spanOf(name)),
          nameSpan: spanOf(name),
        };
      } else {
        return expr;
      }
    }
  }

  private parsePrimary(): ast.Expr {
    const token = this.current();
    const span = spanOf(token);

    switch (token.kind) {
      case "int":
        this.advance();
        return { kind: "Int", value: BigInt(token.text.replaceAll("_", "")), span };
      case "decimal":
        this.advance();
        return { kind: "Decimal", text: token.text.replaceAll("_", ""), span };
      case "string":
        this.advance();
        return { kind: "String", parts: this.parseStringParts(token), span };
      case "name":
        this.advance();
        return { kind: "Name", name: token.text, span };
      case "keyword":
        if (token.text === "true" || token.text === "false") {
          this.advance();
          return { kind: "Bool", value: token.text === "true", span };
        }
        if (token.text === "none") {
          this.advance();
          return { kind: "None", span };
        }
        if (token.text === "if") return this.parseIf();
        if (token.text in NOT_YET) {
          throw this.error(token, `'${token.text}' isn't supported yet.`, NOT_YET[token.text]);
        }
        break;
      case "op":
        if (token.text === "(") {
          this.advance();
          const inner = this.parseExpression();
          if (!this.checkOp(")")) throw this.error(this.current(), "Expected ) to close the (.");
          this.advance();
          return inner;
        }
        if (token.text === "[") return this.parseList();
        if (token.text === "//") {
          throw this.error(token, "Unexpected //.", "Comments start with # in Tide; // means whole-number division.");
        }
        break;
      case "eof":
        // A real end of input has empty text; the end of a {…} in a string is "}".
        if (token.text === "") throw this.error(token, "Expected a value, but the code ended.");
        break;
    }

    const shown = token.kind === "newline" ? "the end of the line" : `'${token.text}'`;
    throw this.error(token, `Expected a value here, but found ${shown}.`);
  }

  private parseIf(): ast.IfExpr {
    const keyword = this.advance();
    const condition = this.parseExpression();
    const then = this.parseBlock("if");
    let otherwise: ast.Block | null = null;
    if (this.checkKeyword("else")) {
      this.advance();
      if (this.checkKeyword("if")) {
        const nested = this.parseIf();
        otherwise = { statements: [{ kind: "ExprStmt", expr: nested, span: nested.span }], span: nested.span };
      } else {
        otherwise = this.parseBlock("else");
      }
    }
    const end = otherwise ? otherwise.span : then.span;
    return { kind: "If", condition, then, otherwise, span: join(spanOf(keyword), end) };
  }

  private parseList(): ast.ListLiteral {
    const open = this.advance();
    if (this.checkOp(":")) {
      throw this.error(
        this.current(),
        "Maps aren't supported yet.",
        'Maps like ["Sam": 30] are coming in a later version.',
      );
    }
    const items: ast.Expr[] = [];
    while (!this.checkOp("]")) {
      items.push(this.parseExpression());
      if (this.checkOp(":")) {
        throw this.error(
          this.current(),
          "Maps aren't supported yet.",
          'Maps like ["Sam": 30] are coming in a later version.',
        );
      }
      this.commaOr("]", "item");
    }
    const close = this.advance();
    return { kind: "List", items, span: join(spanOf(open), spanOf(close)) };
  }

  /**
   * The values in a call, up to its `)` (left for the caller): first any
   * given in order, then any given by name, `resize(img, width: 800)`.
   * Trailing commas are fine.
   */
  private parseCallArgs(): { args: ast.Expr[]; named: ast.NamedArg[] } {
    const args: ast.Expr[] = [];
    const named: ast.NamedArg[] = [];
    while (!this.checkOp(")")) {
      if (this.check("name") && this.isOpAt(this.pos + 1, ":")) {
        const name = this.advance();
        this.advance(); // the :
        const value = this.parseExpression();
        if (named.some((arg) => arg.name === name.text)) {
          throw this.error(name, `'${name.text}' is given twice.`, "Give each named value once.");
        }
        named.push({ name: name.text, value, span: join(spanOf(name), value.span) });
      } else {
        const value = this.parseExpression();
        if (named.length > 0) {
          // Once names start, a value without one has no clear place.
          throw new TideError(
            "Values given in order must come before named ones.",
            value.span,
            "For example: resize(img, width: 800)",
          );
        }
        if (this.checkOp("=") && value.kind === "Name") {
          throw this.error(this.current(), "Named values in a call use a colon.", `Write: ${value.name}: …`);
        }
        if (this.checkOp(":")) {
          throw this.error(
            this.current(),
            "Only a name can come before : in a call.",
            "For example: resize(img, width: 800)",
          );
        }
        args.push(value);
      }
      this.commaOr(")", "argument");
    }
    return { args, named };
  }

  /** After an item in brackets: a comma, or the closing bracket (left for the caller). */
  private commaOr(close: string, what: string): void {
    if (this.checkOp(",")) {
      this.advance();
    } else if (!this.checkOp(close)) {
      throw this.error(this.current(), `Expected a comma or ${close} after this ${what}.`);
    }
  }

  /** Each `{…}` part of a string has its own tokens; parse them with a fresh parser. */
  private parseStringParts(token: Token): (string | ast.Expr)[] {
    return (token.parts ?? []).map((part) => {
      if (part.kind === "text") return part.text;
      const last = part.tokens[part.tokens.length - 1];
      const eof: Token = { kind: "eof", text: "}", line: last.line, column: last.column + last.length, length: 1 };
      return new Parser([...part.tokens, eof], this.nesting).parseInterpolation();
    });
  }

  // -------------------------------------------------------------------------
  // Token helpers
  // -------------------------------------------------------------------------

  private current(): Token {
    return this.tokens[this.pos];
  }

  /** Moves to the next token, but never past the final eof token. */
  private advance(): Token {
    const token = this.tokens[this.pos];
    this.pos = Math.min(this.pos + 1, this.tokens.length - 1);
    return token;
  }

  private check(kind: Token["kind"]): boolean {
    return this.current().kind === kind;
  }

  private checkOp(text: string): boolean {
    const token = this.current();
    return token.kind === "op" && token.text === text;
  }

  private checkKeyword(text: string): boolean {
    const token = this.current();
    return token.kind === "keyword" && token.text === text;
  }

  private isOpAt(index: number, text: string): boolean {
    const token = this.tokens[index];
    return token.kind === "op" && token.text === text;
  }

  private isComparison(): boolean {
    return this.current().kind === "op" && COMPARISONS.has(this.current().text);
  }

  private skipNewlines(): void {
    while (this.check("newline")) this.advance();
  }

  private expectName(what: string, example: string): Token {
    const token = this.current();
    if (token.kind === "name") return this.advance();
    this.rejectKeyword(token);
    throw this.error(token, `Expected ${what}.`, `For example: ${example}`);
  }

  private rejectKeyword(token: Token): void {
    if (token.kind === "keyword") {
      throw this.error(token, `'${token.text}' is a keyword, so it can't be used as a name.`, "Pick a different name.");
    }
  }

  private error(token: Token, message: string, hint?: string): TideError {
    // An error at the very end of the input might just mean "keep typing":
    // the REPL uses `incomplete` to ask for another line.
    return new TideError(message, spanOf(token), hint, token.kind === "eof" && token.text === "");
  }
}

// ---------------------------------------------------------------------------
// Span helpers
// ---------------------------------------------------------------------------

function spanOf(token: Token): Span {
  return { line: token.line, column: token.column, length: Math.max(1, token.length) };
}

/** A span from the start of `a` to the end of `b`. */
function join(a: Span, b: Span): Span {
  if (a.line !== b.line) {
    // Only one line is ever shown, so underline from `a` to the end of its line.
    return { line: a.line, column: a.column, length: Number.MAX_SAFE_INTEGER };
  }
  return { line: a.line, column: a.column, length: b.column + b.length - a.column };
}

/** Whether a token (if there is one) is one of these operators. */
function isOpToken(token: Token | null, ...texts: string[]): boolean {
  return token !== null && token.kind === "op" && texts.includes(token.text);
}

function binary(op: ast.BinaryOp, left: ast.Expr, right: ast.Expr, opToken: Token): ast.BinaryExpr {
  return { kind: "Binary", op, left, right, span: join(left.span, right.span), opSpan: spanOf(opToken) };
}
