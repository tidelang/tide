// Files for programs run by the `tide` command, and the limit on which ones.
//
// A program can use what's in the folder `tide` was run from, and in any
// folder named with `--allow`. Nothing else, so running someone else's
// script (or one an AI agent wrote) can't read your keys or change your
// photos. Every path a program gives goes through `locate` first. Hidden
// files are off limits too, unless named themselves (see hosts/limits.ts).

import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { FileProblem, type Files, type ProgramFile } from "../src/host.js";
import { MISSING, NOT_FOLDER, RealDisk, type Disk } from "./disk.js";
import { isHidden, offLimits, refuseProgram } from "./limits.js";

const ALLOW_HINT = "To allow another folder, name it before the program: tide run --allow <folder> <file.tide>";

const IS_FOLDER = "it's a folder, not a file";

/** What the computer's error codes mean, said so they fit in a sentence. */
const REASONS = new Map([
  ["ENOENT", MISSING],
  ["EISDIR", IS_FOLDER],
  ["ENOTDIR", NOT_FOLDER],
  ["EEXIST", NOT_FOLDER],
  ["EACCES", "your computer doesn't allow it"],
  ["EPERM", "your computer doesn't allow it"],
  ["ENOSPC", "the disk is full"],
  ["ENAMETOOLONG", "the name is too long"],
  ["ERR_INVALID_ARG_VALUE", "a path can't have that character in it"],
]);

const codeOf = (error: unknown) => String((error as NodeJS.ErrnoException).code);

/** Does something with a file, turning the computer's errors into reasons a program can handle. */
async function attempt<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof FileProblem) throw error;
    const code = codeOf(error);
    throw new FileProblem(REASONS.get(code) ?? `your computer says ${code}`);
  }
}

const outside = () => offLimits("it's outside the folder this program can use", ALLOW_HINT);

/**
 * Folders macOS and Windows hide without a dot in the name. What's in them
 * can start by itself with the computer, and people do run programs from
 * their home folder.
 */
const HIDDEN_AT_HOME = ["Library", "AppData"];

/** Whether `path` is `folder` itself or somewhere in it. Both are full paths. */
function isInside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  // On Windows, the way to another drive is a full path.
  return way !== ".." && !way.startsWith(".." + sep) && !isAbsolute(way);
}

/** Whether something hidden is on the way from `folder` to `place`. Naming a hidden folder with `--allow` opens it. */
function hides(folder: string, place: string, home: string): boolean {
  if (relative(folder, place).split(sep).some(isHidden)) return true;
  return HIDDEN_AT_HOME.map((name) => join(home, name)).some(
    (hidden) => isInside(hidden, place) && !isInside(hidden, folder),
  );
}

/**
 * Where a path really leads, once every link on the way is followed. The
 * end of it may not exist yet, for a file that's about to be made.
 */
async function follow(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
  }
  // A link to something that doesn't exist: writing to it would make a file
  // wherever it points, and there's no real path to check.
  const link = await lstat(path).catch(() => null);
  if (link) throw outside();
  return join(await follow(dirname(path)), basename(path));
}

export class NodeFiles implements Files {
  private readonly allowed: string[];
  /**
   * Whether the program has seen anything about the person's files. Then it
   * can't use the web any more (see `fetch` in hosts/node.ts).
   */
  looked = false;

  /** `folder` is where paths start; `allow` lists more folders the program can use; `disk` is where changes go. */
  constructor(
    private readonly folder: string = process.cwd(),
    allow: string[] = [],
    private readonly home: string = homedir(),
    private readonly disk: Disk = new RealDisk(),
  ) {
    this.allowed = [folder, ...allow.map((path) => resolve(folder, path))];
  }

  /** Whether the program changed files in memory only, as in `tide test`. */
  get unsaved(): boolean {
    return this.disk.unsaved;
  }

