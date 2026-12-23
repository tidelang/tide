---
title: Spreadsheets and dates
description: Turn a spreadsheet into a report, and work with dates.
sidebar:
  order: 21
---

A spreadsheet saved as CSV is text with a row on each line. `csv` turns it into a list with a map for each row:

```tide
let rows = csv("""
  day,item,price
  2026-12-01,Tea,3.50
  2026-12-01,Cake,4.25
  2026-12-03,Tea,3.50
  """)
print(rows[1])
print(rows[1]["item"])
```

```text title="Output"
["day": "2026-12-01", "item": "Tea", "price": "3.50"]
Tea
```

Every cell is text, so `decimal` turns the prices into numbers. For a real file, write `csv(read_file("sales.csv"))`.

## A report

`group_by` puts the rows in groups, and `align_left` and `align_right` fill text with spaces, so columns line up:

```tide
let rows = csv("item,price\nTea,3.50\nCake,4.25\nTea,3.50")

for item, group in group_by(rows, row => row["item"]) {
  let total = sum(map(group, row => decimal(row["price"])))
  print("{align_left(item, 6)}{align_right("{total}", 6)}")
}
```

```text title="Output"
Tea     7.00
Cake    4.25
```

To keep a result, `to_csv` writes rows for a spreadsheet, and `to_json` writes data for other programs.

## Dates

`today()` gives today's date, and `date` reads one from text:

```tide
let party = date("2026-12-31")
print("{party.weekday} {party.day} {party.month_name}")
print(add_days(party, 7))
print(days_between(date("2026-12-23"), party))
```

```text title="Output"
Thursday 31 December
2027-01-07
8
```

The reference has the rest: [data](../../reference/data/), [dates and times](../../reference/dates/), and [every built-in](../../reference/built-ins/).
