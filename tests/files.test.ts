// Files: the built-ins, the real files behind `tide run` (hosts/node-files.ts)
// and the pretend ones in Tidepool (hosts/memory-files.ts). What a program
// must never reach is tested on a real disk, with real links.
import { spawnSync } from "node:child_process";
import { Stats } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftDisk, RealDisk } from "../hosts/disk.js";
import { MemoryFiles } from "../hosts/memory-files.js";
import { NodeFiles } from "../hosts/node-files.js";
import { NodeHost } from "../hosts/node.js";
import { FileProblem, type Files } from "../src/host.js";
import { run } from "../src/index.js";
import { MemoryHost } from "./run.js";

const CLI = fileURLToPath(new URL("../cli/tide.ts", import.meta.url));

/** A new folder for each test: `home` is the one programs may use, and `secret` is beside it. */
let base = "";
let home = "";
let secret = "";
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "tide-files-")));
  home = join(base, "home");
  secret = join(base, "secret");
  await mkdir(home);
  await mkdir(secret);
  await writeFile(join(secret, "key.txt"), "hidden");
});
afterEach(() => rm(base, { recursive: true, force: true }));

/** What `tide test` uses: the real files, with changes only in memory. */
const draft = () => new NodeFiles(home, [], homedir(), new DraftDisk());

/** What went wrong, for work that must fail with a FileProblem. */
async function problem(work: Promise<unknown> | (() => Promise<unknown>)): Promise<FileProblem> {
  const error = await (typeof work === "function" ? work() : work).then(
    () => null,
    (error: unknown) => error,
  );
  expect(error).toBeInstanceOf(FileProblem);
  return error as FileProblem;
}

for (const [name, make] of [
  ["real files", () => new NodeFiles(home)],
  ["a draft", draft],
  ["pretend files", () => new MemoryFiles()],
] as [string, () => Files][]) {
  describe(name, () => {
    it("writes, replaces, reads, lists and renames", async () => {
      const files = make();
      expect(await files.list(".")).toEqual([]);
      await files.write("a.txt", "one\nπ 👋🏽");
      await files.write("./sub/../b.txt", "two");
      await files.write("notes/2026/may.txt", "deep");
      expect(await files.read("a.txt")).toBe("one\nπ 👋🏽");
      await files.write("a.txt", "new");
      expect(await files.read("./a.txt")).toBe("new");
      expect((await files.list(".")).filter((entry) => entry !== "sub/").sort()).toEqual(["a.txt", "b.txt", "notes/"]);
      expect(await files.list("notes")).toEqual(["2026/"]);
      expect(await files.list("notes/2026/")).toEqual(["may.txt"]);
      await files.rename("a.txt", "old/c.txt");
      expect(await files.read("old/c.txt")).toBe("new");
      expect((await problem(files.read("a.txt"))).message).toBe("there's nothing there with that name");
      await files.delete("old/c.txt");
      expect((await problem(files.read("old/c.txt"))).message).toBe("there's nothing there with that name");
      expect(await files.read("b.txt")).toBe("two");
      // The name is free again.
      await files.append("old/c.txt", "fresh");
      expect(await files.read("old/c.txt")).toBe("fresh");
    });

    it("adds to the end of a file, making it if needed", async () => {
      const files = make();
      await files.append("logs/run.txt", "one\n");
      await files.append("logs/run.txt", "é");
      await files.append("logs/run.txt", "");
      expect(await files.read("logs/run.txt")).toBe("one\né");
      expect((await problem(files.append("logs", "x"))).message).toBe("it's a folder, not a file");
      expect((await problem(files.append("logs/run.txt/a", "x"))).outside).toBe(false);
    });

    it("says why something can't be done", async () => {
      const files = make();
      await files.write("a.txt", "a");
      await files.write("notes/b.txt", "b");
      const missing = "there's nothing there with that name";
      expect((await problem(files.read("nope.txt"))).message).toBe(missing);
      expect((await problem(files.list("nope"))).message).toBe(missing);
      expect((await problem(files.rename("nope.txt", "b.txt"))).message).toBe(missing);
      expect((await problem(files.delete("nope.txt"))).message).toBe(missing);
      const folder = "it's a folder, not a file";
      expect((await problem(files.read("notes"))).message).toBe(folder);
      expect((await problem(files.read(""))).message).toBe(folder);
      expect((await problem(files.write("notes", "x"))).message).toBe(folder);
      expect((await problem(files.rename("notes", "other"))).message).toBe(folder);
      for (const path of ["notes", "notes/", ".", ""]) {
        expect((await problem(files.delete(path))).message, path).toBe(folder);
      }
      const taken = "the new name is already taken";
      expect((await problem(files.rename("a.txt", "notes/b.txt"))).message).toBe(taken);
      expect((await problem(files.rename("a.txt", "notes"))).message).toBe(taken);
      // Windows and other systems report these two differently, so only the kind of problem is checked.
      for (const work of [() => files.list("a.txt"), () => files.write("a.txt/c.txt", "x")]) {
        expect((await problem(work)).outside).toBe(false);
      }
      expect(await files.read("a.txt")).toBe("a");
      expect(await files.read("notes/b.txt")).toBe("b");
    });

    it("keeps a program inside its folder", async () => {
      const files = make();
      await files.write("a.txt", "a");
      for (const path of ["..", "../secret/key.txt", "x/../../secret/key.txt", "/etc/passwd", "../home2/a.txt"]) {
        for (const work of [
          () => files.read(path),
          () => files.write(path, "x"),
          () => files.append(path, "x"),
          () => files.list(path),
          () => files.rename(path, "b.txt"),
          () => files.rename("a.txt", path),
          () => files.delete(path),
        ]) {
          const { outside, hint } = await problem(work);
          expect(outside, path).toBe(true);
          expect(hint).toBeDefined();
        }
      }
      expect(await files.read("a.txt")).toBe("a");
      expect(await readFile(join(secret, "key.txt"), "utf8")).toBe("hidden");
    });
  });
}

