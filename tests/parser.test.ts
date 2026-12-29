// The parser: the shape of the trees it builds, and its friendly errors.
import type { LetStmt } from "../src/ast.js";
import { describe, expect, it } from "vitest";
import { TideError } from "../src/errors.js";
import type { Token } from "../src/lexer.js";
import { parse, parseSource } from "../src/parser.js";

function parseError(source: string): TideError {
  try {
    parseSource(source);
  } catch (error) {
    if (error instanceof TideError) return error;
    throw error;
  }
  throw new Error(`expected a parse error for: ${source}`);
}

/** A hand-made token, for token streams the lexer would never produce. */
function tok(kind: Token["kind"], text: string): Token {
  return { kind, text, line: 1, column: 1, length: Math.max(1, text.length) };
}

describe("parser", () => {
  it("builds trees that encode precedence", () => {
    const [stmt] = parseSource("1 + 2 * 3").statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      kind: "Binary",
      op: "+",
      left: { kind: "Int", value: 1n },
      right: { kind: "Binary", op: "*" },
    });
  });

  it("parses not below comparisons, and and below or", () => {
    const [stmt] = parseSource("not a == b or c and d").statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      kind: "Binary",
      op: "or",
      left: { kind: "Unary", op: "not", operand: { kind: "Binary", op: "==" } },
      right: { kind: "Binary", op: "and" },
    });
  });

  it("parses literals, ranges, else if, and both kinds of for", () => {
    const program = parseSource(
      [
        "let n = none",
        "var x = 1.5",
        "for i in 1 until 3 { }",
        "for v, k in xs { }",
        "let y = if a { 1 } else if b { 2 } else { 3 }",
      ].join("\n"),
    );
    expect(program.statements.map((s) => s.kind)).toEqual(["Let", "Let", "For", "For", "Let"]);
    expect(program.statements[0]).toMatchObject({ value: { kind: "None" }, mutable: false });
    expect(program.statements[1]).toMatchObject({ value: { kind: "Decimal", text: "1.5" }, mutable: true });
    expect(program.statements[2]).toMatchObject({ iterable: { kind: "Range", inclusive: false }, position: null });
    expect(program.statements[3]).toMatchObject({ item: "v", position: "k" });
    expect(program.statements[4]).toMatchObject({
      value: { kind: "If", otherwise: { statements: [{ expr: { kind: "If" } }] } },
    });
  });

  it("parses both kinds of function definition", () => {
    const [short, long] = parseSource("add(a, b) = a + b\ngreet(name) {\n  print(name)\n  name\n}").statements;
    expect(short).toMatchObject({
      kind: "Function",
      name: "add",
      params: [{ name: "a" }, { name: "b" }],
      body: { statements: [{ kind: "ExprStmt", expr: { kind: "Binary", op: "+" } }] },
    });
    expect(long).toMatchObject({
      kind: "Function",
      name: "greet",
      params: [{ name: "name", type: null, default: null }],
    });
    expect(long.kind === "Function" && long.body.statements).toHaveLength(2);
    // A definition with no parameters, and one whose body continues on the next line.
    expect(parseSource("now() =\n  1").statements[0]).toMatchObject({ kind: "Function", params: [] });
  });

  it("parses arrows in every form", () => {
    const values = parseSource(
      ["let a = x => x * 2", "let b = (x, y,) => x", "let c = () => { 1 }", "let d = x => y => x + y"].join("\n"),
    ).statements.map((s) => s.kind === "Let" && s.value);
    expect(values[0]).toMatchObject({
      kind: "Arrow",
      params: [{ name: "x" }],
      body: { statements: [{ expr: { op: "*" } }] },
    });
    expect(values[1]).toMatchObject({ kind: "Arrow", params: [{ name: "x" }, { name: "y" }] });
    expect(values[2]).toMatchObject({ kind: "Arrow", params: [], body: { statements: [{ expr: { kind: "Int" } }] } });
    expect(values[3]).toMatchObject({ kind: "Arrow", body: { statements: [{ expr: { kind: "Arrow" } }] } });
  });

  it("tells arrows apart from values in brackets", () => {
    const [called, grouped] = parseSource("(x => x)(5)\n((a) + b) * 2").statements;
    expect(called.kind === "ExprStmt" && called.expr).toMatchObject({ kind: "Call", callee: { kind: "Arrow" } });
    expect(grouped.kind === "ExprStmt" && grouped.expr).toMatchObject({ kind: "Binary", op: "*" });
  });

  it("parses return with and without a value", () => {
    const [fn] = parseSource("f(n) {\n  if n { return }\n  return n + 1\n}").statements;
    const body = fn.kind === "Function" ? fn.body.statements : [];
    expect(body[0]).toMatchObject({ expr: { then: { statements: [{ kind: "Return", value: null }] } } });
    expect(body[1]).toMatchObject({ kind: "Return", value: { kind: "Binary" } });
    expect(parseSource("f() {\n  return\n}").statements[0]).toMatchObject({
      body: { statements: [{ kind: "Return", value: null }] },
    });
    // return at the very end of the code: the block is unfinished, so the REPL asks for more.
    expect(parseError("f() { return").incomplete).toBe(true);
  });

  it("explains mistakes in functions", () => {
    const value = parseError("square(5) = 25");
    expect(value.message).toBe("A function's parameters must be names.");
    expect(value.hint).toBe("To compare two values, use ==. To define a function, list names: square(x) = …");
    expect(parseError('print("hi") { }').hint).toBe(
      "A call can't have a block after it. To define a function, list names: print(x) { … }",
    );
    expect(parseError("items.add(1) { }").message).toBe("A call can't have a block after it.");
    expect(parseError("greet(name)\n{\n}").message).toBe("A { block can't start on a line of its own.");
    expect(parseError("items.get(1) = 2").message).toContain("Only a name, an item or a field can be changed");
    expect(parseError("f(a, a) = a").message).toBe("'a' is already a parameter of this function.");
    expect(parseError("let f = (a, a) => a").message).toBe("'a' is already a parameter of this function.");
    expect(parseError("let f = (a 1) => a").message).toBe("Expected a comma or ) after this parameter.");
    expect(parseError("let f = (1) => 1").message).toBe("Expected a parameter name.");
    const notValue = parseError("let x = return 1");
    expect(notValue.message).toBe("'return' isn't a value, so it can't go here.");
    expect(notValue.hint).toBe("Put it in a block of its own: { return }");
  });

  it("allows break and continue only in a loop of the same function", () => {
    for (const source of [
      "while true { break }",
      "repeat 2 { if true { continue } }",
      "for x in [1] { match x { 1 => { break } } }",
      'for x in [1] { let n = int("a") else { continue } }',
      'for x in [1] { print("{if true { break } else { 1 }}") }',
      "together for x in [1] { while true { break } }",
      "for x in [1] {\n  let f = n => n\n  break\n}",
    ]) {
      expect(() => parseSource(source), source).not.toThrow();
    }
    for (const source of [
      "break",
      "if true { continue }",
      "for x in [1] { f() { break } }",
      "for x in [1] { let f = () => { continue } }",
      "for x in [1] { [1] then (y => { break }) }",
      "for x in [1] { [1] then y => { break } }",
      "for x in [1] { type T { m() { break } } }",
      "for x in [1] { }\nbreak",
      'test "a" { break }',
    ]) {
      const error = parseError(source);
      expect(error.code, source).toBe("E125");
      expect(error.message, source).toMatch(/^(break|continue) only works inside a loop\.$/);
    }
    const together = parseError("for y in [1] { together for x in [1] { continue } }");
    expect(together.code).toBe("E125");
    expect(together.message).toBe("continue can't be used inside together.");
    expect(parseError("match 1 { 1 => break }").hint).toBe("Put it in a block of its own: { break }");
    expect(parseError("let break = 1").message).toContain("is a keyword");
  });

  it("explains mistakes in let and var", () => {
    expect(parseError("let 5 = 1").message).toBe("Expected a name.");
    expect(parseError("let if = 1").message).toContain("is a keyword");
    expect(parseError("var x").message).toBe("Expected = after 'x'.");
    expect(parseError("var x").hint).toContain("var x = …");
  });

  it("explains mistakes in loops and blocks", () => {
    expect(parseError("for x items { }").message).toContain("Expected 'in'");
    expect(parseError("for x, 1 in items { }").message).toBe("Expected a name for the position.");
    expect(parseError("while x = 1 { }").hint).toBe("To compare two values, use ==.");
    expect(parseError("if x: print(1)").hint).toContain("instead of a colon");
    expect(parseError("repeat 3 print(1)").hint).toBe("Write: repeat … { … }");
    expect(parseError("print(1) print(2)").message).toBe("Unexpected 'print' here.");
  });

  it("explains mistakes in expressions", () => {
    expect(parseError("1 = 2").message).toContain("Only a name, an item or a field can be changed");
    expect(parseError("x[1 2]").message).toBe("Expected ] after the index.");
    expect(parseError("(1 2)").message).toBe("Expected ) to close the (.");
    expect(parseError("[1 2]").message).toBe("Expected a comma or ] after this item.");
    expect(parseError("[1 2]").hint).toBeUndefined();
    // A bracket that never closes has a hint of its own.
    expect(parseError("[1\n2").hint).toBe("Add a matching ].");
    for (const code of ["[\n  1\n  2\n]", '["a": 1\n"b": 2]', "f(1\n2)", "p with {\n  x: 1\n  y: 2\n}"]) {
      expect(parseError(code).hint, code).toBe("Put a comma after each one, even when they're on lines of their own.");
    }
    expect(parseError("f(1 2)").message).toBe("Expected a comma or ) after this argument.");
    expect(parseError("x.5").message).toBe("Expected a property name after the dot.");
    expect(parseError("let x = *").message).toBe("Expected a value here, but found '*'.");
    expect(parseError("let x = else").message).toBe("Expected a value here, but found 'else'.");
    expect(parseError("for x in\n  items { }").message).toBe("Expected a value here, but found the end of the line.");
  });

  it("names features that aren't built yet, as statements or as values", () => {
    expect(parseError("let y = then").message).toBe("Expected a value here, but found 'then'.");
    expect(parseError("use math")).toMatchObject({ code: "E117", hint: expect.stringContaining('"./math.tide"') });
  });

  it("parses named values in calls, after the values given in order", () => {
    const call = (parseSource("resize(img, width: 800, keep: true,)").statements[0] as { expr: unknown }).expr;
    expect(call).toMatchObject({
      kind: "Call",
      args: [{ kind: "Name", name: "img" }],
      named: [
        { name: "width", value: { kind: "Int", value: 800n } },
        { name: "keep", value: { kind: "Bool" } },
      ],
    });
    expect(parseError("f(a: 1, 2)").message).toBe("Values given in order must come before named ones.");
    expect(parseError("f(a: 1, a: 2)").message).toBe("'a' is given twice.");
    const equals = parseError("f(width = 2)");
    expect(equals.message).toBe("Named values in a call use a colon.");
    expect(equals.hint).toBe("Write: width: …");
    expect(parseError("f(1 + 1 = 2)").message).toBe("Expected a comma or ) after this argument.");
    expect(parseError("f(1: 2)").message).toBe("Only a name can come before : in a call.");
  });

  it("parses parameters with types and default values", () => {
    const fn = parseSource("resize(img: String, width: Int = 800, keep = true) = img").statements[0];
    expect(fn).toMatchObject({
      kind: "Function",
      params: [
        { name: "img", type: { name: "String" }, default: null },
        { name: "width", type: { name: "Int" }, default: { kind: "Int", value: 800n } },
        { name: "keep", type: null, default: { kind: "Bool", value: true } },
      ],
    });
    const arrow = parseSource("let f = (x: Decimal, y = 2) => x").statements[0];
    expect(arrow).toMatchObject({
      value: {
        kind: "Arrow",
        params: [
          { name: "x", type: { name: "Decimal" } },
          { name: "y", default: { value: 2n } },
        ],
      },
    });
    // A definition is spotted by the = or { after its ), however long the parameters are.
    expect(parseSource("f(a, b = g(1, (2))) { a }").statements[0]).toMatchObject({ kind: "Function" });
    expect(parseSource("f(a) == 1").statements[0]).toMatchObject({ kind: "ExprStmt" });
    expect(parseError("f(a = 1, b) = a").message).toBe(
      "'b' needs a default value, because a parameter before it has one.",
    );
    expect(parseError("f(a, if) = a").message).toBe("'if' is a keyword, so it can't be used as a name.");
    expect(parseError("f(a b) = a").message).toBe("Expected a comma or ) after this parameter.");
    expect(parseError("f(a").incomplete).toBe(true);
  });

  it("parses type annotations on let and var, and explains unknown types", () => {
    expect(parseSource("var count: Int = 0").statements[0]).toMatchObject({
      kind: "Let",
      mutable: true,
      type: { name: "Int", span: { line: 1, column: 12 } },
    });
    expect(parseSource("let x = 1").statements[0]).toMatchObject({ type: null });
    for (const type of ["Int", "Decimal", "String", "Bool", "List", "Function"]) {
      expect(parseSource(`let x: ${type} = 1`).statements[0]).toMatchObject({ type: { name: type } });
    }
    expect(parseError("let x: int = 1").hint).toBe("Tide calls it Int.");
    expect(parseError("let x: float = 1").hint).toBe("Tide calls it Decimal.");
    // A lowercase name can't be a type; a capitalized one may be made with
    // `type`, so it's checked when the program runs (see interpreter tests).
    const unknown = parseError("let x: zebra = 1");
    expect(unknown.message).toBe("Unknown type 'zebra'.");
    expect(unknown.hint).toBe(
      "Types you can use: Int, Decimal, String, Bool, List, Map, Function, Date, DateTime, Error, Task, or one made with type.",
    );
    expect(parseError("let x: strng = 1").hint).toBe("Did you mean 'String'?");
    expect(parseError("let x: Integer = 1").hint).toBe("Tide calls it Int.");
    expect(parseSource("let x: Zebra = 1").statements[0]).toMatchObject({ type: { name: "Zebra" } });
    expect(parseError("let x: = 1").message).toBe("Expected a type after the colon.");
    expect(parseError("let x: dict = [:]").hint).toBe("Tide calls it Map.");
  });

  it("parses what a list or map holds", () => {
    const type = (text: string) => (parseSource(`let x: ${text} = y`).statements[0] as LetStmt).type;
    expect(type("List")).toMatchObject({ name: "List", of: [], optional: false });
    expect(type("List[Int]")).toMatchObject({ of: [{ name: "Int", of: [] }], span: { column: 8, length: 9 } });
    expect(type("List[Int?]?")).toMatchObject({ optional: true, of: [{ optional: true }], span: { length: 11 } });
    expect(type("Map[String, List[Item]]")).toMatchObject({
      name: "Map",
      of: [{ name: "String" }, { name: "List", of: [{ name: "Item" }] }],
    });
    for (const [text, message] of [
      ["List[]", "Expected the type of what the List holds."],
      ["List[int]", "Unknown type 'int'."],
      ["List[Int", "This [ is never closed."],
      ["List[Int, Int]", "Expected ] at the end of this type."],
      ["Map[String]", "A Map's type needs two types: the keys', then the values'."],
      ["Map[String, ]", "Expected the type of the Map's values."],
      ["Int[String]", "Int doesn't take types in [ ]."],
    ]) {
      expect(parseError(`let x: ${text} = y`).message, text).toBe(message);
    }
    expect(parseError("let x: " + "List[".repeat(250) + "Int" + "]".repeat(250)).message).toContain(
      "nested too deeply",
    );
  });

  it("parses what a function gives back", () => {
    expect(parseSource("add(a, b): Int = a + b").statements[0]).toMatchObject({
      kind: "Function",
      returns: { name: "Int", span: { column: 12, length: 3 } },
    });
    expect(parseSource("names(): List[String] {\n  []\n}").statements[0]).toMatchObject({ returns: { name: "List" } });
    expect(parseSource("type T {\n  x\n  double(): Int = self.x * 2\n}").statements[0]).toMatchObject({
      methods: [{ returns: { name: "Int" } }],
    });
    expect(parseSource("add(a, b) = a + b").statements[0]).toMatchObject({ returns: null });
    const nothing = parseError("add(a, b): Int");
    expect(nothing.message).toBe("Expected = or { after the type add gives back.");
    expect(nothing.hint).toBe("For example: add(…): Int = … or add(…): Int { … }");
    expect(parseError("add(1): Int = 2").message).toBe("A function's parameters must be names.");
  });

  it("stops code that nests too deeply, with a friendly error", () => {
    const nested = (open: string, inner: string, close: string, n: number) => open.repeat(n) + inner + close.repeat(n);
    // Up to the limit is fine: the statement and print( use two levels.
    expect(() => parseSource(`print(${nested("(", "1", ")", 198)})`)).not.toThrow();
    const tooDeep = parseError(`print(${nested("(", "1", ")", 199)})`);
    expect(tooDeep.message).toBe(
      "This code is nested too deeply (more than 200 levels of brackets, blocks, - or not).",
    );
    expect(tooDeep.hint).toBe("Split it into steps, giving each part a name: let part = …");
    expect(tooDeep.incomplete).toBe(false);
    expect(parseError(nested("[", "1", "]", 250)).message).toContain("nested too deeply");
    expect(parseError("-".repeat(250) + "1").message).toContain("nested too deeply");
    expect(parseError("not ".repeat(250) + "true").message).toContain("nested too deeply");
    expect(parseError(nested("if true { ", "1", " }", 150)).message).toContain("nested too deeply");
    // The code inside a string's {…} is parsed separately but still counts.
    expect(parseError(`"{${nested("(", "1", ")", 250)}}"`).message).toContain("nested too deeply");
  });

  it("stops an expression with too many operators in a row", () => {
    const tooLong = "This expression is too long (more than 200 operators in a row).";
    expect(() => parseSource("1" + " + 1".repeat(200))).not.toThrow();
    expect(parseError("1" + " + 1".repeat(201)).message).toBe(tooLong);
    expect(parseError("1" + " * 1".repeat(201)).message).toBe(tooLong);
    expect(parseError("true" + " and true".repeat(201)).message).toBe(tooLong);
    expect(parseError("true" + " or true".repeat(201)).message).toBe(tooLong);
    expect(parseError("f" + "()".repeat(201)).message).toBe(tooLong);
    expect(parseError("x" + ".a".repeat(201)).message).toBe(tooLong);
    expect(parseError("x" + "[1]".repeat(201)).message).toBe(tooLong);
  });

  it("checks the expression inside {…} in a string", () => {
    expect(parseError('"{1 2}"').message).toBe("Expected } after the expression in this string.");
    const error = parseError('"{1 +}"');
    expect(error.message).toBe("Expected a value here, but found '}'.");
    expect(error.incomplete).toBe(false); // the string is finished; more lines won't help
  });

  it("marks errors at the very end of the code as incomplete", () => {
    expect(parseError("let x = 1 +").incomplete).toBe(true);
    expect(parseError("let x = 1 +").message).toBe("Expected a value, but the code ended.");
  });

  describe("with token streams the lexer never produces", () => {
    // The lexer guarantees brackets are closed and never emits two newlines
    // in a row, but the parser shouldn't depend on that to behave sensibly.
    it("skips repeated newlines", () => {
      const tokens = [
        tok("newline", "\n"),
        tok("name", "a"),
        tok("newline", "\n"),
        tok("newline", "\n"),
        tok("eof", ""),
      ];
      expect(parse(tokens).statements).toHaveLength(1);
    });

    it("reports a block that is never closed", () => {
      const tokens = [tok("keyword", "if"), tok("keyword", "true"), tok("op", "{"), tok("eof", "")];
      expect(() => parse(tokens)).toThrow("This block is never closed.");
    });

    it("doesn't mistake an unclosed ( for the start of an arrow", () => {
      const tokens = [tok("op", "("), tok("name", "a"), tok("eof", "")];
      expect(() => parse(tokens)).toThrow("Expected ) to close the (.");
    });

    it("treats a string token without parts as empty text", () => {
      const [stmt] = parse([tok("string", '""'), tok("eof", "")]).statements;
      expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({ kind: "String", parts: [] });
    });
  });
});

