// Stage 2: the parser turns tokens into a syntax tree (see ast.ts).
//
// This is a *recursive descent* parser: one function per kind of grammar
// rule, each calling the next. For expressions, each function handles one
// precedence level and calls the next-tighter level for its operands, from
// loosest to tightest:
//
//   arrow (x => …) → then → or → and → not → comparison (== < …) → ??
//      → range (to, until) → + - → * / // % → unary - → postfix (calls,
//      [index], .name) → primary
//
// So in `a + b * c`, parseAdditive asks parseMultiplicative for its right
// side, which grabs all of `b * c` first. That's how precedence falls out of
// the call structure with no tables needed.

import type * as ast from "./ast.js";
import { statementHabit } from "./habits.js";
import { RESPONSE } from "./builtins.js";
import { TideError, didYouMean, type Span } from "./errors.js";
import type { ErrorCode } from "./explanations.js";
import { KEYWORDS, MAX_NESTING, tokenize, type Token } from "./lexer.js";
import { partsOf } from "./rules.js";
import { BUILTIN_TYPES as TYPE_NAMES, withArticle } from "./values.js";

/** Convenience: source text → syntax tree. */
export function parseSource(source: string): ast.Program {
  return parse(tokenize(source));
}

export function parse(tokens: Token[]): ast.Program {
  return new Parser(tokens).parseProgram();
}

/** The hint for `items[1:3]`, which starts at 0 and leaves out the end in Python. */
const SLICE =
  "To take part of a list or of text, use slice: slice(items, 1, 3). It counts from 1 and includes both ends.";

const COMPARISONS = new Set(["==", "!=", "<", "<=", ">", ">="]);

/** Operators that can't follow a `then` step without brackets (see parsePipe). */
const AFTER_STEP = new Set([...COMPARISONS, "+", "-", "*", "/", "//", "%", "??"]);
const AFTER_STEP_WORDS = new Set(["and", "or", "to", "until"]);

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
  ["map", "Map"],
  ["dict", "Map"],
  ["dictionary", "Map"],
  ["object", "Map"],
]);

