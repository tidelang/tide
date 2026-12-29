// The challenges at the end of Tour lessons: the ones in challenges/, the
// code that reads and checks them (src/challenge.ts), and what the site
// remembers about them (site/src/tidepool/progress.ts).
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { WorkerHost, type ToPage } from "../hosts/browser.js";
import { Progress, type Store } from "../site/src/tidepool/progress.js";
import { checkChallenge, readChallenge } from "../src/challenge.js";
import { format } from "../src/index.js";
import { MemoryHost, runToText } from "./run.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CHALLENGES = join(ROOT, "challenges");

const paths = (await readdir(CHALLENGES, { recursive: true }))
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => path.endsWith(".tide"))
  .sort();
const challenges = paths.filter((path) => !path.startsWith("solutions/"));
const read = (path: string) => readFile(join(CHALLENGES, path), "utf8");

async function check(code: string, tests: string) {
  const host = new MemoryHost();
  const result = await checkChallenge(code, tests, { host, fileName: "main.tide" });
  return { result, text: result.ok ? result.report : result.message, printed: host.output };
}

describe("every challenge", () => {
  it("belongs to a lesson of the Tour, every lesson has one, and each has a solution", async () => {
    const lessons = await readdir(join(ROOT, "site", "src", "content", "docs", "tour"));
    const withChallenges = new Set(challenges.map((path) => `${path.split("/")[0]}.md`));
    expect([...withChallenges].sort()).toEqual(lessons.sort());
    const solutions = paths.filter((path) => path.startsWith("solutions/"));
    expect(solutions).toEqual(challenges.map((path) => `solutions/${path}`));
  });

  it("has a title of its own", async () => {
    const titles = await Promise.all(challenges.map(async (path) => readChallenge(await read(path)).title));
    expect(new Set(titles).size).toBe(titles.length);
  });

  for (const path of challenges) {
    describe(path, () => {
      it("isn't solved by its starting code", async () => {
        const { starter, tests } = readChallenge(await read(path));
        const { result } = await check(starter, tests);
        expect(result.ok && result.passed).toBe(false);
      });

      it("is solved by its solution, here and with tide test", async () => {
        const { tests } = readChallenge(await read(path));
        const solution = await read(`solutions/${path}`);
        expect((await check(solution, tests)).result).toMatchObject({ ok: true, passed: true });
        expect(await runToText(`${solution}\n${tests}`, "main.tide", [], true)).toMatch(/tests? pass(es)?\.\n$/);
        expect(await runToText(`${solution}\n${tests}`, "main.tide", [], true)).not.toContain("❌");
      });

      it("is tidy, and asks for nothing the learner has to type into a box", async () => {
        const text = await read(path);
        expect(format(text)).toBe(text);
        expect(format(await read(`solutions/${path}`))).toBe(await read(`solutions/${path}`));
        expect(text).not.toContain("input(");
      });

      // A failing assert shows the code of the test, so a test that works the
      // answer out (`assert total == bill + tip`) would give it away.
      it("doesn't show the solution when a test fails", async () => {
        const { starter, tests } = readChallenge(await read(path));
        const { text } = await check(starter, tests);
        const before = new Set(starter.split("\n"));
        const added = (await read(`solutions/${path}`)).split("\n").filter((line) => line !== "" && !before.has(line));
        for (const line of added) {
          const answer = line.replace(/^\s*(let |var )?\w+ = /, "").trim();
          // A single name or number, like the `0` in `var score = 0`, gives nothing away.
          if (/\W/.test(answer)) expect(text).not.toContain(answer);
        }
      });
    });
  }
});

describe("reading a challenge", () => {
  const text = [
    "## Even or odd",
    "## Write `is_even(n)`,",
    "## giving `true` when n is even.",
    "##",
    "## Zero is even.",
    "",
    "is_even(n) = false",
    "",
    'test "7 is odd" {',
    "  assert is_even(7) == false",
    "}",
    "",
  ].join("\n");
  const parts = {
    title: "Even or odd",
    task: ["Write `is_even(n)`, giving `true` when n is even.", "Zero is even."],
    starter: "is_even(n) = false",
    tests: 'test "7 is odd" {\n  assert is_even(7) == false\n}',
  };

  it("finds the title, the task, the starting code and the tests", () => {
    expect(readChallenge(text)).toEqual(parts);
    expect(readChallenge(text.replaceAll("\n", "\r\n"))).toEqual(parts);
  });

  it("says what's missing from a file that isn't a challenge", () => {
    expect(() => readChallenge("## Title\n## Task\nprint(1)")).toThrow("needs test blocks");
    expect(() => readChallenge('## Only a title\nprint(1)\ntest "a" { assert true }')).toThrow("starts with ## lines");
    expect(() => readChallenge('print(1)\ntest "a" { assert true }')).toThrow("starts with ## lines");
  });
});