describe("then pipelines", () => {
  it("builds a chain that runs left to right", () => {
    const [stmt] = parseSource('text then trim then split(" ")').statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      kind: "Pipe",
      value: { kind: "Pipe", value: { kind: "Name", name: "text" }, step: { kind: "Name", name: "trim" } },
      step: { kind: "Call", callee: { kind: "Name", name: "split" } },
    });
  });

  it("refuses more after a step, since it's unclear what it would apply to", () => {
    for (const op of ["==", "+", "??", "and", "to"]) {
      const error = parseError(`let x = text then trim ${op} y`);
      expect(error.message).toBe(`A then step is one function or call, so '${op}' can't follow it.`);
      expect(error.hint).toContain(`(text then trim) ${op}`);
    }
  });
});

describe("match", () => {
  it("parses cases with several patterns, ranges, _ and block bodies", () => {
    const source = 'match day {\n  "Sat", "Sun" => "weekend"\n  1 to 5 => { "numbers" }\n  _ => "other"\n}';
    const [stmt] = parseSource(source).statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      kind: "Match",
      value: { kind: "Name", name: "day" },
      cases: [
        { patterns: [{ kind: "String" }, { kind: "String" }] },
        { patterns: [{ kind: "Range", inclusive: true }] },
        { patterns: [{ kind: "Wildcard" }] },
      ],
    });
  });

  it("reads a name in a case as a value to compare with, not an arrow", () => {
    const [stmt] = parseSource("match x {\n  limit => 1\n}").statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      cases: [{ patterns: [{ kind: "Name", name: "limit" }] }],
    });
  });

  it("explains mistakes in a match", () => {
    expect(parseError("match x").message).toBe("Expected { to start the match.");
    // The lexer notices the missing } first, and the REPL asks for more.
    expect(parseError("match x {\n  1 => 2").incomplete).toBe(true);
    expect(parseError("match x { }").message).toBe("This match has no cases.");
    expect(parseError("match x {\n  1 2\n}").message).toBe("Expected => after this case.");
    expect(parseError("match x {\n  1 => 2 3\n}").message).toBe("Unexpected '3' here.");
    const late = parseError("match x {\n  _ => 1\n  2 => 3\n}");
    expect(late.message).toBe("This case can never be reached: the _ case above it fits everything.");
    expect(late.span.line).toBe(3);
  });
});

