// Time zones: the rules in src/zones.ts, the real zones in hosts/clock.ts,
// and the built-ins that use them. Expected times here come from outside
// Tide: published clock changes, and Temporal, JavaScript's newest date tools.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../hosts/clock.js";
import { UNIX_START } from "../src/dates.js";
import { run } from "../src/index.js";
import { atClock, atMoment, momentsAt } from "../src/zones.js";
import { MemoryHost, runToText } from "./run.js";

const output = (source: string) => runToText(source, "test.tide");
const show = async (expression: string) => (await output(`print(${expression})`)).trimEnd();

/** What a program prints on a computer in some time zone. */
async function outputIn(zone: string, source: string, startsAt?: number): Promise<string> {
  const host = new MemoryHost();
  host.zone = zone;
  if (startsAt !== undefined) vi.spyOn(host.clock, "now").mockReturnValue(startsAt);
  await run(source, { host });
  return host.output.join("\n");
}

describe("a computer in another time zone", () => {
  it.each([
    // zone, what 12:00 UTC is there in January, and in July
    ["UTC", "2026-01-15 12:00:00 +00:00", "2026-07-15 12:00:00 +00:00"],
    ["America/New_York", "2026-01-15 07:00:00 -05:00", "2026-07-15 08:00:00 -04:00"],
    ["Europe/London", "2026-01-15 12:00:00 +00:00", "2026-07-15 13:00:00 +01:00"],
    ["Asia/Tokyo", "2026-01-15 21:00:00 +09:00", "2026-07-15 21:00:00 +09:00"],
    ["Asia/Kathmandu", "2026-01-15 17:45:00 +05:45", "2026-07-15 17:45:00 +05:45"],
    ["America/St_Johns", "2026-01-15 08:30:00 -03:30", "2026-07-15 09:30:00 -02:30"],
    // South of the equator, summer time is in January.
    ["Australia/Sydney", "2026-01-15 23:00:00 +11:00", "2026-07-15 22:00:00 +10:00"],
    ["Pacific/Kiritimati", "2026-01-16 02:00:00 +14:00", "2026-07-16 02:00:00 +14:00"],
    ["Pacific/Pago_Pago", "2026-01-15 01:00:00 -11:00", "2026-07-15 01:00:00 -11:00"],
  ])("reads the clock in %s", async (zone, january, july) => {
    for (const [month, wanted] of [
      [0, january],
      [6, july],
    ] as const) {
      const at = Date.UTC(2026, month, 15, 12);
      const source = `let n = now()\nprint("{n} {n.offset}")\nprint(n.zone)\nprint(today() == n.date)
print(datetime("{n}") == n)\nprint(datetime("2026-${month + 1}-15T12:00:00Z") == n)\nprint(n.unix)`;
      expect(await outputIn(zone, source, at)).toBe(`${wanted}\n${zone}\ntrue\ntrue\ntrue\n${at / 1000}`);
    }
  });

  it("has its own idea of what day it is", async () => {
    const at = Date.UTC(2026, 11, 31, 23, 30);
    const source = 'print(today())\nprint(today("Asia/Tokyo"))\nprint(today("America/New_York"))';
    expect(await outputIn("Europe/Paris", source, at)).toBe("2027-01-01\n2027-01-01\n2026-12-31");
    expect(await outputIn("America/Los_Angeles", source, at)).toBe("2026-12-31\n2027-01-01\n2026-12-31");
  });

  it("gives the same answers for named zones, wherever it is", async () => {
    const source = `print(datetime("2026-07-01 09:00", "Europe/Lisbon"))
print(in_zone(datetime("2026-07-01 09:00", "Europe/Lisbon"), "Asia/Tokyo"))
print(from_unix(0, "UTC"))`;
    const answers = await Promise.all(
      ["Asia/Kolkata", "America/New_York", "Pacific/Kiritimati"].map((zone) => outputIn(zone, source)),
    );
    expect(new Set(answers)).toEqual(
      new Set(["2026-07-01 09:00:00 Europe/Lisbon\n2026-07-01 17:00:00 Asia/Tokyo\n1970-01-01 00:00:00 UTC"]),
    );
  });
});

