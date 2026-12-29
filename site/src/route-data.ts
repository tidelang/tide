// Adds each lesson's challenges to its "On this page" menu. Starlight makes
// that menu from the headings in the Markdown, and challenges aren't there:
// they come from challenges/ (see components/Challenges.astro).
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { challengesFor, challengesTitle } from "./challenges.js";

export const onRequest = defineRouteMiddleware((context) => {
  const { id, toc } = context.locals.starlightRoute;
  const challenges = challengesFor(id);
  if (!toc || challenges.length === 0) return;
  toc.items.push({
    depth: 2,
    slug: "challenges",
    text: challengesTitle(challenges),
    children: challenges.map(({ title, anchor }) => ({ depth: 3, slug: anchor, text: title, children: [] })),
  });
});
