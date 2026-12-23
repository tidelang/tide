// Dates and times: the calendar (src/dates.ts), the built-ins
// (src/builtins/dates.ts), and how the values behave.
import { describe, expect, it } from "vitest";
import * as dates from "../src/dates.js";
import { run } from "../src/index.js";
import { MemoryHost, runToText } from "./run.js";

const output = (source: string) => runToText(source, "test.tide");
const show = async (expression: string) => (await output(`print(${expression})`)).trimEnd();

describe("the calendar", () => {
  it("agrees with JavaScript's at both ends of every month for 9,999 years", () => {
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const unixDay = dates.dayOf(dates.UNIX_START);
    const wrong: string[] = [];
    for (let year = 1; year <= 9999; year++) {
      for (let month = 1; month <= 12; month++) {
        const last = new Date(Date.UTC(2000, month, 0));
        last.setUTCFullYear(year, month, 0);
        const first = new Date(last);
        first.setUTCDate(1);
        for (const js of [first, last]) {
          const number = unixDay + BigInt(js.getTime() / 86_400_000);
          const day = { year: BigInt(year), month: BigInt(month), day: BigInt(js.getUTCDate()) };
          const same =
            dates.dayNumber(day) === number &&
            dates.dayText(number) === js.toISOString().slice(0, 10) &&
            dates.weekday(number) === names[js.getUTCDay()];
          if (!same) wrong.push(js.toISOString());
        }
        const after = { year: BigInt(year), month: BigInt(month), day: BigInt(last.getUTCDate() + 1) };
        if (dates.dayNumber(after) !== null) wrong.push(`${year}-${month} is too long`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("reads only days that exist", async () => {
    expect(await show('date(" 2026-1-5 ")')).toBe("2026-01-05");
    expect(await show('date("2024-02-29")')).toBe("2024-02-29");
    for (const text of [
      "2026-02-29",
      "1900-02-29",
      "2026-13-01",
      "2026-00-01",
      "2026-04-31",
      "2026-01-00",
      "0000-01-01",
    ]) {
      expect(await show(`date("${text}")`), text).toContain(`date can't read "${text}".`);
    }
    expect(await show('date("12/25/2026")')).toContain("Hint: Write the year, the month, then the day");
    expect(await show('date("2026-12-25 10:00")')).toContain("datetime(text).date");
  });

  it("reads times, with or without seconds and a time zone", async () => {
    expect(await show('datetime("2026-12-23 9:05")')).toBe("2026-12-23 09:05:00");
    expect(await show('datetime("2026-12-23T23:59:58.999")')).toBe("2026-12-23 23:59:58");
    // The fake computer is two hours ahead of UTC.
    expect(await show('datetime("2026-12-23T23:30:00Z")')).toBe("2026-12-24 01:30:00");
    expect(await show('datetime("2026-12-23T12:00:00+02:00")')).toBe("2026-12-23 12:00:00");
    expect(await show('datetime("2026-12-23T12:00:00-0530")')).toBe("2026-12-23 19:30:00");
    // Before 1892, clocks there followed the sun: 1 hour and 52 minutes ahead.
    expect(await show('datetime("0001-01-01T00:00:00Z")')).toBe("0001-01-01 01:52:00");
    for (const text of [
      "2026-12-23",
      "2026-12-23 24:00",
      "2026-12-23 10:60",
      "2026-12-23 10:00:60",
      "2026-02-30 10:00",
      "noon",
    ]) {
      expect(await show(`datetime("${text}")`), text).toContain("datetime can't read");
    }
    // Still the year 9999 there, but not here; and the other way round.
    expect(await show('datetime("9999-12-31T23:00:00Z")')).toContain("datetime can't read");
    expect(await show('datetime("0001-01-01T00:00:00+05:00")')).toContain("datetime can't read");
  });
});

describe("today and now", () => {
  it("come from the host's clock", async () => {
    expect(await output("print(today())\nprint(now())\nwait(90)\nprint(now())")).toBe(
      "2026-12-23\n2026-12-23 14:30:00\n2026-12-23 14:31:30\n",
    );
    const host = new MemoryHost();
    await host.wait(9.5 * 3600 * 1000); // until midnight
    await run("print(today())\nprint(now())", { host });
    expect(host.output).toEqual(["2026-12-24", "2026-12-24 00:00:00"]);
  });

  it("take a zone, or nothing", async () => {
    expect(await show("today(1)")).toContain("today needs a String for 'zone', but this is an Int (1).");
    expect(await show("now(1)")).toContain("now needs a String for 'zone', but this is an Int (1).");
  });
});

describe("working with dates", () => {
  it("moves by days, months and seconds", async () => {
    expect(await show('add_days(date("2024-02-28"), 2)')).toBe("2024-03-01");
    expect(await show('add_days(datetime("2026-12-31 22:15"), 1)')).toBe("2027-01-01 22:15:00");
    expect(await show('add_months(date("2024-01-31"), 1)')).toBe("2024-02-29");
    expect(await show('add_months(date("2026-03-31"), -4)')).toBe("2025-11-30");
    expect(await show('add_months(date("2026-12-05"), 12)')).toBe("2027-12-05");
    expect(await show('add_months(datetime("2026-12-31 08:00"), 2)')).toBe("2027-02-28 08:00:00");
    expect(await show('add_seconds(datetime("2026-12-31 23:59:59"), 1)')).toBe("2027-01-01 00:00:00");
  });

  it("stops at the years 1 and 9999", async () => {
    expect(await show('add_days(date("9999-12-30"), 1)')).toBe("9999-12-31");
    expect(await show('add_days(date("0001-01-02"), -1)')).toBe("0001-01-01");
    expect(await show('add_months(date("0001-02-01"), -1)')).toBe("0001-01-01");
    for (const [name, first, last] of [
      ["add_days", 'date("0001-01-01")', 'date("9999-12-31")'],
      ["add_months", 'date("0001-01-01")', 'date("9999-12-31")'],
      ["add_seconds", 'datetime("0001-01-01 00:00")', 'datetime("9999-12-31 23:59:59")'],
    ]) {
      expect(await show(`${name}(${first}, -1)`)).toContain(`${name} went outside the years 1 to 9999.`);
      expect(await show(`${name}(${last}, 1)`)).toContain(`${name} went outside the years 1 to 9999.`);
    }
    expect(await show('add_months(date("2026-01-01"), 1_000_000_000_000_000_000_000)')).toContain("E219");
  });

  it("counts from one to another", async () => {
    expect(await show('days_between(date("2026-12-23"), date("2027-12-23"))')).toBe("365");
    expect(await show('days_between(date("2026-12-23"), date("2026-12-20"))')).toBe("-3");
    expect(await show('seconds_between(datetime("2026-12-23 10:00"), datetime("2026-12-24 10:01"))')).toBe("86460");
  });

  it("reads the parts", async () => {
    const parts = ["year", "month", "day", "month_name", "weekday"].map((name) => `{d.${name}}`).join(" ");
    expect(await output(`let d = date("2026-12-23")\nprint("${parts}")`)).toBe("2026 12 23 December Wednesday\n");
    expect(
      await output(
        `let d = datetime("2026-12-23 14:05:09")\nprint("${parts} {d.hour} {d.minute} {d.second} {d.date}")`,
      ),
    ).toBe("2026 12 23 December Wednesday 14 5 9 2026-12-23\n");
    expect(await show("today().hour")).toContain("Date values have: year, month, day, month_name, weekday.");
  });

  it("compares and sorts, each kind with its own", async () => {
    const [a, b] = ['date("2026-01-02")', 'date("2026-01-10")'];
    expect(await show(`${a} < ${b} and ${a} != ${b} and ${a} == date("2026-1-2")`)).toBe("true");
    expect(await show(`datetime("2026-01-02 10:00") >= datetime("2026-01-02 09:00")`)).toBe("true");
    expect(await show(`datetime("2026-01-02 10:00") == datetime("2026-01-02 10:00:00")`)).toBe("true");
    expect(await show(`datetime("2026-01-02 00:00") == ${a}`)).toBe("false");
    expect(await show(`${a} == datetime("2026-01-02 00:00")`)).toBe("false");
    expect(await show(`max([${a}, ${b}])`)).toBe("2026-01-10");
    expect(await show(`sort([now(), datetime("2020-01-01 00:00")])[1]`)).toBe("2020-01-01 00:00:00");
    expect(await show(`sort([${b}, 1])`)).toContain("sort can't put numbers and Dates in order together.");
    expect(await show(`sort([${b}, "a"])`)).toContain("sort can't put Dates and Strings in order together.");
    expect(await show("now() > today()")).toContain("Both sides need to be Dates, or both DateTimes.");
    expect(await show('"2026-01-01" < today()')).toContain('Text becomes one with date("2026-12-23")');
  });

  it("explains arithmetic and wrong values", async () => {
    expect(await show("today() + 7")).toContain("Hint: To move a date, use add_days(date, 7).");
    expect(await show("5 - now()")).toContain("Hint: To move a date, use add_days(date, 7).");
    expect(await show('add_days("2026-01-01", 1)')).toContain(
      "add_days needs a Date or a DateTime for 'date', but this is a String",
    );
    expect(await show("add_days(none, 1)")).toContain("use ??");
    expect(await show("add_days(today(), 1.5)")).toContain("add_days needs an Int for 'days'");
    expect(await show("add_seconds(today(), 1)")).toContain(
      "needs a DateTime for 'datetime', but this is a Date (2026-12-23)",
    );
    expect(await show("add_seconds(now(), 1.5)")).toContain("add_seconds needs an Int for 'seconds'");
    expect(await show("days_between(today(), now())")).toContain("use .date: now().date");
    expect(await show("days_between(1, today())")).toContain("Hint: For example: days_between(");
    expect(await show("date(5)")).toContain('Hint: For example: date("2026-12-23")');
  });

  it("shows as text, and inside a list as the code that makes it", async () => {
    expect(await show("[today(), now()]")).toBe('[date("2026-12-23"), datetime("2026-12-23 14:30:00")]');
  });

  it("can be used as a type", async () => {
    const source = "let d: Date = today()\nlet t: DateTime = now()\nlet all: List[Date] = [d]\nprint(all.length)";
    expect(await output(source)).toBe("1\n");
    expect(await output("let d: Date = now()")).toContain("DateTime");
    expect(await output("let t: DateTime = today()")).toContain("Date");
  });
});