describe("match cases that take a record apart", () => {
  const cases = (code: string) => {
    const [stmt] = parseSource(`match x {\n  ${code}\n}`).statements;
    return stmt.kind === "ExprStmt" && stmt.expr.kind === "Match" ? stmt.expr.cases : [];
  };

  it("reads new names, _, values, ranges and records inside", () => {
    expect(cases("Line(Point(x: 0, y: a), _, limit + 1, 1 to 5, b,) => 1")).toMatchObject([
      {
        names: ["a", "b"],
        patterns: [
          {
            kind: "TakeApart",
            type: { name: "Line" },
            inOrder: [
              {
                kind: "TakeApart",
                type: { name: "Point" },
                inOrder: [],
                named: [
                  { name: "x", pattern: { kind: "Int" } },
                  { name: "y", pattern: { kind: "NewName", name: "a" } },
                ],
              },
              { kind: "Wildcard" },
              { kind: "Binary" },
              { kind: "Range" },
              { kind: "NewName", name: "b" },
            ],
          },
        ],
      },
    ]);
    expect(cases("Circle(r), Square(r) => 1")).toMatchObject([{ names: ["r"], patterns: [{}, {}] }]);
  });

  it("still compares with a call that isn't a type's, or is only part of something", () => {
    for (const code of ["limit()", "Item(1).price", "Item(1) == y", "shop.limit(1)", "Circle"]) {
      const [{ patterns, names }] = cases(`${code} => 1`);
      expect(patterns[0].kind, code).not.toBe("TakeApart");
      expect(names).toEqual([]);
    }
  });

  it("explains mistakes", () => {
    const error = (code: string) => {
      const { code: number, message, hint, span } = parseError(`match x {\n  ${code}\n}`);
      return { number, message, hint, column: span.column };
    };
    expect(error("Rect(a, a) => 1")).toMatchObject({
      number: "E126",
      message: "This case already names something 'a'.",
      column: 11,
    });
    const missing = "This part of the case doesn't name 'b', but another part does.";
    expect(error("Rect(a, b), Rect(a) => 1")).toMatchObject({ number: "E126", message: missing, column: 15 });
    expect(error("Rect(a), Rect(a, b) => 1")).toMatchObject({ number: "E126", message: missing, column: 3 });
    expect(error("5, Rect(b) => 1")).toMatchObject({ message: missing, column: 3 });
    expect(error("Rect(Circle) => 1")).toMatchObject({
      number: "E126",
      message: "'Circle' looks like a type, but here it would be a new name.",
      hint: "To check for any Circle, write Circle(). To name the field, use small letters.",
    });
    expect(error("Int(n) => 1")).toMatchObject({ number: "E126", message: "A case can't take an Int apart." });
    expect(error("Rect(w: a, w: b) => 1")).toMatchObject({ number: "E113", message: "'w' is given twice." });
    expect(error("Rect(w: a, b) => 1")).toMatchObject({ number: "E113", column: 14 });
    expect(error("Rect(a if) => 1").message).toBe("Expected a comma or ) after this field.");
    expect(error("Rect(a) if a > 1 => 1").hint).toContain("Put the if after the =>");
    expect(parseError(`match x { ${"A(".repeat(201)}${")".repeat(201)} => 1 }`).code).toBe("E108");
  });
});

