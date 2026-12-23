// Stage 1: the lexer turns source text into tokens.
//
// A token is one meaningful "word" of the program: a number, a name, a
// keyword, an operator like `+` or `//`, a string, or the end of a line.
// Working with tokens instead of raw characters lets the parser think about
// grammar ("a value, then an operator, then a value") instead of spelling.
//
//   let total = price * 2        →   let · total · = · price · * · 2 · ⏎
//
// Three jobs make this lexer more than a simple splitter:
//
// 1. String interpolation. Every string can contain `{expr}`. The lexer lexes
//    the code inside the braces right away, so a string token carries a list
//    of parts: plain text and little token lists for the parser to read.
// 2. Newlines. A new line ends a statement, *except* when the line clearly
//    continues (see `continuesAfter` / `continuesBefore` below). Deciding that
//    here means the parser only ever sees newlines that really end something.
// 3. Friendly errors for symbols people bring from other languages
//    (`&&`, `!`, single quotes, semicolons).

import { TideError, type Span } from "./errors.js";
import type { ErrorCode } from "./explanations.js";

export type TokenKind =
  | "int" // 42, 1_000_000
  | "decimal" // 3.14
  | "string" // "Hello, {name}!"
  | "name" // total, items, print
  | "keyword" // let, if, and, …
  | "op" // + - * / // == ( ) { } …
  | "newline" // the end of a statement
  | "doc" // ## doc comment (kept for future docs tooling; the parser skips it)
  | "eof"; // end of the input

/** A piece of a string: literal text, or the tokens of a `{…}` expression. */
export type StringPart = { kind: "text"; text: string } | { kind: "expr"; tokens: Token[]; span: Span };

export interface Token {
  kind: TokenKind;
  /** The exact text: the keyword, the operator, the digits, or the raw string with quotes. */
  text: string;
  line: number;
  column: number;
  length: number;
  /** Only on string tokens. */
  parts?: StringPart[];
}

/**
 * Words with special meaning. These are the keywords from the spec's syntax
 * highlighting table plus `in`, `to` and `until`, which the loops and ranges
 * need, `break` and `continue` to leave a loop or a round of it early, `with` for record copies, `assert` for tests, and `start` and
 * `together` for tasks. `use` is reserved now so it can't be used as a
 * name, even though the parser doesn't support it yet.
 */
// prettier-ignore
export const KEYWORDS = new Set([
  "let", "var", "if", "else", "while", "repeat", "for", "in", "to", "until",
  "and", "or", "not", "true", "false", "none",
  "match", "return", "break", "continue", "type", "use", "test", "assert", "then", "with",
  "start", "together",
]);

// Longest first, so `//` wins over `/` and `==` over `=`.
// prettier-ignore
const OPERATORS = [
  "//", "==", "!=", "<=", ">=", "=>", "??",
  "+", "-", "*", "/", "%", "<", ">", "=", "?", ".", ",", ":",
  "(", ")", "[", "]", "{", "}",
];

/**
 * A line that ends with one of these keeps going on the next line, because
 * the statement obviously isn't finished: `let total = price +` ⏎ `tax`.
 * (The spec: "ends with an operator, comma or open bracket".)
 */
// prettier-ignore
const continuesAfter = new Set([
  "+", "-", "*", "/", "//", "%", "==", "!=", "<", "<=", ">", ">=", "=", "=>", "??",
  ".", ",", ":", "(", "[", "{", "and", "or", "not", "then",
]);

/** A line that *starts* with one of these continues the line before it. */
const continuesBefore = new Set(["then", "and", "or", "."]);

const OPENERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/**
 * How deep code can nest: brackets, blocks, `-` and `not` in the parser, and
 * strings inside a string's `{…}` here. Both call themselves once per level,
 * and JavaScript's own call stack runs out somewhere past a few thousand;
 * stopping at 200 (about where Python stops too) gives a friendly message
 * instead of a crash.
 */
export const MAX_NESTING = 200;

/**
 * The Unicode "bidirectional" controls: invisible characters that change the
 * order text is *shown* in without changing what it is. Hidden in a comment
 * or a string, they can make code look like it does one thing while it
 * does another (the "Trojan Source" attack). Tide code gets shared between
 * learners, so these are refused anywhere in a program.
 */
const DIRECTION_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/;

export function tokenize(source: string): Token[] {
  return new Lexer(source).tokenizeAll();
}

class Lexer {
  private pos = 0;
  private line = 1;
  private column = 1;
  /** How many string `{…}` parts we're inside. */
  private interpolationDepth = 0;

  constructor(private readonly source: string) {}

  tokenizeAll(): Token[] {
    this.rejectDirectionControls();
    const tokens = this.lexTokens(false);
    tokens.push(this.makeToken("eof", "", this.line, this.column, 0));
    return tokens;
  }