for (const [name, make] of [
  ["real files", () => new NodeFiles(home)],
  ["a draft", draft],
  ["pretend files", () => new MemoryFiles()],
] as [string, () => Files][]) {
  describe(`off limits in ${name}`, () => {
    it("hidden files and folders", async () => {
      const files = make();
      await files.write("a.txt", "a");
      for (const path of [".hidden", "sub/.hidden/a.txt", ".hidden/a.txt"]) {
        for (const work of [
          () => files.read(path),
          () => files.write(path, "x"),
          () => files.append(path, "x"),
          () => files.list(path),
          () => files.rename("a.txt", path),
          () => files.delete(path),
        ]) {
          const { outside, message } = await problem(work);
          expect([outside, message], path).toEqual([true, "hidden files are off limits"]);
        }
      }
      expect(await files.list(".")).toEqual(["a.txt"]);
    });

    it("writing Tide programs, however the name is written", async () => {
      const files = make();
      await files.write("a.txt", "a");
      for (const path of ["b.tide", "B.TIDE", "b.tide.", "b.tide ", "b.tide::$DATA"]) {
        expect((await problem(() => files.write(path, "x"))).message, path).toBe("a program can't write Tide programs");
        expect((await problem(() => files.append(path, "x"))).message, path).toBe(
          "a program can't write Tide programs",
        );
        expect((await problem(() => files.rename("a.txt", path))).outside, path).toBe(true);
        expect((await problem(() => files.delete(path))).message, path).toBe("a program can't delete Tide programs");
        // Otherwise renaming it first would be a way to delete it.
        expect((await problem(() => files.rename(path, "c.txt"))).message, path).toBe(
          "a program can't rename Tide programs",
        );
      }
      await files.write("b.tide.txt", "fine");
    });
  });
}

