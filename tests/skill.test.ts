// Keeps the guide for AI agents (skills/tide/SKILL.md) true. An agent
// believes what it reads there, so all of it is checked: the code blocks
// run, each "not this" really is a mistake, each "this" really works, and
// the built-ins and keywords are the ones Tide has.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { BUILTINS } from "../src/builtins.js";
import { check, parseSource, run } from "../src/index.js";
import { KEYWORDS } from "../src/lexer.js";
import { MemoryHost } from "./run.js";
import { checkSnippet, findSnippets } from "./snippets.js";

const root = new URL("../", import.meta.url);
const guide = (await readFile(new URL("skills/tide/SKILL.md", root), "utf8")).replaceAll("\r\n", "\n");

/** The part of the guide under a heading. */
function section(heading: string): string {
  const start = guide.indexOf(`\n## ${heading}\n`);
  expect(start, heading).toBeGreaterThan(-1);
  const end = guide.indexOf("\n## ", start + 1);
  return guide.slice(start, end === -1 ? undefined : end);
}

describe("the code in the guide for agents", () => {
  const snippets = findSnippets("SKILL.md", guide);

  it("has examples, and skips none", () => {
    expect(snippets.length).toBeGreaterThanOrEqual(5);
    expect(snippets.filter((snippet) => snippet.skip)).toEqual([]);
  });

  for (const snippet of snippets) {
    it(`line ${snippet.line}`, () => checkSnippet(snippet));
    it(`line ${snippet.line} has nothing tide check would mention`, () => {
      expect(check(parseSource(snippet.code))).toEqual([]);
    });
  }
});

describe("the habits to drop", () => {
  const rows = [...section("Habits to drop").matchAll(/^\| `(.+)` \| `(.+)` \|$/gm)];
  // The names the rows use.
  const before = 'var items = [3, 1, 2]\nvar n = 2\nlet name = "Sam"\n';
  const works = async (code: string) => {
    const start = code.startsWith("let ages") ? before : `${before}let ages = ["Sam": 30]\n`;
    return (await run(start + code, { host: new MemoryHost(), fileName: "main.tide" })).ok;
  };

  it("finds the table", () => {
    expect(rows.length).toBeGreaterThan(25);
  });

  it.each(rows.map(([, wrong, right]) => [wrong, right]))("%s is a mistake, and %s works", async (wrong, right) => {
    expect(await works(wrong), wrong).toBe(false);
    expect(await works(right), right).toBe(true);
  });
});

describe("what the guide lists", () => {
  it("is every built-in, with its parameters", () => {
    const listed = [...section("Built-ins").matchAll(/^\*\*.+$/gm)].flatMap(([line]) =>
      [...line.matchAll(/`(\w+\([^`]*\))`/g)].map(([, call]) => call.replaceAll("?", "")),
    );
    const real = [...BUILTINS].map(([name, { params }]) => `${name}(${params.join(", ")})`);
    // An example of a call, not a list of parameters.
    expect(listed.filter((call) => call !== "random(1 to 6)").sort()).toEqual(real.sort());
  });

  it("marks with ? exactly the parameters that can be left out", async () => {
    for (const [, name, inside] of section("Built-ins").matchAll(/`(\w+)\(([^`]*\?[^`]*)\)`/g)) {
      const needed = inside.split(", ").filter((param) => !param.endsWith("?")).length;
      const codes = (count: number) =>
        check(parseSource(`${name}(${Array(count).fill("none").join(", ")})`)).map(({ error }) => error.code);
      // E208: the wrong number of values.
      expect(codes(needed), name).not.toContain("E208");
      if (needed > 0) expect(codes(needed - 1), name).toContain("E208");
    }
  });

  it("is every property and method", async () => {
    // An unknown name gets a hint that lists the real ones: "Map values have: length, …", or "Map methods: has, …".
    const listed = async (expression: string) => {
      const result = await run(`let value = ${expression}`, { host: new MemoryHost(), fileName: "main.tide" });
      const names = /(?:values have|methods): (.+)\.$/m.exec(result.ok ? "" : result.message);
      expect(names, expression).not.toBeNull();
      return names![1].split(", ");
    };
    for (const value of ['"a"', "[1]", '["a": 1]', "today()", "now()"]) {
      for (const name of await listed(`${value}.nothing_like_this`)) expect(guide).toContain(`\`.${name}\``);
    }
    for (const value of ["[1]", '["a": 1]']) {
      for (const name of await listed(`${value}.nothing_like_this()`)) expect(guide).toContain(`\`.${name}(`);
    }
  });

  it("is every keyword", () => {
    const words = /Words that can't be names: `([^`]+)`/.exec(guide)![1].split(" ");
    expect(words.sort()).toEqual([...KEYWORDS].sort());
  });
});

describe("the guide as a skill", () => {
  it("starts with a name and a description agents can find it by", () => {
    const [, name, description] = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(guide)!;
    expect(name).toBe("tide");
    // The longest an agent skill's description may be.
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it("is for any agent: it follows the open format, and names no product", () => {
    // https://agentskills.io/specification: the name matches the folder's, and the rest is plain Markdown.
    const [, frontmatter] = /^---\n([\s\S]*?)\n---\n/.exec(guide)!;
    expect(frontmatter.split("\n").map((line) => line.split(":")[0])).toEqual(["name", "description"]);
    expect(guide).not.toMatch(/claude|anthropic|openai|chatgpt|codex|gemini|copilot|cursor/i);
  });

  it("tells agents to ask before giving a program more access", () => {
    expect(section("Safety rules")).toContain(
      "**Never add `--allow` or `--allow-web` without asking the person first**",
    );
    // No command in the guide shows either flag in use.
    expect(guide).not.toMatch(/tide (run|test|repl) --allow/);
  });
});
