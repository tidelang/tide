// Programs in more than one file: `use "./shapes.tide"`.
//
//   source text → tokenize → parse → FIND THE FILES IT USES → check → run
//
// Every file is found and read before anything runs. The paths are written
// out in the code, so that's possible, and it means a missing file or a
// mistake in one stops the program before it has done half its work. The
// checker can look inside the files too.
//
// Reading a file goes through the Host, like everything outside Tide. It
// decides which files a program can use (see `program` in src/host.ts).

import type * as ast from "./ast.js";
import { TideError, type SourceFile, type Span } from "./errors.js";
import { FileProblem, type Files } from "./host.js";
import { parseSource } from "./parser.js";

export interface ReadOptions {
  files: Files;
  /** The program's own file. Without one, as in the REPL, paths start where `tide` was run. */
  fileName?: string;
  /**
   * What to do when the host doesn't let the program use a file. `tide
   * check` only warns, since `tide run --allow` may let it. Otherwise it's
   * an error, like a file that isn't there.
   */
  offLimits?: (error: TideError) => void;
}

/** Reads a program's syntax tree, and every file it uses. */
export async function readProgram(source: string, options: ReadOptions): Promise<ast.Program> {
  const program = parseSource(source);
  await new Reader(options).findFiles(program, options.fileName ?? null);
  return program;
}

class Reader {
  /** Files read so far, by where they really are: one that's used twice is still one file, and runs once. */
  private readonly read = new Map<string, ast.UsedFile>();
  /** The files that led to the one being read, outermost first. */
  private readonly around: { id: string; path: string }[] = [];

  constructor(private readonly options: ReadOptions) {}

  async findFiles(program: ast.Program, from: string | null): Promise<void> {
    for (const statement of program.statements) {
      if (statement.kind === "Use") statement.file = await this.readFile(statement, from);
    }
  }

  private async readFile(statement: ast.UseStmt, from: string | null): Promise<ast.UsedFile | null> {
    let found;
    try {
      found = await this.options.files.program(statement.path, from);
    } catch (problem) {
      if (!(problem instanceof FileProblem)) throw problem;
      const error = new TideError(
        problem.outside ? "E229" : "E228",
        `Can't use "${statement.path}": ${problem.message}.`,
        statement.pathSpan,
        problem.hint ??
          "Tide looks for it from the folder this file is in. Check the path, and that the file is saved.",
      );
      if (!problem.outside || !this.options.offLimits) throw error;
      this.options.offLimits(error);
      return null;
    }

    const { id, path, text } = found;
    const start = this.around.findIndex((file) => file.id === id);
    if (start !== -1) {
      const circle = [...this.around.slice(start), { path }].map((file) => file.path);
      throw new TideError(
        "E128",
        `These files use each other in a circle: ${circle.join(" → ")}.`,
        statement.pathSpan,
        "Move what they both need into a file of its own, and use that one from both.",
      );
    }
    const before = this.read.get(id);
    if (before) return before;

    const program = parseFile({ path, source: text });
    this.around.push({ id, path });
    await this.findFiles(program, path);
    this.around.pop();
    const file = { path, source: text, program };
    this.read.set(id, file);
    return file;
  }
}

/** Parses a used file, so that everything in it, and any mistake, knows which file it's from. */
export function parseFile(file: SourceFile): ast.Program {
  try {
    const program = parseSource(file.source);
    markSpans(program, file);
    return program;
  } catch (error) {
    if (!(error instanceof TideError)) throw error;
    // Not `incomplete`, whatever it was: in the REPL, typing more lines can't finish another file.
    throw new TideError(error.code, error.message, { ...error.span, file }, error.hint);
  }
}

/** Notes which file a tree is from on every span in it, so that an error can show the right line. */
function markSpans(node: unknown, file: SourceFile): void {
  if (typeof node !== "object" || node === null) return;
  if ("line" in node && "column" in node) (node as Span).file = file;
  else for (const child of Object.values(node)) markSpans(child, file);
}