describe("when clocks change", () => {
  it("moves a time that's skipped on by as much as the clocks", async () => {
    // [what's written, where, what it means]
    for (const [text, zone, wanted] of [
      ["2026-03-08 01:59:59", "America/New_York", "2026-03-08 01:59:59 -05:00"],
      ["2026-03-08 02:00", "America/New_York", "2026-03-08 03:00:00 -04:00"],
      ["2026-03-08 02:30", "America/New_York", "2026-03-08 03:30:00 -04:00"],
      ["2026-03-08 03:00", "America/New_York", "2026-03-08 03:00:00 -04:00"],
      ["2026-03-29 01:30", "Europe/London", "2026-03-29 02:30:00 +01:00"],
      // Only half an hour, on Lord Howe Island.
      ["2026-10-04 02:15", "Australia/Lord_Howe", "2026-10-04 02:45:00 +11:00"],
      // At midnight, so the day has no 0:00.
      ["2018-11-04 00:00", "America/Sao_Paulo", "2018-11-04 01:00:00 -02:00"],
      // Samoa crossed the date line and had no 30 December 2011 at all.
      ["2011-12-30 12:00", "Pacific/Apia", "2011-12-31 12:00:00 +14:00"],
    ]) {
      const source = `let d = datetime("${text}", "${zone}")\nprint("{d.date} {d.offset}")\nprint(d)`;
      const [day, offset] = [wanted.slice(0, 10), wanted.slice(20)];
      expect(await output(source), text).toBe(`${day} ${offset}\n${wanted.slice(0, 19)} ${zone}\n`);
    }
  });

  it("takes the first of a time that happens twice, unless told otherwise", async () => {
    for (const [text, zone, first, second] of [
      ["2026-11-01 01:30", "America/New_York", "-04:00", "-05:00"],
      ["2026-10-25 01:00", "Europe/London", "+01:00", "+00:00"],
      ["2026-04-05 01:45", "Australia/Lord_Howe", "+11:00", "+10:30"],
    ]) {
      const time = (rest: string) => `datetime("${text}", "${zone}"${rest})`;
      expect(await show(`${time("")}.offset`)).toBe(first);
      expect(await show(`${time(', "earlier"')}.offset`)).toBe(first);
      expect(await show(`${time(', "later"')}.offset`)).toBe(second);
      expect(await show(`${time("")} < ${time(', "later"')}`)).toBe("true");
      expect(await show(`${time("")}.time == ${time(', "later"')}.time`)).toBe("true");
    }
    // Just outside the repeated hour, there's only one.
    for (const text of ["2026-11-01 00:59:59", "2026-11-01 02:00"]) {
      expect(
        await show(`datetime("${text}", "America/New_York") == datetime("${text}", "America/New_York", "later")`),
      ).toBe("true");
    }
  });

  // Every choice, for a skipped time, a repeated one and an ordinary one.
  // The answers are Temporal's: the test further down compares them again.
  it.each([
    ["compatible", "03:30 -04:00", "01:30 -04:00", "12:00 -05:00"],
    ["earlier", "01:30 -05:00", "01:30 -04:00", "12:00 -05:00"],
    ["later", "03:30 -04:00", "01:30 -05:00", "12:00 -05:00"],
    ["reject", "never happens", "happens twice", "12:00 -05:00"],
  ])("disambiguation: %s", async (pick, skipped, repeated, ordinary) => {
    const source = (text: string, rest = `, disambiguation: "${pick}"`) =>
      `let d = datetime("${text}", "America/New_York"${rest})\nprint("{d.time} {d.offset}")`;
    expect(await output(source("2026-03-08 02:30"))).toContain(skipped);
    expect(await output(source("2026-11-01 01:30"))).toContain(repeated);
    expect(await output(source("2026-12-23 12:00"))).toBe(`${ordinary}\n`);
    if (pick !== "compatible") return;
    // It's also what happens when nothing is chosen.
    for (const text of ["2026-03-08 02:30", "2026-11-01 01:30"]) {
      expect(await output(source(text, ""))).toBe(await output(source(text)));
    }
  });

  it("reject is a failure a program can handle, and says what to do", async () => {
    const time = (text: string) => `datetime("${text}", "America/New_York", "reject")`;
    const skipped = await show(time("2026-03-08 02:30"));
    expect(skipped).toContain("Error E234 on line 1, column 16");
    expect(skipped).toContain('"2026-03-08 02:30" never happens in America/New_York: the clocks skip it.');
    expect(skipped).toContain("Hint: Ask for another time");
    const repeated = await show(time("2026-11-01 01:30"));
    expect(repeated).toContain('"2026-11-01 01:30" happens twice in America/New_York: the clocks go back.');
    expect(repeated).toContain('Hint: Say which one: "earlier" is the first');
    expect(await output(`let d = ${time("2026-11-01 01:30")} else { now("UTC") }\nprint(d.zone)`)).toBe("UTC\n");
    // The first and last seconds of the hours that are skipped and repeated, and the ones just outside.
    for (const [text, fine] of [
      ["2026-03-08 01:59:59", true],
      ["2026-03-08 02:00:00", false],
      ["2026-03-08 02:59:59", false],
      ["2026-03-08 03:00:00", true],
      ["2026-11-01 00:59:59", true],
      ["2026-11-01 01:00:00", false],
      ["2026-11-01 01:59:59", false],
      ["2026-11-01 02:00:00", true],
    ] as const) {
      expect((await show(time(text))).includes("E234"), text).toBe(!fine);
    }
    // An offset says which one it is, so there's nothing to reject.
    expect(await show('datetime("2026-11-01T01:30:00-05:00", "America/New_York", "reject").offset')).toBe("-05:00");
    expect(await outputIn("America/New_York", 'print(datetime("2026-03-08 02:30", disambiguation: "earlier"))')).toBe(
      "2026-03-08 01:30:00",
    );
  });

  it("explains a choice there isn't, whatever the time", async () => {
    const error = await show('datetime("2026-12-23 12:00", "UTC", "latest")');
    expect(error).toContain('datetime doesn\'t know the disambiguation "latest".');
    expect(error).toContain("Error E211 on line 1, column 43");
    expect(error).toContain('Hint: Use one of: "compatible", "earlier", "later", "reject".');
    expect(await show('datetime("2026-12-23 12:00", "UTC", true)')).toContain("needs a String for 'disambiguation'");
  });

  it("works the same for the computer's own zone", async () => {
    const source = `print(datetime("2026-03-08 02:30"))
print(datetime("2026-11-01 01:30").offset)
print(datetime("2026-11-01 01:30", disambiguation: "later").offset)
print(seconds_between(datetime("2026-03-08 00:00"), datetime("2026-03-09 00:00")) // 3600)`;
    expect(await outputIn("America/New_York", source)).toBe("2026-03-08 03:30:00\n-04:00\n-05:00\n23");
  });

  it("add_days keeps the time of day, and add_hours counts real hours", async () => {
    const eve = 'datetime("2026-03-07 09:00", "America/New_York")';
    expect(await show(`add_days(${eve}, 1)`)).toBe("2026-03-08 09:00:00 America/New_York");
    expect(await show(`add_hours(${eve}, 24)`)).toBe("2026-03-08 10:00:00 America/New_York");
    expect(await show(`add_minutes(${eve}, 24 * 60)`)).toBe("2026-03-08 10:00:00 America/New_York");
    expect(await show(`add_seconds(${eve}, -3600)`)).toBe("2026-03-07 08:00:00 America/New_York");
    expect(await show(`seconds_between(${eve}, add_days(${eve}, 1)) // 3600`)).toBe("23");
    expect(await show(`add_months(${eve}, 1).offset`)).toBe("-04:00");
    // Landing on a time that's skipped.
    expect(await show('add_days(datetime("2026-03-07 02:30", "America/New_York"), 1)')).toBe(
      "2026-03-08 03:30:00 America/New_York",
    );
    // Not moving gives the same moment back, even the second 1:30.
    const second = 'datetime("2026-11-01 01:30", "America/New_York", "later")';
    expect(await show(`add_days(${second}, 0) == ${second} and add_months(${second}, 0) == ${second}`)).toBe("true");
    expect(await show(`add_hours(datetime("2026-11-01 01:30", "America/New_York"), 1) == ${second}`)).toBe("true");
  });
});