describe("maps, ?? and optional types", () => {
  it("tells maps from lists by the first item", () => {
    const expr = (source: string) => (parseSource(source).statements[0] as { expr: unknown }).expr;
    expect(expr('["Sam": 30, "Ana": 28,]')).toMatchObject({
      kind: "Map",
      entries: [{ key: { kind: "String" }, value: { kind: "Int", value: 30n } }, { key: { kind: "String" } }],
    });
    expect(expr("[:]")).toMatchObject({ kind: "Map", entries: [] });
    expect(expr("[]")).toMatchObject({ kind: "List", items: [] });
  });

  it("explains a list and a map mixed up", () => {
    expect(parseError('[1, "a": 2]').message).toBe("This is a list, so its items can't have keys.");
    expect(parseError('["a": 1, 2]').message).toBe("Every item in a map needs a key.");
    expect(parseError("[: 1]").message).toBe("Expected ] after [:.");
    expect(parseError('["a": 1 "b": 2]').message).toBe("Expected a comma or ] after this entry.");
  });

  it("puts ?? between the comparisons and ranges", () => {
    const [stmt] = parseSource("a ?? 0 == b ?? 1").statements;
    expect(stmt.kind === "ExprStmt" && stmt.expr).toMatchObject({
      kind: "Binary",
      op: "==",
      left: { kind: "Binary", op: "??" },
      right: { kind: "Binary", op: "??" },
    });
  });

  it("reads optional types", () => {
    const [stmt] = parseSource("var nick: String? = none").statements;
    expect(stmt).toMatchObject({
      kind: "Let",
      type: { name: "String", optional: true, span: { column: 11, length: 7 } },
    });
    const [plain] = parseSource("var nick: String = none").statements;
    expect(plain).toMatchObject({ type: { optional: false } });
  });
});

