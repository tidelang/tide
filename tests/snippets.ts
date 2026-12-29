// Finds the Tide code blocks in a Markdown page, so tests can run them.
// tests/site.test.ts explains how a page says what a block should print.

import { expect } from "vitest";
import { run } from "../src/index.js";
import { MemoryHost, runToText, splitFiles } from "./run.js";

export interface Snippet {
  page: string;
  line: number;
  code: string;
  output?: string;
  answers: string[];
  skip: boolean;
  test: boolean;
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
        test: directive === "test",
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

/**
 * Runs a block as a whole program, and compares what it prints with the
 * page. A line like `# shapes.tide` in it starts another file.
 */
export async function checkSnippet(snippet: Snippet): Promise<void> {
  const { source, files } = splitFiles(snippet.code);
  if (snippet.output === undefined) {
    const result = await run(source, { host: new MemoryHost(snippet.answers, {}, files), fileName: "main.tide" });
    expect(result.ok ? "" : result.message, "a block with no Output block must run without an error").toBe("");
  } else {
    const printed = await runToText(source, "main.tide", snippet.answers, snippet.test, true, files);
    expect(printed).toBe(snippet.output + "\n");
  }
}