describe("naming a zone", () => {
  it("takes full names, UTC, offsets and local", async () => {
    expect(await show('now("Asia/Tokyo")')).toBe("2026-12-23 21:30:00 Asia/Tokyo");
    expect(await show('now("asia/tokyo").zone')).toBe("Asia/Tokyo");
    expect(await show('now("utc")')).toBe("2026-12-23 12:30:00 UTC");
    expect(await show('now("+05:30")')).toBe("2026-12-23 18:00:00 +05:30");
    expect(await show('now("-09:30").offset')).toBe("-09:30");
    // Kolkata was Calcutta, and computers know it by either name. Tide keeps the one it's given.
    expect(await show('now("Asia/Kolkata")')).toBe("2026-12-23 18:00:00 Asia/Kolkata");
    expect(await show('in_zone(now("Asia/Tokyo"), "local")')).toBe("2026-12-23 14:30:00");
    expect(await show('in_zone(now(), "Africa/Johannesburg")')).toBe("2026-12-23 14:30:00 Africa/Johannesburg");
  });

  it("explains a name that isn't a zone, as a failure", async () => {
    for (const [name, hint] of [
      ["Tokyo", "Did you mean 'Asia/Tokyo'?"],
      ["new york", "Did you mean 'America/New_York'?"],
      ["Europe/Lisbn", "Did you mean 'Europe/Lisbon'?"],
      ["EST", 'Zones are named after a big city, like "America/New_York"'],
      ["", 'Zones are named after a big city, like "America/New_York"'],
      ["Mars/Olympus_Mons", 'Zones are named after a big city, like "America/New_York"'],
      ["+25:00", 'Zones are named after a big city, like "America/New_York"'],
    ]) {
      const error = await show(`now("${name}")`);
      expect(error).toContain(`Error E233 on line 1, column 11`);
      expect(error).toContain(`There's no time zone called "${name}".`);
      expect(error).toContain(hint);
    }
    expect(await output('let t = now("Nowhere/Else") else { now("UTC") }\nprint(t.zone)')).toBe("UTC\n");
    expect(await show('datetime("2026-12-23 14:30 Asia/Tokio")')).toContain("Did you mean 'Asia/Tokyo'?");
    expect(await show("now(5)")).toContain("now needs a String for 'zone', but this is an Int (5).");
    expect(await show('in_zone(today(), "UTC")')).toContain("in_zone needs a DateTime for 'datetime'");
    expect(await show("in_zone(now())")).toContain("in_zone");
  });

  it("reads zones from text, in the ways programs write them", async () => {
    for (const [text, wanted] of [
      ["2026-12-23 14:30 Asia/Tokyo", "2026-12-23 14:30:00 Asia/Tokyo"],
      ["2026-12-23T14:30:00+09:00[Asia/Tokyo]", "2026-12-23 14:30:00 Asia/Tokyo"],
      ["2026-12-23T14:30[Asia/Tokyo]", "2026-12-23 14:30:00 Asia/Tokyo"],
      ["2026-12-23 14:30 UTC", "2026-12-23 14:30:00 UTC"],
      // The offset says exactly which moment, so it settles which 1:30 this is.
      ["2026-11-01T01:30:00-05:00[America/New_York]", "2026-11-01 01:30:00 America/New_York"],
      // Only an offset: shown on this computer's clock, two hours ahead of UTC.
      ["2026-12-23T14:30:00+09:00", "2026-12-23 07:30:00"],
    ]) {
      expect(await show(`datetime("${text}")`), text).toBe(wanted);
    }
    expect(await show('datetime("2026-11-01T01:30:00-05:00[America/New_York]").offset')).toBe("-05:00");
    // When both are given, the text says where it was written, and the value who's looking.
    expect(await show('datetime("2026-12-23 14:30 Asia/Tokyo", "Europe/Paris")')).toBe(
      "2026-12-23 06:30:00 Europe/Paris",
    );
    expect(await show('datetime("2026-12-23T14:30:00Z", "Asia/Tokyo")')).toBe("2026-12-23 23:30:00 Asia/Tokyo");
    for (const text of ["2026-12-23 2:30 pm", "2026-12-23 2:30PM", "2026-12-23 11:00 a.m."]) {
      expect(await show(`datetime("${text}")`), text).toContain("Hint: Use a 24-hour clock");
    }
  });
});