/** What `break` and `continue` would leave: the nearest loop, if there's one in the same function. */
type Around = "loop" | "together" | null;

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  /** `nesting` starts above 0 for the code inside a string's `{…}`, which is parsed separately, and `around` comes along. */
  constructor(
    tokens: Token[],
    private nesting = 0,
    private around: Around = null,
  ) {
    // Doc comments matter to future tools (generated docs, `tide explain`),
    // not to running code, so the parser simply skips them.
    this.tokens = tokens.filter((t) => t.kind !== "doc");
  }

  parseProgram(): ast.Program {
    const statements: ast.Stmt[] = [];
    const testNames = new Set<string>();
    this.skipNewlines();
    while (!this.check("eof")) {
      // Tests and other files are only read here, at the top level:
      // parseStatement (used inside blocks) turns them away.
      if (this.checkKeyword("test")) statements.push(this.parseTest(testNames));
      else if (this.checkKeyword("use")) statements.push(this.parseUse());
      else statements.push(this.parseStatement());
      this.endStatement();
      this.skipNewlines();
    }
    return { statements };
  }

  /** Used for the code inside `{…}` in a string: exactly one expression. */
  parseInterpolation(): ast.Expr {
    const expr = this.parseExpression();
    if (!this.check("eof")) {
      throw this.error(
        "E104",
        this.current(),
        "Expected } after the expression in this string.",
        this.checkOp(":") ? "To choose how many decimal places to show, use round: {round(price, 2)}" : undefined,
      );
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
    if (this.checkKeyword("break") || this.checkKeyword("continue")) return this.parseLoopExit();
    if (this.checkKeyword("type")) return this.within(null, () => this.parseTypeDefinition());
    if (this.checkKeyword("assert")) return this.parseAssert();
    if (this.checkKeyword("test")) {
      throw this.error(
        "E123",
        token,
        "A test goes at the top level of a file, not inside a block.",
        "Move it out, next to the code it checks.",
      );
    }

    if (this.checkKeyword("else")) {
      throw this.error(
        "E110",
        token,
        "else has to be on the same line as the } that closes the if.",
        "Write: } else {",
      );
    }
    if (this.checkKeyword("use")) throw this.misplacedUse();
    // Some languages put { on its own line. In Tide a new line ends the
    // statement before it, so the { would be cut off from its function.
    if (this.checkOp("{")) {
      throw this.error(
        "E110",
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
    if (afterParams) return this.within(null, () => this.parseFunction(afterParams.text === "{"));

    // Anything else starts with an expression. If an `=` follows, it was
    // the left side of an assignment.
    const expr = this.parseExpression();

    if (expr.kind === "Call" && this.checkOp("{")) {
      throw this.error(
        "E112",
        this.current(),
        "A call can't have a block after it.",
        "To define a function, start with its name: greet(name) { … }",
      );
    }

    if (this.checkOp("=")) {
      const equals = this.advance();
      if (expr.kind !== "Name" && expr.kind !== "Index" && expr.kind !== "Member") {
        throw this.error(
          "E114",
          equals,
          "Only a name, an item or a field can be changed with =.",
          "For example: count = count + 1",
        );
      }
      const value = this.parseExpression();
      return { kind: "Assign", target: expr, value, span: join(expr.span, value.span) };
    }

    return { kind: "ExprStmt", expr, span: expr.span };
  }

  /**
   * `use "./shapes.tide"`. The file's name is what its code goes by, as in
   * `shapes.area(…)`, so whoever reads the program can tell where `area` is
   * from. That means it has to be a name Tide can read.
   */
  private parseUse(): ast.UseStmt {
    const keyword = this.advance();
    const token = this.current();
    if (token.kind === "name") {
      throw this.error(
        "E117",
        token,
        `use can't get '${token.text}' by its name yet: it only works with files.`,
        `To use a file of your own, write its path: use "./${token.text}.tide"`,
      );
    }
    const wrong = (message: string, hint: string) => this.error("E127", token, message, hint);
    if (token.kind !== "string") {
      throw wrong("Expected the path of a file, in quotes.", 'For example: use "./helpers.tide"');
    }
    this.advance();
    const parts = this.parseStringParts(token);
    const path = parts.join("");
    if (parts.some((part) => typeof part !== "string")) {
      throw wrong("The path after use can't have {…} in it.", "Tide finds every file before the program runs.");
    }
    if (!path.endsWith(".tide")) {
      const full = /[A-Za-z0-9_]$/.test(path) && !/\.[^/]*$/.test(path) ? `${path}.tide` : "./helpers.tide";
      throw wrong("use needs a Tide program, with a name that ends in .tide.", `For example: use "${full}"`);
    }
    if (!/^\.\.?\//.test(path)) {
      throw wrong(
        "The path after use has to start with ./ or ../",
        './ is the folder this file is in, and ../ is the one around it. For example: use "./helpers.tide"',
      );
    }
    const name = path.slice(path.lastIndexOf("/") + 1, -".tide".length);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || KEYWORDS.has(name)) {
      const clean = name.replace(/[^A-Za-z0-9_]+/g, "_");
      throw wrong(
        KEYWORDS.has(name)
          ? `'${name}' is a keyword, so code in ${name}.tide has no name to go by.`
          : `'${name}' can't be a name in Tide, so code in ${name}.tide has no name to go by.`,
        `Rename the file, like: ${/^[A-Za-z_]/.test(clean) && clean !== name ? clean : `my_${clean}`}.tide`,
      );
    }
    if (this.check("name") && this.current().text === "as") {
      throw this.error(
        "E127",
        this.current(),
        `This file goes by its own name, ${name}.`,
        `Write: ${name}.… for what's in it.`,
      );
    }
    return { kind: "Use", path, name, file: null, span: join(spanOf(keyword), spanOf(token)), pathSpan: spanOf(token) };
  }

  private misplacedUse(): TideError {
    return this.error(
      "E127",
      this.current(),
      "use goes on a line of its own, outside any block.",
      'At the top of the file, write: use "./helpers.tide". What\'s in it is then helpers.something.',
    );
  }

  /** `test "adds numbers" { … }` */
  private parseTest(seen: Set<string>): ast.TestStmt {
    const keyword = this.advance();
    const nameToken = this.current();
    if (nameToken.kind !== "string") {
      throw this.error(
        "E123",
        nameToken,
        "Expected the test's name, in quotes.",
        'For example: test "adds numbers" { … }',
      );
    }
    this.advance();
    const parts = this.parseStringParts(nameToken);
    if (parts.some((part) => typeof part !== "string")) {
      throw this.error(
        "E123",
        nameToken,
        "A test's name can't use {…}.",
        "Write the name out in full, so it's the same every time the test runs.",
      );
    }
    const name = parts.join("");
    if (seen.has(name)) {
      throw this.error(
        "E123",
        nameToken,
        `There's already a test named "${name}".`,
        "Give each test its own name, so a failure says which one it was.",
      );
    }
    seen.add(name);
    if (!this.checkOp("{")) {
      throw this.error(
        "E109",
        this.current(),
        "Expected { after the test's name.",
        `For example: test "${name}" { … }`,
      );
    }
    const body = this.parseBlock("test");
    return { kind: "Test", name, body, span: join(spanOf(keyword), body.span) };
  }

  /** `assert add(2, 3) == 5` */
  private parseAssert(): ast.AssertStmt {
    const keyword = this.advance();
    if (this.check("newline") || this.check("eof") || this.checkOp("}")) {
      throw this.error("E123", keyword, "assert needs something to check.", "For example: assert add(2, 3) == 5");
    }
    const start = this.pos;
    const condition = this.parseExpression();
    const end = this.pos;
    let sides: ast.AssertStmt["sides"] = null;
    if (condition.kind === "Binary" && COMPARISONS.has(condition.op)) {
      const { line, column } = condition.opSpan;
      const op = this.tokens.findIndex((t, i) => i >= start && t.line === line && t.column === column);
      sides = { left: this.sourceText(start, op), right: this.sourceText(op + 1, end) };
    }
    return {
      kind: "Assert",
      condition,
      text: this.sourceText(start, end),
      sides,
      span: join(spanOf(keyword), condition.span),
    };
  }

  /**
   * The source code of tokens[from] up to (not including) tokens[to], for
   * messages. Spaces between tokens on a line are kept as written; a line
   * break inside the code becomes one space.
   */
  private sourceText(from: number, to: number): string {
    let text = "";
    let previous: Token | null = null;
    for (const token of this.tokens.slice(from, to)) {
      if (token.kind === "newline") continue;
      if (previous) {
        const gap = token.column - (previous.column + previous.length);
        text += token.line === previous.line ? " ".repeat(gap) : " ";
      }
      text += token.text;
      previous = token;
    }
    return text;
  }

  private parseLet(): ast.LetStmt {
    const keyword = this.advance();
    const name = this.expectName("a name", keyword.text === "let" ? "let max = 10" : "var count = 0");
    const type = this.checkOp(":") ? this.parseType() : null;
    if (!this.checkOp("=")) {
      throw this.error(
        "E109",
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
    const body = this.within("loop", () => this.parseBlock("while"));
    return { kind: "While", condition, body, span: join(spanOf(keyword), body.span) };
  }

  private parseRepeat(): ast.RepeatStmt {
    const keyword = this.advance();
    const count = this.parseExpression();
    const body = this.within("loop", () => this.parseBlock("repeat"));
    return { kind: "Repeat", count, body, span: join(spanOf(keyword), body.span) };
  }

  private parseFor(around: Around = "loop"): ast.ForStmt {
    const keyword = this.advance();
    const item = this.expectName("a name for each item", "for x in items { … }");
    let position: string | null = null;
    if (this.checkOp(",")) {
      this.advance();
      position = this.expectName("a name for the position", "for x, n in items { … }").text;
    }
    if (!this.checkKeyword("in")) {
      throw this.error("E109", this.current(), "Expected 'in' in this for loop.", "Write: for x in items { … }");
    }
    this.advance();
    const iterable = this.parseExpression();
    const body = this.within(around, () => this.parseBlock("for"));
    return { kind: "For", item: item.text, position, iterable, body, span: join(spanOf(keyword), body.span) };
  }

  /**
   * If a function definition starts here (`name(…) =`, `name(…) {` or
   * `name(…): Type`), returns the `=`, `{` or `:` after its `)`, without moving.
   */
  private definitionFollows(): Token | null {
    if (!this.check("name") || !this.isOpAt(this.pos + 1, "(")) return null;
    const after = this.tokenAfterParens(this.pos + 1);
    return isOpToken(after, "=", "{", ":") ? after : null;
  }

  /** `add(a, b) = a + b` or `greet(name) { … }`. */
  private parseFunction(usesBlock: boolean): ast.FunctionStmt {
    const name = this.advance();
    this.advance(); // the (
    const params = this.parseParams((token) => {
      // `square(5) = 25` or `print("hi") { }`: probably not meant as a definition.
      const shape = usesBlock ? `${name.text}(x) { … }` : `${name.text}(x) = …`;
      return this.error(
        "E112",
        token,
        "A function's parameters must be names.",
        (usesBlock ? "A call can't have a block after it." : "To compare two values, use ==.") +
          ` To define a function, list names: ${shape}`,
      );
    });
    // The type of what it gives back comes after the brackets, written like
    // every other type: `add(a: Int, b: Int): Int = a + b`.
    const returns = this.checkOp(":") ? this.parseType() : null;
    let body: ast.Block;
    if (this.checkOp("=")) {
      this.advance();
      body = this.expressionBody();
    } else if (this.checkOp("{")) {
      body = this.parseBlock("function");
    } else {
      throw this.error(
        "E112",
        this.current(),
        `Expected = or { after the type ${name.text} gives back.`,
        `For example: ${name.text}(…): Int = … or ${name.text}(…): Int { … }`,
      );
    }
    return { kind: "Function", name: name.text, params, returns, body, span: join(spanOf(name), body.span) };
  }

  /**
   * `type Item { name, price: Decimal, qty = 1 }`. Inside the braces,
   * fields are listed like parameters, separated by commas or new lines,
   * and methods are written like functions: `area() = self.w * self.h`.
   */
  private parseTypeDefinition(): ast.TypeStmt {
    const keyword = this.advance();
    const name = this.expectName("a name for the type", "type Point { x, y }");
    // One naming style (from the spec): types are PascalCase. It also lets
    // a `: Point` annotation be told apart from a misspelt built-in type.
    //
    // The capital is a rule, not just a style, so any capitalized name in an
    // annotation may be a type, checked when the program runs.
    if (!/^[A-Z]/.test(name.text)) {
      const fixed = name.text[0].toUpperCase() + name.text.slice(1);
      throw this.error("E118", name, "A type's name starts with a capital letter.", `For example: type ${fixed} { … }`);
    }
    // `: String` always means the built-in type, so a type of your own can't
    // take its name.
    if (TYPE_NAMES.some((t) => t === name.text)) {
      throw this.error(
        "E118",
        name,
        `${name.text} is a type built into Tide.`,
        `Give yours its own name, like: type My${name.text} { … }`,
      );
    }
    if (!this.checkOp("{")) {
      throw this.error(
        "E109",
        this.current(),
        `Expected { after 'type ${name.text}'.`,
        `For example: type ${name.text} { x, y }`,
      );
    }
    const fields: ast.Param[] = [];
    const methods: ast.FunctionStmt[] = [];
    const close = this.nested(() => {
      this.advance(); // the {
      this.skipNewlines();
      while (!this.checkOp("}")) {
        const afterParams = this.definitionFollows();
        if (afterParams) {
          methods.push(this.parseFunction(afterParams.text === "{"));
        } else {
          fields.push(this.parseField());
          if (this.checkOp(",")) {
            this.advance();
            this.skipNewlines();
            continue;
          }
        }
        this.endStatement();
        this.skipNewlines();
      }
      return this.advance();
    });
    // Every field and method needs its own name: `item.name` must mean one thing.
    const names = new Set<string>();
    for (const member of [...fields, ...methods]) {
      if (names.has(member.name)) {
        throw new TideError(
          "E118",
          `'${member.name}' is already in type ${name.text}.`,
          member.span,
          "Give each field and method its own name.",
        );
      }
      names.add(member.name);
    }
    return { kind: "Type", name: name.text, fields, methods, span: join(spanOf(keyword), spanOf(close)) };
  }

  /** One field of a type: `qty`, `qty: Int` or `qty: Int = 1`. */
  private parseField(): ast.Param {
    const name = this.expectName("a field name", "type Point { x, y }");
    if (name.text === "self") {
      throw this.error(
        "E118",
        name,
        "'self' can't be a field name.",
        "self is how a method reaches its own value: self.x",
      );
    }
    const type = this.checkOp(":") ? this.parseType() : null;
    let fallback: ast.Expr | null = null;
    if (this.checkOp("=")) {
      this.advance();
      fallback = this.parseExpression();
    }
    const end = fallback?.span ?? type?.span ?? spanOf(name);
    return { name: name.text, type, default: fallback, span: join(spanOf(name), end) };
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
          "E112",
          name,
          `'${name.text}' needs a default value, because a parameter before it has one.`,
          "Put the parameters with defaults last, like: resize(image, width = 800)",
        );
      }
      if (params.some((p) => p.name === name.text)) {
        throw this.error(
          "E112",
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

  /** A type after a `:`, like the `Int` in `let count: Int = 0`. */
  private parseType(): ast.TypeAnnotation {
    this.advance(); // the :
    return this.nested(() => this.parseTypeName("Expected a type after the colon."));
  }

  /**
   * `Int`, `Item?` or `List[Int]`. A name starting with a capital might be a
   * type made with `type`, which may be defined later (or on an earlier
   * REPL line), so it's checked after parsing. Other names are caught here,
   * with a hint when they're another language's word for a Tide type
   * (`int`, `string`).
   */
  private parseTypeName(expected: string): ast.TypeAnnotation {
    const token = this.current();
    const known = `Types you can use: ${TYPE_NAMES.join(", ")}, or one made with type.`;
    if (token.kind !== "name") throw this.error("E109", token, expected, known);
    const name = this.madeTypeName();
    const other = OTHER_TYPE_WORDS.get(name.toLowerCase());
    if (other && other !== token.text) {
      throw this.error("E116", token, `Unknown type '${token.text}'.`, `Tide calls it ${other}.`);
    }
    if (!/^[A-Z]/.test(name) && !name.includes(".")) {
      throw this.error(
        "E116",
        token,
        `Unknown type '${token.text}'.`,
        didYouMean(token.text, [...TYPE_NAMES, RESPONSE.name]) ?? known,
      );
    }
    const start = spanOf(token);
    let end = join(start, spanOf(this.tokens[this.pos - 1]));
    const of: ast.TypeAnnotation[] = [];
    if (this.checkOp("[")) {
      end = this.nested(() => this.parseHeldTypes(name, of));
    }
    // `Int?` means "an Int, or none": the value may be missing.
    let optional = false;
    if (this.checkOp("?")) {
      end = spanOf(this.advance());
      optional = true;
    }
    return { name, of, optional, span: join(start, end) };
  }

  /**
   * The `[Int]` in `List[Int]`, or the `[String, Int]` in `Map[String, Int]`.
   * Adds the types to `of` and gives the span of the `]`.
   *
   * `Map[String, Int]` gives the key's type, then the value's. They're
   * optional, like every type: a plain `List` holds anything.
   */
  private parseHeldTypes(owner: string, of: ast.TypeAnnotation[]): Span {
    const example = owner === "Map" ? "Map[String, Int]" : "List[Int]";
    if (owner !== "List" && owner !== "Map") {
      throw this.error(
        "E109",
        this.current(),
        `${owner} doesn't take types in [ ].`,
        "Only a List and a Map say what they hold, like List[Int] or Map[String, Int].",
      );
    }
    this.advance(); // the [
    of.push(this.parseTypeName(`Expected the type of what the ${owner} holds.`));
    if (owner === "Map") {
      if (!this.checkOp(",")) {
        throw this.error(
          "E109",
          this.current(),
          "A Map's type needs two types: the keys', then the values'.",
          `For example: ${example}`,
        );
      }
      this.advance();
      of.push(this.parseTypeName("Expected the type of the Map's values."));
    }
    if (!this.checkOp("]")) {
      throw this.error("E109", this.current(), "Expected ] at the end of this type.", `For example: ${example}`);
    }
    return spanOf(this.advance());
  }

  private parseReturn(): ast.ReturnStmt {
    // Inside a function, `return` leaves it. Outside one, it ends the
    // program (the interpreter's `run` catches it), which is how the tour
    // stops after an error: `else err { print(…); return }`.
    const keyword = this.advance();
    // A bare `return` (nothing after it on the line) gives back none.
    if (this.check("newline") || this.checkOp("}") || this.check("eof")) {
      return { kind: "Return", value: null, span: spanOf(keyword) };
    }
    const value = this.parseExpression();
    return { kind: "Return", value, span: join(spanOf(keyword), value.span) };
  }

  /**
   * `break` or `continue`. Knowing what's around them here, while reading,
   * means a misplaced one is found even on a line that never runs, and the
   * interpreter never meets one it has no loop for.
   */
  private parseLoopExit(): ast.BreakStmt | ast.ContinueStmt {
    const keyword = this.advance();
    if (this.around === "together") {
      throw this.error(
        "E125",
        keyword,
        `${keyword.text} can't be used inside together.`,
        "All its rounds run at the same time, so there's no next one to skip to or stop. Use a plain for loop.",
      );
    }
    if (this.around === null) {
      throw this.error(
        "E125",
        keyword,
        `${keyword.text} only works inside a loop.`,
        "Put it in the { } of a while, repeat or for loop. A function made inside a loop is on its own: leave it with return.",
      );
    }
    return { kind: keyword.text === "break" ? "Break" : "Continue", span: spanOf(keyword) };
  }

  /** Parses code with this around it, for `break` and `continue`. */
  private within<T>(around: Around, parse: () => T): T {
    const before = this.around;
    this.around = around;
    const parsed = parse();
    this.around = before;
    return parsed;
  }

  /** `{ statements }`. `owner` names what the block belongs to, for error messages. */
  private parseBlock(owner: string): ast.Block {
    return this.nested(() => this.parseBlockInside(owner));
  }

  private parseBlockInside(owner: string): ast.Block {
    if (!this.checkOp("{")) {
      const token = this.current();
      // A { on the next line (a style from other languages) is cut off:
      // the new line already ended the line before it.
      if (token.kind === "newline") {
        let next = this.pos;
        while (this.tokens[next].kind === "newline") next++;
        if (this.tokens[next].kind === "op" && this.tokens[next].text === "{") {
          throw this.error(
            "E110",
            this.tokens[next],
            "A { block can't start on a line of its own.",
            `Put the { at the end of the line before it, like: ${owner} … {`,
          );
        }
      }
      let hint = `Write: ${owner} … { … }`;
      if (token.text === "=") hint = "To compare two values, use ==.";
      hint = this.operatorHabit() ?? hint;
      if (token.text === ":") hint = "Tide uses { } around blocks instead of a colon.";
      throw this.error("E109", token, `Expected { to start the ${owner} block.`, hint);
    }
    const open = this.advance();
    const statements: ast.Stmt[] = [];
    this.skipNewlines();
    while (!this.checkOp("}")) {
      if (this.check("eof")) throw this.error("E101", this.current(), "This block is never closed.", "Add a }.");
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
      // A word from another language is often read as a name by itself, and
      // what's after it makes no sense: `const` in `const max = 10`.
      const before = this.tokens[this.pos - 1];
      const hint = (before.kind === "name" && statementHabit(before.text)) || statementHabit(token.text);
      throw this.error(
        "E109",
        token,
        `Unexpected '${token.text}' here.`,
        hint || this.operatorHabit() || "Put each statement on its own line.",
      );
    }
  }

  // -------------------------------------------------------------------------
  // Expressions, loosest to tightest
  // -------------------------------------------------------------------------

  private parseExpression(): ast.Expr {
    // Arrows are the loosest of all: in `x => x + 1` the body is all of `x + 1`.
    return this.nested(() => {
      const expr = this.isArrowStart() ? this.within(null, () => this.parseArrow()) : this.parsePipe();
      return this.checkKeyword("else") ? this.parseElse(expr) : expr;
    });
  }

  /**
   * `int(text) else err { … }`: handles an expected failure in everything
   * to its left. (An `if`'s own `else` never gets here: parseIf takes it.)
   */
  private parseElse(value: ast.Expr): ast.ElseExpr {
    this.advance(); // else
    const name = this.check("name") ? this.advance().text : null;
    if (!this.checkOp("{")) {
      throw this.error("E109", this.current(), "Expected { after else.", "For example: int(text) else err { 0 }");
    }
    const body = this.parseBlock("else");
    return { kind: "Else", value, name, body, span: join(value.span, body.span) };
  }

  /**
   * `text then trim then split(" ")`. `then` is the loosest operator, so
   * everything to its left is the value: `a + b then f` passes `a + b`.
   * Each step is one function or call (`trim`, `split(" ")`, `x => …`),
   * not a bigger expression, so `text then trim == ""` would be unclear:
   * is it comparing the step or the result? Brackets make it clear,
   * `(text then trim) == ""`, so anything more after a step is an error.
   *
   * `then` binds loosest of all, so everything before it is worked out first
   * and a chain needs no brackets.
   */
  private parsePipe(): ast.Expr {
    let value = this.parseOr();
    let links = 0;
    while (this.checkKeyword("then")) {
      links = this.link(links);
      this.advance();
      const step = this.isArrowStart() ? this.within(null, () => this.parseArrow()) : this.parsePostfix();
      value = { kind: "Pipe", value, step, span: join(value.span, step.span) };
      const next = this.current();
      if (
        (next.kind === "op" && AFTER_STEP.has(next.text)) ||
        (next.kind === "keyword" && AFTER_STEP_WORDS.has(next.text))
      ) {
        throw this.error(
          "E119",
          next,
          `A then step is one function or call, so '${next.text}' can't follow it.`,
          `To use what the pipeline gives, put it in brackets, like: (text then trim) ${next.text} …`,
        );
      }
    }
    return value;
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
        "E108",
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
          "E108",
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
        this.error("E112", token, "Expected a parameter name.", "For example: (a, b) => a + b"),
      );
    }
    this.advance(); // the =>
    // `x => { … }` is allowed too, for arrows that need several lines.
    const body = this.checkOp("{") ? this.parseBlock("function") : this.expressionBody();
    return { kind: "Arrow", params, body, span: join(spanOf(start), body.span) };
  }

  /** The body `= a + b` or `=> a + b`: one expression, stored as a one-line block. */
  private expressionBody(): ast.Block {
    const expr = this.parseExpression();
    return { statements: [{ kind: "ExprStmt", expr, span: expr.span }], span: expr.span };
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
    const left = this.parseFallback();
    if (!this.isComparison()) return left;
    const op = this.advance();
    const right = this.parseFallback();
    if (this.isComparison()) {
      // `a < b < c` means different things in different languages, so Tide
      // refuses to guess.
      throw this.error("E115", this.current(), "Comparisons can't be chained.", "Join them with and: a < b and b < c");
    }
    return binary(op.text as ast.BinaryOp, left, right, op);
  }

  /**
   * `ages["Kim"] ?? 0`: a fallback for a missing value. It sits just above
   * the comparisons, so `count ?? 0 == 0` compares the result of `??`.
   *
   * Swift puts it in the same place.
   */
  private parseFallback(): ast.Expr {
    let left = this.parseRange();
    let links = 0;
    while (this.checkOp("??")) {
      links = this.link(links);
      const op = this.advance();
      const right = this.parseRange();
      left = binary("??", left, right, op);
    }
    return left;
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
    if (this.checkKeyword("start")) {
      const keyword = this.advance();
      const call = this.nested(() => this.parseUnary());
      if (call.kind !== "Call") {
        throw new TideError(
          "E124",
          "start runs a call in the background, so a call has to follow it.",
          call.span,
          "For example: let page = start fetch(url)",
        );
      }
      return { kind: "Start", call, span: join(spanOf(keyword), call.span) };
    }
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
      if (this.checkOp("(") || this.checkOp("[") || this.checkOp(".") || this.checkKeyword("with")) {
        links = this.link(links);
      }
      if (this.checkOp("(")) {
        this.advance();
        const { args, named } = this.parseCallArgs();
        const close = this.advance();
        expr = { kind: "Call", callee: expr, args, named, span: join(expr.span, spanOf(close)) };
      } else if (this.checkOp("[")) {
        this.advance();
        const index = this.parseExpression();
        if (!this.checkOp("]")) {
          const hint = this.checkOp(":") ? SLICE : this.operatorHabit();
          throw this.error("E109", this.current(), "Expected ] after the index.", hint);
        }
        const close = this.advance();
        expr = { kind: "Index", target: expr, index, span: join(expr.span, spanOf(close)) };
      } else if (this.checkKeyword("with")) {
        expr = this.parseWith(expr);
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

  /** `point with { x: 5, y: 6 }`: the changes are written like named values in a call. */
  private parseWith(target: ast.Expr): ast.WithExpr {
    this.advance(); // with
    if (!this.checkOp("{")) {
      throw this.error("E109", this.current(), "Expected { after with.", "For example: point with { x: 5 }");
    }
    const changes: ast.NamedArg[] = [];
    const close = this.nested(() => {
      this.advance(); // the {
      this.skipNewlines();
      while (!this.checkOp("}")) {
        const name = this.expectName("a field name", "point with { x: 5 }");
        if (!this.checkOp(":")) {
          throw this.error(
            "E109",
            this.current(),
            `Expected : after '${name.text}'.`,
            `For example: point with { ${name.text}: 5 }`,
          );
        }
        this.advance();
        const value = this.parseExpression();
        if (changes.some((c) => c.name === name.text)) {
          throw this.error("E122", name, `'${name.text}' is changed twice.`, "Change each field once.");
        }
        changes.push({ name: name.text, value, span: join(spanOf(name), value.span) });
        this.skipNewlines();
        if (this.checkOp(",")) {
          this.advance();
          this.skipNewlines();
        } else if (!this.checkOp("}")) {
          throw this.error("E109", this.current(), "Expected a comma or } after this change.", this.commaHabit());
        }
      }
      return this.advance();
    });
    if (changes.length === 0) {
      throw this.error("E122", close, "with needs at least one field to change.", "For example: point with { x: 5 }");
    }
    return { kind: "With", target, changes, span: join(target.span, spanOf(close)) };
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
        if (token.text === "match") return this.parseMatch();
        if (token.text === "together") {
          this.advance();
          if (!this.checkKeyword("for")) {
            throw this.error(
              "E124",
              this.current(),
              "together goes in front of a for loop.",
              "For example: let pages = together for url in urls { fetch(url) }",
            );
          }
          const loop = this.parseFor("together");
          return { kind: "Together", loop, span: join(span, loop.span) };
        }
        if (token.text === "use") throw this.misplacedUse();
        if (token.text === "break" || token.text === "continue" || token.text === "return") {
          throw this.error(
            "E109",
            token,
            `'${token.text}' isn't a value, so it can't go here.`,
            `Put it in a block of its own: { ${token.text} }`,
          );
        }
        break;
      case "op":
        if (token.text === "(") {
          this.advance();
          const inner = this.parseExpression();
          if (!this.checkOp(")")) {
            throw this.error("E109", this.current(), "Expected ) to close the (.", this.operatorHabit());
          }
          this.advance();
          return inner;
        }
        if (token.text === "[") return this.parseList();
        if (token.text === "//") {
          throw this.error(
            "E105",
            token,
            "Unexpected //.",
            "Comments start with # in Tide; // means whole-number division.",
          );
        }
        break;
      case "eof":
        // A real end of input has empty text; the end of a {…} in a string is "}".
        if (token.text === "") {
          throw this.error("E109", token, "Expected a value, but the code ended.", this.doubledHabit());
        }
        break;
    }

    const shown = token.kind === "newline" ? "the end of the line" : `'${token.text}'`;
    throw this.error("E109", token, `Expected a value here, but found ${shown}.`, this.valueHabit());
  }

  /** `{"Sam": 30}`, `items[:3]` or `"{{name}}"`: a bracket or colon where a value should start. */
  private valueHabit(): string | undefined {
    const before = this.tokens[this.pos - 1];
    if (this.checkOp(":") && isOpToken(before, "[")) return SLICE;
    if (!this.checkOp("{")) return this.doubledHabit();
    // The code in a string's {…} has a parser of its own, so with nothing before
    // it, this { is the second of two. (A program that starts with a { has already
    // been told about blocks.) Python doubles a brace to show one, and templates do
    // it to show a value. The hint covers both.
    if (!before) {
      return 'To show a value, use one pair of braces: "{name}". For a brace in the text itself, write \\{';
    }
    // The lexer leaves out new lines right after a {, so these are the first words in it.
    const [first, second] = [this.tokens[this.pos + 1], this.tokens[this.pos + 2]];
    // An empty pair is a map only where a value was coming: in `if { }` it's a
    // block, and the condition is what's missing.
    const empty = isOpToken(first, "}") && (before.kind === "op" || before.text === "return");
    if (!empty && !isOpToken(second, ":")) return undefined;
    return 'Maps use square brackets: ["Sam": 30]. An empty one is [:]';
  }

  /** `in`, `?` or `f"…"` where an expression should have ended: ways of writing one from other languages. */
  private operatorHabit(): string | undefined {
    const before = this.tokens[this.pos - 1];
    // Python's f"…" reads as a name right up against a string.
    const { kind, line, column } = this.current();
    if (kind === "string" && before.text === "f" && before.line === line && before.column + 1 === column) {
      return "Leave out the f: every string in Tide fills in its {…} parts.";
    }
    if (this.checkKeyword("in")) return "To look for something in a list or in text, use contains: contains(items, x)";
    if (this.checkOp("?")) return 'To choose between two values, use if: if ready { "yes" } else { "no" }';
    return undefined;
  }

  /** Where a comma should be: a `for` (Python's `[x * 2 for x in items]`), or only a new line, as between statements. */
  private commaHabit(): string | undefined {
    // It can't be a real loop after a bracket nobody closed: the lexer has already found those.
    if (this.checkKeyword("for")) {
      return "To change every item, use map: map(items, x => x * 2). To keep some, use filter: filter(items, x => x > 5)";
    }
    if (this.current().line === this.tokens[this.pos - 1].line) return undefined;
    return "Put a comma after each one, even when they're on lines of their own.";
  }

  /** The same for operators made of two of Tide's: `n ** 2`, `n += 1`, `n++` and `a === b`. */
  private doubledHabit(): string | undefined {
    const [first, second] = [this.pos - 2, this.pos - 1].map((i) => this.tokens[i]?.text);
    const found = this.current().text;
    if (second === "*" && found === "*") return "Tide has no **. Use power instead: power(2, 8)";
    if (found === "=" && (second === "==" || second === "!=")) return `Tide's own is shorter: a ${second} b`;
    const changes = ["+", "-", "*", "/", "//", "%"].includes(second) && found === "=";
    const counts = (second === "+" && found === "+") || (first === "-" && second === "-");
    return changes || counts ? `Write it out in full, like: count = count ${second} 1` : undefined;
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

  /**
   * `match value { case => result … }`. Each case is on its own line: one
   * or more patterns separated by commas, `=>`, then an expression or a
   * `{ }` block.
   */
  private parseMatch(): ast.MatchExpr {
    const keyword = this.advance();
    const value = this.parseExpression();
    if (!this.checkOp("{")) {
      throw this.error(
        "E109",
        this.current(),
        "Expected { to start the match.",
        'For example: match day { "Sat", "Sun" => "weekend" … }',
      );
    }
    const cases = this.nested(() => {
      this.advance(); // the {
      this.skipNewlines();
      const found: ast.MatchCase[] = [];
      while (!this.checkOp("}")) {
        const first = this.current();
        // A case after `_` could never run, which is almost always a mistake.
        if (found.some((c) => c.patterns.some((p) => p.kind === "Wildcard"))) {
          throw this.error(
            "E120",
            first,
            "This case can never be reached: the _ case above it fits everything.",
            "Put the _ case last.",
          );
        }
        found.push(this.parseMatchCase());
        this.endStatement();
        this.skipNewlines();
      }
      return found;
    });
    const close = this.advance();
    if (cases.length === 0) {
      throw this.error(
        "E120",
        keyword,
        "This match has no cases.",
        'Add a case for each value, like: 1 => "one", and _ => … for the rest.',
      );
    }
    return { kind: "Match", value, cases, span: join(spanOf(keyword), spanOf(close)) };
  }

  private parseMatchCase(): ast.MatchCase {
    const patterns: ast.Pattern[] = [];
    while (true) {
      const token = this.current();
      if (token.kind === "name" && token.text === "_") {
        this.advance();
        patterns.push({ kind: "Wildcard", span: spanOf(token) });
      } else {
        // Not parseExpression: `limit => …` would look like the start of
        // an arrow, but in a case it means "the value of limit".
        patterns.push(this.takeApartFollows() ? this.parseTakeApart() : this.parseOr());
      }
      if (!this.checkOp(",")) break;
      this.advance();
    }
    if (!this.checkOp("=>")) {
      throw this.error(
        "E109",
        this.current(),
        "Expected => after this case.",
        this.checkKeyword("if")
          ? "A case can't have its own if. Put the if after the =>, like: Circle(r) => if r > 10 { … } else { … }"
          : 'For example: "Sat", "Sun" => "weekend"',
      );
    }
    this.advance();
    const names = this.namesOfCase(patterns);
    const body = this.checkOp("{") ? this.parseBlock("case") : this.expressionBody();
    return { patterns, names, body, span: join(patterns[0].span, body.span) };
  }

  /**
   * The new names a case makes. With several patterns, only the one that
   * fits gives them a value, so each must make them all: in
   * `Circle(size), Square(size) => size`, there's a size either way.
   */
  private namesOfCase(patterns: ast.Pattern[]): string[] {
    const [first, ...others] = patterns.map((pattern) => newNames(pattern));
    for (const [i, names] of [first, ...others].entries()) {
      const twice = names.find(({ name }, at) => names.findIndex((other) => other.name === name) < at);
      if (twice) {
        throw new TideError(
          "E126",
          `This case already names something '${twice.name}'.`,
          twice.span,
          "Give each one its own name. To check that two are equal, compare them after the =>.",
        );
      }
      const notIn = (those: ast.NewNamePattern[]) => (one: ast.NewNamePattern) =>
        !those.some(({ name }) => name === one.name);
      const missing = first.find(notIn(names)) ?? names.find(notIn(first));
      if (missing) {
        throw new TideError(
          "E126",
          `This part of the case doesn't name '${missing.name}', but another part does.`,
          patterns[names.includes(missing) ? 0 : i].span,
          "Use the same names in every part, or make them separate cases.",
        );
      }
    }
    return first.map(({ name }) => name);
  }

  /**
   * Whether a pattern that takes a record apart starts here: `Circle(…)` or
   * `shapes.Circle(…)`, with nothing after it that would make it part of
   * something longer. Types start with a capital letter, so a call like
   * `limit()` is still a value to compare with.
   */
  private takeApartFollows(): boolean {
    let at = this.pos;
    if (this.tokens[at].kind === "name" && this.isOpAt(at + 1, ".")) at += 2;
    const { kind, text } = this.tokens[at];
    if (kind !== "name" || !/^[A-Z]/.test(text) || !this.isOpAt(at + 1, "(")) return false;
    return isOpToken(this.tokenAfterParens(at + 1), "=>", ",", ")");
  }

  /** `Circle(r)`, `Item(name: n, qty: 1)` or `Line(Point(0, 0), end)`. */
  private parseTakeApart(): ast.TakeApartPattern {
    const start = this.current();
    const type: ast.TypeAnnotation = { name: this.madeTypeName(), of: [], optional: false, span: spanOf(start) };
    type.span = join(type.span, spanOf(this.tokens[this.pos - 1]));
    if (TYPE_NAMES.some((name) => name === type.name)) {
      throw this.error(
        "E126",
        start,
        `A case can't take ${withArticle(type.name)} apart.`,
        "Only a record, made from a type like Circle, has fields to name.",
      );
    }
    this.advance(); // the (
    const inOrder: ast.Pattern[] = [];
    const named: ast.TakeApartPattern["named"] = [];
    this.nested(() => {
      while (!this.checkOp(")")) {
        const first = this.current();
        if (first.kind === "name" && this.isOpAt(this.pos + 1, ":")) {
          this.advance();
          this.advance(); // the :
          const pattern = this.parseFieldPattern();
          if (named.some(({ name }) => name === first.text)) {
            throw this.error("E113", first, `'${first.text}' is given twice.`, "Give each field once.");
          }
          named.push({ name: first.text, pattern, span: spanOf(first) });
        } else {
          const pattern = this.parseFieldPattern();
          if (named.length > 0) {
            throw this.error(
              "E113",
              first,
              "Fields given in order must come before named ones.",
              "For example: Item(name, qty: 1) => …",
            );
          }
          inOrder.push(pattern);
        }
        this.commaOr(")", "field");
      }
    });
    return { kind: "TakeApart", type, inOrder, named, span: join(spanOf(start), spanOf(this.advance())) };
  }

  /** What one field has to fit: a new name for it, `_`, another record to take apart, or a value. */
  private parseFieldPattern(): ast.Pattern {
    const token = this.current();
    if (this.takeApartFollows()) return this.parseTakeApart();
    if (token.kind !== "name" || !(this.isOpAt(this.pos + 1, ",") || this.isOpAt(this.pos + 1, ")"))) {
      return this.parseOr();
    }
    this.advance();
    if (token.text === "_") return { kind: "Wildcard", span: spanOf(token) };
    if (/^[A-Z]/.test(token.text)) {
      // It would fit anything, when it was surely meant to fit only a Circle.
      throw this.error(
        "E126",
        token,
        `'${token.text}' looks like a type, but here it would be a new name.`,
        `To check for any ${token.text}, write ${token.text}(). To name the field, use small letters.`,
      );
    }
    return { kind: "NewName", name: token.text, span: spanOf(token) };
  }

  /** Reads `Circle`, or `shapes.Circle` for a type from another file. */
  private madeTypeName(): string {
    const first = this.advance().text;
    if (!this.checkOp(".") || this.tokens[this.pos + 1].kind !== "name") return first;
    this.advance();
    return `${first}.${this.advance().text}`;
  }

  /**
   * `[1, 2, 3]` or a map, `["Sam": 30, "Ana": 28]`. Both use square
   * brackets; a `:` after the first item is what makes it a map, and then
   * every item needs a key. `[:]` is the empty map.
   */
  private parseList(): ast.ListLiteral | ast.MapLiteral {
    const open = this.advance();
    if (this.checkOp(":")) {
      this.advance();
      if (!this.checkOp("]"))
        throw this.error("E109", this.current(), "Expected ] after [:.", "An empty map is written [:]");
      return { kind: "Map", entries: [], span: join(spanOf(open), spanOf(this.advance())) };
    }
    const items: ast.Expr[] = [];
    const entries: { key: ast.Expr; value: ast.Expr }[] = [];
    while (!this.checkOp("]")) {
      const item = this.parseExpression();
      const isEntry = this.checkOp(":");
      // The first item decides: with a key it's a map, without one a list.
      if (items.length + entries.length > 0 && isEntry !== entries.length > 0) {
        throw new TideError(
          "E121",
          isEntry ? "This is a list, so its items can't have keys." : "Every item in a map needs a key.",
          item.span,
          isEntry
            ? 'To make a map, give every item a key: ["Sam": 30, "Ana": 28]'
            : 'Write it as key: value, like ["Sam": 30]',
        );
      }
      if (isEntry) {
        this.advance(); // the :
        entries.push({ key: item, value: this.parseExpression() });
      } else {
        items.push(item);
      }
      this.commaOr("]", isEntry ? "entry" : "item");
    }
    const span = join(spanOf(open), spanOf(this.advance()));
    return entries.length > 0 ? { kind: "Map", entries, span } : { kind: "List", items, span };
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
          throw this.error("E113", name, `'${name.text}' is given twice.`, "Give each named value once.");
        }
        named.push({ name: name.text, value, span: join(spanOf(name), value.span) });
      } else {
        const value = this.parseExpression();
        if (named.length > 0) {
          // Once names start, a value without one has no clear place.
          throw new TideError(
            "E113",
            "Values given in order must come before named ones.",
            value.span,
            "For example: resize(img, width: 800)",
          );
        }
        if (this.checkOp("=") && value.kind === "Name") {
          throw this.error("E113", this.current(), "Named values in a call use a colon.", `Write: ${value.name}: …`);
        }
        if (this.checkOp(":")) {
          throw this.error(
            "E113",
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
      throw this.error(
        "E109",
        this.current(),
        `Expected a comma or ${close} after this ${what}.`,
        this.operatorHabit() ?? this.commaHabit(),
      );
    }
  }

  /** Each `{…}` part of a string has its own tokens; parse them with a fresh parser. */
  private parseStringParts(token: Token): (string | ast.Expr)[] {
    return (token.parts ?? []).map((part) => {
      if (part.kind === "text") return part.text;
      const last = part.tokens[part.tokens.length - 1];
      const eof: Token = { kind: "eof", text: "}", line: last.line, column: last.column + last.length, length: 1 };
      return new Parser([...part.tokens, eof], this.nesting, this.around).parseInterpolation();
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
    throw this.error("E109", token, `Expected ${what}.`, `For example: ${example}`);
  }

  private rejectKeyword(token: Token): void {
    if (token.kind === "keyword") {
      throw this.error(
        "E111",
        token,
        `'${token.text}' is a keyword, so it can't be used as a name.`,
        "Pick a different name.",
      );
    }
  }

  private error(code: ErrorCode, token: Token, message: string, hint?: string): TideError {
    // An error at the very end of the input might just mean "keep typing":
    // the REPL uses `incomplete` to ask for another line.
    return new TideError(code, message, spanOf(token), hint, token.kind === "eof" && token.text === "");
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

/** The new names a pattern makes, in the order they're written. */
function newNames(pattern: ast.Pattern): ast.NewNamePattern[] {
  if (pattern.kind === "NewName") return [pattern];
  if (pattern.kind !== "TakeApart") return [];
  return partsOf(pattern).flatMap(newNames);
}

/** Whether a token (if there is one) is one of these operators. */
function isOpToken(token: Token | null | undefined, ...texts: string[]): boolean {
  return token?.kind === "op" && texts.includes(token.text);
}

function binary(op: ast.BinaryOp, left: ast.Expr, right: ast.Expr, opToken: Token): ast.BinaryExpr {
  return { kind: "Binary", op, left, right, span: join(left.span, right.span), opSpan: spanOf(opToken) };
}
