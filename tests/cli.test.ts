// The `tide` command. Most tests call `main()` in-process with fake I/O, so
// they're fast and coverage can see them. The last group runs the real
// command as a separate process, to check exit codes and the entry point.
import { systemClock } from "../hosts/clock.js";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { main, nodeIO, type CliIO, type Given } from "../cli/main.js";
import { MemoryFiles } from "../hosts/memory-files.js";
import { NodeHost } from "../hosts/node.js";
import { VERSION } from "../src/version.js";

/** What a program gets when nothing is given to it. */
const NOTHING: Given = { allow: [], allowWeb: false, args: [] };

type Files = Record<string, string>;

/**
 * Fake terminal and files: records output, answers REPL lines and input()
 * from a list. `used` are the files a program can reach.
 */
function fakeIO(options: { files?: Files; used?: Files; lines?: string[] } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const prompts: string[] = [];
  const lines = [...(options.lines ?? [])];
  const written = new Map<string, string>();
  const given: Given[] = [];
  let closed = 0;
  const nextLine = async (prompt: string) => {
    prompts.push(prompt);
    return lines.shift() ?? null;
  };
  const io: CliIO = {
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    readFile: async (path) => {
      const content = options.files?.[path];
      if (content === undefined) throw new Error(`ENOENT: ${path}`);
      return content;
    },
    writeFile: async (path, text) => {
      if (path.startsWith("locked")) throw new Error(`EACCES: ${path}`);
      written.set(path, text);
    },
    home: "home",
    guide: async () => "the guide",
    createHost: (from) => ({
      files: new MemoryFiles(options.used),
      args: (given.push(from), from.args),
      print: (text) => out.push(text),
      input: nextLine,
      readLine: nextLine,
      wait: async () => {},
      fetch: async () => ({ status: 200, text: "" }),
      random: () => 0,
      clock: systemClock,
      close: () => closed++,
    }),
  };
  return { io, out, err, prompts, written, given, closedCount: () => closed };
}

describe("tide fmt", () => {
  it("rewrites a file in Tide's style", async () => {
    const { io, out, err, written } = fakeIO({ files: { "a.tide": "print( 1+2 )" } });
    expect(await main(["fmt", "a.tide"], io)).toBe(0);
    expect(written).toEqual(new Map([["a.tide", "print(1 + 2)\n"]]));
    expect(out).toEqual(["Tidied a.tide."]);
    expect(err).toEqual([]);
  });

  it("doesn't touch a file that's already tidy", async () => {
    const { io, out, written } = fakeIO({ files: { "a.tide": "print(1)\n" } });
    expect(await main(["fmt", "a.tide"], io)).toBe(0);
    expect(out).toEqual(["a.tide is already tidy."]);
    expect(written.size).toBe(0);
  });

  it("drops the invisible mark some Windows editors put at the start of a file", async () => {
    const files = { "a.tide": "\uFEFFprint( 1 )", "tidy.tide": "\uFEFFprint(1)\n" };
    const { io, err, written } = fakeIO({ files });
    expect(await main(["fmt", "a.tide", "tidy.tide"], io)).toBe(0);
    expect(written).toEqual(new Map([["a.tide", "print(1)\n"]]));
    expect(err).toEqual([]);
  });

  it("shows a mistake, leaves that file alone and still tidies the others", async () => {
    const { io, err, written } = fakeIO({ files: { "bad.tide": "let = 5", "good.tide": "print( 1 )" } });
    expect(await main(["fmt", "bad.tide", "good.tide"], io)).toBe(1);
    expect(err.join("\n")).toMatch(/^Error E\d+ on line 1, column 5 in bad\.tide/);
    expect([...written.keys()]).toEqual(["good.tide"]);
  });

  it("leaves a file alone when it isn't UTF-8 text", async () => {
    const { io, err, written } = fakeIO({ files: { "a.tide": 'print( "caf\uFFFD" )' } });
    expect(await main(["fmt", "a.tide"], io)).toBe(1);
    expect(err.join("\n")).toContain("Save it as UTF-8 text");
    expect(written.size).toBe(0);
  });

  it("says when there's no file name, no such file, or it can't be saved", async () => {
    const files = { "locked.tide": "print( 1 )" };
    for (const [args, message] of [
      [["fmt"], "Which file should Tide tidy?\nFor example: tide fmt cart.tide"],
      [["fmt", "nope.tide"], "Can't open the file 'nope.tide'. Check the name and that the file exists."],
      [["fmt", "locked.tide"], "Can't save the file 'locked.tide'. Check that you're allowed to change it."],
    ] as const) {
      const { io, err } = fakeIO({ files });
      expect(await main([...args], io)).toBe(1);
      expect(err).toEqual([message]);
    }
  });

  it("with --check, only says which files aren't tidy", async () => {
    const files = { "messy.tide": "print( 1 )", "tidy.tide": "print(1)\n", "bad.tide": "let = 5" };
    for (const [args, code, said, problems] of [
      [["--check", "tidy.tide"], 0, ["tidy.tide is already tidy."], []],
      [
        ["messy.tide", "--check", "tidy.tide"],
        1,
        ["tidy.tide is already tidy."],
        ["messy.tide isn't tidy. To tidy it, run: tide fmt messy.tide"],
      ],
      [["--check", "bad.tide"], 1, [], [expect.stringContaining("in bad.tide")]],
      [["--check"], 1, [], ["Which file should Tide tidy?\nFor example: tide fmt cart.tide"]],
    ] as [string[], number, string[], string[]][]) {
      const { io, out, err, written } = fakeIO({ files });
      expect(await main(["fmt", ...args], io)).toBe(code);
      expect(out).toEqual(said);
      expect(err).toEqual(problems);
      expect(written.size).toBe(0);
    }
  });

  it("changes nothing when it doesn't know an option, since --check may be misspelled", async () => {
    for (const option of ["--chekc", "-c"]) {
      const { io, err, written } = fakeIO({ files: { "a.tide": "print( 1 )" } });
      expect(await main(["fmt", "a.tide", option], io)).toBe(1);
      expect(err).toEqual([`Unknown option '${option}'.\nRun tide --help to see the options.`]);
      expect(written.size).toBe(0);
    }
    // An odd name, but a file's.
    const { io, written } = fakeIO({ files: { "-a.tide": "print( 1 )" } });
    expect(await main(["fmt", "-a.tide"], io)).toBe(0);
    expect([...written.keys()]).toEqual(["-a.tide"]);
  });

  it("reports a bug in Tide as one, rather than as a mistake in the file", async () => {
    const { io, err } = fakeIO({ files: { "a.tide": "print(1)" } });
    const broken = vi.spyOn(String.prototype, "split").mockImplementationOnce(() => {
      throw new Error("broken");
    });
    expect(await main(["fmt", "a.tide"], io)).toBe(2);
    broken.mockRestore();
    expect(err[0]).toContain("this is a bug in Tide");
  });
});

