---
title: Built-ins
description: The functions, facts and methods that come with Tide.
sidebar:
  order: 10
---

## Functions

| Function | Does |
| --- | --- |
| `print(value)` | Shows one value on its own line. It takes exactly one value; put several in one string with interpolation: `print("{a} and {b}")` |
| `input(prompt)` | Shows `prompt`, waits for a line of typing and gives it back as a `String`. Running out of input is an error |
| `int(value)` | Turns text like `"42"` (spaces around it are fine, underscores too) or a `Decimal` into an `Int`. A decimal loses the part after the point: `int(4.9)` is `4`, `int(-4.9)` is `-4`. Text that isn't a whole number is an error |

Each takes its value by name too: `print(value: "Hi")`, `input(prompt: "Age? ")`, `int(value: "7")`.

```tide
print(int("1_000") + 1)
print(int(-4.9))
```

```text title="Output"
1001
-4
```

## Facts

Facts about a value are read without parentheses.

| Fact | Works on | Gives |
| --- | --- | --- |
| `.length` | `String`, `List` | the number of characters (as people see them) or items |
| `.is_empty` | `String`, `List` | `true` if there are none |

## Methods

| Method | Works on | Does |
| --- | --- | --- |
| `.add(item)` | a `List` made with `var` | puts `item` on the end |

## Coming next

The standard library starts with text and list helpers: `split`, `join`, `trim`, `upper`, `lower`, `sort`, `filter`, `map` and `sum`. Then random numbers, files, CSV and JSON, dates and times, and web requests.
