// /llms.txt: what Tide is, and where to read about it (see src/llms.ts).
import { HOME, SUMMARY, addressOf, pagesIn, plainText } from "../llms";

export async function GET() {
  const list = async (folder: string) =>
    (await pagesIn(folder))
      .map((page) => `- [${page.data.title}](${addressOf(page)}): ${page.data.description}`)
      .join("\n");
  return plainText(`# Tide

> ${SUMMARY}

To write Tide, read the guide first. It's short, and lists the habits from other languages that don't work here.

- [Guide for AI agents](${HOME}skill/SKILL.md): the rules, the common mistakes, every built-in, and how to check a program
- [The whole reference in one file](${HOME}llms-full.txt): every rule, with tested examples

## Start here

${await list("start")}

## Language reference

${await list("reference")}
- [Error codes](${HOME}errors/): every error, why it happens and how to fix it

## Optional

${await list("tour")}
`);
}
