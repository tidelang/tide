// Colours Tide code for Tidepool's editor, as you type.
//
// Why not just run the lexer? The lexer is strict on purpose: at the first
// mistake it stops and explains it, which is right for running code. But
// code being typed is almost never finished. Type `print("hi` and the lexer
// rejects the whole program until the quote is closed, so every colour
// would vanish while you type.
//
// So this is a second, forgiving reader. It reads words the same way the
// lexer does (it shares the lexer's keywords and its rules for names,
// numbers, strings and comments), but it never stops: whatever it can't
// make sense of is just left plain. tests/highlight.test.ts checks that on
// finished programs it agrees with the lexer about every token.
//
// The result is a list of pieces that, joined together, are exactly the
// source text, each with the kind of word it is. The kinds are the rows of
// the "Syntax highlighting" table in the spec.
//
// SPEC-GAP: forgiving-highlighter — the spec says Tidepool highlights with Tide's own lexer; the lexer stops at the first error, so a forgiving highlighter that shares its rules does it instead.

import { isDigit, isNameStart, KEYWORDS } from "./lexer.js";

export type HighlightKind =
  | "plain" // names, operators, punctuation
  | "keyword" // let, if, for, and, …
  | "pipeline" // then
  | "function" // `total` in `total(items) = …`
  | "string" // "Coffee"
  | "interpolation" // {name} inside a string
  | "value" // true, false, none, and numbers
  | "comment" // # note
  | "doc"; // ## Adds two numbers

export interface Piece {
  text: string;
  kind: HighlightKind;
}

const VALUE_WORDS = new Set(["true", "false", "none"]);

/**
 * A name is a function definition when its parameters and then `=` or `{`
 * follow on the same line: `add(a, b) = …` or `greet(name) {`. The `=` must
 * not be part of `==` or `=>`. This is the same rule as the TextMate grammar.
 */
