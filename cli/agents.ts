// `tide agents`: puts the guide that teaches AI agents Tide where they look
// for it, so nobody has to dig it out of node_modules.
//
// It's a command, rather than something that happens when Tide is installed,
// on purpose: what an agent reads tells it what to do, so the person decides
// when that changes, and in which project.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { VERSION } from "../src/version.js";
import type { CliIO } from "./main.js";

/** Where agents look for skills, in a project or in the person's home folder (see `docs/agents.md`). */
const PLACES = [
  { folder: ".agents", readBy: "Codex, Gemini CLI, Cursor, GitHub Copilot and others" },
  { folder: ".claude", readBy: "Claude Code" },
];

/**
 * The guide that came with this Tide. It's in the package's own folder,
 * which is one level above this file when Tide runs from source
 * (`cli/agents.ts`) and two when it's built (`dist/cli/agents.js`).
 */
export async function ownGuide(thisFile: string = import.meta.url): Promise<string> {
  const guideFrom = (up: string) => readFile(new URL(`${up}skills/tide/SKILL.md`, thisFile), "utf8");
  return unixLines(await guideFrom("../").catch(() => guideFrom("../../")));
}

/** `tide agents` for the project in the current folder, or `tide agents --global` for every project. */
export async function giveGuide(options: string[], io: CliIO): Promise<number> {
  const unknown = options.find((option) => option !== "--global");
  if (unknown !== undefined) {
    io.err(`Unknown option '${unknown}'.\nUse tide agents for this project, or tide agents --global for all of them.`);
    return 1;
  }
  const base = options.length > 0 ? io.home : "";
  const guide = await io.guide();

  // One host for both questions, so that answers piped in aren't lost between them.
  const host = io.createHost({ allow: [], allowWeb: false, args: [] });
  let exitCode = 0;
  let changed = false;
  try {
    for (const { folder, readBy } of PLACES) {
      const path = join(base, folder, "skills", "tide", "SKILL.md");
      const old = await io.readFile(path).then(unixLines, () => null);
      if (old === signed(guide)) {
        io.out(`${path} is already up to date.`);
        continue;
      }
      if (old !== null && old !== guide && !isUntouched(old)) {
        io.out(`${path} isn't the guide from this Tide, and may have changes you made.`);
        const answer = await host.readLine("Replace it? (y/n) ");
        if (!/^y(es)?$/i.test(answer?.trim() ?? "")) {
          io.out(`Left ${path} as it was.`);
          // With nobody there to ask, a script should hear that it isn't up to date.
          if (answer === null) exitCode = 1;
          continue;
        }
      }
      try {
        await io.writeFile(path, signed(guide));
      } catch {
        io.err(`Can't save the file '${path}'. Check that you're allowed to change it.`);
        exitCode = 1;
        continue;
      }
      changed = true;
      io.out(`${old === null ? "Added" : "Updated"} ${path}, for ${readBy}.`);
    }
  } finally {
    host.close();
  }
  if (changed) {
    io.out("\nStart your agent again so it finds the guide, then ask it for a Tide program.");
    io.out("After you update Tide, run this again to update the guide.");
  }
  return exitCode;
}

/** Git on Windows may change a file's line endings, which isn't an edit. */
function unixLines(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

/**
 * The guide with a last line saying where it came from, and a fingerprint of
 * what's above it. That's how a later `tide agents` tells an old copy, which
 * is safe to replace, from one that somebody edited.
 */
function signed(guide: string): string {
  return `${guide}\n<!-- Copied by "tide agents" from Tide ${VERSION}, ${fingerprint(guide)} -->\n`;
}

/** Whether some text is a copy this command made, of any version, that nobody has changed. */
function isUntouched(text: string): boolean {
  const [, guide, mark] = /^([\s\S]*)\n<!-- Copied by "tide agents" from Tide \S+, (\w+) -->\n$/.exec(text) ?? [];
  return guide !== undefined && fingerprint(guide) === mark;
}

function fingerprint(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
