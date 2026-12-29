// The public face of the Tide core: everything a host program (the CLI,
// Tidepool, the tests) needs, with the whole pipeline in one function.
//
//   source text → tokenize → parse → find the files it uses → check → Interpreter.run → output via the Host

import { check } from "./checker.js";
import { TideError, formatError } from "./errors.js";
import type { Host } from "./host.js";
import { readProgram } from "./files.js";
import { Interpreter, type InterpreterOptions, type TestResult } from "./interpreter.js";
import type { Value } from "./values.js";

export { check, type CheckOptions, type Finding } from "./checker.js";
export { TideError, formatError } from "./errors.js";
export { explain, explainLine, formatLine, formatProgram, type LineExplanation } from "./explain.js";
export { readProgram } from "./files.js";
export { format } from "./format.js";
export type { Files, Host } from "./host.js";
export { Interpreter, type InterpreterOptions, type TestResult } from "./interpreter.js";
export { tokenize, type Token } from "./lexer.js";
export { parse, parseSource } from "./parser.js";
export { display, repr, type Value } from "./values.js";
export { VERSION } from "./version.js";

export interface RunOptions {
  host: Host;
  /** Shown in error messages, like "hello.tide". */
  fileName?: string;
  /** Reuse an interpreter to keep variables between runs (the REPL does). */
  interpreter?: Interpreter;
  interpreterOptions?: InterpreterOptions;
  /**
   * Look for mistakes before running (see src/checker.ts). It does by
   * default, except when an interpreter is reused, as in the REPL: the
   * checker would only see the new code, not the names made before it.
   */
  check?: boolean;
}

export type RunResult = { ok: true; value: Value } | { ok: false; error: TideError; message: string };

/**
 * Runs Tide source code. Output goes to `host.print`. A Tide error (a typo,
 * `items[0]`, …) doesn't throw: it comes back as `{ ok: false, message }`
 * with the friendly message ready to show. Anything else that throws is a
 * bug in Tide itself, so it's allowed to propagate.
 *
 * A mistake the checker finds on a line that's sure to run stops the
 * program before it starts, so nothing is printed or asked first. Only the
 * first is given, like any error; `tide check` shows everything it finds.
 */
export async function run(source: string, options: RunOptions): Promise<RunResult> {
  const interpreter = options.interpreter ?? new Interpreter(options.host, options.interpreterOptions);
  try {
    const program = await readProgram(source, { files: options.host.files, fileName: options.fileName });
    if (options.check ?? !options.interpreter) {
      const mistake = check(program).find((finding) => finding.kind === "stops");
      if (mistake) throw mistake.error;
    }
    const value = await interpreter.run(program);
    return { ok: true, value };
  } catch (error) {
    if (error instanceof TideError) {
      return { ok: false, error, message: formatError(error, source, options.fileName) };
    }
    throw error;
  }
}

export type TestRunResult =
  { ok: true; report: string; passed: boolean } | { ok: false; error: TideError; message: string };

/**
 * What `tide test` does: runs the program, then each of its `test` blocks,
 * and gives back a report to show. `passed` is true when there was at
 * least one test and every test passed. An error in the program itself
 * (outside any test) comes back as `{ ok: false }`, like `run`.
 */
export async function runTests(source: string, options: RunOptions): Promise<TestRunResult> {
  const interpreter = new Interpreter(options.host, options.interpreterOptions);
  const ran = await run(source, { check: true, ...options, interpreter });
  if (!ran.ok) return ran;
  const results = await interpreter.runTests();
  return {
    ok: true,
    report: formatTestResults(results, source, options.fileName),
    passed: results.length > 0 && results.every((r) => r.error === null),
  };
}

/**
 * One line per test, a full error message under each failing one, and a
 * count at the end:
 *
 *   ✅ "adds numbers"
 *   ❌ "4 is even"
 *      Error E220 on line 7, column 3 in evens.tide
 *      assert is_even(4) == true, but is_even(4) gave false.
 *      …
 *
 *   1 of 2 tests pass.
 */
export function formatTestResults(results: TestResult[], source: string, fileName = "main.tide"): string {
  if (results.length === 0) {
    return `No tests in ${fileName}. Add one like this:\n  test "adds numbers" { assert add(2, 3) == 5 }`;
  }
  const lines: string[] = [];
  for (const { name, error } of results) {
    lines.push(`${error ? "❌" : "✅"} "${name}"`);
    if (error) {
      // Indented under its test; blank lines stay blank, with no spaces.
      for (const line of formatError(error, source, fileName).split("\n")) lines.push(line === "" ? "" : "   " + line);
    }
  }
  lines.push("", countPassed(results.filter((r) => r.error === null).length, results.length));
  return lines.join("\n");
}

/** The last line of a report: "All 4 tests pass." or "2 of 4 tests pass." */
export function countPassed(passed: number, total: number): string {
  if (passed < total) return `${passed} of ${total} ${total === 1 ? "test passes" : "tests pass"}.`;
  return total === 1 ? "The test passes." : `All ${total} tests pass.`;
}
