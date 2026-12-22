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

## Not done yet

- **A `.vsix` file** others can install: needs Microsoft's `@vscode/vsce`, a new tool, so it needs the owner's OK. It also wants a `LICENSE` in `vscode/`.
- **The Marketplace** (and Open VSX, which Cursor uses): needs publisher accounts named `tidelang`, which the owner creates.