const DEFINITION_AFTER_NAME = /\([^()\n]*\)[ \t]*(?:=(?![=>])|\{)/y;

export function highlight(source: string): Piece[] {
  const highlighter = new Highlighter(source);
  highlighter.code(false);
  return highlighter.pieces;
}

class Highlighter {
  readonly pieces: Piece[] = [];
  private pos = 0;

  constructor(private readonly source: string) {}

  /**
   * Reads code until the end of the source. Inside a string's `{…}`
   * (`inside` is true) it stops before the `}` that closes it, or at the end
   * of the line, since the lexer needs a `{…}` to close on its own line.
   */
  code(inside: boolean): void {
    // In a {…}, the plain parts take the interpolation colour.
    const plain = inside ? "interpolation" : "plain";
    // Braces opened inside the {…}, so `"{f({x})}"` doesn't end early.
    let braces = 0;
    while (this.pos < this.source.length) {
      const start = this.pos;
      const ch = this.source[start];
      if (inside) {
        if (ch === "\n" || (ch === "}" && braces === 0)) return;
        if (ch === "{") braces++;
        if (ch === "}") braces--;
      }
      if (ch === "#") {
        this.skipToEndOfLine();
        this.add(start, this.source.startsWith("##", start) ? "doc" : "comment");
      } else if (ch === '"') {
        this.string();
      } else if (isDigit(ch)) {
        this.number();
        this.add(start, "value");
      } else if (isNameStart(ch)) {
        this.word(inside, plain);
      } else {
        this.pos++;
        this.add(start, plain);
      }
    }
  }

  /** A string: text, escapes and `{…}` parts. An unfinished one ends at the end of its line ("…") or of the source ("""…"""). */
  private string(): void {
    const triple = this.source.startsWith('"""', this.pos);
    const quote = triple ? '"""' : '"';
    let start = this.pos;
    this.pos += quote.length;
    while (this.pos < this.source.length) {
      const ch = this.source[this.pos];
      if (this.source.startsWith(quote, this.pos)) {
        this.pos += quote.length;
        break;
      }
      if (ch === "\n" && !triple) break;
      if (ch === "\\" && this.pos + 1 < this.source.length && this.source[this.pos + 1] !== "\n") {
        // An escape like \" or \{: its second character doesn't end the string or start a {…}.
        this.pos += 2;
      } else if (ch === "{") {
        this.add(start, "string");
        this.punctuation();
        this.code(true);
        if (this.source[this.pos] === "}") this.punctuation();
        start = this.pos;
      } else {
        this.pos++;
      }
    }
    this.add(start, "string");
  }

  /** The `{` or `}` around an interpolation. */
  private punctuation(): void {
    this.pos++;
    this.add(this.pos - 1, "interpolation");
  }

  /** Digits and underscores, then a decimal part only if a digit follows the dot, as in the lexer. */
  private number(): void {
    const digits = () => {
      while (isDigit(this.peek()) || this.peek() === "_") this.pos++;
    };
    digits();
    if (this.peek() === "." && isDigit(this.peek(1))) {
      this.pos++;
      digits();
    }
  }

  private word(inside: boolean, plain: HighlightKind): void {
    const start = this.pos;
    while (isNameStart(this.peek()) || isDigit(this.peek())) this.pos++;
    const word = this.source.slice(start, this.pos);
    let kind = plain;
    if (word === "then") kind = "pipeline";
    else if (VALUE_WORDS.has(word)) kind = "value";
    else if (KEYWORDS.has(word)) kind = "keyword";
    else if (!inside && this.startsLine(start) && this.definitionFollows()) kind = "function";
    this.add(start, kind);
  }

  /** True if only spaces or tabs come before `start` on its line. */
  private startsLine(start: number): boolean {
    const lineStart = this.source.lastIndexOf("\n", start - 1) + 1;
    return /^[ \t]*$/.test(this.source.slice(lineStart, start));
  }

  private definitionFollows(): boolean {
    DEFINITION_AFTER_NAME.lastIndex = this.pos;
    return DEFINITION_AFTER_NAME.test(this.source);
  }

  private skipToEndOfLine(): void {
    while (this.pos < this.source.length && this.source[this.pos] !== "\n") this.pos++;
  }

  /** The character `offset` places ahead, or "" past the end. */
  private peek(offset = 0): string {
    return this.source[this.pos + offset] ?? "";
  }

  /** Adds the text from `start` to here as one piece, joining it to the last piece if that has the same kind. */
  private add(start: number, kind: HighlightKind): void {
    const text = this.source.slice(start, this.pos);
    if (text === "") return;
    const last = this.pieces.at(-1);
    if (last?.kind === kind) last.text += text;
    else this.pieces.push({ text, kind });
  }
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

/**
 * The TextMate scope each kind matches in `syntax/tide.tmLanguage.json`.
 * Looking colours up through these scopes means Tidepool takes its colours
 * from the same theme files as the code blocks on the docs site.
 */
export const HIGHLIGHT_SCOPES: Record<Exclude<HighlightKind, "plain">, string> = {
  keyword: "keyword.control.tide",
  pipeline: "keyword.control.pipeline.tide",
  function: "entity.name.function.tide",
  string: "string.quoted.double.tide",
  interpolation: "meta.interpolation.tide",
  value: "constant.numeric.tide",
  comment: "comment.line.number-sign.tide",
  doc: "comment.line.documentation.tide",
};

/** The parts of a theme file (`syntax/tide-dark.json`, `syntax/tide-light.json`) used here. */
export interface Theme {
  colors: { "editor.foreground": string; "editor.background": string };
  tokenColors: { scope: string[]; settings: { foreground?: string; fontStyle?: string } }[];
}

export interface Style {
  color: string;
  fontStyle?: string;
}

/** The colour and style a theme gives `scope`. */
export function styleForScope(theme: Theme, scope: string): Style {
  // TextMate's rule: a selector like `keyword` matches `keyword.control.tide`
  // and everything else that starts with `keyword.`; when several match,
  // the longest (most specific) selector wins.
  let best: { length: number; style: Style } | null = null;
  for (const rule of theme.tokenColors) {
    for (const selector of rule.scope) {
      const matches = scope === selector || scope.startsWith(selector + ".");
      if (matches && (best === null || selector.length > best.length)) {
        const style: Style = { color: rule.settings.foreground ?? theme.colors["editor.foreground"] };
        if (rule.settings.fontStyle) style.fontStyle = rule.settings.fontStyle;
        best = { length: selector.length, style };
      }
    }
  }
  return best?.style ?? { color: theme.colors["editor.foreground"] };
}

/** The colour and style of every kind of word in a theme. */
export function themeStyles(theme: Theme): Record<HighlightKind, Style> {
  const styles = { plain: { color: theme.colors["editor.foreground"] } } as Record<HighlightKind, Style>;
  for (const [kind, scope] of Object.entries(HIGHLIGHT_SCOPES)) {
    styles[kind as HighlightKind] = styleForScope(theme, scope);
  }
  return styles;
}
