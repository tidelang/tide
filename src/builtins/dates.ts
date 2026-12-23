// Built-ins for dates and times: today, now, date, datetime, from_unix,
// in_zone, add_days, add_months, add_hours, add_minutes, add_seconds,
// days_between and seconds_between.
//
// A Date is a day. A DateTime is a moment, seen on the clocks of a time
// zone. The calendar is in src/dates.ts, and the zones in src/zones.ts.

import { DAY_SECONDS, LAST_DAY, UNIX_START, addMonths, dayOf, readDay, readTime } from "../dates.js";
import { TideError, TideFailure, didYouMean } from "../errors.js";
import { NONE_HINT } from "../operators.js";
import {
  date,
  int,
  isDate,
  repr,
  showValue,
  shownBy,
  str,
  type DateTimeValue,
  type DateValue,
  type IntValue,
  type Value,
  type Zone,
} from "../values.js";
import { DISAMBIGUATIONS, atClock, atMoment, findZone, momentsAt, ownZone, type Disambiguation } from "../zones.js";
import { expectArgs, need, textOf, type BuiltinBody, type BuiltinCall, type BuiltinSite } from "./shared.js";

const amountOf = (value: Value) => (value as IntValue).value;

/** Checks that a value is a Date or a DateTime. */
function needDate(name: string, params: string[], args: (Value | undefined)[], call: BuiltinSite): void {
  const value = args[0] as Value;
  if (isDate(value)) return;
  throw new TideError(
    "E211",
    `${name} needs a Date or a DateTime for '${params[0]}', but this is ${showValue(value)}.`,
    call.argSpans[0],
    value.kind === "none" ? NONE_HINT : `For example: ${name}(today(), 7)`,
  );
}

/** A time zone that can be left out, as value `i`. */
function checkZone(name: string, params: string[], args: (Value | undefined)[], i: number, call: BuiltinSite): void {
  if (args[i]) need(name, params, args, i, "string", call, 'For example: "Europe/Lisbon"');
}

/** The zone with this name, as an expected failure when there's none: the name can come from a person or a file. */
function requireZone(name: string, i: number, call: BuiltinCall): Zone {
  const { clock } = call.host;
  const zone = findZone(clock, name);
  if (zone) return zone;
  // "Tokyo" and "new york" are most of the way there.
  const city = name.trim().toLowerCase().replaceAll(" ", "_");
  const match = clock.names().find((known) => known.toLowerCase().endsWith("/" + city));
  throw new TideFailure(
    "E233",
    `There's no time zone called ${repr(str(name))}.`,
    call.argSpans[i],
    match
      ? `Did you mean '${match}'?`
      : (didYouMean(name, clock.names()) ??
          'Zones are named after a big city, like "America/New_York". There\'s also "UTC". Short names, like EST, mean different things in different places.'),
  );
}

/** The zone given as value `i`, or the computer's own. */
function zoneGiven(value: Value | undefined, i: number, call: BuiltinCall): Zone {
  return value ? requireZone(textOf(value), i, call) : ownZone(call.host.clock);
}

/** For a date worked out to be before year 1 or after 9999. */
function inRange<T>(value: T | null, name: string, call: BuiltinSite, hint?: string): T {
  if (value !== null) return value;
  throw new TideError("E219", `${name} went outside the years 1 to 9999.`, call.span, hint);
}

/** What time it is, on the clocks of a zone. */
function timeNow(value: Value | undefined, call: BuiltinCall): DateTimeValue {
  const { clock } = call.host;
  const moment = BigInt(Math.floor(clock.now() / 1000)) + UNIX_START;
  return inRange(atMoment(clock, moment, zoneGiven(value, 0, call)), "The computer's clock", call);
}

/** today or now, here or in another zone. */
function clockBuiltin(name: string, kind: "date" | "datetime", pick: (now: DateTimeValue) => Value): BuiltinBody {
  return {
    kind: "builtin",
    params: ["zone"],
    gives: [kind],
    check(args, call) {
      expectArgs(name, this.params, args, call, 0, `${name}()`);
      checkZone(name, this.params, args, 0, call);
    },
    async run([zone], call) {
      return pick(timeNow(zone, call));
    },
  };
}

/**
 * add_days or add_months. A DateTime keeps its time of day, even when the
 * clocks change on the way, so the day after 9:00 is at 9:00.
 */
