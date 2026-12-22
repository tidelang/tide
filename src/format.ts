// `tide fmt`: rewrites code in Tide's one official style.
//
// The syntax tree isn't enough to do this. It has forgotten the comments,
// the extra brackets and whether you wrote 1000 or 1_000, and a formatter
// must never lose any of those. So this works on the tokens instead, plus
// the text between them, which is only ever spaces, new lines and comments.
//
// It follows Go's gofmt: your line breaks stay where you put them, and only
// the space around and between things changes. In Tide a new line can end a
// statement, so never adding or removing one (except blank lines) is also
// what keeps a program's meaning the same.
//
// SPEC-GAP: fmt-style — the spec asks for one official style without saying
// what it is. The choices are the ones the spec's own examples make: two
// spaces per level, one space around operators, comments lined up. Long
// lines aren't split, and names aren't changed to snake_case, since renaming
// something can break the code that uses it.

import { tokenize, type Token } from "./lexer.js";
import { parse } from "./parser.js";

const INDENT = "  ";

const NO_SPACE_BEFORE = new Set([")", "]", ",", ":", ".", "?"]);
const NO_SPACE_AFTER = new Set(["(", "[", "."]);
const OPENERS = new Set(["(", "[", "{"]);
const CLOSERS = new Set([")", "]", "}"]);

/** Words with a `{` block later in the same statement. */
const BLOCK_WORDS = new Set(["if", "while", "for", "repeat", "match"]);

/** One line of the result. A blank line has no code and no comment. */
interface Line {
  indent: number;
  code: string;
  comment: string;
}

/** The code in Tide's style. Throws a TideError, like running it would, if the code can't be read. */
export function format(source: string): string {
  const tokens = tokenize(source);
  parse(tokens); // so broken code gets its usual friendly error, not a guess at what was meant
  const lines = new Formatter(source, tokens).lines();
  // A file made on Windows keeps its line endings.
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  return lines.map((line) => line + newline).join("");
}

class Formatter {
  private readonly result: Line[] = [];
  /** The open brackets, innermost last, each with the indent its closing bracket goes back to. */
  private readonly brackets: { indent: number }[] = [];
  /** Block words like `if` still waiting for their `{`. */
  private readonly waiting: { indent: number; depth: number }[] = [];
  /** Where each line of the source starts, to turn a token's line and column into a position. */
  private readonly lineStarts: number[] = [0];

  constructor(
    private readonly source: string,
    private readonly tokens: Token[],
  ) {
    for (let i = 0; i < source.length; i++) if (source[i] === "\n") this.lineStarts.push(i + 1);
  }

  lines(): string[] {
    let previous: Token | null = null;
    let previousIsMinusSign = false;
    let end = 0; // where the previous token ended
    let statementEnded = false;

    for (const token of this.tokens) {
      // `##` comments are tokens, but they're found with the other comments, between tokens.
      if (token.kind === "doc") continue;
      if (token.kind === "newline") {
        statementEnded = true;
        continue;
      }
      const start = this.lineStarts[token.line - 1] + token.column - 1;
      const between = this.source.slice(end, start);
      end = start + token.length;

      // `-` is a minus sign (-5) unless there's a value before it to subtract from (a - 5).
      const afterValue = previous !== null && !statementEnded && endsValue(previous);
      const isMinusSign = token.text === "-" && !afterValue;

      if (previous === null || token.kind === "eof" || between.includes("\n")) {
        const continues =
          previous !== null && !statementEnded && token.kind !== "eof" && continuesLine(previous, token);
        this.startLine(token, previous, between, continues);
      } else if (!previousIsMinusSign && needsSpace(previous, token)) {
        this.currentLine().code += " ";
      }
      if (token.kind === "eof") break;
      this.currentLine().code += token.text;
      this.trackBrackets(token, previous);

      previous = token;
      previousIsMinusSign = isMinusSign;
      statementEnded = false;
    }

    alignComments(this.result);
    return this.result.map(({ indent, code, comment }) =>
      code + comment === "" ? "" : INDENT.repeat(indent) + code + comment,
    );
  }