describe("types and with", () => {
  it("parses fields, defaults, types and methods", () => {
    const source =
      "type Item {\n  name: String, price\n  qty = 1\n  total() = self.price * self.qty\n  describe() {\n    self.name\n  }\n}";
    const [stmt] = parseSource(source).statements;
    expect(stmt).toMatchObject({
      kind: "Type",
      name: "Item",
      fields: [
        { name: "name", type: { name: "String" } },
        { name: "price", type: null, default: null },
        { name: "qty", default: { kind: "Int", value: 1n } },
      ],
      methods: [{ name: "total" }, { name: "describe" }],
    });
    expect(parseSource("type Empty { }").statements[0]).toMatchObject({ fields: [], methods: [] });
    expect(parseSource("type P { x, y, }").statements[0]).toMatchObject({ fields: [{ name: "x" }, { name: "y" }] });
  });

  it("parses with, and field changes as assignments", () => {
    const expr = (source: string) => (parseSource(source).statements[0] as { expr: unknown }).expr;
    expect(expr("p with { x: 5, y: 6 }")).toMatchObject({
      kind: "With",
      target: { kind: "Name", name: "p" },
      changes: [{ name: "x" }, { name: "y" }],
    });
    expect(expr("p with {\n  x: 5,\n  y: 6\n}")).toMatchObject({ changes: [{ name: "x" }, { name: "y" }] });
    expect(parseSource("p.x = 5").statements[0]).toMatchObject({
      kind: "Assign",
      target: { kind: "Member", name: "x" },
    });
  });

  it("explains mistakes in a type", () => {
    expect(parseError("type point { x }").message).toBe("A type's name starts with a capital letter.");
    expect(parseError("type point { x }").hint).toBe("For example: type Point { … }");
    expect(parseError("type Point").message).toBe("Expected { after 'type Point'.");
    expect(parseError("type String { x }").message).toBe("String is a type built into Tide.");
    expect(parseError("type Map { x }").hint).toBe("Give yours its own name, like: type MyMap { … }");
    expect(parseError("type Point { x, x }").message).toBe("'x' is already in type Point.");
    expect(parseError("type Point { x\n  x() = 1 }").message).toBe("'x' is already in type Point.");
    expect(parseError("type Point { self }").message).toBe("'self' can't be a field name.");
    expect(parseError("type Point { 5 }").message).toBe("Expected a field name.");
    expect(parseError("type Point { x y }").message).toBe("Unexpected 'y' here.");
  });

  it("explains mistakes in with", () => {
    expect(parseError("p with x").message).toBe("Expected { after with.");
    expect(parseError("p with { }").message).toBe("with needs at least one field to change.");
    expect(parseError("p with { x 5 }").message).toBe("Expected : after 'x'.");
    expect(parseError("p with { x: 1, x: 2 }").message).toBe("'x' is changed twice.");
    expect(parseError("p with { x: 1 y: 2 }").message).toBe("Expected a comma or } after this change.");
  });
});

