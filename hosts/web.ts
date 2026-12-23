// Waiting, chance and web requests, shared by the terminal host (hosts/node.ts) and
// Tidepool's host (hosts/browser.ts). Both run where `setTimeout` and
// `fetch` exist (Node and a Web Worker), so one version serves both.

import type { NoAnswer, WebPage } from "../src/host.js";

/** How long fetch waits for an answer before giving up. */
export const FETCH_TIMEOUT_MS = 30_000;

/** The usual reason when there's no answer at all. */
export const NO_CONNECTION: NoAnswer = new Error("no connection, or the address doesn't exist");

/** Resolves after `milliseconds`. */
export function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * A random fraction from 0 up to 1. Math.random would do for a game, but
 * its next numbers can be worked out from the last ones, and someone will
 * surely make a password with pick(…). So these are the unguessable kind.
 */
export function randomFraction(): number {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  // A JavaScript number holds 53 bits: all 32 of one, and 21 of the other.
  return (high * 2 ** 21 + (low >>> 11)) / 2 ** 53;
}

/** How many times a page can send us on to another address. The same as browsers. */
const MAX_REDIRECTS = 20;

/** Gets `url`, asking `check` about it and about every address it sends us on to. */
async function follow(url: string, signal: AbortSignal, check: (url: URL) => Promise<void>): Promise<Response> {
  let next = new URL(url);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await check(next);
    const response = await fetch(next, { signal, redirect: "manual" });
    const location = response.headers.get("location");
    if (location === null || response.status < 300 || response.status > 399) return response;
    await response.body?.cancel();
    next = new URL(location, next);
  }
  throw new Error("redirected too many times");
}

/**
 * Gets a page's status and text. Any answer counts, even 404: deciding
 * what a status means is the program's job. Only no answer at all is an
 * error, with a reason short enough to go in a sentence: `unreachable`
 * when the address can't be reached, so a host can explain that its own way.
 * A `check` can refuse an address by throwing a `NoAnswer` with `blocked`.
 */
export async function fetchPage(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  unreachable = NO_CONNECTION,
  check?: (url: URL) => Promise<void>,
): Promise<WebPage> {
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await (check ? follow(url, signal, check) : fetch(url, { signal }));
    return { status: response.status, text: await response.text() };
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(`no answer after ${timeoutMs / 1000} seconds`);
    }
    throw (error as NoAnswer).blocked ? error : unreachable;
  }
}
