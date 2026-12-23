// The computer's clock, and the world's time zones.
//
// Governments change time zones and summer time every year, and a public
// list (the "IANA time zone database") keeps track. Node and browsers ship
// with it, and `Intl.DateTimeFormat` is the way to ask. So Tide asks one
// small question here, "how far ahead of UTC is this zone at this moment?",
// and works everything else out itself (src/zones.ts).

import type { Clock } from "../src/host.js";

/** What the computer's own zone is called when it can't say, which some unusual settings cause. */
const UNNAMED = "local";

/** Making one of these is slow, and using one is quick, so each zone's is kept. */
const formats = new Map<string, Intl.DateTimeFormat>();

/** Shows any moment on the clocks of a zone. Throws a RangeError if there's no such zone. */
function formatFor(zone: string): Intl.DateTimeFormat {
  let format = formats.get(zone);
  if (!format) {
    // Everything is spelled out, so the visitor's language and calendar make no difference.
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone === UNNAMED ? undefined : zone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      era: "short",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(zone, format);
  }
  return format;
}

function find(name: string): string | null {
  try {
    const known = formatFor(name).resolvedOptions().timeZone;
    // This also puts "asia/tokyo" right. A zone with a new name (Asia/Kolkata)
    // can come back with its old one (Asia/Calcutta), so then keep what was asked for.
    return known.toLowerCase() === name.toLowerCase() ? known : name;
  } catch {
    return null;
  }
}

export const systemClock: Clock = {
  now: () => Date.now(),
  zone() {
    // Asked every time, since a laptop can travel while a program runs.
    const name = new Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined;
    return (name && find(name)) || UNNAMED;
  },
  find,
  offset(zone, at) {
    const parts = new Map(
      formatFor(zone)
        .formatToParts(at)
        .map(({ type, value }) => [type, value]),
    );
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.get(type));
    // The year before 1 AD is 1 BC. A program can't use it, but a zone behind UTC reaches it.
    const year = parts.get("era") === "BC" ? 1 - part("year") : part("year");
    // What the zone's clocks show, as if they were UTC's. The difference is the offset.
    const shown = new Date(0);
    shown.setUTCFullYear(year, part("month") - 1, part("day"));
    shown.setUTCHours(part("hour"), part("minute"), part("second"));
    return shown.getTime() / 1000 - Math.floor(at / 1000);
  },
  names: () => Intl.supportedValuesOf("timeZone"),
};
