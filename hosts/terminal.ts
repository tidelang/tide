// Making text safe to show in a terminal.
//
// Terminals obey codes hidden in the text they show: an "escape" character
// followed by a few letters can change colors, move the cursor, rename the
// window, or cover up what was printed before. Text from a file or the web
// could use that to fake what you see, so those characters are shown as �.

/** Control characters, but not the tab and the new line. */
const CONTROLS = /[\0-\x08\x0B-\x1F\x7F-\x9F]/g;

/** `text` as it's shown: only a terminal needs protecting, so a file or another program gets it unchanged. */
export function shown(text: string, output: { isTTY?: boolean }): string {
  return output.isTTY ? text.replace(CONTROLS, "\uFFFD") : text;
}
