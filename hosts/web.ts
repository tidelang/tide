// Waiting and web requests, shared by the terminal host (hosts/node.ts) and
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
 * Gets a page's status and text. Any answer counts, even 404: deciding
 * what a status means is the program's job. Only no answer at all is an
 * error, with a reason short enough to go in a sentence: `unreachable`
 * when the address can't be reached, so a host can explain that its own way.
 */
export async function fetchPage(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  unreachable = NO_CONNECTION,
): Promise<WebPage> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(`no answer after ${timeoutMs / 1000} seconds`);
    }
    throw unreachable;
  }
}
