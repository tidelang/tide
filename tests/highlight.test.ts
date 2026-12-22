// The highlighter that colours Tidepool's editor (src/highlight.ts). The
// most important test is the first: on every finished program we have, it
// must agree with the real lexer about every token, so the colours always
// match what Tide actually reads.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  highlight,
  HIGHLIGHT_SCOPES,
  styleForScope,
  themeStyles,
  type HighlightKind,
  type Theme,
} from "../src/highlight.js";
import { KEYWORDS, tokenize, type Token } from "../src/lexer.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

async function filesIn(dir: string, extension: RegExp): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((name) => extension.test(name)).map((name) => join(dir, name));
}

/** Every finished program: the examples and the Tide blocks on the docs site. */
async function programs(): Promise<{ name: string; source: string }[]> {
  const found: { name: string; source: string }[] = [];
  for (const file of await filesIn(join(ROOT, "examples"), /\.tide$/)) {
    found.push({ name: file, source: (await readFile(file, "utf8")).replaceAll("\r\n", "\n") });
  }
  for (const file of await filesIn(join(ROOT, "site", "src", "content", "docs"), /\.mdx?$/)) {
    const text = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
    for (const block of text.matchAll(/^```tide\n([\s\S]*?)^```$/gm)) {
      found.push({ name: file, source: block[1] });
    }
  }
  return found;
}

/** The kind of every character of `source`, by its index. */
function kindsByIndex(source: string): HighlightKind[] {
  return highlight(source).flatMap((piece) => Array.from({ length: piece.text.length }, () => piece.kind));
}

/** What the highlighter should call a token the lexer found. */
function expectedKinds(token: Token, inside: boolean): HighlightKind[] {
  if (token.kind === "keyword") {
    if (token.text === "then") return ["pipeline"];
    return ["true", "false", "none"].includes(token.text) ? ["value"] : ["keyword"];
  }
  if (token.kind === "int" || token.kind === "decimal") return ["value"];
  if (token.kind === "string") return ["string"];
  if (token.kind === "doc") return ["doc"];
  if (token.kind === "name" && !inside) return ["plain", "function"];
  return [inside ? "interpolation" : "plain"];
}

/** Each lexer token, with whether it's inside a string's {…}. */
function* walk(tokens: Token[], inside = false): Generator<{ token: Token; inside: boolean }> {
  for (const token of tokens) {
    if (token.kind === "newline" || token.kind === "eof") continue;
    yield { token, inside };
    for (const part of token.parts ?? []) {
      if (part.kind === "expr") yield* walk(part.tokens, true);
    }
  }
}

describe("highlight agrees with the lexer", () => {
  it("on every example and every Tide block on the docs site", async () => {
    const all = await programs();
    let checked = 0;
    for (const { name, source } of all) {
      let tokens: Token[];
      try {
        tokens = tokenize(source);
      } catch {
        continue; // some examples are mistakes on purpose; the lexer has nothing to agree with
      }
      const kinds = kindsByIndex(source);
      const lineStarts = [0];
      for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStarts.push(i + 1);
      for (const { token, inside } of walk(tokens)) {
        const index = lineStarts[token.line - 1] + token.column - 1;
        // A string's own colour is checked at its opening quote; its {…} parts are checked token by token.
        const length = token.kind === "string" ? 1 : token.length;
        for (let i = index; i < index + length; i++) {
          const where = `${name}:${token.line}:${token.column} '${token.text}'`;
          expect(expectedKinds(token, inside), where).toContain(kinds[i]);
        }
        checked++;
      }
    }
    // Guards against the test silently checking nothing.
    expect(all.length).toBeGreaterThan(50);
    expect(checked).toBeGreaterThan(2000);
  });

  it("gives every keyword the lexer knows a keyword colour", () => {
    for (const word of KEYWORDS) {
      expect(["keyword", "pipeline", "value"]).toContain(highlight(word)[0].kind);
    }
  });
});

/** Highlights `source` and shows it compactly: each coloured piece as kind:text. */
function show(source: string): string[] {
  return highlight(source).map((piece) => (piece.kind === "plain" ? piece.text : `${piece.kind}:${piece.text}`));
}

