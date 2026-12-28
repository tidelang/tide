// Which files are off limits even inside a folder a program can use. The
// real files (hosts/node-files.ts) and the pretend ones
// (hosts/memory-files.ts) share these rules.

import { FileProblem } from "../src/host.js";

/** A path the host doesn't let the program use at all. */
export const offLimits = (reason: string, hint?: string) => new FileProblem(reason, { outside: true, hint });

/**
 * Hidden files, whose names start with a dot, are where other tools keep
 * passwords (`.env`) and things they run by themselves (`.git/hooks`, an AI
 * agent's settings). Writing one of those would be a way to run any command.
 */
export const isHidden = (name: string) => name.startsWith(".");

/**
 * A program can't write another program. If it could, it could save what it
 * read from your files inside one, which would send it away when it's run
 * (see `fetch` in hosts/node.ts). It can't delete or rename one either, so a
 * script that tidies up a folder never takes your code with it. Windows
 * ignores dots and spaces at the end of a name, and what's after a colon
 * isn't part of it.
 */
export function refuseProgram(name: string, change: "write" | "rename" | "delete" = "write"): void {
  if (/\.tide[. ]*(:|$)/i.test(name)) throw offLimits(`a program can't ${change} Tide programs`);
}
