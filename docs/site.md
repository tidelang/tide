# The docs site

The Tide website lives in `site/`: the Tour of Tide, the language reference, Why Tide?, the roadmap, the changelog, and Tidepool, a playground that runs Tide in the browser. It's built with [Starlight](https://starlight.astro.build/) (on Astro) and deployed to GitHub Pages at https://tidelang.github.io/tide/.

## Its own package, in the same repository

The site is in the same git repository as the interpreter, so a change to the language and its docs page go in one commit. It is its own npm package, though: `site/` has its own `package.json`, lockfile and `.npmrc`. So Astro and its few hundred dependencies never reach the `@tidelang/tide` npm package or its lockfile, and the CLI's CI (Linux and Windows, two Node versions) doesn't install them. It's `private`, so npm refuses to publish it. It isn't an npm workspace, since nothing is shared through `node_modules`: Tidepool imports the interpreter straight from `../src` and `../hosts`. Those files need no packages, so they work when the site is installed on its own, as in CI.

Install once, then run it from the repository root:

```sh
cd site && npm ci && cd ..   # install (install scripts stay off, as in the root)
npm run site:dev             # live preview at http://localhost:4321/tide/
npm run site:build           # the finished site in site/dist/
npm run site:preview         # serve site/dist/ to check a build
```

Options go after `--`, as with any npm script: `npm run site:dev -- --port 4330`. `site:preview` serves the last build and doesn't watch for changes: run `site:build` again to see edits (or use `site:dev`). Every build is a full one (`astro build --force`): Astro's content cache otherwise keeps unchanged pages pointing at an old, deleted stylesheet for code blocks after the highlighting settings change. The site is small, so a full build takes about a second. Installing stays a separate step on purpose: `.claude/settings.json` lets agents run `npm run …` freely but asks before installing packages, and a `site:install` script would get around that.

`overrides` in `site/package.json` replaces two packages that have known security problems with newer versions. `docs/overrides.md` explains why, and when they can go.

## Files

