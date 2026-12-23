// The calendar: turning dates into day numbers and back.
//
// Counting days is what makes dates easy. Once 2026-12-23 is "day 739973",
// the days between two dates is a subtraction, a week later is + 7, and the
// weekday is a remainder. This is Tide's own arithmetic, on whole numbers,
// so it gives the same answer on every computer. Time zones are in
// src/zones.ts.
//
// Dates use today's calendar all the way back (the "proleptic Gregorian"
// one, as most languages do), for the years 1 to 9999.

/** A day, in its three parts. */
export interface Day {
  year: bigint;
  month: bigint;
  day: bigint;
}

export const DAY_SECONDS = 86_400n;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** How many days are in a month. Every 4th year is a leap year, but only every 4th century is. */
function daysInMonth(year: bigint, month: bigint): bigint {
  if (month === 2n) return year % 4n === 0n && (year % 100n !== 0n || year % 400n === 0n) ? 29n : 28n;
  return [4n, 6n, 9n, 11n].includes(month) ? 30n : 31n;
}

/** How many days there are before a year begins, counting from the start of year 1. */
function daysBeforeYear(year: bigint): bigint {
  const past = year - 1n;
  return past * 365n + past / 4n - past / 100n + past / 400n;
}

/** The number of a day: 1 January of year 1 is day 1. Null if there's no such day, like 30 February. */
export function dayNumber({ year, month, day }: Day): bigint | null {
  if (year < 1n || year > 9999n || month < 1n || month > 12n) return null;
  if (day < 1n || day > daysInMonth(year, month)) return null;
  let number = daysBeforeYear(year) + day;
  for (let earlier = 1n; earlier < month; earlier++) number += daysInMonth(year, earlier);
  return number;
}

/** The last day there is: 31 December 9999. */
export const LAST_DAY = daysBeforeYear(10_000n);

/** The parts of a day from its number: `dayNumber` backwards. */
export function partsOfDay(number: bigint): Day {
  // A year has 365.2425 days on average, which gives a guess that can be a
  // year out either way. So start a year late, and step back to the right one.
  let year = (number * 400n) / 146_097n + 2n;
  while (daysBeforeYear(year) >= number) year--;
  let day = number - daysBeforeYear(year);
  let month = 1n;
  while (day > daysInMonth(year, month)) day -= daysInMonth(year, month++);
  return { year, month, day };
}

/** The same day some months later, or null past the last year. 31 January plus a month is the last day of February. */
export function addMonths(number: bigint, months: bigint): bigint | null {
  const { year, month, day } = partsOfDay(number);
  const total = year * 12n + (month - 1n) + months;
  if (total < 12n) return null; // before year 1
  const next = { year: total / 12n, month: (total % 12n) + 1n };
  const last = daysInMonth(next.year, next.month);
  return dayNumber({ ...next, day: day < last ? day : last });
}

export function weekday(number: bigint): string {
  // Day 1 was a Monday.
  return WEEKDAYS[Number((number - 1n) % 7n)];
}

export function monthName(month: bigint): string {
  return MONTHS[Number(month) - 1];
}

const padded = (value: bigint, width: number) => value.toString().padStart(width, "0");

/** 2026-12-23: the one way of writing a date that nobody reads differently. */
export function dayText(number: bigint): string {
  const { year, month, day } = partsOfDay(number);
  return `${padded(year, 4)}-${padded(month, 2)}-${padded(day, 2)}`;
}

/** 14:30:00, from the seconds since midnight. */
export function clockText(seconds: bigint): string {
  return [seconds / 3600n, (seconds / 60n) % 60n, seconds % 60n].map((part) => padded(part, 2)).join(":");
}

/** The day in text like "2026-12-23", or null. */
export function readDay(text: string): bigint | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(BigInt);
  return dayNumber({ year, month, day });
}

/** What text like "2026-12-23 14:30" says. */
export interface WrittenTime {
  /** What the clock shows, as seconds since the start of day 1. */
  shown: bigint;
  /** How many seconds ahead of UTC the text says that is ("Z" is 0, "+02:00" is 7200), or null. */
  offset: bigint | null;
  /** The time zone the text names, or null. */
  zone: string | null;
}

/** A day, a time, perhaps an offset, and perhaps a zone: after a space as Tide shows it, or in [ ] as others do. */
const TIME_TEXT =
  /^(\d{4}-\d{1,2}-\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d(?::[0-5]\d)?)?(?:\s*\[([^\]]+)\]|\s+([a-z]\S*))?$/i;

/** Reads a time from text, with or without seconds, or null. Parts of a second are left out. */
export function readTime(text: string): WrittenTime | null {
  const match = TIME_TEXT.exec(text.trim());
  const day = match && readDay(match[1]);
  if (!match || !day) return null;
  const [hour, minute, second] = [match[2], match[3], match[4] ?? "0"].map(BigInt);
  if (hour > 23n || minute > 59n || second > 59n) return null;
  return {
    shown: moment(day, hour, minute, second),
    offset: match[5] === undefined ? null : readOffset(match[5]),
    zone: match[6] ?? match[7] ?? null,
  };
}

function readOffset(text: string): bigint {
  if (text.toUpperCase() === "Z") return 0n;
  const [hours, minutes, seconds] = text.slice(1).replaceAll(":", "").padEnd(6, "0").match(/../g)!.map(BigInt);
  const ahead = hours * 3600n + minutes * 60n + seconds;
  return text.startsWith("-") ? -ahead : ahead;
}

/** An offset the way it's written everywhere: "+02:00". Before about 1900, clocks could differ by odd seconds too. */
export function offsetText(offset: bigint): string {
  const text = clockText(offset < 0n ? -offset : offset);
  return (offset < 0n ? "-" : "+") + (text.endsWith(":00") ? text.slice(0, 5) : text);
}

/** A moment as seconds since the start of day 1. */
export function moment(day: bigint, hour: bigint, minute: bigint, second: bigint): bigint {
  return (day - 1n) * DAY_SECONDS + hour * 3600n + minute * 60n + second;
}

/** The day a moment is on. */
export const dayOf = (seconds: bigint) => seconds / DAY_SECONDS + 1n;

/** The first moment after the last day. */
export const END_OF_TIME = LAST_DAY * DAY_SECONDS;

/** When computers' clocks start counting: 1 January 1970, UTC. */
export const UNIX_START = moment(dayNumber({ year: 1970n, month: 1n, day: 1n }) as bigint, 0n, 0n, 0n);