describe("a DateTime with a zone", () => {
  it("is a moment, so the same one is equal everywhere", async () => {
    const [tokyo, paris] = [
      'datetime("2026-12-23 22:30", "Asia/Tokyo")',
      'datetime("2026-12-23 14:30", "Europe/Paris")',
    ];
    expect(await show(`${tokyo} == ${paris}`)).toBe("true");
    expect(await show(`${tokyo} < ${paris} or ${tokyo} > ${paris}`)).toBe("false");
    expect(await show(`seconds_between(${tokyo}, ${paris})`)).toBe("0");
    expect(await show(`unique([${tokyo}, ${paris}]).length`)).toBe("1");
    // Later on the clock, but earlier in the world.
    expect(await show('datetime("2026-12-23 20:00", "Asia/Tokyo") < datetime("2026-12-23 14:00", "UTC")')).toBe("true");
  });

  it("has parts from its own clock", async () => {
    const source = `let d = datetime("2026-12-31T20:05:09Z", "Asia/Tokyo")
print("{d.year} {d.month_name} {d.day} {d.weekday} {d.hour} {d.minute} {d.second} {d.date} {d.time} {d.zone} {d.offset} {d.unix}")`;
    expect(await output(source)).toBe("2027 January 1 Friday 5 5 9 2027-01-01 05:05 Asia/Tokyo +09:00 1798747509\n");
  });

  it("shows in a list as code that makes the same moment again", async () => {
    const second = 'datetime("2026-11-01 01:30:00-05:00 America/New_York")';
    expect(await show('[datetime("2026-11-01 01:30", "America/New_York", "later")]')).toBe(`[${second}]`);
    expect(await show(`[${second}]`)).toBe(`[${second}]`);
    expect(await show('[now("UTC"), now("+05:30")]')).toBe(
      '[datetime("2026-12-23 12:30:00+00:00 UTC"), datetime("2026-12-23 18:00:00 +05:30")]',
    );
    expect(await show('datetime("2026-12-23 18:00:00 +05:30") == now("+05:30")')).toBe("true");
  });

  it("goes to JSON with its offset, and back", async () => {
    expect(await show('to_json(now("Asia/Tokyo"))')).toBe('"2026-12-23T21:30:00+09:00"');
    expect(await show("to_json(now())")).toBe('"2026-12-23T14:30:00+02:00"');
    expect(await show('datetime("2026-12-23T21:30:00+09:00") == now()')).toBe("true");
  });

  it("keeps the odd seconds clocks were out by before zones were agreed", async () => {
    const old = 'datetime("1800-01-01 12:00", "America/New_York")';
    expect(await show(`${old}.offset`)).toBe("-04:56:02");
    expect(await show(`datetime("1800-01-01T12:00:00-04:56:02") == ${old}`)).toBe("true");
  });

  it("goes to and from seconds since 1970", async () => {
    expect(await show('from_unix(1_798_029_000, "UTC")')).toBe("2026-12-23 12:30:00 UTC");
    expect(await show("from_unix(1_798_029_000)")).toBe("2026-12-23 14:30:00");
    expect(await show('from_unix(-1, "UTC")')).toBe("1969-12-31 23:59:59 UTC");
    expect(await show("from_unix(now().unix) == now()")).toBe("true");
    expect(await show("from_unix(1_798_029_000_000)")).toContain(
      "Hint: If it counts milliseconds, divide by 1000 first",
    );
    expect(await show("from_unix(1.5)")).toContain("from_unix needs an Int for 'seconds'");
  });

  it("stops at the years 1 and 9999 on its own clock", async () => {
    expect(await show('datetime("0001-01-01 00:00", "Asia/Tokyo")')).toBe("0001-01-01 00:00:00 Asia/Tokyo");
    expect(await show('datetime("9999-12-31 23:59:59", "America/New_York")')).toBe(
      "9999-12-31 23:59:59 America/New_York",
    );
    expect(await show('in_zone(datetime("0001-01-01 00:00", "UTC"), "America/New_York")')).toContain(
      "in_zone went outside the years 1 to 9999.",
    );
    expect(await show('in_zone(datetime("9999-12-31 23:00", "UTC"), "Asia/Tokyo")')).toContain("E219");
    expect(await show("add_hours(now(), 1_000_000_000_000_000_000_000)")).toContain("E219");
  });
});