function moveBuiltin(name: string, param: string, move: (day: bigint, by: bigint) => bigint | null): BuiltinBody {
  return {
    kind: "builtin",
    params: ["date", param],
    gives: ["date", "datetime"],
    check(args, call) {
      const example = `${name}(today(), 7)`;
      expectArgs(name, this.params, args, call, 2, example);
      needDate(name, this.params, args, call);
      need(name, this.params, args, 1, "int", call, `For example: ${example}`);
    },
    async run([value, by], call) {
      const shown = value.kind === "date" ? (value.day - 1n) * DAY_SECONDS : shownBy(value as DateTimeValue);
      const from = dayOf(shown);
      const day = inRange(move(from, amountOf(by)), name, call);
      inRange(day < 1n || day > LAST_DAY ? null : day, name, call);
      if (value.kind === "date") return date(day);
      // Not moving at all must give the same moment, even in an hour that comes twice.
      if (day === from) return value;
      const { zone } = value as DateTimeValue;
      return inRange(atClock(call.host.clock, (day - from) * DAY_SECONDS + shown, zone), name, call);
    },
  };
}

/** add_hours, add_minutes or add_seconds: time that really passes, whatever the clocks do. */
function waitBuiltin(name: string, param: string, seconds: bigint): BuiltinBody {
  return {
    kind: "builtin",
    params: ["datetime", param],
    gives: ["datetime"],
    check(args, call) {
      const example = `For example: ${name}(now(), 90)`;
      expectArgs(name, this.params, args, call, 2, `${name}(now(), 90)`);
      need(name, this.params, args, 0, "datetime", call, example);
      need(name, this.params, args, 1, "int", call, example);
    },
    async run([value, by], call) {
      const { moment, zone } = value as DateTimeValue;
      return inRange(atMoment(call.host.clock, moment + amountOf(by) * seconds, zone), name, call);
    },
  };
}

/** days_between or seconds_between: how far it is from the first to the second, below 0 if that's back in time. */
function betweenBuiltin(name: string, kind: "date" | "datetime", example: string): BuiltinBody {
  const count = (value: Value) => (kind === "date" ? (value as DateValue).day : (value as DateTimeValue).moment);
  return {
    kind: "builtin",
    params: ["first", "second"],
    gives: ["int"],
    check(args, call) {
      expectArgs(name, this.params, args, call, 2, example);
      for (const i of [0, 1]) {
        const hint =
          args[i]?.kind === "datetime" ? "For the day of a DateTime, use .date: now().date" : `For example: ${example}`;
        need(name, this.params, args, i, kind, call, hint);
      }
    },
    async run([first, second]) {
      return int(count(second) - count(first));
    },
  };
}

/** For text that date or datetime can't read. */
function unreadable(name: string, text: Value, call: BuiltinCall, hint: string): TideFailure {
  return new TideFailure("E232", `${name} can't read ${repr(text)}.`, call.argSpans[0], hint);
}

const CHOICES_HINT = `Use one of: ${DISAMBIGUATIONS.map((name) => `"${name}"`).join(", ")}.`;

/** The choice for times that are skipped or happen twice. */
function choice(name: string, call: BuiltinCall): Disambiguation {
  const known = DISAMBIGUATIONS.find((each) => each === name);
  if (known) return known;
  const problem = `datetime doesn't know the disambiguation ${repr(str(name))}.`;
  throw new TideError("E211", problem, call.argSpans[2], CHOICES_HINT);
}

/** For "reject": an expected failure, unless clocks show the time exactly once. */
function onlyOnce(shown: bigint, zone: Zone, text: Value, call: BuiltinCall): "compatible" {
  const { times } = momentsAt(call.host.clock, shown, zone);
  if (times === "once") return "compatible";
  throw new TideFailure(
    "E234",
    times === "never"
      ? `${repr(text)} never happens in ${zone.name}: the clocks skip it.`
      : `${repr(text)} happens twice in ${zone.name}: the clocks go back.`,
    call.argSpans[0],
    times === "never"
      ? 'Ask for another time, or let Tide move it: "earlier" goes back by the time skipped, and "later" goes on by it.'
      : 'Say which one: "earlier" is the first, and "later" the second.',
  );
}

const ORDER_HINT = "Write the year, the month, then the day, and check there is such a day:";