describe("highlight", () => {
  it("joins back into exactly the source, for any input", () => {
    for (const source of ['print("a {b} c")\n', '"""\n  x {y}\n"""', "&& !x ; 'single'", "\\\\\\", "", "{}}{"]) {
      expect(
        highlight(source)
          .map((piece) => piece.text)
          .join(""),
      ).toBe(source);
    }
  });

  it("colours keywords, values, numbers and the pipeline word", () => {
    expect(show("let x = 1_000 + 3.14")).toEqual(["keyword:let", " x = ", "value:1_000", " + ", "value:3.14"]);
    expect(show("if ok and not done then show")).toEqual([
      "keyword:if",
      " ok ",
      "keyword:and",
      " ",
      "keyword:not",
      " done ",
      "pipeline:then",
      " show",
    ]);
    expect(show("x = none or true")).toEqual(["x = ", "value:none", " ", "keyword:or", " ", "value:true"]);
  });

  it("reads numbers like the lexer: a dot needs a digit after it", () => {
    expect(show("items[1].name")).toEqual(["items[", "value:1", "].name"]);
    expect(show("12ab")).toEqual(["value:12", "ab"]);
  });

  it("doesn't mistake keywords inside longer names", () => {
    expect(show("lettuce = format")).toEqual(["lettuce = format"]);
  });

  it("colours comments and doc comments to the end of the line", () => {
    expect(show('# note "not a string"\nx')).toEqual(['comment:# note "not a string"', "\nx"]);
    expect(show("## Adds two numbers\n")).toEqual(["doc:## Adds two numbers", "\n"]);
  });

  it("colours function names only where they are defined", () => {
    expect(show("add(a, b) = a + b")).toEqual(["function:add", "(a, b) = a + b"]);
    expect(show("  greet(name) {")).toEqual(["  ", "function:greet", "(name) {"]);
    expect(show("f(x: Int, y = 2) = x")).toEqual(["function:f", "(x: Int, y = ", "value:2", ") = x"]);
    expect(show("add(a, b): Int = a")).toEqual(["function:add", "(a, b): Int = a"]);
    // Calls and comparisons aren't definitions.
    expect(show("print(add(1, 2))")).toEqual(["print(add(", "value:1", ", ", "value:2", "))"]);
    expect(show("f(x) == 3")).toEqual(["f(x) == ", "value:3"]);
    expect(show("x = f(1) = 2")).toEqual(["x = f(", "value:1", ") = ", "value:2"]);
    expect(show("f(x)\n= 3")).toEqual(["f(x)\n= ", "value:3"]);
  });

  it("colours strings, escapes and {…} parts", () => {
    expect(show('"Hi, {name}!"')).toEqual(['string:"Hi, ', "interpolation:{name}", 'string:!"']);
    // Inside {…}, keywords, values and strings keep their own colours.
    expect(show('"{if ok { "yes" } else { 2 }}"')).toEqual([
      'string:"',
      "interpolation:{",
      "keyword:if",
      "interpolation: ok { ",
      'string:"yes"',
      "interpolation: } ",
      "keyword:else",
      "interpolation: { ",
      "value:2",
      "interpolation: }}",
      'string:"',
    ]);
    // An escaped quote or brace doesn't end the string or start a {…}.
    expect(show('"say \\"hi\\" \\{x} \\\\" + y')).toEqual(['string:"say \\"hi\\" \\{x} \\\\"', " + y"]);
  });

  it('colours a """…""" string over several lines', () => {
    expect(show('"""\n  Dear {name},\n"""\nx')).toEqual([
      'string:"""\n  Dear ',
      "interpolation:{name}",
      'string:,\n"""',
      "\nx",
    ]);
  });

  it("keeps colouring sensibly while code is half typed", () => {
    // An unclosed "…" string ends at the end of its line.
    expect(show('print("hi\nlet x = 1')).toEqual(["print(", 'string:"hi', "\n", "keyword:let", " x = ", "value:1"]);
    // An unclosed {…} ends at the end of its line too.
    expect(show('"a {b\nlet')).toEqual(['string:"a ', "interpolation:{b", "\n", "keyword:let"]);
    // An unclosed """ string runs to the end.
    expect(show('"""\nlet x')).toEqual(['string:"""\nlet x']);
    // A string or {…} cut off at the very end.
    expect(show('"{x}')).toEqual(['string:"', "interpolation:{x}"]);
    expect(show('"{')).toEqual(['string:"', "interpolation:{"]);
    // A backslash at the end of the source or of a line.
    expect(show('"a\\')).toEqual(['string:"a\\']);
    expect(show('"a\\\nlet')).toEqual(['string:"a\\', "\n", "keyword:let"]);
    // A stray } outside a string is just punctuation.
    expect(show("x }")).toEqual(["x }"]);
  });

  it("ends a # comment inside a {…} at the end of the line", () => {
    expect(show('"{x # note\ny')).toEqual(['string:"', "interpolation:{x ", "comment:# note", "\ny"]);
  });
});

