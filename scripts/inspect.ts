// Shows what each stage of Tide produces, for learning and debugging.
//
//   npm run inspect -- tokens "print(1 + 2 * 3)"
//   npm run inspect -- ast "print(1 + 2 * 3)"
//   npm run inspect -- ast examples/loops.tide
//
// The second argument is Tide code, or a path to a .tide file.

import { readFileSync } from "node:fs";
import { formatError, TideError } from "../src/errors.js";
import { tokenize, type Token } from "../src/lexer.js";
import { parse } from "../src/parser.js";

const USAGE = `Usage: npm run inspect -- <tokens|ast> "<tide code>" | <file.tide>`;

function printToken(token: Token, indent: string): void {
  const where = `${token.line}:${token.column}`.padEnd(7);
  const text = token.kind === "newline" ? "⏎" : JSON.stringify(token.text);
  console.log(`${indent}${where}${token.kind.padEnd(9)}${text}`);
  // String tokens carry the tokens of each {…} inside them.
  for (const part of token.parts ?? []) {
    if (part.kind === "text") console.log(`${indent}         text     ${JSON.stringify(part.text)}`);
    else for (const inner of part.tokens) printToken(inner, indent + "    ");
  }
}

// Location fields (and the kind, shown first) are left out to keep the tree readable.
const HIDDEN = new Set(["kind", "span", "opSpan", "nameSpan"]);

/** Prints a syntax tree node as an indented tree, leaving out the spans. */
function printNode(node: unknown, prefix: string, label: string): void {
  if (typeof node !== "object" || node === null) {
    console.log(`${prefix}${label}${JSON.stringify(node)}`);
    return;
  }
  const record = node as Record<string, unknown>;
  const details = Object.entries(record)
    .filter(([key, value]) => !HIDDEN.has(key) && value !== null && typeof value !== "object")
    .map(([key, value]) => `${key}=${typeof value === "bigint" ? value : JSON.stringify(value)}`);
  const kind = typeof record.kind === "string" ? record.kind : "Block";
  console.log(`${prefix}${label}${kind}${details.length ? " " + details.join(" ") : ""}`);

  const children = Object.entries(record).filter(
    ([key, value]) => !HIDDEN.has(key) && typeof value === "object" && value !== null,
  );
  const childPrefix = prefix.replace(/[├└]─ $/, (m) => (m.startsWith("├") ? "│  " : "   "));
  children.forEach(([key, value], i) => {
    const branch = i === children.length - 1 ? "└─ " : "├─ ";
    if (Array.isArray(value)) {
      console.log(`${childPrefix}${branch}${key}:`);
      const listPrefix = childPrefix + (branch === "└─ " ? "   " : "│  ");
      value.forEach((item, j) => {
        const itemBranch = j === value.length - 1 ? "└─ " : "├─ ";
        if (typeof item === "string") console.log(`${listPrefix}${itemBranch}${JSON.stringify(item)}`);
        else printNode(item, listPrefix + itemBranch, "");
      });
    } else {
      printNode(value, childPrefix + branch, `${key}: `);
    }
  });
}

function main(): void {
  const [stage, input] = process.argv.slice(2);
  if ((stage !== "tokens" && stage !== "ast") || input === undefined) {
    console.error(USAGE);
    process.exit(1);
  }

  const source = input.endsWith(".tide") ? readFileSync(input, "utf8") : input;

  try {
    const tokens = tokenize(source);
    if (stage === "tokens") {
      for (const token of tokens) printToken(token, "");
    } else {
      for (const statement of parse(tokens).statements) printNode(statement, "", "");
    }
  } catch (error) {
    if (!(error instanceof TideError)) throw error;
    console.error(formatError(error, source));
    process.exit(1);
  }
}

main();
