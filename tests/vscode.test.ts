// The VS Code extension (vscode/). It has no code of its own, only settings
// files, so these check that the files are there and agree with the rest.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFile(join(ROOT, path));

describe("the VS Code extension", () => {
  // An extension can only use files in its own folder, so it has copies.
  for (const [original, copy] of [
    ["syntax/tide.tmLanguage.json", "vscode/syntaxes/tide.tmLanguage.json"],
    ["syntax/tide-dark.json", "vscode/themes/tide-dark.json"],
    ["syntax/tide-light.json", "vscode/themes/tide-light.json"],
    ["docs/images/tide-mark.svg", "vscode/images/tide.svg"],
    ["docs/images/tide-mark.png", "vscode/images/tide.png"],
  ]) {
    it(`${copy} is the same as ${original}`, async () => {
      const same = (await read(original)).equals(await read(copy));
      expect(same, `copy it again: cp ${original} ${copy}`).toBe(true);
    });
  }

  it("points only to files that exist, and to the grammar by its real name", async () => {
    const { icon, contributes } = JSON.parse((await read("vscode/package.json")).toString());
    const [language] = contributes.languages;
    const [grammar] = contributes.grammars;
    const themes = contributes.themes.map((theme: { path: string }) => theme.path);
    for (const path of [
      icon,
      language.configuration,
      language.icon.light,
      language.icon.dark,
      grammar.path,
      ...themes,
    ]) {
      expect(existsSync(join(ROOT, "vscode", path)), path).toBe(true);
    }
    expect(grammar.language).toBe(language.id);
    expect(grammar.scopeName).toBe(JSON.parse((await read("syntax/tide.tmLanguage.json")).toString()).scopeName);
  });
});
