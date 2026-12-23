// The Node.js host: connects the Tide core to a terminal.
//
// This (and cli/) is the only code allowed to use Node's own modules. The
// core in src/ talks to the outside world only through the Host interface.

import * as readline from "node:readline";
import type { Writable } from "node:stream";
import type { Host, WebPage } from "../src/host.js";
import { NodeFiles } from "./node-files.js";
import { fetchPage, sleep } from "./web.js";

/** What a shell reports for a program that stopped because nobody was reading its output (128 + signal 13, SIGPIPE). */
const NOBODY_READING = 141;

/**
 * Ends the program after its output couldn't be written. In
 * `tide run long.tide | head -3`, head leaves after 3 lines, and what's
 * printed next has nowhere to go (EPIPE, a "broken pipe"). That isn't a
 * mistake, so stop quietly, as other commands do.
 */
function stopWriting(error: NodeJS.ErrnoException): void {
  if (error.code !== "EPIPE") throw error;
  process.exit(NOBODY_READING);
}

export class NodeHost implements Host {
  private reader: readline.Interface | null = null;
  private lines: AsyncIterator<string> | null = null;
  /** True once the input has ended. Lines read before then can still be waiting in `lines`. */
  private inputEnded = false;

  /**
   * Uses the real terminal by default. Tests pass in their own streams, so
   * they can type into the host and read what it writes.
   */
  constructor(
    private readonly stdin: NodeJS.ReadableStream & { isTTY?: boolean } = process.stdin,
    private readonly stdout: Writable = process.stdout,
    readonly files = new NodeFiles(),
    readonly args: readonly string[] = [],
  ) {
    this.stdout.on("error", stopWriting);
  }

  print(text: string): void {
    this.stdout.write(text + "\n");
    // Node announces the "error" above only once the program pauses. A loop
    // that prints forever never does, so look for ourselves too.
    if (this.stdout.errored) stopWriting(this.stdout.errored);
  }

  async input(prompt: string): Promise<string | null> {
    return this.readLine(prompt);
  }

  wait(milliseconds: number): Promise<void> {
    return sleep(milliseconds);
  }

  fetch(url: string): Promise<WebPage> {
    return fetchPage(url);
  }

  random(): number {
    return Math.random();
  }

  /**
   * Reads one line from stdin, or null when stdin is closed. The REPL uses
   * this too, so REPL lines and `input()` answers come from one shared
   * reader and never steal each other's lines.
   *
   * We read lines through an async iterator rather than `rl.question`,
   * because the iterator buffers lines that arrive early (for example when
   * input is piped in from a file) instead of dropping them.
   */
  async readLine(prompt: string): Promise<string | null> {
    if (!this.reader) {
      this.reader = readline.createInterface({
        input: this.stdin,
        output: this.stdout,
        terminal: Boolean(this.stdin.isTTY), // line editing and history in a real terminal
      });
      this.lines = this.reader[Symbol.asyncIterator]();
      this.reader.on("close", () => (this.inputEnded = true));
    }
    if (this.inputEnded) {
      // readline throws if asked to prompt after the input has ended, but
      // lines that arrived before the end may still be waiting to be read.
      this.stdout.write(prompt);
    } else {
      this.reader.setPrompt(prompt);
      this.reader.prompt();
    }
    const next = await this.lines!.next();
    return next.done ? null : next.value;
  }

  /** Lets the process exit once we're done with stdin. */
  close(): void {
    this.reader?.close();
    this.reader = null;
    this.lines = null;
    this.inputEnded = false;
  }
}
