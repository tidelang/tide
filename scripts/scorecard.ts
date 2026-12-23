// The scorecard: can an AI agent write correct Tide from the guide alone?
//
//   npm run scorecard -- setup           makes a folder outside this repository, with a folder per task
//   npm run scorecard -- grade <folder>  runs what the agents wrote, and scores it
//
// In between, one fresh agent does each task: `/scorecard` in Claude Code
// starts them (.claude/skills/scorecard/SKILL.md). This script never starts
// an agent, so it costs nothing to run. docs/agents.md has the results.
//
// A task is a folder in scorecard/: TASK.md says what to write, given/in
// holds the files the agent gets, and given/out what its program must give:
// output.txt for what it prints (a * fits anything), and any files it
// makes. unseen/ is the same with other data, which the agent never sees,
// so a program can't pass by fitting only its example. A stdin.txt beside in/
// is typed into the program as it runs. solution.tide is a
// program that works: tests/scorecard.test.ts runs it, so a change to Tide
// that breaks a task or an answer is noticed for free.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const TASKS_DIR = join(ROOT, "scorecard");
const GUIDE = join(ROOT, "skills", "tide", "SKILL.md");

/** The built `tide` command, as words after `node`. */
const TIDE = [join(ROOT, "dist", "cli", "tide.js")];

/** The tasks that ask for `test` blocks, and how many at least. */
const TESTS_WANTED = new Map([["bank", 3]]);

/** The share of first drafts that must be right. Agents vary from run to run, so a few may need a second try. */
const FIRST_DRAFTS_NEEDED = 0.8;

/** A program that takes longer than this is stuck. */
const PATIENCE_MS = 20_000;

export async function listTasks(): Promise<string[]> {
  const entries = await readdir(TASKS_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort();
}

/** What an agent is told. It works for any agent or model, not only Claude. */
function instructions(task: string): string {
  return `# A trial of the guide to Tide

Tide is a programming language. This trial measures how well its guide teaches it, so please keep to these rules:

- Work only in this folder. Your only sources about Tide are GUIDE.md and what the \`tide\` command prints. Don't read its repository, a website or other folders. If you already hold notes about Tide, don't rely on them.
- Don't start other agents. Don't change GUIDE.md or the files you were given. Never use --allow or --allow-web.

## Steps

1. Read GUIDE.md, and the task below.
2. Write your whole first attempt to first.tide BEFORE you run any \`tide\` command. Never change first.tide after that.
3. Copy it to program.tide. Check, run and fix program.tide until it does the task. In this folder, \`tide\` is: node "${TIDE[0]}"
4. Report briefly: how often you changed program.tide and what each change fixed (with error codes), what the guide got wrong or left out, and what you had to guess.

## The task

${task.trim()}
`;
}

/** Makes a folder for each task, holding only what the agent may see. */
export async function setup(folder: string): Promise<void> {
  for (const task of await listTasks()) {
    const place = join(folder, task);
    await mkdir(place, { recursive: true });
    await cp(GUIDE, join(place, "GUIDE.md"));
    await writeFile(join(place, "START.md"), instructions(await readFile(join(TASKS_DIR, task, "TASK.md"), "utf8")));
    const given = join(TASKS_DIR, task, "given", "in");
    if (existsSync(given)) await cp(given, place, { recursive: true });
  }
}

/** Runs `tide`, and gives everything it printed. */
function runTide(tide: string[], args: string[], cwd: string, typed = ""): Promise<{ ok: boolean; printed: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...tide, ...args], { cwd, timeout: PATIENCE_MS });
    // A program that never reads what's typed can end before it has arrived.
    child.stdin.on("error", () => {});
    child.stdin.end(typed);
    let printed = "";
    child.stdout.on("data", (text) => (printed += text));
    child.stderr.on("data", (text) => (printed += text));
    child.on("error", reject);
    child.on("close", (code) => resolve({ ok: code === 0, printed: printed.replaceAll("\r\n", "\n") }));
  });
}

/** True if the text is what's wanted, where a * in what's wanted fits anything on its line. */
function fits(text: string, wanted: string): boolean {
  const lines = text.trimEnd().split("\n");
  const patterns = wanted.replaceAll("\r\n", "\n").trimEnd().split("\n");
  const same = (line: string, pattern: string) => {
    const [start, ...rest] = pattern.split("*");
    return rest.length === 0 ? line === pattern : line.startsWith(start) && line.length > start.length;
  };
  return lines.length === patterns.length && patterns.every((pattern, i) => same(lines[i], pattern));
}

