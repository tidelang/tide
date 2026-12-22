// Settings for the code blocks on the docs site (Expressive Code, which
// Starlight uses). They live in this file, not astro.config.mjs, because
// some are functions, and the <Code> component on the error-code pages
// (src/pages/errors/) can only read them from here.
import { defineEcConfig } from "@astrojs/starlight/expressive-code";
// One grammar and two themes, shared with the future VS Code extension (see
// "Syntax highlighting" in the spec). They live in ../syntax/ for that
// reason. They're imported, not read from disk, because this file is also
// bundled into the build, where paths relative to it would change.
import tideGrammar from "../syntax/tide.tmLanguage.json" with { type: "json" };
import tideDark from "../syntax/tide-dark.json" with { type: "json" };
import tideLight from "../syntax/tide-light.json" with { type: "json" };

export default defineEcConfig({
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
});
