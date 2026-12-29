// What the `tide` command does: reading arguments, running files, the REPL.
//
//   tide run hello.tide    run a program
//   tide run --allow ~/Music hello.tide  let it use the files in another folder too
//   tide run --allow-web hello.tide  let it use the web without limits
//   tide hello.tide        the same (this makes `#!/usr/bin/env tide` scripts work)
//   tide test cart.tide    run a program, then its test blocks
//   tide check hello.tide    find mistakes without running anything
//   tide check --json hello.tide  the same, for other programs to read
//   tide fmt cart.tide     tidy a program into the one official style
//   tide fmt --check cart.tide  only say whether it's tidy
//   tide explain cart.tide:4  what a line of code does, in English
//   tide explain E201      the story behind an error code
//   tide agents            give AI agents the guide to writing Tide
//   tide repl              try code line by line
//   tide --version
//   tide --help
//
// Everything the command touches outside itself (output, files, the
// keyboard) comes in through a `CliIO`, so the tests can run the whole CLI
// in-process with fake input and check exactly what it prints. cli/tide.ts
// is the real entry point and just calls `main` with the real terminal.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { didYouMean } from "../src/errors.js";
import { EXPLANATIONS, findExplanation, formatExplanation } from "../src/explanations.js";
import {
  Interpreter,
  TideError,
  VERSION,
  check,
  type Finding,
  explain,
  explainLine,
  format,
  formatError,
  formatLine,
  formatProgram,
  readProgram,
  repr,
  run,
  runTests,
  type Files,
  type Host,
} from "../src/index.js";
import { DraftDisk, RealDisk } from "../hosts/disk.js";
import { NodeFiles } from "../hosts/node-files.js";
import { NodeHost } from "../hosts/node.js";
import { shown } from "../hosts/terminal.js";
import { giveGuide, ownGuide } from "./agents.js";

/** A Host the CLI can also read REPL lines from, and close when done. */
export interface CliHost extends Host {
  readonly files: Host["files"] & {
    /** Whether the program changed files in memory only. */
    readonly unsaved?: boolean;
  };
  readLine(prompt: string): Promise<string | null>;
  close(): void;
}

export interface CliIO {
  /** Prints a line to standard output. */
  out(text: string): void;
  /** Prints a line to standard error (error messages). */
  err(text: string): void;
  readFile(path: string): Promise<string>;
  /** Replaces what's in a file, and makes the folders it goes in if they're missing. */
  writeFile(path: string, text: string): Promise<void>;
  /** The person's home folder. */
  home: string;
  /** The guide for AI agents that came with this Tide. */
  guide(): Promise<string>;
  /** Makes the host that programs and the REPL talk to. */
  createHost(given: Given): CliHost;
}

/** What the person running a program gives it. */
export interface Given {
  /** Folders it can use besides the one `tide` was run from. */
  allow: string[];
  /** Whether it can use the web without limits (see `fetch` in hosts/node.ts). */
  allowWeb: boolean;
  /** What's after the program's name, for `arguments()`. */
  args: string[];
  /** Whether changes to files stay in memory, for `tide test` (see hosts/disk.ts). */
  draft?: boolean;
}

/** The real terminal and file system. */
export function nodeIO(): CliIO {
  return {
    out: (text) => console.log(shown(text, process.stdout)),
    err: (text) => console.error(shown(text, process.stderr)),
    readFile: (path) => readFile(path, "utf8"),
    writeFile: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    },
    home: homedir(),
    guide: () => ownGuide(),
    createHost: ({ allow, allowWeb, args, draft }) => {
      const files = new NodeFiles(process.cwd(), allow, homedir(), draft ? new DraftDisk() : new RealDisk());
      return new NodeHost(process.stdin, process.stdout, files, args, allowWeb);
    },
  };
}