describe("tide agents", () => {
  // The rest is in tests/agents.test.ts, with real files.
  it("adds the guide to the project, or with --global to the home folder", async () => {
    for (const [args, base] of [
      [["agents"], ""],
      [["agents", "--global"], "home"],
    ] as const) {
      const { io, err, written, closedCount } = fakeIO();
      expect(await main([...args], io)).toBe(0);
      expect([...written.keys()]).toEqual(
        [".agents", ".claude"].map((folder) => join(base, folder, "skills", "tide", "SKILL.md")),
      );
      expect(err).toEqual([]);
      expect(closedCount()).toBe(1);
    }
  });
});

describe("tide command (in-process)", () => {
  it("shows help with no arguments, --help, -h or help", async () => {
    for (const args of [[], ["--help"], ["-h"], ["help"]]) {
      const { io, out } = fakeIO();
      expect(await main(args, io)).toBe(0);
      expect(out.join("\n")).toContain("tide run <file.tide>");
    }
  });

  it("shows the version with --version or -v", async () => {
    for (const flag of ["--version", "-v"]) {
      const { io, out } = fakeIO();
      expect(await main([flag], io)).toBe(0);
      expect(out).toEqual([`tide ${VERSION}`]);
    }
  });

  it("runs a file with run, or by its name alone", async () => {
    for (const args of [["run", "hi.tide"], ["hi.tide"]]) {
      const fake = fakeIO({ files: { "hi.tide": 'print("hi")' } });
      expect(await main(args, fake.io)).toBe(0);
      expect(fake.out).toEqual(["hi"]);
      expect(fake.err).toEqual([]);
      expect(fake.closedCount()).toBe(1);
    }
  });

  it("gives a program its arguments, and the folders named before it", async () => {
    const files = { "a.tide": 'print(arguments())\ntest "t" {\n  assert true\n}' };
    for (const [args, allow, shown] of [
      [["run", "a.tide", "x", "2"], [], '["x", "2"]'],
      [["a.tide", "x"], [], '["x"]'],
      [["run", "--allow", "photos", "--allow", "/music", "a.tide"], ["photos", "/music"], "[]"],
      [["test", "--allow", "photos", "a.tide", "x"], ["photos"], '["x"]'],
      // Words after the program are the program's, so they can't open a folder.
      [["run", "a.tide", "--allow", "/"], [], '["--allow", "/"]'],
      [["a.tide", "--allow", "/"], [], '["--allow", "/"]'],
    ] as [string[], string[], string][]) {
      const fake = fakeIO({ files });
      expect(await main(args, fake.io)).toBe(0);
      expect(fake.given[0].allow).toEqual(allow);
      expect(fake.given[0].allowWeb).toBe(false);
      expect(fake.out[0]).toBe(shown);
    }
  });

  it("lets a program use the web without limits only when told to, before its name", async () => {
    const files = { "a.tide": 'print("hi")\ntest "t" {\n  assert true\n}' };
    for (const [args, allowWeb, allow] of [
      [["run", "--allow-web", "a.tide"], true, []],
      [["test", "--allow", "x", "--allow-web", "a.tide"], true, ["x"]],
      [["repl", "--allow-web", "--allow", "x"], true, ["x"]],
      [["repl"], false, []],
      [["run", "a.tide", "--allow-web"], false, []],
      [["a.tide", "--allow-web"], false, []],
    ] as [string[], boolean, string[]][]) {
      const fake = fakeIO({ files });
      expect(await main(args, fake.io)).toBe(0);
      expect(fake.given[0]).toMatchObject({ allowWeb, allow });
    }
    const fake = fakeIO();
    expect(await main(["repl", "--fast"], fake.io)).toBe(1);
  });

  it("explains options it can't use, and runs nothing", async () => {
    for (const [args, message] of [
      [["run", "--allow"], "--allow needs a folder, then the program."],
      [["run", "--allow", "a.tide"], "--allow needs a folder, then the program."],
      [["run", "--allow", "photos"], "Which file should Tide run?"],
      [["test", "--fast", "a.tide"], "Unknown option '--fast'."],
    ] as [string[], string][]) {
      const fake = fakeIO({ files: { "a.tide": "print(1)" } });
      expect(await main(args, fake.io)).toBe(1);
      expect(fake.err.join("\n")).toContain(message);
      expect(fake.given).toEqual([]);
    }
  });

  it("passes input() answers to the program", async () => {
    const fake = fakeIO({ files: { "ask.tide": 'let n = input("Name? ")\nprint("Hi, {n}")' }, lines: ["Ana"] });
    expect(await main(["run", "ask.tide"], fake.io)).toBe(0);
    expect(fake.prompts).toEqual(["Name? "]);
    expect(fake.out).toEqual(["Hi, Ana"]);
  });

  it("reports a Tide error on stderr with exit code 1, after the output so far", async () => {
    const fake = fakeIO({ files: { "bad.tide": 'print("first")\nprint([1][2])' } });
    expect(await main(["run", "bad.tide"], fake.io)).toBe(1);
    expect(fake.out).toEqual(["first"]);
    expect(fake.err.join("\n")).toContain("Error E205 on line 2, column 11 in bad.tide\nThere is no item 2:");
    expect(fake.closedCount()).toBe(1);
  });

  it("explains a missing file or a missing file name", async () => {
    const missing = fakeIO();
    expect(await main(["run", "nope.tide"], missing.io)).toBe(1);
    expect(missing.err.join("\n")).toContain("Can't open the file 'nope.tide'");
    const noName = fakeIO();
    expect(await main(["run"], noName.io)).toBe(1);
    expect(noName.err.join("\n")).toContain("Which file should Tide run?");
  });

  it("tests a file with test: the program first, then a report, exit 0 only when every test passes", async () => {
    const files = {
      "pass.tide": 'add(a, b) = a + b\nprint("ready")\ntest "adds" {\n  assert add(2, 3) == 5\n}',
      "fail.tide": 'test "adds" {\n  assert 1 + 1 == 3\n}',
      "none.tide": 'print("no tests")',
      "broken.tide": 'print(nope)\ntest "a" {\n  assert true\n}',
    };
    const pass = fakeIO({ files });
    expect(await main(["test", "pass.tide"], pass.io)).toBe(0);
    expect(pass.out).toEqual(["ready", '✅ "adds"\n\nThe test passes.']);
    expect(pass.closedCount()).toBe(1);

    const fail = fakeIO({ files });
    expect(await main(["test", "fail.tide"], fail.io)).toBe(1);
    expect(fail.out.join("\n")).toContain("assert 1 + 1 == 3, but 1 + 1 is 2.");
    expect(fail.out.join("\n")).toContain("in fail.tide");

    const none = fakeIO({ files });
    expect(await main(["test", "none.tide"], none.io)).toBe(1);
    expect(none.out.join("\n")).toContain("No tests in none.tide.");

    const broken = fakeIO({ files });
    expect(await main(["test", "broken.tide"], broken.io)).toBe(1);
    expect(broken.err.join("\n")).toContain("Unknown name 'nope'.");
    expect(broken.out).toEqual([]);
  });

  it("explains a missing file or file name for test", async () => {
    const missing = fakeIO();
    expect(await main(["test", "nope.tide"], missing.io)).toBe(1);
    expect(missing.err.join("\n")).toContain("Can't open the file 'nope.tide'");
    const noName = fakeIO();
    expect(await main(["test"], noName.io)).toBe(1);
    expect(noName.err.join("\n")).toBe("Which file should Tide test?\nFor example: tide test cart.tide");
    const typo = fakeIO();
    expect(await main(["tset"], typo.io)).toBe(1);
    expect(typo.err.join("\n")).toContain("Did you mean 'test'?");
  });

  it("explains an error code, in capitals or not", async () => {
    for (const code of ["E201", "e201"]) {
      const fake = fakeIO();
      expect(await main(["explain", code], fake.io)).toBe(0);
      expect(fake.out.join("\n")).toMatch(/^E201: Unknown name\n\n/);
      expect(fake.out.join("\n")).toContain("And this works:");
    }
  });

  it("lists every code with no code given, split by when each is found", async () => {
    const fake = fakeIO();
    expect(await main(["explain"], fake.io)).toBe(0);
    const text = fake.out.join("\n");
    expect(text).toContain("Found while reading the code:\n  E101  Something is never closed");
    expect(text).toContain("Found while checking or running it:\n  E201  Unknown name");
    expect(text.indexOf("E124")).toBeLessThan(text.indexOf("Found while checking or running it"));
  });

  it.each(["run", "test", "check", "explain"])(
    "%s reads a file that starts with an invisible mark",
    async (command) => {
      // Only the first one is dropped: a mark anywhere else is a mistake.
      const files = { "a.tide": '\uFEFFprint("hi")\ntest "t" { assert true }', "b.tide": "print(\uFEFF1)" };
      const good = fakeIO({ files });
      expect(await main([command, "a.tide"], good.io)).toBe(0);
      expect(good.err).toEqual([]);
      const bad = fakeIO({ files });
      expect(await main([command, "b.tide"], bad.io)).toBe(1);
      expect(bad.err.join("\n")).toContain("Error E106 on line 1, column 7");
    },
  );

  it("checks files without running them, and shows every mistake", async () => {
    const files = {
      "good.tide": 'print("hi")',
      "bad.tide": 'print("hi")\nprint(nope)\ntest "t" { assert 1 }',
      "one.tide": "nope",
      "broken.tide": "let = 5",
    };
    const good = fakeIO({ files });
    expect(await main(["check", "good.tide"], good.io)).toBe(0);
    expect(good.out).toEqual(["No mistakes found in good.tide."]);

    const bad = fakeIO({ files });
    expect(await main(["check", "bad.tide", "good.tide"], bad.io)).toBe(1);
    const text = bad.err.join("\n");
    expect(text).toContain("Error E201 on line 2, column 7 in bad.tide");
    expect(text).toContain("Error E203 on line 3, column 19 in bad.tide");
    expect(text).toContain("\n2 mistakes found in bad.tide.");
    expect(bad.out).toEqual(["No mistakes found in good.tide."]);

    for (const [file, code] of [
      ["one.tide", "E201"],
      ["broken.tide", "E109"],
    ]) {
      const { io, err } = fakeIO({ files });
      expect(await main(["check", file], io)).toBe(1);
      expect(err.join("\n")).toContain(`Error ${code} on line 1`);
      expect(err.at(-1)).toBe(`1 mistake found in ${file}.`);
    }
  });

  it("shows warnings, which don't count as mistakes", async () => {
    const lookup = 'let ages = ["Sam": 30]\nprint(ages["Kim"] + 1)';
    const files = { "a.tide": lookup, "b.tide": `${lookup}\nages["Lee"] + 1\nprint(nope)` };
    const one = fakeIO({ files });
    expect(await main(["check", "a.tide"], one.io)).toBe(0);
    expect(one.err.join("\n")).toContain("Warning E202 on line 2, column 19 in a.tide\nA value here might be none,");
    expect(one.out).toEqual(["No mistakes found in a.tide (1 warning)."]);
    const both = fakeIO({ files });
    expect(await main(["check", "b.tide"], both.io)).toBe(1);
    expect(both.err.at(-1)).toBe("1 mistake found in b.tide (2 warnings).");
  });

  it("shows mistakes in the files a program uses, and only warns about one that's off limits", async () => {
    const used = { "b.tide": "f() = nope" };
    const { io, err, closedCount } = fakeIO({ files: { "a.tide": 'use "./b.tide"\nprint(b.f)' }, used });
    expect(await main(["check", "a.tide"], io)).toBe(1);
    expect(err[0]).toContain("Error E201 on line 1, column 7 in b.tide");
    expect(err.at(-1)).toBe("1 mistake found in a.tide.");
    expect(closedCount()).toBe(1);

    // `tide run --allow` might let the program use it, so it may well be fine.
    const outside = fakeIO({ files: { "a.tide": 'use "../b.tide"\nprint(b.f)' }, used });
    expect(await main(["check", "a.tide"], outside.io)).toBe(0);
    expect(outside.err[0]).toContain("Warning E229 on line 1, column 5 in a.tide");
    expect(outside.out).toEqual(["No mistakes found in a.tide (1 warning)."]);
    const gone = fakeIO({ files: { "a.tide": 'use "./b.tide"' } });
    expect(await main(["check", "a.tide"], gone.io)).toBe(1);
    expect(gone.err[0]).toContain("Error E228 on line 1, column 5 in a.tide");
  });

  describe("check --json", () => {
    /** Runs it, and reads what it printed. Nothing may go to stderr. */
    async function report(given: Files | { files: Files; used: Files }, ...args: string[]) {
      const { io, out, err } = fakeIO(typeof given.files === "object" ? given : { files: given as Files });
      const code = await main(["check", ...args], io);
      expect(err).toEqual([]);
      expect(out).toHaveLength(1);
      return { code, report: JSON.parse(out[0]) };
    }

    it("gives every mistake and warning, with where it is", async () => {
      const files = {
        "a.tide": 'let ages = ["Sam": 30]\nprint(ages["Kim"] + 1)\nf() = nope\nprint(1, 2)',
        "b.tide": "let = 5",
      };
      const { code, report: all } = await report(files, "--json", "a.tide", "b.tide");
      expect(code).toBe(1);
      expect(all.ok).toBe(false);
      const where = all.findings.map((f: Record<string, unknown>) => [f.file, f.severity, f.code, f.line, f.column]);
      expect(where).toEqual([
        ["a.tide", "warning", "E202", 2, 19],
        ["a.tide", "error", "E201", 3, 7],
        ["a.tide", "error", "E208", 4, 1],
        ["b.tide", "error", "E109", 1, 5],
      ]);
    });

    it("keeps the exact shape other programs rely on", async () => {
      // Changing this needs a new version number: see CheckReport.
      expect(await report({ "a.tide": 'print("👋", 1)\nprint(lenght)\nlet length = 5' }, "a.tide", "--json")).toEqual({
        code: 1,
        report: {
          version: 1,
          ok: false,
          findings: [
            {
              file: "a.tide",
              severity: "error",
              code: "E208",
              message: "print takes exactly one value, but got 2.",
              hint: 'Put several values in one string with interpolation: print("{a} and {b}")',
              line: 1,
              column: 1,
              length: 14,
            },
            {
              file: "a.tide",
              severity: "error",
              code: "E201",
              message: "Unknown name 'lenght'.",
              hint: null,
              line: 2,
              column: 7,
              length: 6,
            },
          ],
          unreadable: [],
        },
      });
    });

    it("passes when there's nothing worse than a warning", async () => {
      const clean = { version: 1, ok: true, findings: [], unreadable: [] };
      expect(await report({ "a.tide": "print(1)" }, "--json", "a.tide")).toEqual({ code: 0, report: clean });
      const warning = await report({ "a.tide": 'print(["a": 1]["b"] + 1)' }, "--json", "a.tide");
      expect(warning).toMatchObject({ code: 0, report: { ok: true, findings: [{ severity: "warning" }] } });
    });

    it("lists files it can't open, and still checks the others", async () => {
      const result = await report({ "a.tide": "nope" }, "--json", "gone.tide", "a.tide");
      expect(result).toMatchObject({ code: 1, report: { ok: false, unreadable: ["gone.tide"] } });
      expect(result.report.findings).toHaveLength(1);
      expect(await report({}, "--json", "gone.tide")).toMatchObject({ code: 1, report: { ok: false, findings: [] } });
    });

    it("gives each mistake once, with the file it's in, for files that use each other's code", async () => {
      const used = { "b.tide": "f() = nope" };
      const files = { "a.tide": 'use "./b.tide"\nprint(b.g())', ...used };
      const { report: all } = await report({ files, used }, "--json", "a.tide", "b.tide");
      expect(all.findings.map((f: Record<string, unknown>) => [f.file, f.line, f.message])).toEqual([
        ["b.tide", 1, "Unknown name 'nope'."],
        ["a.tide", 2, "Unknown name 'b.g'."],
      ]);
    });

    it("still needs a file", async () => {
      const { io, out, err } = fakeIO();
      expect(await main(["check", "--json"], io)).toBe(1);
      expect(out).toEqual([]);
      expect(err.join()).toContain("Which file should Tide check?");
    });
  });

  it("says what's missing when there's nothing to check, and passes on a bug in the checker", async () => {
    const nothing = fakeIO();
    expect(await main(["check"], nothing.io)).toBe(1);
    expect(nothing.err.join("\n")).toContain("Which file should Tide check?");
    const missing = fakeIO();
    expect(await main(["check", "nope.tide"], missing.io)).toBe(1);
    expect(missing.err.join("\n")).toContain("Can't open the file 'nope.tide'");
    const { io, err } = fakeIO({ files: { "a.tide": "print(1)" } });
    vi.spyOn(Array.prototype, "sort").mockImplementationOnce(() => {
      throw new Error("a bug");
    });
    expect(await main(["check", "a.tide"], io)).toBe(2);
    expect(err[0]).toContain("this is a bug in Tide");
  });

  it("says when there's no such code, and suggests explain for a typo", async () => {
    const unknown = fakeIO();
    expect(await main(["explain", "e999"], unknown.io)).toBe(1);
    expect(unknown.err.join("\n")).toBe("Tide has no error code E999.\nRun tide explain to see them all.");

    const typo = fakeIO();
    expect(await main(["explian", "E201"], typo.io)).toBe(1);
    expect(typo.err.join("\n")).toContain("Did you mean 'explain'?");
  });

  it("explains a file, or one line of it", async () => {
    const files = { "a.tide": "print(1)\nprint(2)\n", "C:\\code\\a.tide": "print(3)" };
    for (const [what, text] of [
      ["a.tide", "Line 1: print(1)\n  Shows 1 on its own line.\n\nLine 2: print(2)\n  Shows 2 on its own line."],
      ["a.tide:2", "print(2)\n\nShows 2 on its own line."],
      ["C:\\code\\a.tide:1", "print(3)\n\nShows 3 on its own line."],
    ]) {
      const { io, out, err } = fakeIO({ files });
      expect(await main(["explain", what], io)).toBe(0);
      expect(out).toEqual([text]);
      expect(err).toEqual([]);
    }
  });

  it("says when a file or line can't be explained", async () => {
    const files = { "a.tide": "print(1)\n", "bad.tide": "let = 5" };
    for (const [what, message] of [
      ["", "Can't open the file ''."],
      ["nope.tide:4", "Can't open the file 'nope.tide'."],
      ["a.tide:2", "There's no line 2 in a.tide."],
      ["bad.tide:1", "Error E109 on line 1, column 5 in bad.tide"],
    ]) {
      const { io, out, err } = fakeIO({ files });
      expect(await main(["explain", what], io)).toBe(1);
      expect(err.join("\n")).toContain(message);
      expect(out).toEqual([]);
    }
  });

  it("reports a bug in tide explain as one", async () => {
    const { io, err } = fakeIO({ files: { "a.tide": "print(1)" } });
    const broken = vi.spyOn(String.prototype, "split").mockImplementationOnce(() => {
      throw new Error("broken");
    });
    expect(await main(["explain", "a.tide"], io)).toBe(2);
    broken.mockRestore();
    expect(err[0]).toContain("this is a bug in Tide");
  });

  it("suggests the closest command for a typo", async () => {
    const typo = fakeIO();
    expect(await main(["rnu"], typo.io)).toBe(1);
    expect(typo.err.join("\n")).toContain("Unknown command 'rnu'. Did you mean 'run'?");
    const unrelated = fakeIO();
    expect(await main(["banana"], unrelated.io)).toBe(1);
    expect(unrelated.err.join("\n")).toBe("Unknown command 'banana'.\nRun tide --help to see the commands.");
  });

  it("reports a bug in Tide itself with exit code 2", async () => {
    const fake = fakeIO({ files: { "x.tide": 'print("hi")' } });
    const { io } = fake;
    const brokenHost = io.createHost(NOTHING);
    brokenHost.print = () => {
      throw new Error("host broke");
    };
    expect(await main(["run", "x.tide"], { ...io, createHost: () => brokenHost })).toBe(2);
    expect(fake.err[0]).toContain("Internal error in Tide");
    expect(fake.err[1]).toContain("host broke");

    const noStack = fakeIO({ files: { "x.tide": 'print("hi")' } });
    const noStackHost = noStack.io.createHost(NOTHING);
    noStackHost.print = () => {
      const error = new Error("no stack here");
      delete error.stack;
      throw error;
    };
    expect(await main(["x.tide"], { ...noStack.io, createHost: () => noStackHost })).toBe(2);
    expect(noStack.err[1]).toBe("no stack here");

    const thrownString = fakeIO({ files: { "x.tide": 'print("hi")' } });
    const stringHost = thrownString.io.createHost(NOTHING);
    stringHost.print = () => {
      throw "not an Error object";
    };
    expect(await main(["x.tide"], { ...thrownString.io, createHost: () => stringHost })).toBe(2);
    expect(thrownString.err[1]).toBe("not an Error object");
  });

  describe("repl", () => {
    async function repl(lines: string[]) {
      const fake = fakeIO({ lines });
      const code = await main(["repl"], fake.io);
      return { ...fake, code };
    }

    it("keeps variables between lines and shows each result", async () => {
      const { code, out, closedCount } = await repl(["var x = 2", "x * 21", 'print("hi")', "let x = 5", "x"]);
      expect(code).toBe(0);
      // The banner, then results. `var`, `let` and print() itself produce no extra line.
      expect(out.slice(2)).toEqual(["42", "hi", "5"]);
      expect(closedCount()).toBe(1);
    });

    it("shows strings as Tide code, so you can tell them apart from numbers", async () => {
      const { out } = await repl(['"5"', "5"]);
      expect(out.slice(2)).toEqual(['"5"', "5"]);
    });

    it("keeps reading lines until a block is finished", async () => {
      const { out, prompts } = await repl(["if 2 > 1 {", '  "big"', "} else {", '  "small"', "}"]);
      expect(out.slice(2)).toEqual(['"big"']);
      expect(prompts.slice(0, 5)).toEqual(["> ", ". ", ". ", ". ", ". "]);
    });

    it("runs what it has when you press Enter on an empty continuation line", async () => {
      const { out, err } = await repl(["if true {", "", "1 + 1"]);
      expect(err.join("\n")).toContain("This { is never closed.");
      expect(out.slice(2)).toEqual(["2"]);
    });

    it("shows errors and carries on", async () => {
      const { out, err } = await repl(["print(lenght)", "1 + 1"]);
      expect(err.join("\n")).toContain("Unknown name 'lenght'.");
      expect(out.slice(2)).toEqual(["2"]);
    });

    it("ignores blank lines, and stops at exit or the end of input", async () => {
      const atExit = await repl(["", "  ", "exit", "1 + 1"]);
      expect(atExit.out.slice(2)).toEqual([]);
      expect(atExit.code).toBe(0);
      const atEnd = await repl(["1 + 1"]);
      expect(atEnd.out.slice(2)).toEqual(["2"]);
    });
  });

  it("uses the real terminal and files by default", async () => {
    const io = nodeIO();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    io.out("to stdout");
    io.err("to stderr");
    expect(log).toHaveBeenCalledWith("to stdout");
    expect(error).toHaveBeenCalledWith("to stderr");
    log.mockRestore();
    error.mockRestore();

    expect(await io.readFile(fileURLToPath(new URL("../examples/hello.tide", import.meta.url)))).toContain("Hello");
    const host = io.createHost(NOTHING);
    expect(host).toBeInstanceOf(NodeHost);
    host.close();
  });
});

