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
}

/**
 * Why `fetch` got no answer. The message is the reason, said so it fits in
 * a sentence. A host that knows more (Tidepool, whose browser only fetches
 * sites that allow it) gives a hint to show in place of the usual one.
 */
export interface NoAnswer extends Error {
  hint?: string;
}

export interface WebPage {
  status: number;
  text: string;
}
