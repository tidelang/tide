// The scorecard's tasks and its marking (scripts/scorecard.ts), without any
// AI: the solution kept with each task must pass, and mistakes must not.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TASKS_DIR, grade, listTasks, passes, setup, type Grade } from "../scripts/scorecard.js";

// Tide from source, so the tests don't need a build. The programs run in other folders, so both need whole addresses.
const TIDE = ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("../cli/tide.ts", import.meta.url))];

describe("the scorecard", { timeout: 60_000 }, () => {
  let folder: string;
  const write = (task: string, file: string, code: string) => writeFile(join(folder, task, file), code);

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "tide-scorecard-test-"));
    await setup(folder);
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  it("gives an agent the guide, the task and its files, and no answers", async () => {
    for (const task of await listTasks()) {
      const wording = (await readFile(join(TASKS_DIR, task, "TASK.md"), "utf8")).trim();
      expect(await readFile(join(folder, task, "START.md"), "utf8")).toContain(wording);
    }
    expect((await readdir(join(folder, "stock"))).sort()).toEqual(["GUIDE.md", "START.md", "orders.txt", "stock.json"]);
    expect((await readdir(join(folder, "bank"))).sort()).toEqual(["GUIDE.md", "START.md"]);
  });

  it("passes the solution kept with each task", async () => {
    for (const task of await listTasks()) {
      for (const file of ["first.tide", "program.tide"]) {
        await cp(join(TASKS_DIR, task, "solution.tide"), join(folder, task, file));
      }
    }
    const grades = await grade(folder, TIDE);
    expect(grades).toEqual((await listTasks()).map((task) => ({ task, first: null, finished: null })));
    expect(passes(grades)).toBe(true);
  });

  it("notices each kind of mistake", async () => {
    // Right for the data it was given, but only for that.
    const seen = (await readFile(join(TASKS_DIR, "words", "given", "out", "output.txt"), "utf8")).trimEnd();
    await write(
      "words",
      "first.tide",
      seen
        .split("\n")
        .map((line) => `print("${line}")`)
        .join("\n"),
    );
    await write("expenses", "first.tide", "print(totl)");
    const solution = (task: string) => readFile(join(TASKS_DIR, task, "solution.tide"), "utf8");
    // Prints the right thing, but never writes the file.
    await write("stock", "first.tide", (await solution("stock")).replace(/^write_file\(.*$/m, ""));
    // Works, but has no tests.
    await write("bank", "first.tide", (await solution("bank")).replace(/^test "[\s\S]*/m, ""));
    // Makes the file, with a line missing.
    await write("folder", "first.tide", (await solution("folder")).replace("join(found,", "join(slice(found, 2),"));
    // Does the jobs one after another.
    await write("together", "first.tide", (await solution("together")).replace("together for", "for"));
    await rm(join(folder, "meetings", "first.tide"));
    const problems = new Map((await grade(folder, TIDE)).map(({ task, first }) => [task, first]));
    expect(problems.get("words")).toContain("wrong output on the unseen data");
    expect(problems.get("expenses")).toContain("it stops on the given data:\nError E201");
    expect(problems.get("stock")).toBe("new_stock.json is wrong on the given data");
    expect(problems.get("bank")).toContain("it needs 3 tests that pass");
    expect(problems.get("folder")).toBe("errors.txt is wrong on the given data");
    expect(problems.get("together")).not.toBeNull();
    expect(problems.get("meetings")).toBe("there's no first.tide");
  });

  it("allows a fifth of the first drafts to be wrong, and no finished program", () => {
    const grades = (first: number, finished: number): Grade[] =>
      Array.from({ length: 10 }, (_, i) => ({
        task: `${i}`,
        first: i < first ? "wrong" : null,
        finished: i < finished ? "wrong" : null,
      }));
    expect(passes(grades(2, 0))).toBe(true);
    expect(passes(grades(3, 0))).toBe(false);
    expect(passes(grades(0, 1))).toBe(false);
  });
});