  // -------------------------------------------------------------------------
  // The main loop
  // -------------------------------------------------------------------------

  /**
   * Lexes until the end of the input. When `inInterpolation` is true we are
   * inside `{…}` in a string, so we stop at the `}` that closes it instead.
   * Calling this recursively is what makes nested strings like
   * `"a {"b {c}"}"` just work.
   */
  private lexTokens(inInterpolation: boolean): Token[] {
    const tokens: Token[] = [];
    // Open brackets still waiting for their partner, innermost last.
    const brackets: Token[] = [];
    // We don't emit a newline the moment we see one: whether it ends the
    // statement can depend on the *next* token (`and`, `or`, `then`, `.`).
    let pendingNewline: Token | null = null;

    const push = (token: Token) => {
      if (pendingNewline) {
        const previous = lastCodeToken(tokens);
        const insideParensOrList = brackets.length > 0 && brackets[brackets.length - 1].text !== "{";
        const lineContinues =
          previous === undefined || // nothing before it: a blank line at the start
          (isOpOrKeyword(previous) && continuesAfter.has(previous.text)) ||
          (isOpOrKeyword(token) && continuesBefore.has(token.text)) ||
          // Inside ( ) and [ ] new lines are ignored, so a long list can end
          // with `]` on its own line even without a trailing comma. Inside
          // { } blocks they still count.
          insideParensOrList;
        if (!lineContinues) tokens.push(pendingNewline);
        pendingNewline = null;
      }
      tokens.push(token);
    };

    while (true) {
      const ch = this.peek();

      if (ch === "") {
        if (inInterpolation) {
          throw this.error("E101", "This {…} in a string is never closed.", "Add a } to end the expression.", 1, true);
        }
        break;
      }

      if (ch === " " || ch === "\t" || ch === "\r") {
        this.advance();
        continue;
      }

      if (ch === "\n") {
        if (inInterpolation) {
          throw this.error(
            "E104",
            "A {…} in a string has to close on the same line.",
            "Add a } before the end of the line.",
          );
        }
        pendingNewline ??= this.makeToken("newline", "\n", this.line, this.column, 1);
        this.advance();
        continue;
      }

      if (ch === "#") {
        const doc = this.lexComment();
        if (doc) tokens.push(doc); // doc comments don't affect newline handling
        continue;
      }

      if (isDigit(ch)) {
        push(this.lexNumber());
        continue;
      }

      if (isNameStart(ch)) {
        push(this.lexName());
        continue;
      }

      if (ch === '"') {
        push(this.lexString());
        continue;
      }

      const op = OPERATORS.find((candidate) => this.source.startsWith(candidate, this.pos));
      if (op === undefined) throw this.unknownCharacter(ch);

      const token = this.makeToken("op", op, this.line, this.column, op.length);

      if (op === "}" && inInterpolation && brackets.length === 0) {
        this.advance(); // the } that closes the interpolation
        return tokens;
      }

      const closes = op === ")" || op === "]" || op === "}";
      if (closes) {
        const opener = brackets[brackets.length - 1];
        if (opener === undefined) {
          throw this.error(
            "E102",
            `This ${op} doesn't close anything.`,
            "Remove it, or add the opening bracket it belongs to.",
          );
        }
        if (OPENERS[opener.text] !== op) {
          throw this.error(
            "E102",
            `This ${op} doesn't match the ${opener.text} on line ${opener.line}.`,
            `Close the ${opener.text} with ${OPENERS[opener.text]} first.`,
          );
        }
      }

      for (let i = 0; i < op.length; i++) this.advance();
      push(token);
      // Update the bracket stack only after push(), so a newline just before
      // a closing ] is still judged as being inside the brackets.
      if (op in OPENERS) brackets.push(token);
      if (closes) brackets.pop();
    }

    if (brackets.length > 0) {
      const open = brackets[brackets.length - 1];
      throw new TideError(
        "E101",
        `This ${open.text} is never closed.`,
        { line: open.line, column: open.column, length: 1 },
        `Add a matching ${OPENERS[open.text]}.`,
        true,
      );
    }
    // A trailing newline at the very end changes nothing, so it is dropped.
    return tokens;
  }

  // -------------------------------------------------------------------------
  // Comments, numbers and names
  // -------------------------------------------------------------------------

  /** Skips a `#` comment. Returns a token for `##` doc comments. */
  private lexComment(): Token | null {
    const line = this.line;
    const column = this.column;
    const start = this.pos;
    while (this.peek() !== "\n" && this.peek() !== "") this.advance();
    const text = this.source.slice(start, this.pos);
    if (!text.startsWith("##")) return null;
    return this.makeToken("doc", text.slice(2).trim(), line, column, text.length);
  }