  /**
   * The real place a path leads to, if the program can use it. It's checked
   * twice. First as written, so a path that's plainly outside never touches
   * the disk (on Windows, only looking at `\\server\share` contacts that
   * server). Then with links followed, since a link in the folder can lead
   * out of it.
   */
  private async locate(path: string): Promise<string> {
    const full = resolve(this.folder, path);
    const real = await Promise.all(this.allowed.map(follow));
    if (![...this.allowed, ...real].some((folder) => isInside(folder, full))) throw outside();
    const place = await follow(full);
    const around = real.filter((folder) => isInside(folder, place));
    if (around.length === 0) throw outside();
    const home = await follow(this.home);
    if (around.every((folder) => hides(folder, place, home))) {
      throw offLimits(
        "hidden files are off limits",
        "Hidden files can hold passwords or settings. To allow one, name it before the program: tide run --allow .env <file.tide>",
      );
    }
    return place;
  }

  /** Does something that tells the program about the person's files, if only that one isn't there. */
  private look<T>(work: () => Promise<T>): Promise<T> {
    this.looked = true;
    return attempt(work);
  }

  /**
   * Not a `look`: code isn't the person's data, so a program in several
   * files can still use the web. For that to hold, it has to be code, so a
   * link called `notes.tide` that leads to something else is refused.
   */
  program(path: string, from: string | null): Promise<ProgramFile> {
    return attempt(async () => {
      const shown = join(dirname(from ?? ""), path);
      const place = await this.locate(shown);
      if (!/\.tide$/i.test(place)) throw offLimits("it's a link to something that isn't a Tide program");
      // A byte order mark says how the file is stored, and isn't code (see openSource in cli/main.ts).
      return { id: place, path: shown, text: (await this.text(place)).replace(/^\uFEFF/, "") };
    });
  }

  read(path: string): Promise<string> {
    return this.look(async () => this.text(await this.locate(path)));
  }

  /** The text in the file at a place that `locate` has checked. */
  private async text(place: string): Promise<string> {
    await this.requireFile(place);
    const bytes = await this.disk.read(place);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new FileProblem("it isn't text (Tide reads UTF-8)");
    }
  }

  write(path: string, text: string): Promise<void> {
    return this.change(path, (place) => this.disk.write(place, text));
  }

  append(path: string, text: string): Promise<void> {
    return this.change(path, (place) => this.disk.append(place, text));
  }

  /** Writes to a file with `save`, once it's sure the program can. */
  private async change(path: string, save: (place: string) => Promise<void>): Promise<void> {
    const work = attempt(async () => {
      const place = await this.locate(path);
      refuseProgram(basename(place));
      if ((await this.disk.kind(place)) !== null) await this.requireFile(place);
      await this.disk.makeFolder(dirname(place));
      await save(place);
    });
    // Writing says nothing about the files that are there, unless it fails.
    await work.catch((problem) => {
      this.looked = true;
      throw problem;
    });
  }

  list(path: string): Promise<string[]> {
    return this.look(async () => {
      const names = await this.disk.list(await this.locate(path));
      return [...names].filter(([name]) => !isHidden(name)).map(([name, isFolder]) => name + (isFolder ? "/" : ""));
    });
  }

  rename(path: string, newPath: string): Promise<void> {
    return this.look(async () => {
      const from = await this.locate(path);
      const to = await this.locate(newPath);
      refuseProgram(basename(from), "rename");
      refuseProgram(basename(to));
      await this.requireFile(from);
      if ((await this.disk.kind(to)) !== null) throw new FileProblem("the new name is already taken");
      await this.disk.makeFolder(dirname(to));
      await this.disk.rename(from, to);
    });
  }

  /**
   * Deletes one file, for good: it doesn't go to the trash. A folder is
   * refused, since one short call could then take everything in it.
   */
  delete(path: string): Promise<void> {
    return this.look(async () => {
      const place = await this.locate(path);
      refuseProgram(basename(place), "delete");
      // `place` is where a link leads, so deleting it would take a file with
      // a name the program never wrote.
      const named = await lstat(resolve(this.folder, path)).catch(() => null);
      if (named?.isSymbolicLink()) throw new FileProblem("it's a link to something else");
      await this.requireFile(place);
      await this.disk.delete(place);
    });
  }

  /** Folders aren't text, and neither are things like printers, which reading could wait on forever. */
  private async requireFile(place: string): Promise<void> {
    const kind = await this.disk.kind(place);
    if (kind === null) throw new FileProblem(MISSING);
    if (kind !== "file") throw new FileProblem(kind === "folder" ? IS_FOLDER : "it isn't an ordinary file");
  }
}