export const DATE_BUILTINS = {
  // Both can look at another part of the world, where it may already be tomorrow.
  today: clockBuiltin("today", "date", (now) => date(dayOf(shownBy(now)))),
  now: clockBuiltin("now", "datetime", (now) => now),

  date: {
    kind: "builtin",
    params: ["text"],
    gives: ["date"],
    check(args, call) {
      expectArgs("date", this.params, args, call, 1, 'date("2026-12-23")');
      need("date", this.params, args, 0, "string", call, 'For example: date("2026-12-23")');
    },
    async run([text], call) {
      const day = readDay(textOf(text));
      if (day !== null) return date(day);
      const hint = readTime(textOf(text))
        ? "It has a time too, so read it with datetime, then take its day: datetime(text).date"
        : `${ORDER_HINT} date("2026-12-23")`;
      throw unreadable("date", text, call, hint);
    },
  },

  // The zone says two things: where the clock in the text is, if the text
  // doesn't say, and whose clocks to show the moment on.
  datetime: {
    kind: "builtin",
    params: ["text", "zone", "disambiguation"],
    gives: ["datetime"],
    check(args, call) {
      const example = 'datetime("2026-12-23 14:30", "Europe/Lisbon")';
      expectArgs("datetime", this.params, args, call, 1, example);
      need("datetime", this.params, args, 0, "string", call, `For example: ${example}`);
      checkZone("datetime", this.params, args, 1, call);
      if (args[2]) {
        need("datetime", this.params, args, 2, "string", call, CHOICES_HINT);
      }
    },
    async run([text, zone, disambiguation], call) {
      const { clock } = call.host;
      const read = readTime(textOf(text));
      const halfDay = /\d\s*[ap]\.?m\.?$/i.test(textOf(text).trim());
      if (!read || halfDay) {
        const hint = halfDay
          ? "Use a 24-hour clock: 2:30 in the afternoon is 14:30."
          : `${ORDER_HINT} datetime("2026-12-23 14:30")`;
        throw unreadable("datetime", text, call, hint);
      }
      const given = zone && zoneGiven(zone, 1, call);
      const written = read.zone === null ? null : requireZone(read.zone, 0, call);
      const pick = disambiguation ? choice(textOf(disambiguation), call) : "compatible";
      const where = written ?? given ?? ownZone(clock);
      const there =
        read.offset === null
          ? atClock(clock, read.shown, where, pick === "reject" ? onlyOnce(read.shown, where, text, call) : pick)
          : atMoment(clock, read.shown - read.offset, where);
      const value = there && given ? atMoment(clock, there.moment, given) : there;
      if (value) return value;
      // Still the year 9999 where it was written, but not here.
      throw unreadable("datetime", text, call, "On these clocks, that's outside the years 1 to 9999.");
    },
  },

  // Many web APIs and files count seconds since 1970 began in UTC.
  from_unix: {
    kind: "builtin",
    params: ["seconds", "zone"],
    gives: ["datetime"],
    check(args, call) {
      const example = "from_unix(1_798_029_000)";
      expectArgs("from_unix", this.params, args, call, 1, example);
      need("from_unix", this.params, args, 0, "int", call, `For example: ${example}`);
      checkZone("from_unix", this.params, args, 1, call);
    },
    async run([seconds, zone], call) {
      const value = atMoment(call.host.clock, amountOf(seconds) + UNIX_START, zoneGiven(zone, 1, call));
      return inRange(value, "from_unix", call, "If it counts milliseconds, divide by 1000 first: from_unix(n // 1000)");
    },
  },

  in_zone: {
    kind: "builtin",
    params: ["datetime", "zone"],
    gives: ["datetime"],
    check(args, call) {
      const example = 'in_zone(now(), "Asia/Tokyo")';
      expectArgs("in_zone", this.params, args, call, 2, example);
      need("in_zone", this.params, args, 0, "datetime", call, `For example: ${example}`);
      checkZone("in_zone", this.params, args, 1, call);
    },
    async run([value, zone], call) {
      const { moment } = value as DateTimeValue;
      return inRange(atMoment(call.host.clock, moment, zoneGiven(zone, 1, call)), "in_zone", call);
    },
  },

  add_days: moveBuiltin("add_days", "days", (day, by) => day + by),
  // A day the new month doesn't have becomes its last one: 31 January plus a month is 28 or 29 February.
  add_months: moveBuiltin("add_months", "months", addMonths),
  add_hours: waitBuiltin("add_hours", "hours", 3600n),
  add_minutes: waitBuiltin("add_minutes", "minutes", 60n),
  add_seconds: waitBuiltin("add_seconds", "seconds", 1n),

  days_between: betweenBuiltin("days_between", "date", 'days_between(today(), date("2026-12-25"))'),
  seconds_between: betweenBuiltin("seconds_between", "datetime", "seconds_between(started, now())"),
} satisfies Record<string, BuiltinBody>;