const HELP = `Tide ${VERSION} · Code that flows.

Usage:
  tide run <file.tide>   Run a program
  tide <file.tide>       Run a program (same as tide run)
  tide run --allow <folder> <file.tide>  Let it use the files in another folder too
  tide run --allow-web <file.tide>  Let it use the web without limits
  tide test <file.tide>  Run a program, then its test blocks
  tide check <file.tide> Find mistakes without running the program
  tide check --json <file.tide>  The same, as JSON for other programs to read
  tide fmt <file.tide>   Tidy a program into Tide's one style
  tide fmt --check <file.tide>  Only say whether it's tidy, and change nothing
  tide explain <file>    Say what code does in plain English: a whole file, or one line (cart.tide:4)
  tide explain E201      Explain an error code (tide explain lists them all)
  tide agents            Teach the AI agents you use in this project to write Tide
  tide agents --global   The same, for all your projects
  tide repl              Open an interactive prompt to try code line by line
  tide --version         Show the installed version
  tide --help            Show this help`;

const COMMANDS = ["run", "test", "check", "fmt", "explain", "agents", "repl", "--version", "--help"];

/** Runs the `tide` command and returns its exit code: 0 ok, 1 an error in the program or arguments, 2 a bug in Tide. */
export async function main(args: string[], io: CliIO = nodeIO()): Promise<number> {
  try {
    return await dispatch(args, io);
  } catch (error) {
    // Tide's own errors (TideError) are handled where they happen, so
    // anything that reaches here is a bug in Tide itself.
    io.err("Internal error in Tide (this is a bug in Tide, not in your code):");
    io.err(error instanceof Error ? (error.stack ?? error.message) : String(error));
    return 2;
  }
}

async function dispatch(args: string[], io: CliIO): Promise<number> {
  const [command, ...rest] = args;

  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    io.out(HELP);
    return 0;
  }
  if (command === "--version" || command === "-v") {
    io.out(`tide ${VERSION}`);
    return 0;
  }
  if (command === "repl") return withProgram(rest, null, io, (_path, given) => repl(given, io));
  if (command === "run") {
    return withProgram(rest, "Which file should Tide run?\nFor example: tide run hello.tide", io, runFile);
  }
  if (command === "test") {
    return withProgram(rest, "Which file should Tide test?\nFor example: tide test cart.tide", io, testFile);
  }
  if (command === "check") {
    const paths = rest.filter((arg) => arg !== "--json");
    if (paths.length === 0) {
      io.err("Which file should Tide check?\nFor example: tide check cart.tide");
      return 1;
    }
    // One host for all of them: it's only here to find the files that programs use.
    const host = io.createHost({ allow: [], allowWeb: false, args: [] });
    try {
      if (paths.length < rest.length) return await checkAsJson(paths, io, host.files);
      let exitCode = 0;
      for (const path of paths) exitCode = Math.max(exitCode, await checkFile(path, io, host.files));
      return exitCode;
    } finally {
      host.close();
    }
  }
  if (command === "fmt") {
    const paths = rest.filter((arg) => arg !== "--check");
    // A misspelled --check must not end up changing the files it was meant to protect.
    const unknown = paths.find((arg) => arg.startsWith("-") && !arg.endsWith(".tide"));
    if (unknown !== undefined) {
      io.err(`Unknown option '${unknown}'.\nRun tide --help to see the options.`);
      return 1;
    }
    if (paths.length === 0) {
      io.err("Which file should Tide tidy?\nFor example: tide fmt cart.tide");
      return 1;
    }
    const onlyCheck = paths.length < rest.length;
    // Every file gets its turn, even when one before it has a mistake.
    let exitCode = 0;
    for (const path of paths) exitCode = Math.max(exitCode, await formatFile(path, onlyCheck, io));
    return exitCode;
  }
  if (command === "explain") return explainAnything(rest[0], io);
  if (command === "agents") return giveGuide(rest, io);
  if (command.endsWith(".tide")) return runFile(command, { allow: [], allowWeb: false, args: rest }, io);

  const suggestion = didYouMean(command, COMMANDS);
  io.err(`Unknown command '${command}'.${suggestion ? " " + suggestion : ""}\nRun tide --help to see the commands.`);
  return 1;
}