describe("a draft of the real files", () => {
  beforeEach(async () => {
    await mkdir(join(home, "logs"));
    await writeFile(join(home, "logs", "run.txt"), "one\n");
    await writeFile(join(home, "photo.jpg"), Uint8Array.of(0xff, 0xd8));
  });

  /** Everything on the real disk, by its path. */
  const onDisk = async () =>
    Object.fromEntries(
      await Promise.all(
        (await readdir(home, { recursive: true, withFileTypes: true }))
          .filter((entry) => entry.isFile())
          .map(async (entry) => {
            const path = join(entry.parentPath, entry.name);
            return [relative(home, path), [...(await readFile(path))]];
          }),
      ),
    );

  it("shows the program its own changes, and leaves the disk alone", async () => {
    const before = await onDisk();
    const files = draft();
    expect(files.unsaved).toBe(false);
    expect(await files.read("logs/run.txt")).toBe("one\n");
    expect(files.unsaved).toBe(false);

    await files.append("logs/run.txt", "two\n");
    await files.append("logs/run.txt", "three\n");
    await files.write("logs/new.txt", "new");
    await files.write("made/deep/a.txt", "a");
    expect(files.unsaved).toBe(true);
    expect(await files.read("logs/run.txt")).toBe("one\ntwo\nthree\n");
    expect((await files.list("logs")).sort()).toEqual(["new.txt", "run.txt"]);
    expect((await files.list(".")).sort()).toEqual(["logs/", "made/", "photo.jpg"]);
    expect(await files.list("made")).toEqual(["deep/"]);
    expect(await onDisk()).toEqual(before);
    expect((await readdir(home)).sort()).toEqual(["logs", "photo.jpg"]);
  });

  it("renames real files in memory only, and lets the old name be used again", async () => {
    const before = await onDisk();
    const files = draft();
    await files.rename("logs/run.txt", "old.txt");
    expect(await files.read("old.txt")).toBe("one\n");
    expect((await problem(files.read("logs/run.txt"))).message).toBe("there's nothing there with that name");
    expect(await files.list("logs")).toEqual([]);
    await files.append("logs/run.txt", "fresh");
    expect(await files.read("logs/run.txt")).toBe("fresh");
    // Moved without being read as text.
    await files.rename("photo.jpg", "photos/1.jpg");
    expect((await problem(files.read("photos/1.jpg"))).message).toBe("it isn't text (Tide reads UTF-8)");
    expect(await onDisk()).toEqual(before);
  });

  it("deletes real files in memory only", async () => {
    const before = await onDisk();
    const files = draft();
    await files.delete("logs/run.txt");
    expect(files.unsaved).toBe(true);
    expect(await files.list("logs")).toEqual([]);
    expect((await problem(files.delete("logs/run.txt"))).message).toBe("there's nothing there with that name");
    expect(await onDisk()).toEqual(before);
  });

  it("isn't saved by tide test, which says so, and is by tide run", async () => {
    const program =
      'write_file("total.txt", "5")\nprint(read_file("total.txt"))\ntest "t" { assert read_file("total.txt") == "5" }';
    await writeFile(join(home, "a.tide"), program);
    const tide = (command: string) =>
      spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), CLI, command, "a.tide"], {
        cwd: home,
        encoding: "utf8",
      });
    const tested = tide("test");
    expect(tested.stderr).toBe("");
    expect(tested.stdout).toBe(
      '5\n✅ "t"\n\nThe test passes.\n\n' +
        "No files were changed: tide test only pretends to change them. tide run really does.\n",
    );
    expect(await readdir(home)).not.toContain("total.txt");
    expect(tide("run").stdout).toBe("5\n");
    expect(await readFile(join(home, "total.txt"), "utf8")).toBe("5");
  });

  it("passes on what the computer says about a place", async () => {
    await expect(new RealDisk().kind("a\0b")).rejects.toThrow("null bytes");
  });
});

