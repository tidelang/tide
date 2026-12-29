// Settings for the Tide docs site, built with Starlight (https://starlight.astro.build/).
// `npm run dev` serves it locally; `npm run build` writes the finished site to dist/.
import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

const repo = "https://github.com/tidelang/tide";

writeChangelogPage();

export default defineConfig({
  // GitHub Pages serves the repository's site at https://tidelang.github.io/tide/.
  // When the site moves to its own domain, change `site` and remove `base`.
  site: "https://tidelang.github.io",
  base: "/tide",
  vite: {
    // Tidepool runs the real interpreter, from ../src and ../hosts, and its
    // examples come from ../examples. Let the dev server read those folders.
    server: { fs: { allow: [".."] } },
    // Tidepool's worker is a module, so it can import the interpreter.
    worker: { format: "es" },
  },
  integrations: [
    starlight({
      title: "Tide",
      description: "Tide is a small, friendly programming language for learning to code and writing everyday scripts.",
      logo: { src: "./src/assets/tide-mark.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/site/` },
      customCss: ["./src/styles/tide.css"],
      // Makes the Tour's examples editable (see the file).
      components: { MarkdownContent: "./src/components/MarkdownContent.astro" },
      // Lists each lesson's challenges in its "On this page" menu.
      routeMiddleware: "./src/route-data.ts",
      sidebar: [
        {
          label: "Start here",
          items: ["tidepool", "start/install", "start/safety", "start/agents", "start/under-the-hood", "why"],
        },
        { label: "Tour of Tide", items: [{ autogenerate: { directory: "tour" } }] },
        {
          label: "Language reference",
          collapsed: true,
          items: [{ autogenerate: { directory: "reference" } }, { label: "Error codes", link: "/errors/" }],
        },
        { label: "Project", items: ["roadmap", "changelog"] },
      ],
    }),
  ],
});

/**
 * The changelog page is made from ../CHANGELOG.md each time the site builds,
 * so it can never fall behind. The file's own title and the note for
 * contributors (everything before the first version) are left out, and so
 * is an empty "Unreleased" section.
 */
function writeChangelogPage() {
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const versions = changelog.slice(changelog.indexOf("\n## ") + 1).replace(/^## Unreleased\s*(?=^## )/m, "");
  const page = [
    "---",
    "title: Changelog",
    "description: What changed in each version of Tide, newest first.",
    "editUrl: false",
    "---",
    "",
    "<!-- Made from CHANGELOG.md by astro.config.mjs. Edit that file, not this one. -->",
    "",
    versions,
  ].join("\n");
  writeFileSync(new URL("./src/content/docs/changelog.md", import.meta.url), page);
}
