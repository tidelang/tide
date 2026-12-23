// Time zones: which moment a time on a clock means, and the other way round.
//
// A moment is the same everywhere; what the clocks show depends on the
// zone. The "offset" is the difference: New York in winter is 5 hours behind
// UTC, so its offset is -5 hours. Going from a moment to a clock is easy:
// ask the host for the offset, and add it.
//
// The way back has two traps, once a year each, where clocks change for
// summer. In spring they jump from 2:00 to 3:00, so 2:30 never happens. In
// autumn they go back from 2:00 to 1:00, so 1:30 happens twice. A program can
// choose what happens then (`Disambiguation`).
//
// Moments are whole seconds since the start of the year 1 in UTC.

import { END_OF_TIME, UNIX_START } from "./dates.js";
import type { Clock } from "./host.js";
import { datetime, type DateTimeValue, type Zone } from "./values.js";

const DAY = 86_400n;

/** A zone that's only an offset, like "+05:30". It never has summer time. */
const FIXED = /^([+-])([01]\d|2[0-3]):([0-5]\d)$/;

/** The computer's own zone. */
export const ownZone = (clock: Clock): Zone => ({ name: clock.zone(), named: false });

/**
 * The zone a program asked for by name, or null if there's none.
 *
 * Short names (EST, IST) aren't zones here, though some computers accept
 * them: IST is used in India, Ireland and Israel, and "EST" would stay on
 * winter time all summer.
 */
export function findZone(clock: Clock, name: string): Zone | null {
  if (name === "local") return ownZone(clock);
  if (name.toUpperCase() === "UTC") return { name: "UTC", named: true };
  if (FIXED.test(name)) return { name, named: true };
  const known = name.includes("/") ? clock.find(name) : null;
  return known === null ? null : { name: known, named: true };
}

/** How many seconds a zone's clocks are ahead of UTC at a moment. */
function offsetAt(clock: Clock, zone: Zone, moment: bigint): bigint {
  const fixed = FIXED.exec(zone.name);
  if (fixed) {
    const ahead = BigInt(fixed[2]) * 3600n + BigInt(fixed[3]) * 60n;
    return fixed[1] === "-" ? -ahead : ahead;
  }
  return BigInt(clock.offset(zone.name, Number(moment - UNIX_START) * 1000));
}

/** A moment, as the clocks of a zone show it. Null if they show a year before 1 or after 9999. */
export function atMoment(clock: Clock, moment: bigint, zone: Zone): DateTimeValue | null {
  // The furthest zones are less than a day from UTC, and the host's own dates end somewhere too.
  if (moment < -DAY || moment > END_OF_TIME + DAY) return null;
  const value = datetime(moment, offsetAt(clock, zone, moment), zone);
  const shown = value.moment + value.offset;
  return shown < 0n || shown >= END_OF_TIME ? null : value;
}

/** What to do with a time that a clock skips, or shows twice. The names are the ones JavaScript's Temporal uses. */
export const DISAMBIGUATIONS = ["compatible", "earlier", "later", "reject"] as const;
export type Disambiguation = (typeof DISAMBIGUATIONS)[number];

/**
 * How often the clocks of a zone show `shown` (seconds since the start of
 * year 1, on that clock), and the two moments it could mean. They're the
 * same moment for an ordinary time.
 */
export function momentsAt(clock: Clock, shown: bigint, zone: Zone) {
  // The offsets a day before and a day after. Only if they differ do the
  // clocks change around here.
  const before = offsetAt(clock, zone, shown - DAY);
  const after = offsetAt(clock, zone, shown + DAY);
  const fits = [before, after].filter((offset) => offsetAt(clock, zone, shown - offset) === offset);
  // For a skipped time, neither offset fits. Reading 2:30 with the old one
  // gives 3:30 on the new clock, and with the new one 1:30 on the old clock.
  if (fits.length === 0) return { times: "never", earlier: shown - after, later: shown - before } as const;
  const [earlier, later] = [shown - fits[0], shown - fits[fits.length - 1]];
  return { times: earlier === later ? "once" : "twice", earlier, later } as const;
}

/**
 * The moment when the clocks of a zone show `shown`. "compatible" is what
 * calendars and most languages do: the first of a time that happens twice,
 * and a skipped time moved on by as much as the clocks (2:30 is 3:30).
 */
export function atClock(
  clock: Clock,
  shown: bigint,
  zone: Zone,
  pick: Exclude<Disambiguation, "reject"> = "compatible",
): DateTimeValue | null {
  const { times, earlier, later } = momentsAt(clock, shown, zone);
  const useLater = pick === "later" || (pick === "compatible" && times === "never");
  return atMoment(clock, useLater ? later : earlier, zone);
}