| Path | What it holds |
| --- | --- |
| `site/astro.config.mjs` | Site settings: the address and sidebar, and the changelog page it writes from `CHANGELOG.md` on every build |
| `site/src/content/docs/` | The pages, in Markdown. The folder path is the address: `tour/loops.md` is `/tide/tour/loops/` |
| `site/src/content/docs/index.mdx` | The home page (MDX, so it can use Starlight's cards) |
| `site/src/content/docs/tour/` | Tour of Tide: short lessons in order (`sidebar.order` in each page) |
| `site/src/content/docs/reference/` | Language reference: one page per topic, rules in tables |
| `site/src/pages/errors/` | The error-code pages: `index.astro` lists every code and `[code].astro` makes a page per code (`/tide/errors/e201/`), both from `src/explanations.ts` |
| `site/src/pages/llms.txt.ts`, `llms-full.txt.ts`, `skill/SKILL.md.ts` | The docs as plain text for AI models, made from the pages by `site/src/llms.ts`, and the guide for agents (`docs/agents.md`) |
| `site/ec.config.mjs` | Code-block settings (Expressive Code): the Tide grammar and themes and the quiet frames. In their own file because the `<Code>` component on the error pages can only read them from there |
| `site/public/data/` | Small text files that the `fetch` examples get from the live site |
| `site/src/content/docs/tidepool.mdx` | The Tidepool page; the playground itself is `site/src/components/Tidepool.astro` |
| `site/src/components/MarkdownContent.astro`, `TourExamples.astro` | Make the Tour's examples editable (see "The Tour's examples") |
| `site/src/components/EditorStyles.astro`, `site/src/tidepool/` | The editor and the runner that Tidepool and the Tour share |
| `site/src/styles/tide.css` | The ocean palette for the site's light and dark modes, one accent color for cards, and a simpler home page on phones |
| `site/src/assets/tide-mark.svg`, `site/public/favicon.svg` | The logo (copies of `docs/images/tide-mark.svg`) |
| `syntax/tide.tmLanguage.json` | The TextMate grammar for highlighting Tide, shared with the VS Code extension (`docs/vscode.md`) |
| `syntax/tide-light.json`, `syntax/tide-dark.json` | The Tide Light and Tide Dark themes, from "Syntax highlighting" in the spec |

The changelog page (`site/src/content/docs/changelog.md`) is generated and not committed: edit `CHANGELOG.md` instead.

## Tidepool

Tidepool runs the real interpreter in the browser. The pieces:

- `site/src/components/Tidepool.astro`: the page's layout, its Run, Test, Stop, Explain and Share buttons (Explain calls `src/explain.ts` right on the page, since it never runs the program), and the examples menu, which loads files from `examples/` (add one by importing it at the top of the script).
- `site/src/tidepool/editor.ts`: the editor (see "Colours while typing"). `EditorStyles.astro` has its styles.
- `site/src/tidepool/runner.ts`: runs a program, shows its output and asks its `input()` questions.
- `site/src/tidepool/worker.ts`: the Web Worker each run gets. It only connects messages to `WorkerHost`.
- `src/highlight.ts`: colours the code as you type (see below).
- `hosts/browser.ts`: `WorkerHost` (the `Host` that turns `print` and `input` into messages), the message types, and the share-link encoding. All the logic lives here so `tests/browser-host.test.ts` can test it without a browser. `npm run browser:check` tests the finished page in real Chrome (`docs/maintenance.md`).

Run starts a fresh worker; Stop (or a new Run) ends it, so a program that never finishes can't freeze the page and the interpreter needs no stop check. After 5,000 lines of output the page stops the program, and it adds output to the page once per frame, not once per line. Output is always added as text, never as HTML, because a share link can hold anyone's program. A share link is the page address plus `#code=` and the program as base64url; the part after `#` never reaches a server.

**Colours while typing.** The editor is two layers: a `<pre>` holding the coloured code, and on top of it the real text box with invisible text, so typing, selecting, undo and phone keyboards all work as in any text box. Line numbers sit in a third element beside them, with the number of the line the cursor is on (the one Explain uses) brighter. Both layers must lay text out identically (same font, size, padding, no wrapping), and the script keeps them scrolled together. `src/highlight.ts` does the colouring instead of the lexer, because the lexer stops at the first mistake and code being typed is rarely finished; `tests/highlight.test.ts` checks the two agree on every finished program. The colours come from `syntax/tide-dark.json` and `syntax/tide-light.json` at build time, the same files the docs' code blocks use.

The Vite settings in `astro.config.mjs` let the site read files outside `site/`. Because the site bundles `src/`, `hosts/`, `examples/` and `challenges/`, `site.yml` also runs when those change.

## The Tour's examples

Every ```` ```tide ```` block in `tour/` becomes an editor with Run, Stop and Reset. Lessons stay plain Markdown: nothing in them says so, except the `<!-- tide: test -->` comment below, which also makes Run run the block's tests. `MarkdownContent.astro` replaces Starlight's component of that name and adds `TourExamples.astro` to the Tour's pages. Its script swaps the code in each finished block for Tidepool's editor, and keeps the block's frame and Copy button. So the built page still holds ordinary code blocks, for search engines and for anyone without JavaScript.

- **Light:** a lesson loads the editor (about 18 KB) and not the interpreter, which arrives with the worker on the first Run. So `runner.ts` may import only types from `hosts/browser.ts`.
- **Nothing jumps:** the editor has the code block's exact size, and a style keeps room for the buttons until the script adds them.
- **It leans on Expressive Code's HTML** (the `data-language` and `data-code` attributes), which an update could change. `npm run browser:check` opens every lesson, compares each editor with the Markdown, and runs it.

Lessons can end with challenges, which use the same editor: see `docs/challenges.md`.

## Tide code on the site is tested

`tests/site.test.ts` (part of `npm test`) runs every ```` ```tide ```` block on every page as a whole program named `main.tide`:

- If the next block is ```` ```text title="Output" ````, the program must print exactly that, error message included. Write it by hand from what Tide should print, as with `examples/*.out`.
- Without an Output block, the program must run without an error.
- `<!-- tide: input Sam | 30 -->` on the line before a block answers `input()` with "Sam", then "30".
- `<!-- tide: skip -->` on the line before a block doesn't run it. Use it only for a program whose output depends on chance, or for syntax Tide doesn't support yet.
- `<!-- tide: test -->` on the line before a block runs it the way `tide test` does: its Output block holds the program's output, then the test report.

A line like `# shapes.tide` in a block starts another file, for showing `use`: what's after it is that file.

Use ```` ```text ```` (no title) for output that isn't checked, and ```` ```sh ````, ```` ```js ```` or ```` ```python ```` for other languages. The same test checks that the grammar's keywords match the lexer's.

## Writing pages

- Link between pages with relative links (`../loops/`), because the site lives under `/tide/`. A link starting with `/` would skip the base.
- Describe what Tide does today. Mention a later version only to say something isn't there yet.
- Tour lessons teach, in order, with one idea per section. Reference pages list every rule for one topic, mostly in tables.
- A new page in `tour/` or `reference/` appears in the sidebar by itself; set `sidebar.order` in its frontmatter. Starlight adds Previous and Next links at the bottom of every page, so pages don't need their own "Next:" line.
- Keep it simple: plain Markdown, tables and code blocks. Short code lines read best: on a phone, a line longer than about 40 characters scrolls sideways.

## Deploying

`.github/workflows/site.yml` builds the site on every pull request that touches `site/`, `syntax/`, `src/`, `hosts/`, `examples/`, `challenges/`, `skills/` or `CHANGELOG.md`, and on `main` deploys it to GitHub Pages. The owner turns this on once: **Settings → Pages → Build and deployment → Source: GitHub Actions**. Moving to a custom domain later means changing `site` and removing `base` in `site/astro.config.mjs`, removing `/tide` from the home page's links (`index.mdx`; they include it so they work at `/tide` without the last slash, and `tests/site.test.ts` checks them), and setting the domain in the same Pages settings.
