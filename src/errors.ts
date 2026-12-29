// Friendly errors.
//
// Every stage of Tide (lexer, parser, checker, interpreter) reports problems by
// throwing a TideError. A TideError knows *where* the problem is (a Span),
// has a permanent code (like E201, explained in src/explanations.ts) and can
// carry a hint. `formatError` turns it into the message the user sees:
//
//   Error E201 on line 3, column 7 in unknown_name.tide
//   Unknown name 'totl'.
//
//     3 | print(totl)
//       |       ^^^^
//
//   Hint: Did you mean 'total'?
//   More: tide explain E201
//
// Keeping the location separate from the text means the CLI, the REPL and
// Tidepool can all show the same error in their own way.

import type { ErrorCode } from "./explanations.js";

/** A place in the source code. Lines and columns start at 1, like editors show them. */
export interface Span {
  line: number;
  column: number;
  /** How many characters to underline. Always at least 1 when shown. */
  length: number;
  /** The file it's in, for one the program uses. Left out for the program's own. */
  file?: SourceFile;
}

/** A file that a program uses (see src/files.ts): its path, as errors show it, and its code. */
export interface SourceFile {
  path: string;
  source: string;
}

/** One function call that was running when an error happened. */
export interface CallStep {
  /** The function, as messages name it: "'average'", or "The function given to map". */
  who: string;
  /** Where it was called from. */
  from: Span;
}

export class TideError extends Error {
  /**
   * The calls that led to the error, innermost first. The interpreter adds
   * one each time the error leaves a function on its way out, so nothing
   * has to be recorded while a program runs well.
   */
  readonly calls: CallStep[] = [];

  constructor(
    /** The error's permanent code, like E201 (see src/explanations.ts). */
    public readonly code: ErrorCode,
    message: string,
    public readonly span: Span,
    public readonly hint?: string,
    /**
     * True when the error only happened because the code ended too early,
     * like an unclosed `{` or a line ending in `+`. The REPL uses this to ask
     * for another line instead of showing an error.
     */
    public readonly incomplete = false,
  ) {
    super(message);
    this.name = "TideError";
  }

  /**
   * The same error with its own list of calls. A failed task hands its
   * error to everyone who reads `.result`, and each reader's calls differ.
   */
  copy(): TideError {
    return this.withCallsOf(new TideError(this.code, this.message, this.span, this.hint, this.incomplete));
  }

  protected withCallsOf<E extends TideError>(copy: E): E {
    // A loop, not push(...this.calls): there can be 10,000 calls.
    for (const step of this.calls) copy.calls.push(step);
    return copy;
  }
}

/**
 * An *expected* failure, like `int("abc")` or `input()` after the input has
 * ended: something that can go wrong even in a correct program. The spec
 * calls these errors-as-values: `int(text) else err { … }` catches one
 * right where it happens and gets it as a value. Without an `else`, it
 * stops the program like any error.
 *
 * Bugs (`items[0]`, dividing by zero) are plain TideErrors, and `else`
 * never catches them: a bug should be fixed, not handled.
 */
export class TideFailure extends TideError {
  constructor(code: ErrorCode, message: string, span: Span, hint?: string) {
    super(code, message, span, hint);
    this.name = "TideFailure";
  }

  override copy(): TideFailure {
    return this.withCallsOf(new TideFailure(this.code, this.message, this.span, this.hint));
  }
}

/** Builds the full, human-friendly message for an error, or for a warning from the checker (its `label`). */
export function formatError(error: TideError, source: string, fileName?: string, label = "Error"): string {
  const { line, column, length, file } = error.span;
  const shownName = file?.path ?? fileName;
  const where = `${label} ${error.code} on line ${line}, column ${column}` + (shownName ? ` in ${shownName}` : "");
  const lines = [where, error.message];

  const sourceLine = (file?.source ?? source).split(/\r?\n/)[line - 1];
  if (sourceLine !== undefined) {
    const gutter = String(line);
    const pad = " ".repeat(gutter.length);
    // Copy tabs from the source line so the ^ lines up even when the code
    // is indented with tabs.
    const before = sourceLine.slice(0, column - 1).replace(/[^\t]/g, " ");
    // Never underline past the end of the line (a span can cover several lines).
    const available = Math.max(1, sourceLine.length - (column - 1));
    const carets = "^".repeat(Math.max(1, Math.min(length, available)));
    lines.push("", `  ${gutter} | ${sourceLine}`, `  ${pad} | ${before}${carets}`);
  }

  if (error.calls.length > 0) lines.push("", ...formatCalls(error, fileName));
  if (error.hint) lines.push("", `Hint: ${error.hint}`);
  // The code leads to the longer story: what went wrong, why, and a fix.
  lines.push(`More: tide explain ${error.code}`);
  return lines.join("\n");
}

