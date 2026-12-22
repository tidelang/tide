# The VS Code extension

`vscode/` is an extension that teaches VS Code about `.tide` files: colors, comment toggling (`#`), bracket and quote closing, indenting, and the Tide Dark and Tide Light themes. It holds only settings files, no code, so there is nothing to build or install first.

| Path | What it holds |
| --- | --- |
| `vscode/package.json` | The manifest: which files are Tide, and where the grammar, themes and icons are. `private`, so npm refuses to publish it |
| `vscode/language-configuration.json` | Comments, brackets, auto-closing and indenting |
| `vscode/syntaxes/`, `vscode/themes/`, `vscode/images/` | Copies of the files in `syntax/` and the logo, since an extension can only use files in its own folder. Change the originals, then copy; `tests/vscode.test.ts` checks they match |

## Trying a change

In VS Code, open this repository, pick **Tide: try the VS Code extension** in Run and Debug (Cmd+Shift+D) and press F5. A second window opens with the extension loaded. After an edit, press Cmd+R there.

To see why something has the color it does, run **Developer: Inspect Editor Tokens and Scopes** from the Command Palette.

## Installing it on your own computer

From the repository, link the folder into VS Code's extensions (on a Mac or Linux):

```sh
ln -s "$PWD/vscode" ~/.vscode/extensions/tidelang.tide-0.1.0
```

Then run **Developer: Reload Window** from the Command Palette. It's a link, not a copy, so later edits only need another reload, and moving or renaming the repository breaks it. To uninstall, delete the link: `rm ~/.vscode/extensions/tidelang.tide-0.1.0`.

## Later: sharing it with everyone

Not started. The extension works only from this repository, and the docs site doesn't offer it yet. The outside facts here were checked on 2026-12-21 against the [VS Code](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and [Open VSX](https://github.com/eclipse/openvsx/wiki/Publishing-Extensions) publishing guides; read those again first, since the rules change.

There are three ways to share it, and one `.vsix` file (the packaged extension) serves them all:

| Where | Who it reaches | What it needs |
| --- | --- | --- |
| A `.vsix` on a GitHub release | Anyone willing to install a file by hand | Only the packaging tool |
| [VS Code Marketplace](https://marketplace.visualstudio.com/vscode) | VS Code's Extensions panel | A publisher, made with a Microsoft account |
| [Open VSX](https://open-vsx.org/) | Editors that can't use Microsoft's store, such as Cursor and VSCodium | An Eclipse account linked to GitHub, a signed Publisher Agreement and an access token |

### 1. Get it ready (an agent can do this)

- [ ] Ask the owner to approve `@vscode/vsce`, Microsoft's packaging tool. It's a new dependency.
- [ ] Copy `LICENSE` into `vscode/`, and give the extension its own `vscode/CHANGELOG.md`.
- [ ] Add a screenshot to `vscode/README.md`, which becomes the store page. Its images must be PNGs at `https` addresses, not SVGs.
- [ ] Choose the version. The extension has its own, separate from Tide's.
- [ ] Run `vsce package` in `vscode/`. Two things to watch: whether it accepts `"private": true` in `package.json`, and whether it accepts `images/tide.svg` as the file icon, since it refuses some SVGs. A PNG works there too.
- [ ] Remove the link from "Installing it on your own computer", then test the real file: `code --install-extension tide-<version>.vsix`.
- [ ] Keep `.vsix` files out of git with a line in `.gitignore`.

### 2. Publish it (the owner does this)

- [ ] **Marketplace:** [create a publisher](https://marketplace.visualstudio.com/manage) with the ID `tidelang`, matching `publisher` in `vscode/package.json`. An ID can't be changed later. Then upload the `.vsix` on that same page, which needs no token.
- [ ] **Open VSX:** follow its guide to make the account, sign the agreement and create a token, then run `npx ovsx create-namespace tidelang` and `npx ovsx publish <file>`.

Neither store had a public `tidelang` page when checked, but only creating it proves the name is free. Removing an extension from the Marketplace retires its name for good, so unpublish instead.

Avoid building on Azure DevOps access tokens, which older guides use with `vsce publish`: the global ones stop working on January 27, 2027. To publish automatically later, use the Marketplace's Trusted Publishing from GitHub Actions. That's a new workflow, so it needs the owner's OK and a review against `docs/security.md`.

### 3. Tell people (only once the store pages are live)

- [ ] `site/src/content/docs/start/install.md`: a "Use Tide in VS Code" section with the store links, how to install, and a screenshot.
- [ ] `site/src/content/docs/index.mdx`: mention it beside Tidepool and the `tide` command.
- [ ] `site/src/content/docs/roadmap.md`: mark the VS Code extension as released.
- [ ] `README.md`: a line under "Install".
- [ ] `docs/status.md`, `CHANGELOG.md` and this file: say it's published, and replace this section with how to release an update.
- [ ] Run `npm run site:build`, and try every link as a visitor would.
