// Tells Astro where the docs pages live (src/content/docs/) and what their
// frontmatter may contain. This is Starlight's standard setup.
import { defineCollection } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