  private lexNumber(): Token {
    const line = this.line;
    const column = this.column;
    const start = this.pos;
    let kind: TokenKind = "int";

    while (isDigit(this.peek()) || this.peek() === "_") this.advance();
    // A dot is a decimal point only when a digit follows: `1.5` is a decimal,
    // but in `items[1].name` the dot reads a property.
    if (this.peek() === "." && isDigit(this.peek(1))) {
      kind = "decimal";
      this.advance();
      while (isDigit(this.peek()) || this.peek() === "_") this.advance();
    }

    const text = this.source.slice(start, this.pos);
    if (!/^\d+(_\d+)*(\.\d+(_\d+)*)?$/.test(text)) {
      throw new TideError(
        "E103",
        `'${text}' isn't a valid number.`,
        { line, column, length: text.length },
        "Underscores go between digits, like 1_000_000.",
      );
    }
    if (isNameStart(this.peek())) {
      throw this.error(
        "E103",
        `A number can't have a letter right after it.`,
        "Put a space or an operator between them, like 2 * x.",
      );
    }
    return this.makeToken(kind, text, line, column, text.length);
  }

  private lexName(): Token {
    const line = this.line;
    const column = this.column;
    const start = this.pos;
    // Names use ASCII letters, digits and _ only, so two names that look
    // alike (Latin a, Cyrillic а) can never be different names.
    while (isNameStart(this.peek()) || isDigit(this.peek())) this.advance();
    const text = this.source.slice(start, this.pos);
    return this.makeToken(KEYWORDS.has(text) ? "keyword" : "name", text, line, column, text.length);
  }

  // -------------------------------------------------------------------------
  // Strings
  // -------------------------------------------------------------------------

  private lexString(): Token {
    const line = this.line;
    const column = this.column;
    const start = this.pos;
    const parts = this.source.startsWith('"""', this.pos) ? this.lexMultilineParts() : this.lexStringParts();
    const text = this.source.slice(start, this.pos);
    const token = this.makeToken("string", text, line, column, text.length);
    token.parts = parts;
    return token;
  }

  /** A normal "…" string, which must end on the line it starts on. */
  private lexStringParts(): StringPart[] {
    const openLine = this.line;
    const openColumn = this.column;
    this.advance(); // opening "
    const parts = new StringPartsBuilder();

    while (true) {
      const ch = this.peek();
      if (ch === "" || ch === "\n") {
        throw new TideError(
          "E101",
          "This string is never closed.",
          { line: openLine, column: openColumn, length: 1 },
          'Add a " at the end. For text over several lines, use """.',
        );
      }
      if (ch === '"') {
        this.advance();
        return parts.finish();
      }
      this.lexStringChar(parts);
    }
  }

  /**
   * A """…""" string over several lines.
   *
   * How indentation is trimmed (the spec's rule): text right after the
   * opening """ on the same line is not allowed, a closing """ on its own
   * line adds no final newline, and the smallest indentation of the
   * non-blank lines is removed from every line.
   */
  private lexMultilineParts(): StringPart[] {
    const openLine = this.line;
    const openColumn = this.column;
    for (let i = 0; i < 3; i++) this.advance();

    const unclosed = () =>
      new TideError(
        "E101",
        'This """ string is never closed.',
        { line: openLine, column: openColumn, length: 3 },
        'End it with """ on its own line.',
        true,
      );

    // Everything after the opening """ on its line must be blank.
    while (this.peek() === " " || this.peek() === "\t" || this.peek() === "\r") this.advance();
    if (this.peek() === "") throw unclosed();
    if (this.peek() !== "\n") {
      throw this.error("E104", 'Start the text on the line after the opening """.', 'Put a new line right after """.');
    }
    this.advance();

    // Find the closing """ (skipping escaped characters) to measure the indentation.
    let end = this.pos;
    while (end < this.source.length && !this.source.startsWith('"""', end)) {
      end += this.source[end] === "\\" ? 2 : 1;
    }
    if (end >= this.source.length) throw unclosed();
    const indents = this.source
      .slice(this.pos, end)
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => l.length - l.trimStart().length);
    const indent = indents.length > 0 ? Math.min(...indents) : 0;