describe("the limit on real files", () => {
  // "junction" lets Windows make these links without special rights; other systems ignore it.
  const link = (to: string, name: string) => symlink(to, join(home, name), "junction");

  it("isn't fooled by a link that leads out", async () => {
    await link(secret, "door");
    const files = new NodeFiles(home);
    for (const work of [
      () => files.read("door/key.txt"),
      () => files.write("door/key.txt", "x"),
      () => files.append("door/key.txt", "x"),
      () => files.write("door/new/deep.txt", "x"),
      () => files.list("door"),
      () => files.rename("door/key.txt", "mine.txt"),
      () => files.delete("door/key.txt"),
      () => files.delete("door"),
    ]) {
      expect((await problem(work)).outside).toBe(true);
    }
    expect(await readFile(join(secret, "key.txt"), "utf8")).toBe("hidden");
  });

  it("isn't fooled by a link to something that doesn't exist yet", async () => {
    await link(join(base, "later"), "door");
    const files = new NodeFiles(home);
    expect((await problem(files.write("door", "x"))).outside).toBe(true);
    expect((await problem(files.write("door/new.txt", "x"))).outside).toBe(true);
  });

  it("gives use the code of a program, and nothing else", async () => {
    const files = new NodeFiles(home, ["../shared"]);
    await mkdir(join(home, "lib"));
    await mkdir(join(home, ".hidden"));
    await mkdir(join(base, "shared"));
    await writeFile(join(home, "lib", "a.tide"), "\uFEFFlet x = 1");
    await writeFile(join(base, "shared", "b.tide"), "let y = 1");
    await writeFile(join(home, "notes.txt"), "private");
    await writeFile(join(home, ".hidden", "c.tide"), "hidden");
    await writeFile(join(secret, "d.tide"), "secret");
    await writeFile(join(home, "photo.tide"), Uint8Array.of(0xff, 0xd8, 0xff));

    // The path starts from the file with the `use`, and is shown the way that one's is.
    const id = join(home, "lib", "a.tide");
    const path = join("lib", "a.tide");
    expect(await files.program("./lib/a.tide", null)).toEqual({ id, path, text: "let x = 1" });
    expect(await files.program("./a.tide", join("lib", "main.tide"))).toEqual({ id, path, text: "let x = 1" });
    expect(await files.program("../lib/a.tide", join(home, "lib", "main.tide"))).toEqual({
      id,
      path: id,
      text: "let x = 1",
    });
    expect((await files.program("../shared/b.tide", "main.tide")).text).toBe("let y = 1");

    for (const [name, to] of [
      ["note.tide", join(home, "notes.txt")],
      ["key.tide", join(secret, "key.txt")],
      ["d.tide", join(secret, "d.tide")],
    ]) {
      // Windows only lets some people make links to files; there, the test above of links to folders has to do.
      if ((await symlink(to, join(home, name)).catch(() => "no links here")) === undefined) {
        expect((await problem(files.program(`./${name}`, null))).outside, name).toBe(true);
      }
    }
    await link(secret, "door");
    for (const wrong of ["../secret/d.tide", "./door/d.tide", "./.hidden/c.tide"]) {
      expect((await problem(files.program(wrong, null))).outside, wrong).toBe(true);
    }
    expect((await problem(files.program("./gone.tide", null))).message).toBe("there's nothing there with that name");
    expect((await problem(files.program("./photo.tide", null))).message).toBe("it isn't text (Tide reads UTF-8)");
    // None of this looked at the person's files, so the web stays open (see hosts/node.ts).
    expect(files.looked).toBe(false);
  });

  it("follows a link that stays inside", async () => {
    const files = new NodeFiles(home);
    await files.write("notes/a.txt", "a");
    await link(join(home, "notes"), "same");
    expect(await files.read("same/a.txt")).toBe("a");
  });

  it("deletes only what a path names, never what a link leads to", async () => {
    const files = new NodeFiles(home);
    await files.write("notes/a.txt", "a");
    await link(join(home, "notes"), "same");
    const { message, outside } = await problem(files.delete("same"));
    expect([message, outside]).toEqual(["it's a link to something else", false]);
    // A folder on the way may be a link: the name at the end is still the file's own.
    await files.delete("same/a.txt");
    expect(await readdir(join(home, "notes"))).toEqual([]);
  });

  // Making a link to a file needs special rights on Windows.
  it.skipIf(process.platform === "win32")("doesn't follow a link to a file to delete it", async () => {
    const files = new NodeFiles(home);
    await files.write("a.txt", "a");
    await symlink(join(home, "a.txt"), join(home, "shortcut.txt"));
    expect((await problem(files.delete("shortcut.txt"))).message).toBe("it's a link to something else");
    expect((await readdir(home)).sort()).toEqual(["a.txt", "shortcut.txt"]);
  });

  it("doesn't delete a file that's protected against changes", async () => {
    const path = join(home, "keep.txt");
    await writeFile(path, "keep");
    await chmod(path, 0o444);
    expect((await problem(new NodeFiles(home).delete("keep.txt"))).message).toBe("your computer doesn't allow it");
    expect(await readFile(path, "utf8")).toBe("keep");
    await chmod(path, 0o644); // so that Windows can clean up
  });

  it("doesn't mistake a folder with a similar name for the same one", async () => {
    await mkdir(join(base, "home2"));
    await writeFile(join(base, "home2", "a.txt"), "a");
    expect((await problem(new NodeFiles(home).read(join(base, "home2", "a.txt")))).outside).toBe(true);
    // Not a way up, only an odd name (and hidden, as it starts with a dot).
    expect((await problem(new NodeFiles(home).read("..odd.txt"))).message).toBe("hidden files are off limits");
  });

  it("opens the folders named with --allow, and only those", async () => {
    const files = new NodeFiles(home, ["../secret", join(base, "later")]);
    expect(await files.read("../secret/key.txt")).toBe("hidden");
    expect(await files.read(join(secret, "key.txt"))).toBe("hidden");
    await files.write("../later/a.txt", "made");
    expect(await readFile(join(base, "later", "a.txt"), "utf8")).toBe("made");
    expect((await problem(files.list(".."))).outside).toBe(true);
  });

  it("opens a hidden file or folder named with --allow, and leaves it out of lists", async () => {
    await mkdir(join(home, ".config"));
    await writeFile(join(home, ".env"), "KEY=1");
    const files = new NodeFiles(home, [".env", ".config"]);
    expect(await files.read(".env")).toBe("KEY=1");
    await files.write(".config/a.txt", "a");
    expect((await problem(files.write(".config/.deep", "x"))).message).toBe("hidden files are off limits");
    expect(await files.list(".")).toEqual([]);
    const { hint } = await problem(() => new NodeFiles(home).read(".env"));
    expect(hint).toContain("tide run --allow .env <file.tide>");
  });

  it("treats the folders macOS and Windows hide at home as hidden", async () => {
    await mkdir(join(home, "Library", "App"), { recursive: true });
    const files = new NodeFiles(home, [], home);
    for (const path of ["Library/App/a.txt", "AppData/a.txt"]) {
      expect((await problem(() => files.write(path, "x"))).message).toBe("hidden files are off limits");
    }
    // A program run from inside one was put there on purpose, and other folders can have any name.
    await new NodeFiles(join(home, "Library", "App"), [], home).write("a.txt", "x");
    await new NodeFiles(home, [], secret).write("Library/b.txt", "x");
  });

  it("works from a folder reached through a link", async () => {
    await link(home, "loop");
    const files = new NodeFiles(join(home, "loop"));
    await files.write("a.txt", "a");
    expect(await files.read("a.txt")).toBe("a");
    expect(await files.read(join(home, "a.txt"))).toBe("a");
  });

  it("explains files that aren't text, and what it has no words for", async () => {
    await writeFile(join(home, "photo.jpg"), Uint8Array.of(0xff, 0xd8, 0xff));
    const files = new NodeFiles(home);
    expect((await problem(files.read("photo.jpg"))).message).toBe("it isn't text (Tide reads UTF-8)");
    expect((await problem(files.read("a\0b"))).message).toBe("a path can't have that character in it");
    // Links that go round in circles: a code with no reason of its own (Windows says something else).
    await link(join(home, "b"), "a");
    await link(join(home, "a"), "b");
    await problem(files.read("a"));
  });

  it("starts in the folder tide was run from", async () => {
    expect(await new NodeHost().files.read("package.json")).toContain("@tidelang/tide");
  });

  // Windows has no /dev; its own special files are never inside a folder.
  it.skipIf(process.platform === "win32")("doesn't wait forever on something that isn't a file", async () => {
    const files = new NodeFiles(home, ["/dev"]);
    expect((await problem(files.read("/dev/null"))).message).toBe("it isn't an ordinary file");
  });

  // So this one stands in for it, on every system: a file that says it isn't one.
  it("refuses anything that's neither a file nor a folder", async () => {
    const files = new NodeFiles(home);
    await files.write("printer", "x");
    const isFile = vi.spyOn(Stats.prototype, "isFile").mockReturnValue(false);
    try {
      expect((await problem(files.read("printer"))).message).toBe("it isn't an ordinary file");
    } finally {
      isFile.mockRestore();
    }
  });
});