describe("checking a challenge", () => {
  const tests =
    'test "7 is odd" {\n  assert is_even(7) == false\n}\n\ntest "4 is even" {\n  assert is_even(4) == true\n}';

  it("runs the code, then reports each test on a line, as the spec shows", async () => {
    const { result, text, printed } = await check("is_even(n) = false\nprint(is_even(4))", tests);
    expect(printed).toEqual(["false"]);
    expect(result).toMatchObject({ ok: true, passed: false });
    expect(text).toBe(
      '✅ "7 is odd"\n❌ "4 is even": assert is_even(4) == true, but is_even(4) gave false.\n\n1 of 2 tests pass.',
    );
  });

  it("passes when every test does", async () => {
    const { result, text } = await check("is_even(n) = n % 2 == 0", tests);
    expect(result).toMatchObject({ ok: true, passed: true });
    expect(text).toBe('✅ "7 is odd"\n✅ "4 is even"\n\nAll 2 tests pass.');
  });

  it("shows an error in the code instead of a report, even one that would reach into the tests", async () => {
    const { result, text } = await check("is_even(n) {\n  false", tests);
    expect(result.ok).toBe(false);
    expect(text).toContain("main.tide");
    expect(text).not.toContain("assert");
  });

  it("explains a name that's gone, without a line number nobody can see", async () => {
    const { text } = await check("is_evn(n) = true", tests);
    expect(text).toContain(`❌ "4 is even": Unknown function 'is_even'. Did you mean 'is_evn'?`);
    expect(text).not.toContain("on line");
  });

  it("shows an error inside the learner's function in full, once", async () => {
    const code = "half(n) = n / 0\nis_even(n) {\n  half(n) == 1\n}";
    const { text } = await check(code, tests);
    expect(text).toBe(
      [
        '❌ "7 is odd"',
        "   Error E207 on line 1, column 13 in main.tide",
        "   Can't divide by zero.",
        "",
        "     1 | half(n) = n / 0",
        "       |             ^",
        "",
        // Not "'is_even' was called from line 2 of the tests" too.
        "   'half' was called from line 3.",
        "",
        "   Hint: Check that the number on the right isn't 0 first.",
        "   More: tide explain E207",
        '❌ "4 is even": it stopped with the same error.',
        "",
        "0 of 2 tests pass.",
      ].join("\n"),
    );
  });

  it("doesn't count tests the learner wrote", async () => {
    const { result, text } = await check('is_even(n) = n % 2 == 0\ntest "mine" { assert false }', tests);
    expect(result).toMatchObject({ passed: true });
    expect(text).not.toContain("mine");
  });

  it("goes through the worker, as on the site", async () => {
    const sent: ToPage[] = [];
    const host = new WorkerHost((message) => sent.push(message));
    await host.receive({ type: "check", source: "is_even(n) = n % 2 == 0", tests });
    await host.receive({ type: "check", source: "is_even(n) = nope", tests });
    await host.receive({ type: "check", source: "print(nope)", tests });
    expect(sent).toMatchObject([
      { type: "done", ok: true, passed: true },
      { type: "done", ok: true, passed: false },
      { type: "done", ok: false },
    ]);
  });
});

describe("what the site remembers", () => {
  /** A pretend localStorage. */
  function makeStore(): Store & { entries: Map<string, string> } {
    const entries = new Map<string, string>();
    return {
      entries,
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    };
  }

  it("keeps the code and the tick for each challenge", () => {
    const store = makeStore();
    const progress = new Progress(() => store, "lists/playlist");
    expect([progress.code, progress.solved]).toEqual([null, false]);
    progress.saveCode("print(1)");
    progress.saveSolved();
    const later = new Progress(() => store, "lists/playlist");
    expect([later.code, later.solved]).toEqual(["print(1)", true]);
    const other = new Progress(() => store, "lists/top_scores");
    expect([other.code, other.solved]).toEqual([null, false]);
  });

  it("keeps the tick when the code is reset, and nothing at all when there's nothing to keep", () => {
    const store = makeStore();
    const progress = new Progress(() => store, "a/b");
    progress.saveCode("print(1)");
    progress.saveCode(null);
    expect(store.entries.size).toBe(0);
    progress.saveSolved();
    progress.saveCode(null);
    expect([progress.code, progress.solved]).toEqual([null, true]);
  });

  it("keeps empty code, which isn't the same as no change", () => {
    const store = makeStore();
    new Progress(() => store, "a/b").saveCode("");
    expect(new Progress(() => store, "a/b").code).toBe("");
  });

  it("ignores an entry it can't make sense of", () => {
    const store = makeStore();
    for (const entry of ["{", "null", "[]", "5", '{"code":5,"solved":"yes"}']) {
      store.entries.set("tide:challenge:a/b", entry);
      const progress = new Progress(() => store, "a/b");
      expect([progress.code, progress.solved], entry).toEqual([null, false]);
    }
  });

  it("does without, in a browser that refuses", () => {
    const progress = new Progress(() => {
      throw new Error("The operation is insecure.");
    }, "a/b");
    progress.saveCode("print(1)");
    progress.saveSolved();
    expect([progress.code, progress.solved]).toEqual([null, false]);
  });
});
