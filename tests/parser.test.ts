// The parser: the shape of the trees it builds, and its friendly errors.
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
      params: ["a", "b"],
      body: { statements: [{ kind: "ExprStmt", expr: { kind: "Binary", op: "+" } }] },
    });
    expect(long).toMatchObject({ kind: "Function", name: "greet", params: ["name"] });
    expect(long.kind === "Function" && long.body.statements).toHaveLength(2);
    // A definition with no parameters, and one whose body continues on the next line.
    expect(parseSource("now() =\n  1").statements[0]).toMatchObject({ kind: "Function", params: [] });
  });

  it("parses arrows in every form", () => {
    const values = parseSource(
      ["let a = x => x * 2", "let b = (x, y,) => x", "let c = () => { 1 }", "let d = x => y => x + y"].join("\n"),
    ).statements.map((s) => s.kind === "Let" && s.value);
    expect(values[0]).toMatchObject({ kind: "Arrow", params: ["x"], body: { statements: [{ expr: { op: "*" } }] } });
    expect(values[1]).toMatchObject({ kind: "Arrow", params: ["x", "y"] });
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
    expect(parseError("items.get(1) = 2").message).toContain("Only a name or a list item can be changed");
    expect(parseError("f(a, a) = a").message).toBe("'a' is already a parameter of this function.");
    expect(parseError("let f = (a, a) => a").message).toBe("'a' is already a parameter of this function.");
    expect(parseError("let f = (a 1) => a").message).toBe("Expected a comma or ) after this parameter.");
    expect(parseError("let f = (1) => 1").message).toBe("Expected a parameter name.");
    expect(parseError("let x = return 1").message).toBe("Expected a value here, but found 'return'.");
    const outside = parseError("if true { return }");
    expect(outside.message).toBe("return only works inside a function.");
    expect(outside.incomplete).toBe(false);
    // Leaving a function body ends "inside a function", even after an arrow.
    expect(parseError("f() = x => x\nreturn").message).toBe("return only works inside a function.");
  });

  it("explains mistakes in let and var", () => {
    expect(parseError("let 5 = 1").message).toBe("Expected a name.");
    expect(parseError("let if = 1").message).toContain("is a keyword");
    expect(parseError("let x: Int = 1").message).toContain("Type annotations aren't supported yet");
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
    expect(parseError("1 = 2").message).toContain("Only a name or a list item can be changed");
    expect(parseError("x[1 2]").message).toBe("Expected ] after the index.");
    expect(parseError("(1 2)").message).toBe("Expected ) to close the (.");
    expect(parseError("[1 2]").message).toBe("Expected a comma or ] after this item.");
    expect(parseError("f(1 2)").message).toBe("Expected a comma or ) after this argument.");
    expect(parseError("x.5").message).toBe("Expected a property name after the dot.");
    expect(parseError("let x = *").message).toBe("Expected a value here, but found '*'.");
    expect(parseError("let x = else").message).toBe("Expected a value here, but found 'else'.");
    expect(parseError("for x in\n  items { }").message).toBe("Expected a value here, but found the end of the line.");
  });

  it("names features that aren't built yet, as statements or as values", () => {
    expect(parseError("match x { }").hint).toContain("v0.2");
    expect(parseError("let y = then").message).toBe("'then' isn't supported yet.");
    expect(parseError("[:]").message).toBe("Maps aren't supported yet.");
    expect(parseError('["a": 1]').message).toBe("Maps aren't supported yet.");
    expect(parseError("resize(img, width: 800)").message).toBe(
      "Named arguments and type annotations aren't supported yet.",
    );
    expect(parseError("f(a: Int) = a").message).toContain("type annotations aren't supported yet");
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
