// Files for programs run by the `tide` command, and the limit on which ones.
//
// A program can use what's in the folder `tide` was run from, and in any
// folder named with `--allow`. Nothing else, so running someone else's
// script (or one an AI agent wrote) can't read your keys or change your
// photos. Every path a program gives goes through `locate` first.

import { lstat, mkdir, readFile, readdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { FileProblem, type Files } from "../src/host.js";

const ALLOW_HINT = "To allow another folder, name it before the program: tide run --allow <folder> <file.tide>";

const IS_FOLDER = "it's a folder, not a file";
const NOT_FOLDER = "part of the path is a file, not a folder";

/** What the computer's error codes mean, said so they fit in a sentence. */
const REASONS = new Map([
  ["ENOENT", "there's nothing there with that name"],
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

const outside = () =>
  new FileProblem("it's outside the folder this program can use", { outside: true, hint: ALLOW_HINT });

/** Whether `path` is `folder` itself or somewhere in it. Both are full paths. */
function isInside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  // On Windows, the way to another drive is a full path.
  return way !== ".." && !way.startsWith(".." + sep) && !isAbsolute(way);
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

  /** `folder` is where paths start; `allow` lists more folders the program can use. */
  constructor(
    private readonly folder: string = process.cwd(),
    allow: string[] = [],
  ) {
    this.allowed = [folder, ...allow.map((path) => resolve(folder, path))];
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
    if (!real.some((folder) => isInside(folder, place))) throw outside();
    return place;
  }

  read(path: string): Promise<string> {
    return attempt(async () => {
      const place = await this.locate(path);
      await requireFile(place);
      const bytes = await readFile(place);
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new FileProblem("it isn't text (Tide reads UTF-8)");
      }
    });
  }

  write(path: string, text: string): Promise<void> {
    return attempt(async () => {
      const place = await this.locate(path);
      if (await exists(place)) await requireFile(place);
      await mkdir(dirname(place), { recursive: true });
      await writeFile(place, text);
    });
  }

  list(path: string): Promise<string[]> {
    return attempt(async () => {
      const entries = await readdir(await this.locate(path), { withFileTypes: true });
      return entries.map((entry) => entry.name + (entry.isDirectory() ? "/" : ""));
    });
  }

  rename(path: string, newPath: string): Promise<void> {
    return attempt(async () => {
      const from = await this.locate(path);
      const to = await this.locate(newPath);
      await requireFile(from);
      if (await exists(to)) throw new FileProblem("the new name is already taken");
      await mkdir(dirname(to), { recursive: true });
      await rename(from, to);
    });
  }
}

const exists = (place: string) =>
  lstat(place).then(
    () => true,
    () => false,
  );

/** Folders aren't text, and neither are things like printers, which reading could wait on forever. */
async function requireFile(place: string): Promise<void> {
  const found = await stat(place);
  if (!found.isFile()) throw new FileProblem(found.isDirectory() ? IS_FOLDER : "it isn't an ordinary file");
}
