// A small pretend folder, kept in memory: Tidepool's files, and the tests'.
//
// It behaves like the real thing (hosts/node-files.ts; one set of tests
// runs on both), but a program in a browser has no business with the files
// on the visitor's computer, so these vanish when the program ends.

import { FileProblem, type Files } from "../src/host.js";
import { isHidden, offLimits, refuseProgram } from "./limits.js";

export class MemoryFiles implements Files {
  /** What's in each file, by its path: "notes/today.txt". A folder is there if something is in it. */
  private readonly files: Map<string, string>;

  constructor(files: Record<string, string> = {}) {
    this.files = new Map(Object.entries(files));
  }

  /** The one way to write a path: "./notes/../a.txt" is "a.txt". The folder itself is "". */
  private locate(path: string): string {
    const outside = offLimits(
      "it's outside the folder this program can use",
      "Here, a program has a small pretend folder of its own, and nothing else.",
    );
    if (path.startsWith("/")) throw outside;
    const parts: string[] = [];
    for (const part of path.split("/")) {
      if (part === "..") {
        if (parts.pop() === undefined) throw outside;
      } else if (part !== "" && part !== ".") parts.push(part);
    }
    if (parts.some(isHidden)) throw offLimits("hidden files are off limits");
    return parts.join("/");
  }

  private isFolder(place: string): boolean {
    return place === "" || [...this.files.keys()].some((file) => file.startsWith(place + "/"));
  }

  async read(path: string): Promise<string> {
    const place = this.locate(path);
    const text = this.files.get(place);
    if (text !== undefined) return text;
    throw new FileProblem(this.isFolder(place) ? "it's a folder, not a file" : "there's nothing there with that name");
  }

  async write(path: string, text: string): Promise<void> {
    const place = this.locate(path);
    refuseProgram(place);
    if (this.isFolder(place)) throw new FileProblem("it's a folder, not a file");
    const parts = place.split("/");
    if (parts.some((_, i) => i > 0 && this.files.has(parts.slice(0, i).join("/")))) {
      throw new FileProblem("part of the path is a file, not a folder");
    }
    this.files.set(place, text);
  }

  async append(path: string, text: string): Promise<void> {
    await this.write(path, (this.files.get(this.locate(path)) ?? "") + text);
  }

  async list(path: string): Promise<string[]> {
    const place = this.locate(path);
    if (this.files.has(place)) throw new FileProblem("part of the path is a file, not a folder");
    if (!this.isFolder(place)) throw new FileProblem("there's nothing there with that name");
    const start = place === "" ? "" : place + "/";
    const inside = [...this.files.keys()].filter((file) => file.startsWith(start));
    // "notes/today.txt" shows up in the main folder as "notes/".
    return [...new Set(inside.map((file) => /^[^/]*\/?/.exec(file.slice(start.length))![0]))];
  }

  async rename(path: string, newPath: string): Promise<void> {
    const [from, to] = [this.locate(path), this.locate(newPath)];
    refuseProgram(from, "rename");
    const text = await this.read(from);
    if (this.files.has(to) || this.isFolder(to)) throw new FileProblem("the new name is already taken");
    await this.write(to, text);
    this.files.delete(from);
  }

  async delete(path: string): Promise<void> {
    const place = this.locate(path);
    refuseProgram(place, "delete");
    await this.read(place); // for its errors: a folder, or nothing there
    this.files.delete(place);
  }
}
