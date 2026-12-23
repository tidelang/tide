// The docs as plain text for AI models, made from the same pages people
// read, so they can't fall behind. src/pages/llms.txt.ts is a short index
// and llms-full.txt.ts is the whole reference in one file. The format is
// a proposal many sites follow: https://llmstxt.org/
import { getCollection, type CollectionEntry } from "astro:content";
import { EXPLANATIONS } from "../../src/explanations.js";

type Page = CollectionEntry<"docs">;

/** The address of the site's home page, ending in a slash. */
export const HOME = `${import.meta.env.SITE}${import.meta.env.BASE_URL.replace(/\/$/, "")}/`;

export const SUMMARY =
  "Tide is a small, friendly programming language for learning to code and writing everyday scripts. " +
  "Lists start at 1, decimals are exact, nothing is converted on its own, and values can't change unless marked with var. " +
  "It isn't Python or JavaScript: don't guess from them.";

/** The pages in one folder, in the sidebar's order. */
export async function pagesIn(folder: string): Promise<Page[]> {
  const pages = await getCollection("docs", ({ id }) => id.startsWith(`${folder}/`));
  // Pages without an order come last, as in the sidebar.
  const order = (page: Page) => page.data.sidebar.order ?? Infinity;
  return pages.sort((a, b) => (order(a) === order(b) ? a.id.localeCompare(b.id) : order(a) - order(b)));
}

export const addressOf = (page: Page) => `${HOME}${page.id}/`;

/** A page as Markdown that makes sense on its own: with its title, whole addresses, and no notes for our tests. */
export function asText(page: Page): string {
  const body = (page.body ?? "")
    .replace(/^<!-- tide: .* -->\n/gm, "")
    .replace(/\]\((?!https?:)([^)]+)\)/g, (_, link: string) => `](${new URL(link, addressOf(page)).href})`)
    // The page's title is the only heading at the top level.
    .replace(/^(#+ .*)$|^(```[\s\S]*?^```)$/gm, (all, heading) => (heading ? `#${heading}` : all));
  return `## ${page.data.title}\n\nFrom ${addressOf(page)}\n\n${body.trim()}\n`;
}

/** Every error code on a line of its own. */
export const errorCodes = () => EXPLANATIONS.map(({ code, title }) => `- ${code}: ${title}`).join("\n");

export const plainText = (text: string) =>
  new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