describe("colours from the theme files", () => {
  const readTheme = async (name: string) => JSON.parse(await readFile(join(ROOT, "syntax", name), "utf8")) as Theme;

  it("match the spec's table in Tide Dark", async () => {
    const styles = themeStyles(await readTheme("tide-dark.json"));
    expect(styles.plain).toEqual({ color: "#D5DDE3" });
    expect(styles.keyword).toEqual({ color: "#93B4DE" });
    expect(styles.pipeline).toEqual({ color: "#5ED6C6", fontStyle: "bold" });
    expect(styles.function).toEqual({ color: "#E3C07E" });
    expect(styles.string).toEqual({ color: "#A9CF94" });
    expect(styles.interpolation).toEqual({ color: "#F0957F" });
    expect(styles.value).toEqual({ color: "#D3A6CB" });
    expect(styles.comment).toEqual({ color: "#7D8C98", fontStyle: "italic" });
    expect(styles.doc).toEqual({ color: "#98A6B1", fontStyle: "italic" });
  });

  it("match the spec's table in Tide Light", async () => {
    const styles = themeStyles(await readTheme("tide-light.json"));
    expect(styles.plain).toEqual({ color: "#24313A" });
    expect(styles.keyword).toEqual({ color: "#3D5A80" });
    expect(styles.pipeline).toEqual({ color: "#0B7A75", fontStyle: "bold" });
    expect(styles.function).toEqual({ color: "#9A6212" });
    expect(styles.string).toEqual({ color: "#4A7A43" });
    expect(styles.interpolation).toEqual({ color: "#B5472F" });
    expect(styles.value).toEqual({ color: "#8A4C7A" });
    expect(styles.comment).toEqual({ color: "#636D76", fontStyle: "italic" });
    expect(styles.doc).toEqual({ color: "#4F5A63", fontStyle: "italic" });
  });

  it("use scopes that the docs site's grammar really has", async () => {
    const grammar = await readFile(join(ROOT, "syntax", "tide.tmLanguage.json"), "utf8");
    for (const scope of Object.values(HIGHLIGHT_SCOPES)) {
      expect(grammar).toContain(`"name": "${scope}"`);
    }
    // The grammar's other scopes share a colour with one of ours.
    for (const theme of [await readTheme("tide-dark.json"), await readTheme("tide-light.json")]) {
      expect(styleForScope(theme, "keyword.operator.logical.tide")).toEqual(
        styleForScope(theme, HIGHLIGHT_SCOPES.keyword),
      );
      expect(styleForScope(theme, "constant.language.tide")).toEqual(styleForScope(theme, HIGHLIGHT_SCOPES.value));
      expect(styleForScope(theme, "string.quoted.triple.tide")).toEqual(styleForScope(theme, HIGHLIGHT_SCOPES.string));
    }
  });

  it("pick the most specific rule, the way TextMate does", () => {
    const theme: Theme = {
      colors: { "editor.foreground": "#000000", "editor.background": "#FFFFFF" },
      tokenColors: [
        { scope: ["keyword.control"], settings: { foreground: "#222222" } },
        { scope: ["keyword"], settings: { foreground: "#111111" } },
        { scope: ["comment"], settings: { fontStyle: "italic" } },
      ],
    };
    expect(styleForScope(theme, "keyword.control.tide")).toEqual({ color: "#222222" });
    expect(styleForScope(theme, "keyword.other.tide")).toEqual({ color: "#111111" });
    // `keywords` starts with `keyword` but isn't the same scope.
    expect(styleForScope(theme, "keywords.tide")).toEqual({ color: "#000000" });
    // A rule with only a font style keeps the plain colour.
    expect(styleForScope(theme, "comment.line.tide")).toEqual({ color: "#000000", fontStyle: "italic" });
  });
});
