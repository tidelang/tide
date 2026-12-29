// Challenges: small exercises on the docs site, checked by hidden tests
// ("Challenges" in the spec). Each is one ordinary Tide file in
// challenges/, so `tide test` can check it in a terminal too:
//
//   ## Even or odd                             the title
//   ## Write `is_even(n)`, giving `true` …     the task
//
//   is_even(n) = false                         the starting code
//
//   test "7 is odd" { … }                      the tests, always last
//
// The site shows everything but the tests. Check runs what the learner
// wrote, then the tests, and says how each one went.

import { TideError, formatError, type SourceFile } from "./errors.js";
import { parseFile } from "./files.js";
import { countPassed, run, type RunOptions, type TestRunResult } from "./index.js";
import { Interpreter } from "./interpreter.js";

export interface Challenge {
  title: string;
  /** What to do, a paragraph at a time. Code in it is between `backticks`. */
  task: string[];
  /** The code the learner starts with. */
  starter: string;
  /** The `test` blocks, which the learner doesn't see. */
  tests: string;
}

/** Takes a challenge's file apart. The mistakes it reports are ones in the file, for whoever is writing it. */
export function readChallenge(text: string): Challenge {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const codeStart = lines.findIndex((line) => !line.startsWith("##"));
  const testStart = lines.findIndex((line) => line.startsWith('test "'));
  if (testStart === -1) throw new Error("A challenge needs test blocks, after its starting code.");
  const [title, ...task] = lines.slice(0, codeStart).map((line) => line.slice(2).trim());
  if (!title || task.length === 0) throw new Error("A challenge starts with ## lines: its title, then its task.");
  return {
    title,
    // An empty ## line starts a new paragraph.
    task: task
      .join("\n")
      .trim()
      .split(/\n\n+/)
      .map((paragraph) => paragraph.replaceAll("\n", " ")),
    starter: lines.slice(codeStart, testStart).join("\n").trim(),
    tests: lines.slice(testStart).join("\n").trim(),
  };
}

/**
 * Runs a learner's code, then a challenge's tests, and reports on each.
 *
 * The two are read separately, not joined into one program. Joined, a
 * forgotten `}` in the learner's code would swallow the tests, and the error
 * would point into code they never wrote. The tests run in the same
 * interpreter, so they see the learner's names, as the REPL sees what was
 * typed before.
 */
export async function checkChallenge(code: string, tests: string, options: RunOptions): Promise<TestRunResult> {
  const interpreter = new Interpreter(options.host, options.interpreterOptions);
  const ran = await run(code, { check: true, ...options, interpreter });
  if (!ran.ok) return ran;

  // Marking the tests as another file is how the report tells their errors from the learner's.
  const hidden: SourceFile = { path: "the tests", source: tests };
  const program = parseFile(hidden);
  await interpreter.run(program);
  // The learner may have written tests too. Those come first, and don't count.
  const results = (await interpreter.runTests()).slice(-program.statements.length);

  const lines: string[] = [];
  let shown = "";
  for (const { name, error } of results) {
    if (!error) {
      lines.push(`✅ "${name}"`);
    } else if (error.span.file === hidden) {
      // The problem shows in the test itself, as with a wrong answer: one
      // line says what was compared.
      lines.push(`❌ "${name}": ${error.message}${error.hint ? ` ${error.hint}` : ""}`);
    } else {
      // The learner's own code stopped with an error. It's shown in full, as
      // when they press Run, but once: the same mistake often stops every test.
      const message = formatError(withoutHiddenCalls(error, hidden), code, options.fileName);
      if (message === shown) {
        lines.push(`❌ "${name}": it stopped with the same error.`);
      } else {
        lines.push(`❌ "${name}"`, ...message.split("\n").map((line) => (line === "" ? "" : `   ${line}`)));
        shown = message;
      }
    }
  }
  const passed = results.filter(({ error }) => error === null).length;
  lines.push("", countPassed(passed, results.length));
  return { ok: true, report: lines.join("\n"), passed: passed === results.length };
}

/** The same error without the call that came from a test, since the learner can't see that line. */
function withoutHiddenCalls(error: TideError, hidden: SourceFile): TideError {
  const copy = error.copy();
  while (copy.calls.at(-1)?.from.file === hidden) copy.calls.pop();
  return copy;
}