/**
 * `[--allow <folder>]… <file.tide> [arguments]…`, for `run` and `test`, and only the
 * options for `repl`, which has no `usage` to show for a missing file. The
 * options come before the file: everything after it belongs to the program,
 * so a script can't be given more access by the words passed to it.
 */
async function withProgram(
  words: string[],
  usage: string | null,
  io: CliIO,
  start: (path: string, given: Given, io: CliIO) => Promise<number>,
): Promise<number> {
  const allow: string[] = [];
  let allowWeb = false;
  let at = 0;
  for (; words[at]?.startsWith("--"); at++) {
    if (words[at] === "--allow-web") {
      allowWeb = true;
      continue;
    }
    if (words[at] !== "--allow") {
      io.err(`Unknown option '${words[at]}'.\nRun tide --help to see the options.`);
      return 1;
    }
    const folder = words[++at];
    if (folder === undefined || folder.endsWith(".tide")) {
      io.err("--allow needs a folder, then the program.\nFor example: tide run --allow photos hello.tide");
      return 1;
    }
    allow.push(folder);
  }
  const [path, ...args] = words.slice(at);
  if (path === undefined && usage !== null) {
    io.err(usage);
    return 1;
  }
  return start(path ?? "", { allow, allowWeb, args }, io);
}

/** The file's text, or null if it can't be opened. */
async function openSource(path: string, io: CliIO): Promise<string | null> {
  try {
    // Some Windows editors start a file with an invisible mark (U+FEFF, the
    // "byte order mark"). It says how the file is stored and isn't part of the
    // code, so it goes here, before the lexer would call it a mistake.
    return (await io.readFile(path)).replace(/^\uFEFF/, "");
  } catch {
    return null;
  }
}

/** The file's text, or null after saying it can't be opened. */
async function readSource(path: string, io: CliIO): Promise<string | null> {
  const source = await openSource(path, io);
  if (source === null) io.err(`Can't open the file '${path}'. Check the name and that the file exists.`);
  return source;
}

async function runFile(path: string, given: Given, io: CliIO): Promise<number> {
  const source = await readSource(path, io);
  if (source === null) return 1;

  const host = io.createHost(given);
  try {
    const result = await run(source, { host, fileName: path });
    if (!result.ok) {
      io.err(result.message);
      return 1;
    }
    return 0;
  } finally {
    host.close();
  }
}

/**
 * Runs the program (its output and input() work as usual), then its tests.
 * Exits with 1 if a test fails, the program has an error, or there are no
 * tests, so a script or CI job can rely on the exit code. Changes the program
 * makes to files stay in memory, so testing never changes the real ones.
 */
async function testFile(path: string, given: Given, io: CliIO): Promise<number> {
  const source = await readSource(path, io);
  if (source === null) return 1;

  const host = io.createHost({ ...given, draft: true });
  try {
    const result = await runTests(source, { host, fileName: path });
    if (!result.ok) {
      io.err(result.message);
      return 1;
    }
    io.out(result.report);
    // The program may have just said it saved something.
    if (host.files.unsaved) {
      io.out("\nNo files were changed: tide test only pretends to change them. tide run really does.");
    }
    return result.passed ? 0 : 1;
  } finally {
    host.close();
  }
}

/**
 * Looks for mistakes without running anything, inside functions and test
 * blocks too, and shows them all. (`tide run` looks as well, but stops only
 * for a mistake on a line that's sure to run.) Warnings alone still count as
 * passing: the program may be fine.
 */
