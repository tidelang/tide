// Runs Tide example programs and captures their output, for the tests.
//
// Each examples/<name>.tide has an examples/<name>.out holding exactly what
// the program should print, followed by the friendly error message if it is
// supposed to fail. An optional examples/<name>.in holds the answers to
// input(), one per line; prompts aren't part of the output, as in the docs.
// Examples in examples/tests/ run the way `tide test` does: the program,
// then its test report. Running this file directly rewrites every .out file
// from the current output (review the diff before committing!):
//
//   npm run examples:update

import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check as checkProgram, readProgram, run, runTests, type Host } from "../src/index.js";
import { systemClock } from "../hosts/clock.js";
import { MemoryFiles } from "../hosts/memory-files.js";
import { NodeFiles } from "../hosts/node-files.js";
import type { Clock, NoAnswer, ProgramFile, WebPage } from "../src/host.js";

export const EXAMPLES_DIR = fileURLToPath(new URL("../examples/", import.meta.url));

/** Where the docs site serves the files in site/public/data/, which examples fetch. */
export const DATA_URL = "https://tidelang.github.io/tide/data/";
const DATA_DIR = fileURLToPath(new URL("../site/public/data/", import.meta.url));

/**
 * A Host that keeps output in memory, answers input() from a list, and has
 * a fake clock, fake dice, pretend files and a fake web, so tests are instant, repeatable
 * and offline.
 */
export class MemoryHost implements Host {
  readonly output: string[] = [];
  readonly prompts: string[] = [];
  readonly fetched: string[] = [];
  /** The fake clock, in milliseconds since the host was made. */
  now = 0;
  private timers: { at: number; order: number; resolve: () => void }[] = [];
  private made = 0;
  private ticking = false;

  constructor(
    private readonly answers: string[] = [],
    private readonly pages: Record<string, WebPage> = {},
    readonly files = new MemoryFiles(),
    readonly args: readonly string[] = [],
  ) {}

  print(text: string): void {
    this.output.push(text);
  }

  async input(prompt: string): Promise<string | null> {
    this.prompts.push(prompt);
    return this.answers.shift() ?? null;
  }

  /**
   * Fake waiting: the clock jumps straight to the next timer. It only jumps
   * once everything that can run has run (a setTimeout of 0 comes after all
   * pending promise work), so tasks see time pass in the right order.
   */
  wait(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      this.timers.push({ at: this.now + milliseconds, order: this.made++, resolve });
      if (!this.ticking) {
        this.ticking = true;
        setTimeout(() => this.tick(), 0);
      }
    });
  }

  private tick(): void {
    this.timers.sort((a, b) => a.at - b.at || a.order - b.order);
    const next = this.timers.shift()!;
    this.now = next.at;
    next.resolve();
    if (this.timers.length > 0) setTimeout(() => this.tick(), 0);
    else this.ticking = false;
  }

  /**
   * The fake web: pages given to the constructor, then the docs site's
   * data files (read synchronously, so the fake clock stays in order).
   * localhost isn't allowed, as in the real one. Anything else can't be
   * reached, like an address that doesn't exist.
   */
  async fetch(url: string): Promise<WebPage> {
    this.fetched.push(url);
    const page = this.pages[url];
    if (page) return page;
    if (url.startsWith(DATA_URL)) {
      const file = join(DATA_DIR, url.slice(DATA_URL.length));
      return existsSync(file) ? { status: 200, text: readFileSync(file, "utf8") } : { status: 404, text: "Not found" };
    }
    if (url.startsWith("http://localhost")) {
      const blocked: NoAnswer = Object.assign(new Error("it's on your own computer"), {
        blocked: true,
        hint: "Allow it",
      });
      throw blocked;
    }
    throw new Error("no connection, or the address doesn't exist");
  }

  /** The time zone the fake computer is in. */
  zone = "Africa/Johannesburg";

  /**
   * The fake clock starts at 2:30 in the afternoon on 23 December 2026 in
   * Johannesburg, which is two hours ahead of UTC all year. The zones are
   * the real ones, from the computer.
   */
  readonly clock: Clock = {
    ...systemClock,
    now: () => Date.UTC(2026, 11, 23, 12, 30) + this.now,
    zone: () => this.zone,
  };

  private seed = 2026;

  /**
   * Fake dice: numbers that look random but are the same for every new
   * host, so an example that rolls dice always has the same .out. (Each
   * number is worked out from the last one: a "linear congruential
   * generator", with the constants of the classic MINSTD.)
   */
  random(): number {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }
}