/** A long list of calls shows this many from the start and from the end. */
const FIRST_CALLS = 6;
const LAST_CALLS = 3;

/**
 * How the program got to an error, innermost call first:
 *
 *   'average' was called from line 6.
 *   'report' was called from line 9.
 *
 * Inside a function, the place where the problem shows is often not the line
 * to fix, so the calls that led there follow the code. The same call many
 * times in a row (a function calling itself) is one line, and a long list is
 * cut in the middle. A call from another file than the error's says which.
 */
function formatCalls({ calls, span }: TideError, fileName = "your code"): string[] {
  const runs: { step: CallStep; times: number }[] = [];
  for (const step of calls) {
    const last = runs.at(-1)?.step;
    const { line, file } = step.from;
    if (last && last.who === step.who && last.from.line === line && last.from.file === file) runs.at(-1)!.times++;
    else runs.push({ step, times: 1 });
  }
  const lines = runs.map(({ step, times }) => {
    const often = times === 1 ? "" : `, ${times.toLocaleString("en-US")} times in a row`;
    const { line, file } = step.from;
    const where = file === span.file ? "" : ` of ${file?.path ?? fileName}`;
    return `${step.who} was called from line ${line}${where}${often}.`;
  });
  const hidden = runs.slice(FIRST_CALLS, -LAST_CALLS);
  // Hiding a single line would only swap it for another.
  if (hidden.length <= 1) return lines;
  const count = hidden.reduce((total, { times }) => total + times, 0);
  return [
    ...lines.slice(0, FIRST_CALLS),
    `… ${count.toLocaleString("en-US")} more calls …`,
    ...lines.slice(-LAST_CALLS),
  ];
}

// ---------------------------------------------------------------------------
// "Did you mean …?" suggestions
// ---------------------------------------------------------------------------

/**
 * Edit distance: the fewest single-character changes that turn `a` into
 * `b`, where a change is inserting, deleting or replacing a character, or
 * swapping two neighbouring characters. Counting a swap as one change
 * (the "Damerau" part) matters because swapped letters are the most common
 * typo: "lenght" -> "length" and "rnu" -> "run" are each 1.
 */
export function editDistance(a: string, b: string): number {
  // Dynamic programming: d[i][j] is the distance between the first i
  // characters of a and the first j characters of b.
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // swapped neighbours
      }
    }
  }
  return d[a.length][b.length];
}

/**
 * Picks the candidate closest to `name`, or undefined if nothing is close
 * enough to be a likely typo. Longer names are allowed more mistakes.
 */
export function closestName(name: string, candidates: Iterable<string>): string | undefined {
  const limit = name.length <= 3 ? 1 : name.length <= 6 ? 2 : 3;
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    if (candidate === name) continue;
    // A difference only in capitals ("True" vs "true") is the likeliest typo of all.
    const distance = candidate.toLowerCase() === name.toLowerCase() ? 0.5 : editDistance(name, candidate);
    if (distance <= limit && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** "Did you mean 'x'?" or undefined, ready to use as a hint. */
export function didYouMean(name: string, candidates: Iterable<string>): string | undefined {
  const match = closestName(name, candidates);
  return match === undefined ? undefined : `Did you mean '${match}'?`;
}

/** "2 values", "up to 2 values", "1 or 2 values", "1 to 3 values": how many a function takes. */
export function countRange(least: number, most: number): string {
  if (least === most) return countValues(most);
  if (least === 0) return `up to ${countValues(most)}`;
  return `${least} ${most === least + 1 ? "or" : "to"} ${most} values`;
}

/** "no values", "1 value", "3 values" */
export function countValues(n: number): string {
  return n === 0 ? "no values" : n === 1 ? "1 value" : `${n} values`;
}