describe("the file built-ins", () => {
  async function output(source: string, files = new MemoryFiles(), args: string[] = []): Promise<string> {
    const host = new MemoryHost([], {}, files, args);
    const result = await run(source, { host });
    return [...host.output, ...(result.ok ? [] : [result.message])].join("\n");
  }

  it("write, read, rename and list", async () => {
    const program = [
      'write_file("b.txt", "one\\ntwo")',
      'write_file("notes/a.txt", "x")',
      'rename_file("b.txt", "a.txt")',
      "print(list_folder())",
      'print(list_folder("notes"))',
      'print(split(read_file("a.txt"), "\\n"))',
      'print(write_file(text: "", path: "c.txt"))',
    ].join("\n");
    expect(await output(program)).toBe('["a.txt", "notes/"]\n["a.txt"]\n["one", "two"]\nnone');
  });

  it("delete_file takes one file away, and fails for anything else", async () => {
    const files = new MemoryFiles({ "a.txt": "a", "notes/b.txt": "b", "c.tide": "print(1)" });
    expect(await output('print(delete_file("a.txt"))\nprint(list_folder())', files)).toBe('none\n["c.tide", "notes/"]');
    expect(await output('delete_file("a.txt")', files)).toContain(
      `delete_file couldn't use "a.txt": there's nothing there with that name.`,
    );
    expect(await output('delete_file("notes") else err { print(err.message) }', files)).toBe(
      `delete_file couldn't use "notes": it's a folder, not a file.`,
    );
    expect(await output('delete_file("c.tide") else { }', files)).toContain("Error E229");
    expect(await output('delete_file("~/a.txt") else { }', files)).toContain("can't use ~ for your home folder");
    expect(await output("delete_file(5)")).toContain('Hint: For example: delete_file("draft.txt")');
    expect(await output("delete_file()")).toContain("delete_file takes 1 value, but got 0.");
    expect(await files.list(".")).toEqual(["notes/", "c.tide"]);
  });

  it("append_file adds exactly what it's given", async () => {
    const program =
      'append_file("log.txt", "one\\n")\nappend_file("log.txt", "two")\nprint(split(read_file("log.txt"), "\\n"))';
    expect(await output(program)).toBe('["one", "two"]');
    expect(await output('append_file("log.txt", 5)')).toContain("append_file needs a String for 'text'");
    expect(await output('append_file("../log.txt", "x") else { }')).toContain("Error E229");
  });

  it("read_file gives every line ending as \\n", async () => {
    const files = new MemoryFiles({ "windows.txt": "a\r\nb\r\n" });
    expect(await output('print(split(read_file("windows.txt"), "\\n"))', files)).toBe('["a", "b", ""]');
  });

  it("arguments gives what's after the program's name, as text", async () => {
    expect(await output("print(arguments())", undefined, ["june", "2026"])).toBe('["june", "2026"]');
    expect(await output("print(arguments().first ?? 5)")).toBe("5");
  });

  it("fail when a file can't be used, for else to handle", async () => {
    const error = await output('read_file("a.txt")');
    expect(error).toContain("Error E228");
    expect(error).toContain(`read_file couldn't use "a.txt": there's nothing there with that name.`);
    expect(error).toContain("Hint: Paths start in the folder you run tide from.");
    expect(await output('print(read_file("a.txt") else { "none yet" })')).toBe("none yet");
    expect(await output('rename_file("a.txt", "b.txt") else err { print(err.message) }')).toContain(
      'rename_file couldn\'t use "a.txt" and "b.txt": there',
    );
  });

  it("stop at a file outside the folder, even with an else", async () => {
    const error = await output('print(read_file("../key.txt") else { "hidden" })');
    expect(error).toContain("Error E229");
    expect(error).toContain(`read_file couldn't use "../key.txt": it's outside the folder this program can use.`);
    expect(error).not.toMatch(/^hidden/);
  });

  it("don't take ~ for a folder", async () => {
    const files = new MemoryFiles();
    for (const path of ["~", "~/a.txt"]) {
      expect(await output(`write_file("${path}", "x") else { }`, files)).toContain("can't use ~ for your home folder");
    }
    expect(await files.list(".")).toEqual([]);
    expect(await output('write_file("~draft.txt", "x")\nprint(list_folder())', files)).toBe('["~draft.txt"]');
  });

  it("explain misuse", async () => {
    expect(await output("read_file(5)")).toContain("read_file needs a String for 'path', but this is an Int (5).");
    expect(await output('write_file("a.txt", 5)')).toContain("write_file needs a String for 'text'");
    expect(await output('write_file("a.txt")')).toContain("write_file is missing a value for 'text'.");
    expect(await output("list_folder(5)")).toContain('Hint: For example: list_folder("photos")');
    expect(await output("arguments(1)")).toMatch(/arguments takes .*, but got 1/);
  });

  it("pass on a bug in the host as one", async () => {
    const files = new MemoryFiles();
    files.read = async () => {
      throw new Error("broken");
    };
    await expect(output('read_file("a.txt") else { "" }', files)).rejects.toThrow("broken");
  });
});
