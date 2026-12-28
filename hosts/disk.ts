// Where file changes go: onto the real disk for `tide run`, or only into
// memory for `tide test`.
//
// Tests get run again and again, by people and by AI agents. If each time
// really added a line to a file, or renamed one, testing a program would
// slowly change the files it's for. So `tide test` works on a draft.
//
// Every place here is a full path that hosts/node-files.ts has already
// checked, with links followed. The limits live there, so both kinds of
// disk have exactly the same ones.

import {
  access,
  appendFile,
  constants,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname } from "node:path";
import { FileProblem } from "../src/host.js";

export const MISSING = "there's nothing there with that name";
export const NOT_FOLDER = "part of the path is a file, not a folder";

/** What's at a place: `other` is something like a printer, and null is nothing. */
export type Kind = "file" | "folder" | "other" | null;

export interface Disk {
  /** Whether there are changes that were only made in memory. */
  readonly unsaved: boolean;
  kind(place: string): Promise<Kind>;
  read(place: string): Promise<Uint8Array>;
  write(place: string, text: string): Promise<void>;
  append(place: string, text: string): Promise<void>;
  /** The names in a folder, each with whether it's a folder itself. */
  list(place: string): Promise<Map<string, boolean>>;
  rename(from: string, to: string): Promise<void>;
  delete(place: string): Promise<void>;
  /** Makes a folder, and the ones it's in, unless they're there. */
  makeFolder(place: string): Promise<void>;
}

export class RealDisk implements Disk {
  readonly unsaved = false;

  async kind(place: string): Promise<Kind> {
    try {
      const found = await stat(place);
      return found.isFile() ? "file" : found.isDirectory() ? "folder" : "other";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  read(place: string): Promise<Uint8Array> {
    return readFile(place);
  }

  write(place: string, text: string): Promise<void> {
    return writeFile(place, text);
  }

  append(place: string, text: string): Promise<void> {
    return appendFile(place, text);
  }

  async list(place: string): Promise<Map<string, boolean>> {
    const entries = await readdir(place, { withFileTypes: true });
    return new Map(entries.map((entry) => [entry.name, entry.isDirectory()]));
  }

  rename(from: string, to: string): Promise<void> {
    return rename(from, to);
  }

  async delete(place: string): Promise<void> {
    // Computers let you delete a file that's protected against changes, as
    // long as its folder isn't. Someone protected it for a reason, so Tide doesn't.
    await access(place, constants.W_OK);
    await unlink(place);
  }

  async makeFolder(place: string): Promise<void> {
    await mkdir(place, { recursive: true });
  }
}

/** A piece of a file: text the program wrote, or what the real file holds, read only when it's needed. */
type Part = () => Promise<Uint8Array>;

const written = (text: string): Part => {
  const bytes = new TextEncoder().encode(text);
  return async () => bytes;
};

/**
 * Reads the real disk, and keeps changes in memory on top of it. The program
 * sees its own changes, and they're gone when it ends.
 */
export class DraftDisk implements Disk {
  /** The files that changed, in pieces so that adding to a long file stays quick. Null is one that was deleted or renamed away. */
  private readonly files = new Map<string, Part[] | null>();
  /** The folders that would have been made. */
  private readonly folders = new Set<string>();

  constructor(private readonly real: Disk = new RealDisk()) {}

  get unsaved(): boolean {
    return this.files.size > 0;
  }

  async kind(place: string): Promise<Kind> {
    if (this.files.get(place)) return "file";
    if (this.folders.has(place)) return "folder";
    return this.files.has(place) ? null : this.real.kind(place);
  }

  async read(place: string): Promise<Uint8Array> {
    return Buffer.concat(await Promise.all(this.parts(place).map((part) => part())));
  }

  /** The pieces of a file that's there. */
  private parts(place: string): Part[] {
    return this.files.get(place) ?? [() => this.real.read(place)];
  }

  async write(place: string, text: string): Promise<void> {
    this.files.set(place, [written(text)]);
  }

  async append(place: string, text: string): Promise<void> {
    const parts = (await this.kind(place)) === null ? [] : this.parts(place);
    parts.push(written(text));
    this.files.set(place, parts);
  }

  async list(place: string): Promise<Map<string, boolean>> {
    const kind = await this.kind(place);
    if (kind !== "folder") throw new FileProblem(kind === null ? MISSING : NOT_FOLDER);
    const names = this.folders.has(place) ? new Map<string, boolean>() : await this.real.list(place);
    for (const [file, parts] of this.files) {
      if (dirname(file) !== place) continue;
      if (parts) names.set(basename(file), false);
      else names.delete(basename(file));
    }
    for (const folder of this.folders) if (dirname(folder) === place) names.set(basename(folder), true);
    return names;
  }

  async rename(from: string, to: string): Promise<void> {
    this.files.set(to, this.parts(from));
    this.files.set(from, null);
  }

  async delete(place: string): Promise<void> {
    this.files.set(place, null);
  }

  async makeFolder(place: string): Promise<void> {
    const kind = await this.kind(place);
    if (kind === "folder") return;
    if (kind !== null) throw new FileProblem(NOT_FOLDER);
    await this.makeFolder(dirname(place));
    this.folders.add(place);
  }
}
