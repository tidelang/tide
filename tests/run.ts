// Runs Tide example programs and captures their output, for the tests.
//
// Each examples/<name>.tide has an examples/<name>.out holding exactly what
// the program should print, followed by the friendly error message if it is
// supposed to fail. Running this file directly rewrites every .out file from
// the current output (review the diff before committing!):
//
//   npm run examples:update

import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, type Host } from "../src/index.js";

export const EXAMPLES_DIR = fileURLToPath(new URL("../examples/", import.meta.url));

/** A Host that keeps output in memory and answers input() from a list. */
export class MemoryHost implements Host {
  readonly output: string[] = [];
  readonly prompts: string[] = [];

  constructor(private readonly answers: string[] = []) {}

  print(text: string): void {
    this.output.push(text);
  }

  async input(prompt: string): Promise<string | null> {
    this.prompts.push(prompt);
    return this.answers.shift() ?? null;
  }
}

/** Runs Tide source and returns everything it printed, plus any error message. */
export async function runToText(source: string, fileName: string): Promise<string> {
  const host = new MemoryHost();
  const result = await run(source, { host, fileName });
  const lines = [...host.output];
  if (!result.ok) lines.push(result.message);
  return lines.length === 0 ? "" : lines.join("\n") + "\n";
}

/** Every .tide file under examples/, as paths relative to it. */
export async function listExamples(dir = EXAMPLES_DIR): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((entry) => entry.endsWith(".tide")).sort();
}

export async function runExample(relativePath: string): Promise<string> {
  const source = await readFile(join(EXAMPLES_DIR, relativePath), "utf8");
  return runToText(source, basename(relativePath));
}

// `tsx tests/run.ts` regenerates the .out files.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const example of await listExamples()) {
    const output = await runExample(example);
    await writeFile(join(EXAMPLES_DIR, example.replace(/\.tide$/, ".out")), output);
    console.log(`updated ${example.replace(/\.tide$/, ".out")}`);
  }
}