// Temporal knows the same rules, and was written by other people. It's in
// Node 26, but not in Node 24 or every browser, so Tide can't use it, only be checked by it.
const { Temporal } = globalThis as unknown as { Temporal?: any };

describe.skipIf(!Temporal)("compared with Temporal", () => {
  it("agrees around every clock change in every zone from 1970 to 2040", { timeout: 60_000 }, () => {
    const wrong: string[] = [];
    let changes = 0;
    const end = Date.UTC(2040, 0, 1);
    for (const name of [...systemClock.names(), "Asia/Kolkata", "Europe/Kyiv"]) {
      const zone = { name, named: true };
      let change = new Temporal.ZonedDateTime(0n, name);
      while ((change = change.getTimeZoneTransition("next")) && change.epochMilliseconds < end) {
        changes++;
        // Half an hour either side of what the clocks change to: skipped, repeated and ordinary times.
        for (const minutes of [-30, 0, 30]) {
          const written = change.toPlainDateTime().add({ minutes });
          const { year, month, day, hour, minute, second } = written;
          const shown = BigInt(Date.UTC(year, month - 1, day, hour, minute, second) / 1000) + UNIX_START;
          for (const pick of ["compatible", "earlier", "later"] as const) {
            const wanted = written.toZonedDateTime(name, { disambiguation: pick });
            const got = atClock(systemClock, shown, zone, pick)!;
            const back = atMoment(systemClock, got.moment, zone)!;
            const same =
              Number(got.moment - UNIX_START) * 1000 === wanted.epochMilliseconds &&
              Number(got.offset) * 1e9 === wanted.offsetNanoseconds &&
              back.offset === got.offset;
            if (!same) wrong.push(`${name} ${written} ${pick}`);
          }
          let rejected = false;
          try {
            written.toZonedDateTime(name, { disambiguation: "reject" });
          } catch {
            rejected = true;
          }
          const once = momentsAt(systemClock, shown, zone).times === "once";
          if (once === rejected) wrong.push(`${name} ${written} reject`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(changes).toBeGreaterThan(10_000);
  });
});

describe("the computer's clock (hosts/clock.ts)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("knows the time, its zone, and the names of the others", () => {
    expect(Math.abs(systemClock.now() - Date.now())).toBeLessThan(1000);
    // Taken from 0, since -60 * 0 is -0 in JavaScript, which `toBe` tells apart from 0. CI's computers are on UTC.
    expect(systemClock.offset(systemClock.zone(), Date.UTC(2026, 0, 1))).toBe(
      0 - 60 * new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset(),
    );
    expect(systemClock.names()).toContain("Europe/Lisbon");
    expect(systemClock.find("europe/lisbon")).toBe("Europe/Lisbon");
    expect(systemClock.find("Europe/Atlantis")).toBeNull();
  });

  it("copes with a computer that can't name its zone", () => {
    const options = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    for (const timeZone of [undefined, "Etc/Unknown"]) {
      options.mockReturnValueOnce({ timeZone } as Intl.ResolvedDateTimeFormatOptions);
      expect(systemClock.zone()).toBe("local");
    }
    expect(systemClock.offset("local", 0)).toBe(0 - 60 * new Date(0).getTimezoneOffset());
  });

  it("is right in real processes set to other zones", { timeout: 60_000 }, async () => {
    const folder = await mkdtemp(join(tmpdir(), "tide-zones-"));
    const file = join(folder, "zone.tide");
    const root = fileURLToPath(new URL("../", import.meta.url));
    await writeFile(
      file,
      `print(datetime("2026-01-15T12:00:00Z"))
print(datetime("2026-07-15T12:00:00Z"))
print(datetime("2026-03-08 02:30"))
print(now().zone)
print(now() == now("UTC") or seconds_between(now("UTC"), now()) < 5)`,
    );
    const runIn = (TZ: string) =>
      new Promise<string>((resolve) => {
        const child = spawn(process.execPath, ["--import", "tsx", "cli/tide.ts", "run", file], {
          cwd: root,
          env: { ...process.env, TZ },
        });
        let said = "";
        child.stdout.on("data", (text) => (said += text));
        child.stderr.on("data", (text) => (said += text));
        child.on("close", () => resolve(said.replaceAll("\r\n", "\n")));
      });
    const zones: [string, string][] = [
      ["America/New_York", "2026-01-15 07:00:00\n2026-07-15 08:00:00\n2026-03-08 03:30:00\nAmerica/New_York\ntrue\n"],
      ["Australia/Sydney", "2026-01-15 23:00:00\n2026-07-15 22:00:00\n2026-03-08 02:30:00\nAustralia/Sydney\ntrue\n"],
      [
        "Pacific/Kiritimati",
        "2026-01-16 02:00:00\n2026-07-16 02:00:00\n2026-03-08 02:30:00\nPacific/Kiritimati\ntrue\n",
      ],
      ["UTC", "2026-01-15 12:00:00\n2026-07-15 12:00:00\n2026-03-08 02:30:00\nUTC\ntrue\n"],
    ];
    try {
      const said = await Promise.all(zones.map(([zone]) => runIn(zone)));
      expect(said).toEqual(zones.map(([, wanted]) => wanted));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
