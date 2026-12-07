// The public face of the Tide core: everything a host program (the CLI,
// Tidepool, the tests) needs, with the whole pipeline in one function.
//
//   source text → tokenize → parse → Interpreter.run → output via the Host

import { TideError, formatError } from "./errors.js";
import type { Host } from "./host.js";
import { Interpreter, type InterpreterOptions } from "./interpreter.js";
import { tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import type { Value } from "./values.js";

export { TideError, formatError } from "./errors.js";
export type { Host } from "./host.js";
export { Interpreter, type InterpreterOptions } from "./interpreter.js";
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
}

export type RunResult = { ok: true; value: Value } | { ok: false; error: TideError; message: string };

/**
 * Runs Tide source code. Output goes to `host.print`. A Tide error (a typo,
 * `items[0]`, …) doesn't throw: it comes back as `{ ok: false, message }`
 * with the friendly message ready to show. Anything else that throws is a
 * bug in Tide itself, so it's allowed to propagate.
 */
export async function run(source: string, options: RunOptions): Promise<RunResult> {
  const interpreter = options.interpreter ?? new Interpreter(options.host, options.interpreterOptions);
  try {
    const program = parse(tokenize(source));
    const value = await interpreter.run(program);
    return { ok: true, value };
  } catch (error) {
    if (error instanceof TideError) {
      return { ok: false, error, message: formatError(error, source, options.fileName) };
    }
    throw error;
  }
}
