// The host: everything Tide needs from the outside world.
//
// The core in src/ never touches Node or the browser directly. Instead the
// interpreter is handed a Host, and every bit of input or output goes
// through it. hosts/node.ts implements it for the terminal, hosts/browser.ts
// for Tidepool, and the tests use a tiny in-memory host with a fake clock
// and a fake web. One interpreter, many places to run it.

export interface Host {
  /** Shows one line of output. `print` adds no newline itself; the host decides. */
  print(text: string): void;

  /**
   * Asks the user for a line of text. It's async because the answer arrives
   * later: from the keyboard in a terminal, or from a message to a Web
   * Worker in Tidepool. The interpreter waits for it without blocking.
   * Resolves to null when there is no more input (stdin was closed).
   */
  input(prompt: string): Promise<string | null>;

  /** Resolves after `milliseconds`, for `wait(seconds)`. */
  wait(milliseconds: number): Promise<void>;

  /**
   * Gets a web page, for `fetch(url)`. Resolves with the status code and
   * the text even for an error page like 404; rejects with a `NoAnswer`
   * when there's no answer at all (no connection, an address that doesn't
   * exist, or too slow).
   */
  fetch(url: string): Promise<WebPage>;

  /**
   * A random fraction from 0 up to (not including) 1, for `random` and
   * `pick`. It comes from the host so the tests can roll the same "dice"
   * every time. It's a JavaScript number because no program ever sees it:
   * it only chooses a position in a list.
   */
  random(): number;

  /** The time and the time zones, for `now`, `datetime` and the rest. */
  readonly clock: Clock;

  /** Files, for `read_file` and the rest. The host decides which ones a program can use. */
  readonly files: Files;

  /** What was written after the program's name (`tide run report.tide june 2026`), for `arguments()`. */
  readonly args: readonly string[];
}

/**
 * What only the computer knows about time. Moments are milliseconds since
 * 1970 began in UTC, as JavaScript counts them.
 */
export interface Clock {
  now(): number;
  /** The name of the computer's own time zone, like "Europe/Lisbon". */
  zone(): string;
  /** A zone's name as it's properly written, or null if there's no such zone. */
  find(name: string): string | null;
  /** How many seconds a zone's clocks are ahead of UTC at a moment. The zone comes from `zone` or `find`. */
  offset(zone: string, at: number): number;
  /** The zones there are, for "Did you mean …?". */
  names(): string[];
}

/**
 * The files a program can use. Paths are as the program wrote them, with
 * `/` between folders. When something can't be done, each of these rejects
 * with a `FileProblem`.
 */
export interface Files {
  /**
   * The code in another file of the program, for `use`. `from` is the file
   * with the `use` in it, which the path starts from, or null if the code
   * isn't in a file. Unlike the rest, this doesn't count as looking at the
   * person's files (see `fetch` in hosts/node.ts): it only gives code, and
   * it's asked for before the program starts.
   */
  program(path: string, from: string | null): Promise<ProgramFile>;
  /** The text in a file. */
  read(path: string): Promise<string>;
  /** Makes a file, or replaces what's in it, along with any folder on the way that isn't there yet. */
  write(path: string, text: string): Promise<void>;
  /** Adds to the end of a file, making it as `write` does if it isn't there. */
  append(path: string, text: string): Promise<void>;
  /** The names of what's in a folder, in any order. A folder's name ends with "/". */
  list(path: string): Promise<string[]>;
  /** Moves a file, but never over another. */
  rename(path: string, newPath: string): Promise<void>;
  /** Deletes one file for good. Never a folder, a link or a Tide program. */
  delete(path: string): Promise<void>;
}

export interface ProgramFile {
  /** Where it really is: the same for every way to write the path. */
  id: string;
  /** Its path for errors, written like the path of the program. */
  path: string;
  text: string;
}

/** Why something couldn't be done with a file. The message is the reason, said so it fits in a sentence. */
export class FileProblem extends Error {
  /** True when the host doesn't let the program use this path at all. */
  readonly outside: boolean;
  readonly hint?: string;

  constructor(reason: string, { outside = false, hint }: { outside?: boolean; hint?: string } = {}) {
    super(reason);
    this.outside = outside;
    this.hint = hint;
  }
}

/**
 * Why `fetch` got no answer. The message is the reason, said so it fits in
 * a sentence. A host that knows more (Tidepool, whose browser only fetches
 * sites that allow it) gives a hint to show in place of the usual one.
 */
export interface NoAnswer extends Error {
  hint?: string;
  /** True when the host didn't try, because this program isn't allowed to. */
  blocked?: boolean;
}

export interface WebPage {
  status: number;
  text: string;
}