    const parts = new StringPartsBuilder();
    let atLineStart = true;
    while (true) {
      if (atLineStart) {
        for (let i = 0; i < indent && (this.peek() === " " || this.peek() === "\t"); i++) this.advance();
        atLineStart = false;
      }
      // Can't happen today: the closing """ was found above, and a {…} that
      // runs to the end fails first with its own error. It stays as a guard
      // against an endless loop if that ever changes.
      /* v8 ignore next */
      if (this.peek() === "") throw unclosed();
      if (this.source.startsWith('"""', this.pos)) {
        for (let i = 0; i < 3; i++) this.advance();
        parts.trimClosingLine();
        return parts.finish();
      }
      if (this.peek() === "\n") {
        parts.addText("\n");
        this.advance();
        atLineStart = true;
        continue;
      }
      this.lexStringChar(parts);
    }
  }

  /** One character of string content: plain text, an escape, or a `{…}` expression. */
  private lexStringChar(parts: StringPartsBuilder): void {
    const ch = this.peek();

    if (ch === "\\") {
      const escapes: Record<string, string> = {
        n: "\n",
        t: "\t",
        '"': '"',
        "\\": "\\",
        "{": "{",
        // `\}` is accepted too, for symmetry with `\{`, though `}` never needs it.
        "}": "}",
      };
      const next = this.peek(1);
      if (!(next in escapes) || next === "") {
        throw this.error(
          "E104",
          `Unknown escape '\\${next}' in this string.`,
          'Tide knows \\n, \\t, \\", \\\\ and \\{. Write \\\\ for a backslash.',
          2,
        );
      }
      parts.addText(escapes[next]);
      this.advance();
      this.advance();
      return;
    }

    if (ch === "{") {
      const span = { line: this.line, column: this.column, length: 1 };
      this.advance();
      if (this.interpolationDepth >= MAX_NESTING) {
        throw new TideError(
          "E108",
          `This string is nested too deeply (more than ${MAX_NESTING} strings inside each other's {…}).`,
          span,
          "Split it into steps, giving each part a name: let part = …",
        );
      }
      this.interpolationDepth++;
      const tokens = this.lexTokens(true);
      this.interpolationDepth--;
      if (tokens.length === 0) {
        throw new TideError("E104", "This {} in a string is empty.", span, "To write a literal brace, use \\{.");
      }
      parts.addExpr(tokens, span);
      return;
    }

    parts.addText(ch);
    this.advance();
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private unknownCharacter(ch: string): TideError {
    const doubled = this.peek(1) === ch ? 2 : 1; // underline both characters of && and ||
    if (ch === "&")
      return this.error("E105", "Tide uses the word 'and' instead of &&.", "Write: if ready and done { … }", doubled);
    if (ch === "|")
      return this.error("E105", "Tide uses the word 'or' instead of ||.", "Write: if sunny or warm { … }", doubled);
    if (ch === "!") return this.error("E105", "Tide uses the word 'not' instead of !.", "Write: if not done { … }");
    if (ch === "'") return this.error("E105", "Strings use double quotes in Tide.", 'Write "like this".');
    if (ch === ";")
      return this.error(
        "E105",
        "Tide doesn't use semicolons.",
        "A new line ends a statement, so just start a new line.",
      );
    return this.error("E106", `Tide doesn't understand the character '${ch}' here.`);
  }

  private rejectDirectionControls(): void {
    const match = DIRECTION_CONTROLS.exec(this.source);
    if (!match) return;
    const linesBefore = this.source.slice(0, match.index).split("\n");
    const code = match[0].charCodeAt(0).toString(16).toUpperCase();
    throw new TideError(
      "E107",
      `This code has a hidden character (U+${code}) that can make it look different from what it does.`,
      { line: linesBefore.length, column: linesBefore[linesBefore.length - 1].length + 1, length: 1 },
      "Delete it. If the code was copied from somewhere, check what it really says.",
    );
  }

  private error(code: ErrorCode, message: string, hint?: string, length = 1, incomplete = false): TideError {
    return new TideError(code, message, { line: this.line, column: this.column, length }, hint, incomplete);
  }

  private makeToken(kind: TokenKind, text: string, line: number, column: number, length: number): Token {
    return { kind, text, line, column, length };
  }

  private peek(offset = 0): string {
    return this.source[this.pos + offset] ?? "";
  }

  private advance(): void {
    if (this.source[this.pos] === "\n") {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    this.pos++;
  }
}

/** Collects string parts, merging neighbouring text into one piece. */
class StringPartsBuilder {
  private parts: StringPart[] = [];
  private text = "";

  addText(text: string): void {
    this.text += text;
  }

  addExpr(tokens: Token[], span: Span): void {
    this.flush();
    this.parts.push({ kind: "expr", tokens, span });
  }

  /** For """ strings: drop the final newline and indentation before the closing """. */
  trimClosingLine(): void {
    this.text = this.text.replace(/\n[ \t]*$/, "");
  }

  finish(): StringPart[] {
    this.flush();
    return this.parts;
  }

  private flush(): void {
    if (this.text !== "") this.parts.push({ kind: "text", text: this.text });
    this.text = "";
  }
}

function lastCodeToken(tokens: Token[]): Token | undefined {
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].kind !== "doc") return tokens[i];
  }
  return undefined;
}

function isOpOrKeyword(token: Token): boolean {
  return token.kind === "op" || token.kind === "keyword";
}

// Exported for the highlighter (highlight.ts), so both read names and numbers the same way.
export function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

export function isNameStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}