  /** Writes the comments and blank lines before `token`, then begins its line. */
  private startLine(token: Token, previous: Token | null, between: string, continues: boolean): void {
    const pieces = between.split("\n").map((piece) => piece.trim());
    // What's left on the previous token's line can only be a comment.
    if (previous !== null) this.currentLine().comment = pieces.shift()!;
    // The last piece is the space before the token, or, at the end of the
    // file, maybe a comment with no new line after it.
    if (token.kind !== "eof") pieces.pop();

    // One blank line is enough between things, and none at the edges of a block or the file.
    const kept = pieces.filter((piece, i) => piece !== "" || (i > 0 && pieces[i - 1] !== ""));
    if (pieces[0] === "" && previous !== null && !OPENERS.has(previous.text)) kept.unshift("");
    const closes = CLOSERS.has(token.text);
    if (kept.at(-1) === "" && (closes || token.kind === "eof")) kept.pop();

    const inside = this.brackets.length > 0 ? this.brackets.at(-1)!.indent + 1 : 0;
    const indent = continues ? inside + 1 : inside;
    for (const comment of kept) this.result.push({ indent, code: "", comment });
    if (token.kind !== "eof") this.result.push({ indent: closes ? inside - 1 : indent, code: "", comment: "" });
  }

  private trackBrackets(token: Token, previous: Token | null): void {
    const { indent } = this.currentLine();
    const depth = this.brackets.length;
    if (BLOCK_WORDS.has(token.text)) this.waiting.push({ indent, depth });
    if (CLOSERS.has(token.text)) this.brackets.pop();
    if (!OPENERS.has(token.text)) return;
    // When a condition runs over several lines, its block still lines up
    // with the `if`, not with the condition's last line. (In `x with { … }`
    // the braces belong to the condition, so they don't count.)
    const word = this.waiting.at(-1);
    if (token.text === "{" && previous?.text !== "with" && word?.depth === depth) {
      this.waiting.pop();
      this.brackets.push({ indent: word.indent });
    } else {
      this.brackets.push({ indent });
    }
  }

  private currentLine(): Line {
    return this.result[this.result.length - 1];
  }
}

/** Whether a value can end with this token, so that a `(`, `[` or `-` after it belongs to the value. */
function endsValue(token: Token): boolean {
  if (token.kind === "op") return CLOSERS.has(token.text);
  if (token.kind === "keyword") return token.text === "true" || token.text === "false" || token.text === "none";
  return true; // a name, a number or a string
}

/** Whether a line starting with `token` is the rest of the line before, so it's indented once more. */
function continuesLine(previous: Token, token: Token): boolean {
  return !OPENERS.has(previous.text) && previous.text !== "," && !CLOSERS.has(token.text);
}

/** Whether a space goes between two tokens on the same line. */
function needsSpace(previous: Token, token: Token): boolean {
  if (NO_SPACE_BEFORE.has(token.text) || NO_SPACE_AFTER.has(previous.text)) return false;
  if (previous.text === "{" && token.text === "}") return false;
  // total(cart) and cart[1], but `in [1, 2]` and `not (a or b)`.
  if (token.text === "(" || token.text === "[") return !endsValue(previous);
  return true;
}

/** Lines up the comments at the ends of neighbouring lines, one space after the longest. */
function alignComments(lines: Line[]): void {
  // The last line only, since a """ string puts several in one piece of code.
  const width = (line: Line) => [...line.code.slice(line.code.lastIndexOf("\n") + 1)].length;
  const hasBoth = (line: Line | undefined) => line !== undefined && line.code !== "" && line.comment !== "";
  let first = 0;
  while (first < lines.length) {
    let next = first + 1;
    if (hasBoth(lines[first])) {
      while (hasBoth(lines[next]) && lines[next].indent === lines[first].indent) next++;
      const group = lines.slice(first, next);
      const longest = Math.max(...group.map(width));
      for (const line of group) line.comment = " ".repeat(longest - width(line) + 1) + line.comment;
    }
    first = next;
  }
}