// ---------------------------------------------------------------------------
// The real command, as a separate process
// ---------------------------------------------------------------------------

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "tide-cli-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

it("tide fmt saves the real file", async () => {
  const path = join(scratch, "messy.tide");
  writeFileSync(path, 'print( "café 🌊" )');
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  expect(await main(["fmt", path])).toBe(0);
  log.mockRestore();
  expect(readFileSync(path, "utf8")).toBe('print("café 🌊")\n');
});

it("tide test keeps what a program writes in memory, and says so", async () => {
  const name = "tide-test-must-not-save-this.txt";
  const path = join(scratch, "saves.tide");
  writeFileSync(path, `write_file("${name}", "5")\ntest "t" { assert read_file("${name}") == "5" }`);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(await main(["test", path])).toBe(0);
    expect(log.mock.calls.flat()).toEqual([
      '✅ "t"\n\nThe test passes.',
      "\nNo files were changed: tide test only pretends to change them. tide run really does.",
    ]);
  } finally {
    log.mockRestore();
  }
  // Programs start in the folder the tests are run from.
  expect(existsSync(name)).toBe(false);
});

/** Runs `tide <args>` from source, the way `npm run dev` does. */
function tide(args: string[], stdin = "") {
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/tide.ts", ...args], {
    cwd: root,
    input: stdin,
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("tide command (real process)", { timeout: 30_000 }, () => {
  it("checks many files without a word from Node", () => {
    // Node warns once 10 things listen for the same event, so each file mustn't make its own host.
    const files = Array.from({ length: 12 }, () => "examples/hello.tide");
    expect(tide(["check", ...files])).toMatchObject({ code: 0, stderr: "" });
  });

  it("limits files to the folder it's run from, unless --allow names another", () => {
    const outside = mkdtempSync(join(tmpdir(), "tide-allow-"));
    try {
      const program = join(outside, "a.tide");
      writeFileSync(program, 'print(read_file(arguments().first ?? ""))');
      writeFileSync(join(outside, "a.txt"), "allowed");
      const denied = tide(["run", program, join(outside, "a.txt")]);
      expect(denied.code).toBe(1);
      expect(denied.stderr).toContain("Error E229");
      expect(denied.stderr).toContain("tide run --allow <folder> <file.tide>");
      const allowed = tide(["run", "--allow", outside, program, join(outside, "a.txt")]);
      expect(allowed).toEqual({ code: 0, stdout: "allowed\n", stderr: "" });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("runs a program and exits with 0", () => {
    expect(tide(["run", "examples/hello.tide"])).toEqual({
      code: 0,
      stdout: "Hello, Tide!\nCode that flows.\n",
      stderr: "",
    });
  });

  it("exits with 1 and writes the error to stderr", () => {
    const result = tide(["run", "examples/errors/index_zero.tide"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("There is no item 0.");
  });

  it("reads input() answers piped into it", () => {
    const file = join(scratch, "ask.tide");
    writeFileSync(file, 'let a = input("A? ")\nlet b = input("B? ")\nprint("{a} and {b}")\n');
    const result = tide(["run", file], "sea\nglass\n");
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("A? B? sea and glass\n");
  });

  it("runs a REPL session piped into it", () => {
    const result = tide(["repl"], "var x = 2\nx * 21\n");
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("> 42\n");
  });

  /** Runs a program, stops reading after its first output (as `| head -1` does), and waits for it to end. */
  function readOnlyTheStart(source: string): Promise<{ code: number | null; stderr: string }> {
    const file = join(scratch, "long.tide");
    writeFileSync(file, source);
    const child = spawn(process.execPath, ["--import", "tsx", "cli/tide.ts", "run", file], { cwd: root });
    let stderr = "";
    child.stderr.on("data", (text) => (stderr += text));
    child.stdout.once("data", () => child.stdout.destroy());
    const tooLong = setTimeout(() => child.kill(), 15_000);
    return new Promise((resolve) =>
      child.on("close", (code) => {
        clearTimeout(tooLong);
        resolve({ code, stderr });
      }),
    );
  }

  it("stops quietly when nobody reads the rest of its output", async () => {
    // The wait makes sure the reader has gone before the second line.
    const result = await readOnlyTheStart('print("first")\nwait(1)\nprint("second")\nwait(1)\nprint("third")\n');
    expect(result).toEqual({ code: 141, stderr: "" });
  });

  // Windows may only report a closed pipe once the program pauses, and this one never does.
  it.skipIf(process.platform === "win32")("stops an endless program when nobody reads its output", async () => {
    expect(await readOnlyTheStart('while true {\n  print("again")\n}\n')).toEqual({ code: 141, stderr: "" });
  });

  it("prints the version", () => {
    expect(tide(["--version"]).stdout).toBe(`tide ${VERSION}\n`);
  });
});
