// The error-code explanations (src/explanations.ts): each broken example
// must really give its code, and each fixed one must really run, so the
// stories never drift from what Tide does.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXPLANATIONS, findExplanation, formatExplanation, plain } from "../src/explanations.js";
import { check, parseSource, runTests } from "../src/index.js";
import { MemoryHost, splitFiles } from "./run.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Runs a program (and any tests in it) and gives back the code of the error it stops with, or null. */
async function codeOf(text: string): Promise<string | null> {
  const { source, files } = splitFiles(text);
  const result = await runTests(source, { host: new MemoryHost([], {}, files) });
  if (!result.ok) return result.error.code;
  // E3xx codes are for what runs without an error, so only the checker finds it.
  return check(parseSource(source))[0]?.error.code ?? null;
}

describe("error code explanations", () => {
  for (const e of EXPLANATIONS) {
    it(`${e.code}: the broken example gives it, the fixed one runs`, async () => {
      expect(await codeOf(e.broken)).toBe(e.code);
      expect(await codeOf(e.fixed)).toBeNull();
    });
  }

  it("has codes that are well formed, in order, and each used by the code", async () => {
    const codes = EXPLANATIONS.map((e) => e.code);
    for (const code of codes) expect(code).toMatch(/^E[123]\d\d$/);
    expect([...codes].sort()).toEqual(codes);
    expect(new Set(codes).size).toBe(codes.length);
    const files = [
      "builtins/shared",
      "builtins/data",
      "builtins/dates",
      "lexer",
      "parser",
      "files",
      "interpreter",
      "builtins",
      "operators",
      "rules",
      "checker",
    ];
    const source = (await Promise.all(files.map((f) => readFile(join(ROOT, "src", `${f}.ts`), "utf8")))).join("\n");
    for (const code of codes) expect(source, `${code} is never used`).toContain(`"${code}"`);
  });

  it("finds a code in capitals or not, and nothing else", () => {
    expect(findExplanation("e201")?.title).toBe("Unknown name");
    expect(findExplanation("E999")).toBeUndefined();
    expect(findExplanation("constructor")).toBeUndefined();
  });

  it("tells the whole story for the terminal", () => {
    const text = formatExplanation(findExplanation("E201")!);
    expect(text).toBe(
      [
        "E201: Unknown name",
        "",
        "The code uses a name that doesn't exist here: a typo, a variable made later or inside another block, or a function that hasn't been made.",
        "",
        "A name exists from the line that makes it to the end of its block. Tide suggests a close match when it finds one.",
        "",
        "For example, this gives the error:",
        "",
        "  let total = 5",
        "  print(totl)",
        "",
        "And this works:",
        "",
        "  let total = 5",
        "  print(total)",
      ].join("\n"),
    );
    expect(formatExplanation(findExplanation("E301")!)).toContain("this gives the warning:");
    // A long example is shown shortened.
    expect(formatExplanation(findExplanation("E108")!)).toContain("  let x = ((((((…1…))))))   # 201 brackets deep");
    expect(plain("Use `and`.")).toBe("Use and.");
  });
});