async function checkFile(path: string, io: CliIO, files: Files): Promise<number> {
  const source = await readSource(path, io);
  if (source === null) return 1;
  const findings = await findMistakes(path, source, files);
  const warnings = findings.filter(({ kind }) => kind === "warning").length;
  const mistakes = findings.length - warnings;
  for (const { error, kind } of findings) {
    io.err(formatError(error, source, path, kind === "warning" ? "Warning" : "Error") + "\n");
  }
  const count = (n: number, what: string) => (n === 1 ? `1 ${what}` : `${n} ${what}s`);
  const also = warnings > 0 ? ` (${count(warnings, "warning")})` : "";
  if (mistakes === 0) {
    io.out(`No mistakes found in ${path}${also}.`);
    return 0;
  }
  io.err(`${count(mistakes, "mistake")} found in ${path}${also}.`);
  return 1;
}

/**
 * Everything `tide check` finds in a program and the files it uses, in
 * functions and its test blocks too.
 */
async function findMistakes(path: string, source: string, files: Files): Promise<Finding[]> {
  const warnings: Finding[] = [];
  const offLimits = (error: TideError) => void warnings.push({ error, kind: "warning" });
  try {
    const program = await readProgram(source, { files, fileName: path, offLimits });
    return [...warnings, ...check(program, { tests: true })];
  } catch (error) {
    // Code that can't be read stops at the first mistake: what's after it
    // could mean anything.
    if (!(error instanceof TideError)) throw error;
    return [{ error, kind: "stops" }];
  }
}

/**
 * The shape of `tide check --json`. Editors, scripts and AI agents rely on
 * it, so it's a promise: adding a field is fine, but removing one or
 * changing what one means needs a new `version`.
 */
export interface CheckReport {
  version: 1;
  /** True when the exit code is 0: every file could be read, and none has a mistake. Warnings are fine. */
  ok: boolean;
  findings: {
    file: string;
    severity: "error" | "warning";
    code: string;
    message: string;
    hint: string | null;
    /** Where it is, from 1. A column is a UTF-16 unit, as in JavaScript and VS Code, so most emoji take up two. */
    line: number;
    column: number;
    length: number;
  }[];
  /** Files that couldn't be opened. */
  unreadable: string[];
}

/**
 * `tide check --json`: one JSON object for all the files, on standard
 * output. A file that can't be opened is part of the answer too, so whoever
 * reads it never has to make sense of a message meant for people.
 */
async function checkAsJson(paths: string[], io: CliIO, files: Files): Promise<number> {
  const report: CheckReport = { version: 1, ok: true, findings: [], unreadable: [] };
  for (const file of paths) {
    const source = await openSource(file, io);
    if (source === null) {
      report.unreadable.push(file);
      continue;
    }
    for (const { error, kind } of await findMistakes(file, source, files)) {
      const { code, message, hint = null, span } = error;
      const severity = kind === "warning" ? "warning" : "error";
      const { line, column, length } = span;
      const finding = { file: span.file?.path ?? file, severity, code, message, hint, line, column, length } as const;
      // A file that several of these use is checked with each of them, but its mistakes are only worth giving once.
      if (!report.findings.some((other) => JSON.stringify(other) === JSON.stringify(finding)))
        report.findings.push(finding);
    }
  }
  report.ok = report.unreadable.length === 0 && report.findings.every(({ severity }) => severity === "warning");
  io.out(JSON.stringify(report, null, 2));
  return report.ok ? 0 : 1;
}

/**
 * Rewrites a file in Tide's official style. A file with a mistake in it is
 * left exactly as it was, and the mistake is shown. With `onlyCheck` every
 * file is left alone, and an untidy one counts as a problem, so a script or
 * CI job can rely on the exit code.
 */
