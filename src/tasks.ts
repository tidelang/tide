// Turn-taking for tasks (`start` and `together`).
//
// Tide runs tasks without threads. Every task, and the main program, is a
// chain of JavaScript promises, so they could all make progress at once,
// one small step each. That would let two tasks interleave in the middle of
// `count = count + 1` (both read 0, both write 1), a classic race.
//
// Instead, only one piece of Tide code runs at a time: whoever holds the
// turn. Code gives up its turn only while it waits for something slow
// (`wait`, `fetch`, a task's result), and takes it back before carrying on.
// So between two waits, code runs as if it were alone, and the waits are
// where the time-saving overlap happens. JavaScript and Python's asyncio
// work the same way.

export class Turns {
  /** Whether someone holds the turn. The main program starts with it. */
  private busy = true;
  /** Code waiting for the turn, first come first served. */
  private queue: (() => void)[] = [];

  /** Waits until it's our turn. */
  take(): Promise<void> {
    if (!this.busy) {
      this.busy = true;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }

  /** Hands the turn to the next in line, or frees it if nobody is waiting. */
  give(): void {
    const next = this.queue.shift();
    if (next) next();
    else this.busy = false;
  }

  /** Waits for `promise` without holding the turn, so other tasks run meanwhile. */
  async whileWaiting<T>(promise: Promise<T>): Promise<T> {
    this.give();
    try {
      return await promise;
    } finally {
      await this.take();
    }
  }

  /**
   * Starts over with the main program holding the turn. Used when a new
   * program (or test) starts: tasks still queued from one that stopped with
   * an error are dropped, never to run.
   */
  reset(): void {
    this.busy = true;
    this.queue = [];
  }
}
