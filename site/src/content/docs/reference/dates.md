---
title: Dates and times
description: Today's date, reading and moving dates, counting days, and time zones.
sidebar:
  order: 18
---

A `Date` is a day. A `DateTime` is a day with a time on it, somewhere in the world: it knows its [time zone](#time-zones).

| Function | Gives |
| --- | --- |
| `today()`, `now()` | today's `Date`, and the `DateTime` right now, from the computer's clock |
| `date(text)` | a `Date` from text like `"2026-12-23"` |
| `datetime(text)` | a `DateTime` from text like `"2026-12-23 14:30"` or `"2026-12-23T14:30:05"` |
| `datetime(text, zone, disambiguation)` | the same in a [time zone](#time-zones), with a choice for [times that are skipped or happen twice](#times-that-are-skipped-or-happen-twice) |
| `add_days(date, days)`, `add_months(date, months)` | a `Date` or `DateTime` moved that far. A minus goes back |
| `add_hours(datetime, hours)`, `add_minutes`, `add_seconds` | a `DateTime` moved that far |
| `in_zone(datetime, zone)` | the same moment on the clocks of another [time zone](#time-zones) |
| `from_unix(seconds, zone)` | the `DateTime` that many seconds after 1970 began, as many programs count time |
| `days_between(first, second)` | the days from one `Date` to another, below 0 if the second is earlier |
| `seconds_between(first, second)` | the seconds from one `DateTime` to another |

```tide
let party = date("2026-12-31")
print(party)
print(add_days(party, 1))
print(add_months(party, 2))
print(days_between(date("2026-12-25"), party))
print(sort([party, date("2025-06-01")])[1])
```

```text title="Output"
2026-12-31
2027-01-01
2027-02-28
6
2025-06-01
```

- Dates are written year-month-day, because 03/04 is March in some countries and April in others. Any other text, or a day that doesn't exist, is a failure for `else` ([E232](../../errors/e232/)).
- When the new month is too short, `add_months` gives its last day: February has no 31st.
- `<`, `>`, `sort`, `min` and `max` put earlier dates first. A `Date` only compares with a `Date`; for the day of a `DateTime`, use `.date`.
- `party + 7` is an error, since it doesn't say 7 of what.
- Dates go from the year 1 to 9999.

## Parts of a date

| Fact | Works on | Gives |
| --- | --- | --- |
| `.year`, `.month`, `.day` | both | an `Int`. January is 1 |
| `.month_name`, `.weekday` | both | text, like `December` and `Thursday` |
| `.hour`, `.minute`, `.second` | `DateTime` | an `Int`. Hours go from 0 to 23 |
| `.date` | `DateTime` | its `Date` |
| `.time` | `DateTime` | text, like `09:05` |
| `.zone`, `.offset` | `DateTime` | text, like `Asia/Tokyo` and `+09:00` |
| `.unix` | `DateTime` | the seconds since 1970 began, as an `Int` |

Use them to show a date your own way:

```tide
let start_time = datetime("2026-12-31 22:15")
print("{start_time.weekday} {start_time.day} {start_time.month_name}")
let end_time = add_hours(start_time, 2)
print(end_time)
print(end_time.date)
print(seconds_between(start_time, end_time) // 60)
```

```text title="Output"
Thursday 31 December
2027-01-01 00:15:00
2027-01-01
120
```

## Time zones

Without a zone, times are the ones on your computer's own clock. Name a zone to use another: `today`, `now`, `datetime`, `from_unix` and `in_zone` all take one.

```tide
let meeting = datetime("2026-03-06 09:00", "America/New_York")
print(meeting)
print(in_zone(meeting, "Asia/Tokyo"))
print(in_zone(meeting, "Asia/Tokyo") == meeting)
```

```text title="Output"
2026-03-06 09:00:00 America/New_York
2026-03-06 23:00:00 Asia/Tokyo
true
```

- Zones are named after a big city: `"Europe/Lisbon"`, `"Africa/Lagos"`. You can also use `"UTC"`, an offset like `"+05:30"`, or `"local"` for your computer's own zone.
- Short names like `EST` don't work, because they mean different things in different places. A name that isn't a zone is a failure for `else` ([E233](../../errors/e233/)).
- Two times are equal when they're the same moment, whatever each clock shows. `<` and `sort` go by the moment too.
- A time shows its zone when your program chose one. In [JSON](../data/) it has its offset, so other programs read the same moment.

### Reading times from other programs

Text from a web API usually says how far from UTC it is, like the `Z` (none) in `2026-12-23T14:30:00Z`. `datetime` works out the moment and shows it on your computer's clock, or in the zone you ask for:

```tide
print(datetime("2026-12-23T14:30:00Z", "Asia/Tokyo"))
print(datetime("2026-12-23T14:30:00+02:00", "UTC"))
print(from_unix(1_798_029_000, "UTC"))
```

```text title="Output"
2026-12-23 23:30:00 Asia/Tokyo
2026-12-23 12:30:00 UTC
2026-12-23 12:30:00 UTC
```

### When clocks change

In many countries, clocks go forward an hour in spring and back in autumn. `add_days` and `add_months` keep the time of day, and `add_hours`, `add_minutes`, `add_seconds` and `seconds_between` count time that really passes:

```tide
# New York's clocks go forward the next night.
let day_before = datetime("2026-03-07 09:00", "America/New_York")
print(add_days(day_before, 1))
print(add_hours(day_before, 24))
```

```text title="Output"
2026-03-08 09:00:00 America/New_York
2026-03-08 10:00:00 America/New_York
```

### Times that are skipped, or happen twice

Twice a year, a time on the clock isn't exactly one moment. In New York in 2026:

- **On 8 March, 2:30 never happens.** At 2:00 the clocks jump to 3:00.
- **On 1 November, 1:30 happens twice.** At 2:00 the clocks go back to 1:00, and that hour runs again.

So what should `datetime("2026-03-08 02:30", "America/New_York")` give? Choosing is called *disambiguation*, and `datetime` takes it as a value:

| `disambiguation:` | 2:30, which is skipped | 1:30, which happens twice | Use it when |
| --- | --- | --- | --- |
| `"compatible"` | 3:30 | the first 1:30 | you don't mind. It's what you get if you leave it out, and what most calendars do |
| `"earlier"` | 1:30 | the first 1:30 | it mustn't be late, like a deadline |
| `"later"` | 3:30 | the second 1:30 | it mustn't be early, like the end of a night shift |
| `"reject"` | a failure | a failure | a guess could do harm, so a person should choose |

```tide
for choice in ["compatible", "earlier", "later"] {
  let skipped = datetime("2026-03-08 02:30", "America/New_York", disambiguation: choice)
  let twice = datetime("2026-11-01 01:30", "America/New_York", disambiguation: choice)
  print("{choice}: {skipped.time}, and {twice.time} at {twice.offset}")
}
```

```text title="Output"
compatible: 03:30, and 01:30 at -04:00
earlier: 01:30, and 01:30 at -04:00
later: 03:30, and 01:30 at -05:00
```

Both 1:30s look the same on a clock, so `.offset` tells them apart: `-04:00` is summer time, the first one, and `-05:00` winter time, an hour later.

`"reject"` is a failure ([E234](../../errors/e234/)), so `else` can deal with it:

```tide
let alarm = datetime("2026-03-08 02:30", "America/New_York", disambiguation: "reject") else err {
  print(err.message)
  datetime("2026-03-08 03:00", "America/New_York")
}
print(alarm)
```

```text title="Output"
"2026-03-08 02:30" never happens in America/New_York: the clocks skip it.
2026-03-08 03:00:00 America/New_York
```

- For any other time, all four give the same answer. So do times whose text has an offset, like `2026-11-01T01:30:00-05:00`: that says exactly which moment it is.
- `"UTC"` and offsets like `"+05:30"` never skip or repeat a time. Saving times in UTC avoids the question.
- `add_days` and `add_months` always use `"compatible"`.
- The four names mean the same in Temporal, JavaScript's newest date tools.

The rules for every zone come from [Node or your browser](../../start/under-the-hood/), so keep them up to date.
