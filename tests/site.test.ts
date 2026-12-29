// Keeps the docs site honest: every Tide code block on it must run, and
// print exactly what the page says it prints.
//
// In a page under site/src/content/docs/, a ```tide block is run as a whole
// program (its file name is main.tide, which appears in error messages).
// If the next block is ```text title="Output", the program must print
// exactly that, error message included. Without one, it must run without
// an error. A comment on the line just before a block changes how it runs:
//
//   <!-- tide: input Sam | 30 -->   answers input() with "Sam", then "30"
//   <!-- tide: skip -->              not run (syntax Tide doesn't support yet)
//   <!-- tide: test -->              run the way `tide test` does: the
//                                    program, then its test report
//
// The site's grammar for syntax highlighting is checked here too, so it
// can't fall behind the lexer's keywords.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KEYWORDS } from "../src/lexer.js";
import { splitFiles } from "./run.js";
import { checkSnippet, findSnippets, type Snippet } from "./snippets.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGES_DIR = join(ROOT, "site", "src", "content", "docs");

async function allSnippets(): Promise<Snippet[]> {
  const entries = await readdir(PAGES_DIR, { recursive: true });
  const pages = entries.filter((e) => /\.mdx?$/.test(e)).sort();
  const snippets: Snippet[] = [];
  for (const page of pages) {
    snippets.push(...findSnippets(page.replaceAll("\\", "/"), await readFile(join(PAGES_DIR, page), "utf8")));
  }
  return snippets;
}

const snippets = await allSnippets();

describe("the docs site's Tide code", () => {
  it("finds the code blocks", () => {
    expect(snippets.length).toBeGreaterThan(30);
  });

  for (const snippet of snippets) {
    it.skipIf(snippet.skip)(`${snippet.page}:${snippet.line}`, () => checkSnippet(snippet));
  }
});

// Every example in the Tour is an editor the reader can run it in (see
// "The Tour's examples" in docs/site.md). npm run browser:check runs them
// all in Chrome; these notice a lesson that couldn't work there.
describe("the Tour's examples", () => {
  const inTour = snippets.filter((snippet) => snippet.page.startsWith("tour/"));

  it("has one to run in every lesson", async () => {
    const lessons = (await readdir(join(PAGES_DIR, "tour"))).map((lesson) => `tour/${lesson}`);
    expect(lessons.length).toBeGreaterThan(20);
    expect([...new Set(inTour.map((snippet) => snippet.page))]).toEqual(lessons.sort());
  });

  // On the site, that comment is what makes Run run the tests too.
  it("marks a block that has tests with <!-- tide: test -->", () => {
    const unmarked = inTour.filter((snippet) => /^test "/m.test(snippet.code) && !snippet.test);
    expect(unmarked.map((snippet) => `${snippet.page}:${snippet.line}`)).toEqual([]);
  });

  it("never needs a second file, which a program in the browser can't have", () => {
    const several = inTour.filter((snippet) => splitFiles(snippet.code).source !== snippet.code);
    expect(several.map((snippet) => `${snippet.page}:${snippet.line}`)).toEqual([]);
  });
});

describe("finding code blocks", () => {
  it("pairs a block with the Output block after it, and reads directives", () => {
    const page = [
      "<!-- tide: input Sam | 30 -->",
      "```tide",
      'print(input("Name? "))',
      "```",
      "",
      '```text title="Output"',
      "Sam",
      "```",
      "<!-- tide: skip -->",
      "```tide",
      "x then y",
      "```",
      "<!-- tide: test -->",
      "```tide",
      "assert true",
      "```",
      "```js",
      "let a = 1",
      "```",
    ].join("\n");
    expect(findSnippets("p.md", page)).toEqual([
      {
        page: "p.md",
        line: 2,
        code: 'print(input("Name? "))',
        output: "Sam",
        answers: ["Sam", "30"],
        skip: false,
        test: false,
      },
      { page: "p.md", line: 10, code: "x then y", answers: [], skip: true, test: false },
      { page: "p.md", line: 14, code: "assert true", answers: [], skip: false, test: true },
    ]);
  });

  it("reports a code block that's never closed", () => {
    expect(() => findSnippets("p.md", "```tide\nprint(1)")).toThrow("p.md:1: code block is never closed");
  });
});

describe("syntax highlighting", () => {
  const grammar = async () => JSON.parse(await readFile(join(ROOT, "syntax", "tide.tmLanguage.json"), "utf8"));

  it("highlights exactly the lexer's keywords", async () => {
    const { repository } = await grammar();
    const words = ["pipeline", "keywords", "logic", "constants"].flatMap((rule) =>
      /\\b\(([a-z|]+)\)\\b/.exec(repository[rule].match)![1].split("|"),
    );
    expect(words.sort()).toEqual([...KEYWORDS].sort());
  });

  it("has a light and a dark theme with the spec's backgrounds", async () => {
    const theme = async (name: string) => JSON.parse(await readFile(join(ROOT, "syntax", name), "utf8"));
    expect((await theme("tide-light.json")).colors["editor.background"]).toBe("#FAF8F3");
    expect((await theme("tide-dark.json")).colors["editor.background"]).toBe("#0F1A21");
  });
});

describe("the home page's links", () => {
  // The home page can be reached as /tide, without the last slash (the dev
  // and preview servers don't add it). A relative link like tour/hello/
  // then resolves from /, to /tour/hello/, which doesn't exist. So every
  // link on it starts with the site's base, /tide/, or is a full address.
  it("never depends on the page's address ending in /", async () => {
    const page = await readFile(join(PAGES_DIR, "index.mdx"), "utf8");
    const links = [...page.matchAll(/^\s+link: (\S+)$/gm), ...page.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const link of links) expect(link, link).toMatch(/^(\/tide\/|https:\/\/)/);
  });
});
