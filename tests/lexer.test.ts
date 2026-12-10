import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TideError } from "../src/errors.js";
import { tokenize, type Token } from "../src/lexer.js";
import { EXAMPLES_DIR, listExamples } from "./run.js";

/** Tokens as short strings, e.g. "name:x", "op:+", "⏎". Easy to compare. */
function kinds(source: string): string[] {
  return tokenize(source).map(show);
}

function show(token: Token): string {
  if (token.kind === "newline") return "⏎";
  if (token.kind === "eof") return "eof";
  return `${token.kind}:${token.text}`;
}

function lexError(source: string): TideError {
  try {
    tokenize(source);
  } catch (error) {
    if (error instanceof TideError) return error;
    throw error;
  }
  throw new Error("expected a lexer error");
}

describe("lexer", () => {
  it("lexes a simple statement", () => {
    expect(kinds("let total = price * 2")).toEqual([
      "keyword:let",
      "name:total",
      "op:=",
      "name:price",
      "op:*",
      "int:2",
      "eof",
    ]);
  });

  it("knows the logic words and keywords", () => {
    expect(kinds("if ready and not done or forced")).toEqual([
      "keyword:if",
      "name:ready",
      "keyword:and",
      "keyword:not",
      "name:done",
      "keyword:or",
      "name:forced",
      "eof",
    ]);
  });

  it("prefers the longest operator", () => {
    expect(kinds("7 // 2 == 3 != 4 <= 5 >= 6 => 7 ?? 8")).toEqual([
      "int:7",
      "op://",
      "int:2",
      "op:==",
      "int:3",
      "op:!=",
      "int:4",
      "op:<=",
      "int:5",
      "op:>=",
      "int:6",
      "op:=>",
      "int:7",
      "op:??",
      "int:8",
      "eof",
    ]);
  });

  it("reads numbers with underscores and decimals", () => {
    expect(kinds("1_000_000 3.14 0.5")).toEqual(["int:1_000_000", "decimal:3.14", "decimal:0.5", "eof"]);
  });

  it("treats a dot after a number as a property access when no digit follows", () => {
    expect(kinds("items[1].name")).toEqual(["name:items", "op:[", "int:1", "op:]", "op:.", "name:name", "eof"]);
  });

  it("rejects a letter straight after a number", () => {
    expect(lexError("3abc").message).toBe("A number can't have a letter right after it.");
    expect(lexError("1e5").hint).toContain("2 * x");
  });

  it("reports a closing bracket with nothing to close", () => {
    expect(lexError("x)").message).toBe("This ) doesn't close anything.");
  });

  it("rejects badly placed underscores", () => {
    expect(lexError("1__000").message).toContain("isn't a valid number");
    expect(lexError("1_").message).toContain("isn't a valid number");
  });

  it("skips # comments and keeps ## doc comments", () => {
    expect(kinds("# a comment\n## Adds two numbers\nx # trailing")).toEqual(["doc:Adds two numbers", "name:x", "eof"]);
  });

  describe("newlines", () => {
    it("ends statements at a new line, collapsing blank lines", () => {
      expect(kinds("a\n\n\nb\n")).toEqual(["name:a", "⏎", "name:b", "eof"]);
    });

    it("continues a line that ends with an operator or comma", () => {
      expect(kinds("1 +\n2")).toEqual(["int:1", "op:+", "int:2", "eof"]);
      expect(kinds("f(a,\nb)")).toEqual(["name:f", "op:(", "name:a", "op:,", "name:b", "op:)", "eof"]);
    });

    it("continues when the next line starts with and, or, then or a dot", () => {
      expect(kinds("a\n  and b")).toEqual(["name:a", "keyword:and", "name:b", "eof"]);
      expect(kinds("a\n  or b")).toEqual(["name:a", "keyword:or", "name:b", "eof"]);
      expect(kinds("a\n  then b")).toEqual(["name:a", "keyword:then", "name:b", "eof"]);
      expect(kinds("a\n  .length")).toEqual(["name:a", "op:.", "name:length", "eof"]);
    });

    it("ignores newlines inside ( ) and [ ] but not inside { }", () => {
      expect(kinds("[\n1,\n2\n]")).toEqual(["op:[", "int:1", "op:,", "int:2", "op:]", "eof"]);
      expect(kinds("{\na\nb\n}")).toEqual(["op:{", "name:a", "⏎", "name:b", "⏎", "op:}", "eof"]);
    });

    it("skips comments when deciding whether a line continues", () => {
      expect(kinds("a # note\n# more\n  and b")).toEqual(["name:a", "keyword:and", "name:b", "eof"]);
    });
  });

  describe("strings", () => {
    const parts = (source: string) => tokenize(source)[0].parts!;

    it("splits interpolation into text and expression tokens", () => {
      const p = parts('"Hi, {name}!"');
      expect(p[0]).toEqual({ kind: "text", text: "Hi, " });
      expect(p[1].kind).toBe("expr");
      expect(p[1].kind === "expr" && p[1].tokens.map(show)).toEqual(["name:name"]);
      expect(p[2]).toEqual({ kind: "text", text: "!" });
    });

    it("handles escapes, including \\{ for a literal brace", () => {
      expect(parts('"a\\{b\\n\\t\\"\\\\"')).toEqual([{ kind: "text", text: 'a{b\n\t"\\' }]);
    });

    it("handles nested strings and braces inside interpolation", () => {
      const p = parts('"x {"y {1}"} z"');
      expect(p).toHaveLength(3);
      const inner = p[1].kind === "expr" ? p[1].tokens[0] : undefined;
      expect(inner?.kind).toBe("string");
    });

    it("trims indentation in multi-line strings", () => {
      const source = 'let s = """\n    one\n      two\n    """';
      expect(tokenize(source)[3].parts).toEqual([{ kind: "text", text: "one\n  two" }]);
    });

    it("handles multi-line string edge cases", () => {
      const text = (source: string) => tokenize(source)[0].parts;
      expect(text('"""   \n\tone\n\t\ttwo\n\t"""')).toEqual([{ kind: "text", text: "one\n\ttwo" }]); // tabs, spaces after """
      expect(text('"""\n\n"""')).toEqual([]); // only blank lines
      expect(text('"""\n  a \\""" b\n  """')).toEqual([{ kind: "text", text: 'a """ b' }]); // escaped quote
      expect(text('"""\n  hi {name}\n  """')?.[1]).toMatchObject({ kind: "expr" });
    });

    it("reports mistakes in multi-line strings", () => {
      expect(lexError('"""text"""').message).toContain("Start the text on the line after");
      const atEnd = lexError('let s = """');
      expect(atEnd.message).toContain("never closed");
      expect(atEnd.incomplete).toBe(true);
      expect(lexError('"""\nno end').incomplete).toBe(true);
    });

    it("reports {…} in a string that isn't closed", () => {
      expect(lexError('"{1').message).toBe("This {…} in a string is never closed.");
      expect(lexError('"{1\n}"').message).toBe("A {…} in a string has to close on the same line.");
    });

    it("reports unclosed strings, empty braces and unknown escapes", () => {
      expect(lexError('"oops').message).toBe("This string is never closed.");
      expect(lexError('"a {} b"').message).toContain("empty");
      expect(lexError('"\\q"').message).toContain("Unknown escape");
    });
  });

  describe("friendly errors", () => {
    it("explains symbols from other languages", () => {
      expect(lexError("a && b").message).toContain("'and'");
      expect(lexError("a || b").message).toContain("'or'");
      expect(lexError("!done").message).toContain("'not'");
      expect(lexError("'hi'").message).toContain("double quotes");
      expect(lexError("x = 1;").message).toContain("semicolons");
      expect(lexError("a @ b").message).toBe("Tide doesn't understand the character '@' here.");
      expect(lexError("a & b").span.length).toBe(1);
      expect(lexError("a && b").span.length).toBe(2);
    });

    it("reports mismatched and unclosed brackets", () => {
      expect(lexError("(1]").message).toContain("doesn't match");
      const unclosed = lexError("if x {\n  print(1)");
      expect(unclosed.message).toContain("never closed");
      expect(unclosed.incomplete).toBe(true);
      expect(unclosed.span).toMatchObject({ line: 1, column: 6 });
    });
  });

  it("lexes every example file", async () => {
    for (const example of await listExamples()) {
      const source = await readFile(join(EXAMPLES_DIR, example), "utf8");
      // Error examples may fail on purpose; all others must lex cleanly.
      if (example.startsWith("errors")) continue;
      expect(() => tokenize(source), example).not.toThrow();
    }
  });
  it("stops strings nested too deeply inside each other's {…}", () => {
    let source = "1";
    for (let i = 0; i < 200; i++) source = `"{${source}}"`;
    expect(() => tokenize(source)).not.toThrow();
    const error = lexError(`"{${source}}"`);
    expect(error.message).toBe("This string is nested too deeply (more than 200 strings inside each other's {…}).");
    expect(error.hint).toBe("Split it into steps, giving each part a name: let part = …");
  });
  it("refuses hidden characters that change how code is shown", () => {
    // U+202E is "right-to-left override": "# \u202E } ;" could display as a
    // harmless comment while hiding what really follows it.
    const error = lexError('let a = 1\nprint("ok") # \u202E sneaky');
    expect(error.message).toBe(
      "This code has a hidden character (U+202E) that can make it look different from what it does.",
    );
    expect(error.span).toEqual({ line: 2, column: 15, length: 1 });
    expect(error.hint).toBe("Delete it. If the code was copied from somewhere, check what it really says.");
    for (const code of [0x202a, 0x202b, 0x202c, 0x202d, 0x2066, 0x2067, 0x2068, 0x2069]) {
      const hidden = String.fromCharCode(code);
      expect(lexError(`"a${hidden}b"`).message, code.toString(16)).toContain("hidden character");
    }
    // Other non-ASCII text is fine in strings and comments.
    expect(() => tokenize('print("héllo 👋🏽 שלום") # café')).not.toThrow();
  });
});
