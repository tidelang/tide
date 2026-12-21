---
title: Built-ins
description: The functions, facts and methods that come with Tide.
sidebar:
  order: 10
---

Built-in functions take the value they work on first, and never change it: `sort(scores)` gives a new list and leaves `scores` alone. Every value can be given by name too: `split(text, by: ",")`, `input(prompt: "Age? ")`.

## Basics

| Function | Does |
| --- | --- |
| `print(value)` | Shows one value on its own line. It takes exactly one value; put several in one string with interpolation: `print("{a} and {b}")` |
| `input(prompt)` | Shows `prompt`, waits for a line of typing and gives it back as a `String`. Running out of input is an error |
| `int(value)` | Turns text like `"42"` (spaces around it are fine, underscores too) or a `Decimal` into an `Int`. A decimal loses the part after the point: `int(4.9)` is `4`, `int(-4.9)` is `-4`. Text that isn't a whole number is an error |
| `decimal(value)` | Turns text like `"4.50"` or an `Int` into a `Decimal`, keeping the places typed. Text that isn't a number is an error |

```tide
print(int("1_000") + 1)
print(int(-4.9))
print(decimal("4.50") * 2)
```

```text title="Output"
1001
-4
9.00
```

## Text

| Function | Gives |
| --- | --- |
| `split(text, by)` | a list of the pieces of `text` between each `by`. Without `by`, the words (split at spaces, tabs and new lines); with `""`, the characters |
| `join(items, between)` | the strings in `items` joined into one, with `between` in between (nothing, if left out). Every item must be a `String` |
| `trim(text)` | `text` without spaces, tabs or new lines at either end |
| `upper(text)`, `lower(text)` | `text` in capitals or small letters |

```tide
let parts = split("a,b,,c", ",")
print(parts)
print(join(parts, "-"))
print(split("  two   words "))
print(split("hey", ""))
print(upper(trim("  ok ")))
```

```text title="Output"
["a", "b", "", "c"]
a-b--c
["two", "words"]
["h", "e", "y"]
OK
```

## Lists

| Function | Gives |
| --- | --- |
| `sort(items)` | a new list, smallest first. Items must be all numbers or all `String`s; text is ordered as `<` orders it, so capitals come before small letters. Equal items keep their order |
| `sum(items)` | the numbers in `items` added up with `+`, so Decimals keep their places. The sum of `[]` is `0` |
| `map(items, fn)` | a new list of `fn(item)` for every item, in order |
| `filter(items, fn)` | a new list of the items for which `fn(item)` is `true`. `fn` must give `true` or `false` |

```tide
let prices = [4.50, 12.00, 2.25]
print(sort(prices))
print(sum(prices))
print(map(prices, p => p * 2))
print(filter(prices, p => p < 5))
print(sort(["pear", "Fig", "apple"]))
```

```text title="Output"
[2.25, 4.50, 12.00]
18.75
[9.00, 24.00, 4.50]
[4.50, 2.25]
["Fig", "apple", "pear"]
```

`map` and `filter` take a function made in your program, named or an arrow. Built-in functions can't be passed around yet, so wrap one in an arrow: `map(words, w => upper(w))`.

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

More of the standard library: random numbers, files, CSV and JSON, dates and times, and web requests.