async function formatFile(path: string, onlyCheck: boolean, io: CliIO): Promise<number> {
  const source = await readSource(path, io);
  if (source === null) return 1;
  // Reading a file that isn't UTF-8 turns what it can't read into this
  // character, and saving that would lose the original for good.
  if (source.includes("\uFFFD")) {
    io.err(`'${path}' has characters Tide can't read, so it was left alone. Save it as UTF-8 text, then try again.`);
    return 1;
  }

  let tidy: string;
  try {
    tidy = format(source);
  } catch (error) {
    if (!(error instanceof TideError)) throw error;
    io.err(formatError(error, source, path));
    return 1;
  }
  if (tidy === source) {
    io.out(`${path} is already tidy.`);
    return 0;
  }
  if (onlyCheck) {
    io.err(`${path} isn't tidy. To tidy it, run: tide fmt ${path}`);
    return 1;
  }
  try {
    await io.writeFile(path, tidy);
  } catch {
    io.err(`Can't save the file '${path}'. Check that you're allowed to change it.`);
    return 1;
  }
  io.out(`Tidied ${path}.`);
  return 0;
}

/**
 * `tide explain` has two jobs. With an error code (E201) it prints the
 * story behind it, and with a file (cart.tide, or cart.tide:4 for one line)
 * it says what the code does. With nothing, it lists the error codes. All of
 * it comes from text bundled with Tide, so it works offline.
 */
async function explainAnything(what: string | undefined, io: CliIO): Promise<number> {
  if (what === undefined) {
    io.out("Error codes. Run tide explain <code> for the whole story.\n");
    io.out("Found while reading the code:");
    for (const e of EXPLANATIONS) {
      if (e.code === "E201") io.out("\nFound while checking or running it:");
      io.out(`  ${e.code}  ${e.title}`);
    }
    io.out("\nTo explain code instead, name a file, like: tide explain hello.tide");
    return 0;
  }
  const found = findExplanation(what);
  if (found) {
    io.out(formatExplanation(found));
    return 0;
  }
  if (/^E\d+$/i.test(what)) {
    io.err(`Tide has no error code ${what.toUpperCase()}.\nRun tide explain to see them all.`);
    return 1;
  }
  // The number after the last colon, so C:\code\cart.tide:4 works too.
  const [, path, line] = /^(.+?)(?::(\d+))?$/.exec(what) ?? ["", what, undefined];
  return explainFile(path, line === undefined ? null : Number(line), io);
}

async function explainFile(path: string, line: number | null, io: CliIO): Promise<number> {
  const source = await readSource(path, io);
  if (source === null) return 1;
  try {
    if (line === null) {
      io.out(formatProgram(explain(source)));
      return 0;
    }
    const explanation = explainLine(source, line);
    if (explanation) {
      io.out(formatLine(explanation));
      return 0;
    }
    io.err(`There's no line ${line} in ${path}.`);
  } catch (error) {
    if (!(error instanceof TideError)) throw error;
    io.err(formatError(error, source, path));
  }
  return 1;
}

/**
 * Read a line, run it, show the result, repeat. One Interpreter is reused
 * for every line, so variables made on one line exist on the next.
 */
async function repl(given: Given, io: CliIO): Promise<number> {
  const host = io.createHost(given);
  const interpreter = new Interpreter(host, { allowRedeclare: true });
  io.out(`Tide ${VERSION} · Code that flows.`);
  io.out("Type some code and press Enter. Type exit or press Ctrl+D to leave.");

  try {
    let buffer = "";
    while (true) {
      const line = await host.readLine(buffer === "" ? "> " : ". ");
      if (line === null) break;
      if (buffer === "" && line.trim() === "exit") break;

      // An empty line while continuing means "run what I have", so a mistake
      // can't leave you stuck waiting for more input.
      const forceRun = buffer !== "" && line.trim() === "";
      buffer = buffer === "" ? line : buffer + "\n" + line;
      if (buffer.trim() === "") {
        buffer = "";
        continue;
      }

      const result = await run(buffer, { host, interpreter });
      if (!result.ok && result.error.incomplete && !forceRun) {
        continue; // e.g. an unclosed { — keep reading lines
      }
      if (!result.ok) {
        io.err(result.message);
      } else if (result.value.kind !== "none") {
        io.out(repr(result.value));
      }
      buffer = "";
    }
  } finally {
    host.close();
  }
  return 0;
}
