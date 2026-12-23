// /llms-full.txt: the whole language reference as one file (see src/llms.ts).
import { SUMMARY, asText, errorCodes, pagesIn, plainText } from "../llms";

export async function GET() {
  const safety = (await pagesIn("start")).filter(({ id }) => id === "start/safety");
  const pages = [...(await pagesIn("reference")), ...safety].map(asText);
  return plainText(`# The Tide language reference

> ${SUMMARY}

${pages.join("\n")}
## Error codes

\`tide explain E201\` tells the whole story of one.

${errorCodes()}
`);
}