describe("else err", () => {
  it("handles everything to its left, with or without a name", () => {
    const [stmt] = parseSource("let n = int(text) else err { 0 }").statements;
    expect(stmt).toMatchObject({
      kind: "Let",
      value: { kind: "Else", value: { kind: "Call" }, name: "err", body: { statements: [{ kind: "ExprStmt" }] } },
    });
    const [plain] = parseSource("int(text) else { 0 }").statements;
    expect(plain.kind === "ExprStmt" && plain.expr).toMatchObject({ kind: "Else", name: null });
    // An if's own else stays with the if.
    const [cond] = parseSource("let x = if a { 1 } else { 2 }").statements;
    expect(cond).toMatchObject({ value: { kind: "If", otherwise: { statements: [{}] } } });
  });

  it("explains a missing block", () => {
    expect(parseError("int(text) else err").message).toBe("Expected { after else.");
    expect(parseError("int(text) else 0").message).toBe("Expected { after else.");
  });
});

describe("test blocks and assert", () => {
  it("parses tests at the top level and keeps the source of what assert checks", () => {
    const program = parseSource('test "adds" {\n  assert add(2,  3) == 5\n  assert ok\n}');
    expect(program.statements[0]).toMatchObject({
      kind: "Test",
      name: "adds",
      body: {
        statements: [
          { kind: "Assert", text: "add(2,  3) == 5", sides: { left: "add(2,  3)", right: "5" } },
          { kind: "Assert", text: "ok", sides: null },
        ],
      },
    });
    // A check over two lines reads as one, with a space for the line break.
    const [split] = parseSource("assert total ==\n  9").statements;
    expect(split).toMatchObject({ text: "total == 9", sides: { left: "total", right: "9" } });
    // A block inside the check reads as one line too.
    const [block] = parseSource("assert if ok {\n  1\n} else { 2 } == 1").statements;
    expect(block).toMatchObject({ text: "if ok { 1 } else { 2 } == 1" });
    // Only comparisons get sides: `and` doesn't.
    expect(parseSource("assert a == 1 and b").statements[0]).toMatchObject({ sides: null });
    // A test name may contain an escaped brace.
    expect(parseSource('test "a \\{b}" { }').statements[0]).toMatchObject({ name: "a {b}" });
  });

  it("explains mistakes in tests", () => {
    expect(parseError("test { }").message).toBe("Expected the test's name, in quotes.");
    expect(parseError('test "a{1}" { }').message).toBe("A test's name can't use {…}.");
    expect(parseError('test "a" { }\ntest "a" { }').message).toBe('There\'s already a test named "a".');
    expect(parseError('test "a"').message).toBe("Expected { after the test's name.");
    const nested = parseError('f() {\n  test "a" { }\n}');
    expect(nested.message).toBe("A test goes at the top level of a file, not inside a block.");
    expect(nested.span).toMatchObject({ line: 2, column: 3 });
  });

  it("explains an empty assert", () => {
    for (const source of ["assert", "assert\nx", 'test "a" { assert }']) {
      expect(parseError(source).message, source).toBe("assert needs something to check.");
    }
  });
});

