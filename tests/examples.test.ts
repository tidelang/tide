// Every example program must print exactly what its .out file says.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLES_DIR, listExamples, runExample } from "./run.js";

const examples = await listExamples();

describe("examples", () => {
  it("finds the examples", () => {
    expect(examples.length).toBeGreaterThan(5);
  });

  for (const example of examples) {
    it(example, async () => {
      const outPath = join(EXAMPLES_DIR, example.replace(/\.tide$/, ".out"));
      const expected = await readFile(outPath, "utf8").catch(() => {
        throw new Error(`Missing ${outPath}. Every example needs a .out file (npm run examples:update makes one).`);
      });
      expect(await runExample(example)).toBe(expected);
    });
  }
});