/** JSON can be laid out in different ways and still be right. */
function sameJson(got: string, want: string): boolean {
  try {
    return JSON.stringify(JSON.parse(got)) === JSON.stringify(JSON.parse(want));
  } catch {
    return false;
  }
}

/** Runs one program on its own copy of some data. Gives what's wrong, or null. */
async function problemWith(program: string, task: string, data: "given" | "unseen", tide: string[]) {
  const place = await mkdtemp(join(tmpdir(), "tide-grade-"));
  try {
    const [given, wanted] = ["in", "out"].map((side) => join(TASKS_DIR, task, data, side));
    if (existsSync(given)) await cp(given, place, { recursive: true });
    await cp(program, join(place, "program.tide"));
    const typed = await readFile(join(TASKS_DIR, task, data, "stdin.txt"), "utf8").catch(() => "");
    const { ok, printed } = await runTide(tide, ["run", "program.tide"], place, typed);
    if (!ok) return `it stops on the ${data} data:\n${printed.trim()}`;
    for (const file of await readdir(wanted)) {
      const want = await readFile(join(wanted, file), "utf8");
      if (file === "output.txt") {
        if (!fits(printed, want))
          return `wrong output on the ${data} data:\n${printed.trim()}\nwanted:\n${want.trim()}`;
        continue;
      }
      const got = await readFile(join(place, file), "utf8").catch(() => null);
      const right = got !== null && (file.endsWith(".json") ? sameJson(got, want) : fits(got, want));
      if (!right) return `${file} is wrong on the ${data} data`;
    }
    const tests = TESTS_WANTED.get(task);
    if (tests) {
      const report = await runTide(tide, ["test", "program.tide"], place);
      const passed = report.printed.split("\n").filter((line) => line.startsWith("✅")).length;
      if (!report.ok || passed < tests) return `it needs ${tests} tests that pass:\n${report.printed.trim()}`;
    }
    return null;
  } finally {
    await rm(place, { recursive: true, force: true });
  }
}

export interface Grade {
  task: string;
  /** What's wrong with the first draft and with the finished program: null if it's right. */
  first: string | null;
  finished: string | null;
}

/** Scores every task in a folder that `setup` made. */
export async function grade(folder: string, tide = TIDE): Promise<Grade[]> {
  const score = async (task: string, file: string) => {
    const program = join(folder, task, file);
    if (!existsSync(program)) return `there's no ${file}`;
    for (const data of ["given", "unseen"] as const) {
      if (!existsSync(join(TASKS_DIR, task, data))) continue;
      const problem = await problemWith(program, task, data, tide);
      if (problem) return problem;
    }
    return null;
  };
  return Promise.all(
    (await listTasks()).map(async (task) => {
      const [first, finished] = await Promise.all([score(task, "first.tide"), score(task, "program.tide")]);
      return { task, first, finished };
    }),
  );
}

/** Every finished program must be right, and nearly every first draft. */
export function passes(grades: Grade[]): boolean {
  const firsts = grades.filter(({ first }) => first === null).length;
  return firsts >= grades.length * FIRST_DRAFTS_NEEDED && grades.every(({ finished }) => finished === null);
}

async function main([command, folder]: string[]): Promise<number> {
  if (command === "setup") {
    const place = folder ?? (await mkdtemp(join(tmpdir(), "tide-scorecard-")));
    await setup(place);
    console.log(
      `Ready in ${place}\nGive each folder to a fresh agent: "Read START.md in <folder> and do what it says."`,
    );
    for (const task of await listTasks()) console.log(`  ${join(place, task)}`);
    return 0;
  }
  if (command !== "grade" || !folder) {
    console.error("Usage: npm run scorecard -- setup [folder], then npm run scorecard -- grade <folder>");
    return 1;
  }
  const grades = await grade(folder);
  for (const { task, first, finished } of grades) {
    console.log(`${task}: first draft ${first ? "❌" : "✅"}, finished ${finished ? "❌" : "✅"}`);
    if (first) console.log(`  first draft: ${first.replaceAll("\n", "\n    ")}`);
    if (finished) console.log(`  finished: ${finished.replaceAll("\n", "\n    ")}`);
  }
  const count = (part: "first" | "finished") => grades.filter((each) => each[part] === null).length;
  console.log(
    `\nFirst drafts: ${count("first")} of ${grades.length}. Finished: ${count("finished")} of ${grades.length}.`,
  );
  console.log(passes(grades) ? "The scorecard passes." : "The scorecard doesn't pass.");
  return passes(grades) ? 0 : 1;
}

// Only when run as a command, not when the tests import it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
