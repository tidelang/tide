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
//
// The site's grammar for syntax highlighting is checked here too, so it
// can't fall behind the lexer's keywords.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KEYWORDS } from "../src/lexer.js";
import { run } from "../src/index.js";
import { MemoryHost } from "./run.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGES_DIR = join(ROOT, "site", "src", "content", "docs");

interface Snippet {
  page: string;
  line: number;
  code: string;
  output?: string;
  answers: string[];
  skip: boolean;
}

/** Finds the ```tide blocks in one page, with their Output blocks and directives. */
export function findSnippets(page: string, text: string): Snippet[] {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const snippets: Snippet[] = [];
  // Reads the fenced block that opens on lines[start]; returns its body and the line after it.
  const readBlock = (start: number) => {
    let end = start + 1;
    while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end++;
    if (end === lines.length) throw new Error(`${page}:${start + 1}: code block is never closed`);
    return { body: lines.slice(start + 1, end).join("\n"), next: end + 1 };
  };
  let i = 0;
  while (i < lines.length) {
    const fence = /^\s*```(\S*)(.*)$/.exec(lines[i]);
    if (!fence) {
      i++;
      continue;
    }
    const block = readBlock(i);
    if (fence[1] === "tide") {
      const directive = /^<!-- tide: (.*) -->$/.exec(lines[i - 1]?.trim() ?? "")?.[1] ?? "";
      const snippet: Snippet = {
        page,
        line: i + 1,
        code: block.body,
        answers: directive.startsWith("input ")
          ? directive
              .slice(6)
              .split("|")
              .map((a) => a.trim())
          : [],
        skip: directive === "skip",
      };
      // The Output block may follow after blank lines.
      let after = block.next;
      while (after < lines.length && lines[after].trim() === "") after++;
      if (/^\s*```text\s+title="Output"\s*$/.test(lines[after] ?? "")) {
        const output = readBlock(after);
        snippet.output = output.body;
        block.next = output.next;
      }
      snippets.push(snippet);
    }
    i = block.next;
  }
  return snippets;
}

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
    it.skipIf(snippet.skip)(`${snippet.page}:${snippet.line}`, async () => {
      const host = new MemoryHost(snippet.answers);
      const result = await run(snippet.code, { host, fileName: "main.tide" });
      const printed = [...host.output, ...(result.ok ? [] : [result.message])].join("\n");
      if (snippet.output === undefined) {
        expect(result.ok ? "" : result.message, "a block with no Output block must run without an error").toBe("");
      } else {
        expect(printed).toBe(snippet.output);
      }
    });
  }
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
      "```js",
      "let a = 1",
      "```",
    ].join("\n");
    expect(findSnippets("p.md", page)).toEqual([
      { page: "p.md", line: 2, code: 'print(input("Name? "))', output: "Sam", answers: ["Sam", "30"], skip: false },
      { page: "p.md", line: 10, code: "x then y", answers: [], skip: true },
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
