// Settings for the Tide docs site, built with Starlight (https://starlight.astro.build/).
// `npm run dev` serves it locally; `npm run build` writes the finished site to dist/.
import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

const repo = "https://github.com/tidelang/tide";
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

// One grammar and two themes, shared with the future VS Code extension (see
// "Syntax highlighting" in the spec). They live in ../syntax/ for that reason.
const tideGrammar = readJson("../syntax/tide.tmLanguage.json");
const tideDark = readJson("../syntax/tide-dark.json");
const tideLight = readJson("../syntax/tide-light.json");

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
    // ../src imports decimal.js. Find it in site/node_modules, so the site
    // builds without installing the root package.
    resolve: { dedupe: ["decimal.js"] },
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
      expressiveCode: {
        themes: [tideDark, tideLight],
        shiki: { langs: [tideGrammar] },
        // The spec picks every color for at least 4.5:1 contrast already;
        // without this, Expressive Code would shift them toward its own default of 5.5.
        minSyntaxHighlightingColorContrast: 0,
        // Quiet frames: the "Output" label sits on the code's own background
        // instead of a gray tab bar, and shell commands get no terminal bar.
        defaultProps: { overridesByLang: { "sh,bash,shell": { frame: "none" } } },
        styleOverrides: {
          borderRadius: "0.5rem",
          frames: {
            shadowColor: "transparent",
            editorTabBarBackground: ({ resolveSetting }) => resolveSetting("codeBackground"),
            editorActiveTabBackground: ({ resolveSetting }) => resolveSetting("codeBackground"),
            editorActiveTabIndicatorTopColor: "transparent",
            editorActiveTabForeground: ({ theme }) => (theme.type === "dark" ? "#98A6B1" : "#4F5A63"),
            editorTabBarBorderBottomColor: "transparent",
            editorActiveTabBorderColor: "transparent",
          },
        },
      },
      sidebar: [
        { label: "Start here", items: ["tidepool", "start/install", "why"] },
        { label: "Tour of Tide", items: [{ autogenerate: { directory: "tour" } }] },
        { label: "Language reference", collapsed: true, items: [{ autogenerate: { directory: "reference" } }] },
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