describe("start and together", () => {
  it("parses start in front of a call, and together in front of a for loop", () => {
    const [stmt] = parseSource("let t = start fetch(url)").statements;
    expect(stmt).toMatchObject({ value: { kind: "Start", call: { kind: "Call", callee: { name: "fetch" } } } });
    const [method] = parseSource("start cart.total()").statements;
    expect(method).toMatchObject({ kind: "ExprStmt", expr: { kind: "Start", call: { callee: { kind: "Member" } } } });
    const [loop] = parseSource("let pages = together for url in urls { fetch(url) }").statements;
    expect(loop).toMatchObject({ value: { kind: "Together", loop: { kind: "For", item: "url" } } });
  });

  it("explains start without a call, and together without a for loop", () => {
    const notCall = parseError("let t = start fetch");
    expect(notCall.message).toBe("start runs a call in the background, so a call has to follow it.");
    expect(notCall.span).toMatchObject({ column: 15, length: 5 });
    expect(parseError("together [1, 2]").message).toBe("together goes in front of a for loop.");
  });
});

describe("a { on its own line", () => {
  it("explains a block's { cut off by a new line, for any block", () => {
    for (const source of ["if ok\n{\n  1\n}", "while ok\n\n{\n}", "for x in xs\n{\n}"]) {
      const error = parseError(source);
      expect(error.message, source).toBe("A { block can't start on a line of its own.");
      expect(error.code).toBe("E110");
    }
    expect(parseError("if ok\n{\n}").hint).toBe("Put the { at the end of the line before it, like: if … {");
    // A new line followed by something else is still just a missing {.
    expect(parseError("if ok\nprint(1)").message).toBe("Expected { to start the if block.");
  });
});
