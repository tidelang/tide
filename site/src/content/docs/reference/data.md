---
title: Spreadsheets and data
description: Read and write CSV and JSON, and put rows in groups.
sidebar:
  order: 17
---

| Function | Gives |
| --- | --- |
| `csv(text, by)` | the rows in CSV text, as a list of maps. `by` is what's between the cells, a comma if left out |
| `to_csv(rows, by)` | CSV text for a list of maps or records |
| `json(text)` | the data in JSON text (see [JSON](../tasks/#json)) |
| `to_json(value, pretty)` | a value as JSON text. `pretty: true` puts each item on its own line |
| `group_by(items, fn)` | a map of lists: each item goes in the list for what `fn(item)` gives |

These work on text, so they go together with [`read_file` and `write_file`](../files/).

## Reading CSV

Every spreadsheet program can save as CSV: plain text, with a row on each line. The first row names the columns, and each row after it becomes a map:

```tide
write_file("sales.csv", """
  city,item,price
  Lisbon,Tea,3.50
  Oslo,"Cake, lemon",4.25
  Oslo,Tea,3.50
  """)

let rows = csv(read_file("sales.csv"))
print(rows.length)
print(rows[2])
print(sum(map(rows, row => decimal(row["price"]))))
```

```text title="Output"
3
["city": "Oslo", "item": "Cake, lemon", "price": "4.25"]
11.25
```

- **Every cell is a `String`**, even one that looks like a number. Guessing would turn the code `007` into 7, so you say which cells are numbers, with `int` or `decimal`.
- An empty cell is `""`, and blank lines are skipped.
- A row with more or fewer cells than the first one is a failure for `else`, and the message names the line ([E231](../../errors/e231/)). So is a quote that's never closed, or two columns with one name.
- Some countries' spreadsheets put `;` between the cells: `csv(text, by: ";")`. For tabs, it's `by: "\t"`.

## Writing CSV

`to_csv` takes a list of maps or of [records](../records/):

```tide
type Item { name, price }
let items = [Item("Tea", 3.50), Item("Cake, lemon", 4.25)]
write_file("items.csv", to_csv(items))
print(read_file("items.csv") then trim)
```

```text title="Output"
name,price
Tea,3.50
"Cake, lemon",4.25
```

- The columns are every name used in any row. A row without one gets an empty cell, and so does `none`.
- A cell can hold text, a number, a `Bool` or a date. For a list, join it first.
- A spreadsheet program may run a cell that starts with `=` as a formula. Tide writes the text as it is, so look at text from strangers before you open it there.

## Groups

`group_by` sorts items into lists by something they share. The groups, and the items in them, keep the order they came in:

```tide
let words = ["tea", "cake", "jam", "milk"]
print(group_by(words, word => word.length))

let sales = [["city": "Oslo", "total": 4], ["city": "Lisbon", "total": 3], ["city": "Oslo", "total": 5]]
for city, group in group_by(sales, sale => sale["city"]) {
  print("{city}: {sum(map(group, sale => sale["total"]))}")
}
```

```text title="Output"
[3: ["tea", "jam"], 4: ["cake", "milk"]]
Oslo: 9
Lisbon: 3
```

What the function gives becomes a map key, so it must be a `String` or an `Int`. For anything else, put it in a string: `group_by(sales, sale => "{sale.day}")`.

## Writing JSON

```tide
type Item { name, price }
print(to_json([Item("Tea", 3.50), none]))
print(to_json(["name": "Sam", "scores": [9, 10]], pretty: true))
```

```text title="Output"
[{"name": "Tea", "price": 3.50}, null]
{
  "name": "Sam",
  "scores": [
    9,
    10
  ]
}
```

| Tide | JSON |
| --- | --- |
| a `Map` or a record | `{…}`. An `Int` key becomes text |
| a `List` | `[…]` |
| `Int`, `Decimal` | the same number, with every digit |
| `Date`, `DateTime` | text: `"2026-12-23"`, `"2026-12-23T14:30:00+00:00"` |
| `none` | `null` |

Functions, tasks, types and errors can't be written, which is an error. Reading back gives maps, not records, and dates come back as text for [`date`](../dates/) to read.
