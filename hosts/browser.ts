// The browser host: connects the Tide core to Tidepool, the playground on
// the docs site, and to the examples in the Tour.
//
// Tidepool runs each program in a Web Worker, a background thread, so a
// program that loops forever can't freeze the page: the Stop button just
// ends the worker. The page and the worker can't share variables; they talk
// by sending each other messages. This file holds both sides' shared
// vocabulary (the message types) and the worker's half of the conversation.
//
// Nothing here touches the browser itself. The worker's entry point
// (site/src/tidepool/worker.ts) passes in its own `postMessage`, which is
// also how the tests drive this file without a browser.

import type { Host, NoAnswer, WebPage } from "../src/host.js";
import { checkChallenge } from "../src/challenge.js";
import { run, runTests } from "../src/index.js";
import { MemoryFiles } from "./memory-files.js";
import { systemClock } from "./clock.js";
import { FETCH_TIMEOUT_MS, fetchPage, randomFraction, sleep } from "./web.js";

/**
 * Why fetch got no answer in Tidepool. A browser only lets a page read
 * another site if that site allows it, and most don't. It reports that
 * the same way as no connection at all, without saying which, so this
 * names both and points to the terminal, which has no such limit.
 */
const BROWSER_NO_ANSWER: NoAnswer = Object.assign(
  new Error("the site doesn't let pages in a browser read it, or there's no connection"),
  {
    hint: "This page runs Tide in your browser, which can only fetch sites that allow it. tide run, in a terminal, can fetch any public site.",
  },
);

/** Messages from the page to the worker. */
export type ToWorker =
  /** Run a program; with `tests`, run its test blocks afterwards, like `tide test`. */
  | { type: "run"; source: string; tests?: boolean }
  /** Check a challenge: run the learner's code, then the challenge's own `tests`, which they don't see. */
  | { type: "check"; source: string; tests: string }
  /** The reply to an `input` request: what was typed, or null for "no more input". */
  | { type: "answer"; text: string | null };

/** Messages from the worker to the page. */
export type ToPage =
  | { type: "print"; text: string }
  /** The program called input(prompt) and is waiting for an `answer`. */
  | { type: "input"; prompt: string }
  /**
   * The program finished: `message` is the friendly error when it stopped
   * with one. After a test run, `report` holds the test report and
   * `passed` whether every test passed.
   */
  | { type: "done"; ok: true; report?: string; passed?: boolean }
  | { type: "done"; ok: false; message: string };

/**
 * A Host whose output and questions become messages to the page. `input`
 * waits, without blocking, until the page sends the answer back.
 */
export class WorkerHost implements Host {
  private waiting: ((answer: string | null) => void) | null = null;
  /** A pretend folder. Each run gets a new worker, so every program starts with an empty one. */
  readonly files = new MemoryFiles();
  readonly args = [];
  readonly clock = systemClock;

  constructor(private readonly send: (message: ToPage) => void) {}

  print(text: string): void {
    this.send({ type: "print", text });
  }

  input(prompt: string): Promise<string | null> {
    return new Promise((resolve) => {
      this.waiting = resolve;
      this.send({ type: "input", prompt });
    });
  }

  wait(milliseconds: number): Promise<void> {
    return sleep(milliseconds);
  }

  fetch(url: string): Promise<WebPage> {
    return fetchPage(url, FETCH_TIMEOUT_MS, BROWSER_NO_ANSWER);
  }

  random(): number {
    return randomFraction();
  }

  /** Handles one message from the page. */
  async receive(message: ToWorker): Promise<void> {
    if (message.type === "answer") {
      // An answer nobody asked for (sent after the program ended) is ignored.
      const resolve = this.waiting;
      this.waiting = null;
      resolve?.(message.text);
      return;
    }
    const options = { host: this, fileName: "main.tide" };
    if (message.tests) {
      const result = await (message.type === "check"
        ? checkChallenge(message.source, message.tests, options)
        : runTests(message.source, options));
      this.send(
        result.ok
          ? { type: "done", ok: true, report: result.report, passed: result.passed }
          : { type: "done", ok: false, message: result.message },
      );
      return;
    }
    const result = await run(message.source, options);
    this.send(result.ok ? { type: "done", ok: true } : { type: "done", ok: false, message: result.message });
  }
}

// ---------------------------------------------------------------------------
// Share links: the program travels in the page address, after `#code=`, so
// sharing needs no server. The text is turned into UTF-8 bytes and then into
// base64url (letters, digits, `-` and `_`), which is safe in an address.
// ---------------------------------------------------------------------------

const SHARE_PREFIX = "#code=";

/** The address fragment that holds `source`: `#code=…`. */
export function shareFragment(source: string): string {
  // A loop, not String.fromCharCode(...bytes): spreading a long program's
  // bytes as arguments would overflow the call stack.
  let binary = "";
  for (const byte of new TextEncoder().encode(source)) binary += String.fromCharCode(byte);
  const base64 = btoa(binary);
  return SHARE_PREFIX + base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The program in a `#code=…` fragment, or null if the fragment doesn't hold one. */
export function programFromFragment(fragment: string): string | null {
  if (!fragment.startsWith(SHARE_PREFIX)) return null;
  try {
    const base64 = fragment.slice(SHARE_PREFIX.length).replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null; // a link that was cut short or edited by hand
  }
}
