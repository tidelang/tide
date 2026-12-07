// The host: everything Tide needs from the outside world.
//
// The core in src/ never touches Node or the browser directly. Instead the
// interpreter is handed a Host, and every bit of input or output goes
// through it. hosts/node.ts implements it for the terminal; a browser host
// for Tidepool will implement the same interface, and the tests use a tiny
// in-memory host. One interpreter, many places to run it.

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
}