/** Programs that run fine, with a mistake the checker finds on a line they never reach. */
export const NEVER_REACHED = "# never reached";

/**
 * Runs Tide source and returns everything it printed, plus any error
 * message. With `tests`, it runs the way `tide test` does, and the test
 * report comes after the program's output.
 *
 * The program runs without the checker, so the interpreter's own errors are
 * tested too. Then the checker looks at the same program: if the program
 * ran without an error, the checker must find nothing. That makes every
 * program in the tests a check for false alarms.
 */
export async function runToText(
  source: string,
  fileName: string,
  answers: string[] = [],
  tests = false,
  check = false,
  files = new MemoryFiles(),
): Promise<string> {
  const host = new MemoryHost(answers, {}, files);
  const options = { host, fileName, check };
  const result = tests ? await runTests(source, options) : await run(source, options);
  if (result.ok && !source.includes(NEVER_REACHED)) {
    const alarms = checkProgram(await readProgram(source, { files, fileName })).map(({ error }) => error.message);
    if (alarms.length > 0) throw new Error(`This program runs, but the checker says: ${alarms.join(" ")}\n\n${source}`);
  }
  const lines = [...host.output];
  if (!result.ok) lines.push(result.message);
  else if ("report" in result) lines.push(result.report);
  return lines.length === 0 ? "" : lines.join("\n") + "\n";
}

/**
 * A program in several files, written as one text: what's after a line like
 * `# shapes.tide` is that file, and what's before the first is the program.
 */
export function splitFiles(text: string): { source: string; files: MemoryFiles } {
  const [source, ...parts] = text.split(/^# (\S+\.tide)\n/m);
  const files: Record<string, string> = {};
  for (let i = 0; i < parts.length; i += 2) files[parts[i]] = parts[i + 1];
  return { source, files: new MemoryFiles(files) };
}

/** Pretend files, except that `use` finds the real programs beside an example. */
class ExampleFiles extends MemoryFiles {
  constructor(private readonly folder: string) {
    super();
  }

  override program(path: string, from: string | null): Promise<ProgramFile> {
    return new NodeFiles(this.folder, [EXAMPLES_DIR]).program(path, from);
  }
}

/** Every .tide file under examples/, as paths relative to it. */
export async function listExamples(dir = EXAMPLES_DIR): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((entry) => entry.endsWith(".tide")).sort();
}

export async function runExample(relativePath: string): Promise<string> {
  const source = await readFile(join(EXAMPLES_DIR, relativePath), "utf8");
  const answers = await readFile(join(EXAMPLES_DIR, relativePath.replace(/\.tide$/, ".in")), "utf8").then(
    (text) => text.split(/\r?\n/).slice(0, -1),
    () => [],
  );
  const files = new ExampleFiles(dirname(join(EXAMPLES_DIR, relativePath)));
  return runToText(source, basename(relativePath), answers, relativePath.split(/[\\/]/)[0] === "tests", true, files);
}

// `tsx tests/run.ts` regenerates the .out files.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const example of await listExamples()) {
    const output = await runExample(example);
    await writeFile(join(EXAMPLES_DIR, example.replace(/\.tide$/, ".out")), output);
    console.log(`updated ${example.replace(/\.tide$/, ".out")}`);
  }
}
