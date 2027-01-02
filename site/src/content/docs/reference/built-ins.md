---
title: Built-ins
description: The functions, facts and methods that come with Tide.
sidebar:
  order: 12
---

Built-in functions take the value they work on first, and never change it: `sort(scores)` gives a new list and leaves `scores` alone. Every value can be given by name too: `split(text, by: ",")`, `input(prompt: "Age? ")`.

## Basics

| Function | Does |
| --- | --- |
| `print(value)` | Shows one value on its own line. It takes exactly one value; put several in one string with interpolation: `print("{a} and {b}")` |
| `input(prompt)` | Shows `prompt`, waits for a line of typing and gives it back as a `String`. Running out of input is a failure for `else err` |
| `int(value)` | Turns text like `"42"` (spaces around it are fine, underscores too) or a `Decimal` into an `Int`. A decimal loses the part after the point: `int(4.9)` is `4`, `int(-4.9)` is `-4`. Text that isn't a whole number is a failure for `else err` |
| `decimal(value)` | Turns text like `"4.50"` or an `Int` into a `Decimal`, keeping the places typed. Text that isn't a number is a failure for `else err` |
| `round(number, places)` | Rounds to the nearest whole number, giving an `Int`. With `places`, keeps that many decimal places and always shows them: `round(3, 2)` is `3.00`. Exactly halfway goes away from zero: `round(2.5)` is `3`, `round(-2.5)` is `-3` |
| `fail(message)` | Fails with `message`, for the caller's `else err` to handle (see [Errors](../errors/)) |
| `wait(seconds)` | Pauses for `seconds` (0 to 86,400, an `Int` or a `Decimal`), letting other tasks run (see [Tasks](../tasks/)) |
| `today()`, `now()`, `date(text)`, and more | Work with [dates, times and time zones](../dates/) |
| `csv(text)`, `to_csv(rows)`, `to_json(value)` | Read and write [spreadsheets and data](../data/) |
| `json(text)` | Turns JSON text into maps, lists and other values (see [Tasks and fetch](../tasks/#json)). Text that isn't JSON is a failure for `else err` |
| `read_file(path)`, `write_file(path, text)`, `append_file(path, text)`, `rename_file(path, new_path)`, `delete_file(path)`, `list_folder(path)` | Read and change files (see [Files](../files/)) |
| `arguments()` | Gives the words after the program's name (see [Files](../files/#arguments)) |
| `fetch(url)` | Gets a web page as a `Response` with `status`, `ok` and `text` (see [Tasks](../tasks/#fetch)) |

```tide
print(int("1_000") + 1)
print(int(-4.9))
print(decimal("4.50") * 2)
print(round(2.6))
print(round(10 / 3, 2))
```

```text title="Output"
1001
-4
9.00
3
3.33
```

## Numbers

| Function | Gives |
| --- | --- |
| `abs(number)` | the number without its minus sign |
| `round_up(number)`, `round_down(number)` | the whole number above or below, as an `Int`: `round_down(-2.1)` is `-3` |
| `sum(items)`, `average(items)` | the numbers added up with `+`, so Decimals keep their places, or their average. The sum of `[]` is `0`, and its average is `none` |
| `power(number, exponent)` | the number multiplied by itself: `power(2, 3)` is `8`. The exponent is a whole number from 0 to 10,000 |
| `sqrt(number)` | the square root, as a `Decimal` with up to 34 digits |
| `with_commas(number)` | text with a comma between every three digits |

```tide
print(abs(-3.50))
print(round_up(2.1))
print(average([4, 5, 9]))
print(power(2, 10))
print(round(sqrt(2), 3))
print(with_commas(1234567.50))
```

```text title="Output"
3.50
3
6
1024
1.414
1,234,567.50
```

## Text

| Function | Gives |
| --- | --- |
| `split(text, by)` | a list of the pieces of `text` between each `by`. Without `by`, the words (split at spaces, tabs and new lines); with `""`, the characters |
| `join(items, between)` | the strings in `items` joined into one, with `between` in between (nothing, if left out). Every item must be a `String` |
| `trim(text)` | `text` without spaces, tabs or new lines at either end |
| `upper(text)`, `lower(text)` | `text` in capitals or small letters |
| `capitalize(text)` | `text` with its first letter as a capital. The rest stays as it is |
| `replace(text, old, new)` | `text` with every `old` replaced by `new`. To take something out, replace it with `""` |
| `starts_with(text, beginning)`, `ends_with(text, ending)` | `true` if `text` starts or ends that way. Capitals count |
| `align_left(text, width)`, `align_right(text, width)` | `text` with spaces after or before it, so it fills `width` characters. Longer text isn't cut |
| `repeat_text(text, times)` | `text` that many times over |

[`contains`, `slice` and `position_of`](#lists) work on text as well as lists.

```tide
for name, score in ["Sam": 9, "Alexandra": 10] {
  print("{align_left(name, 12)}{align_right("{score}", 3)}")
}
print(repeat_text("-", 15))
```

```text title="Output"
Sam           9
Alexandra    10
---------------
```

```tide
let parts = split("a,b,,c", ",")
print(parts)
print(join(parts, "-"))
print(split("  two   words "))
print(split("hey", ""))
print(upper(trim("  ok ")))
print(capitalize("low tide"))
print(split("low tide") then map(capitalize) then join(" "))
```

```text title="Output"
["a", "b", "", "c"]
a-b--c
["two", "words"]
["h", "e", "y"]
OK
Low tide
Low Tide
```

```tide
let file = "sea_glass.csv"
print(replace(file, "_", " "))
print(ends_with(file, ".csv"))
print(slice(file, 1, 3))
print(slice(file, -3))
```

```text title="Output"
sea glass.csv
true
sea
csv
```

## Lists

| Function | Gives |
| --- | --- |
| `sort(items, by, largest_first)` | a new list, smallest first. Items must be all numbers, all `String`s or all dates; text is ordered as `<` orders it, ignoring case. Give a function as `by` to sort by what it gives for each item, and `largest_first: true` to turn the order around. Equal items keep their order |
| `reverse(items)` | a new list, back to front |
| `min(items)`, `max(items)` | the smallest or largest item, in the same order as `sort`, or `none` if the list is empty |
| `contains(value, item)` | `true` if the list `value` has `item` in it, or the text `value` has the text `item` in it. It compares as `==` does, so capitals count. For a map's keys, use [`.has`](#methods) |
| `slice(value, first, last)` | part of a list or of text, from position `first` to position `last`, both included. Without `last`, up to the end. Positions count from 1, or from the end with a minus: `slice(items, -3)` is the last 3. Asking for more than there is gives what there is |
| `find(items, fn)` | the first item for which `fn(item)` is `true`, or `none` if there isn't one |
| `position_of(value, item)` | where `item` first is in the list or text `value`, counting from 1, or `none` |
| `any(items, fn)`, `all(items, fn)` | `true` if `fn(item)` is `true` for at least one item, or for every item. For `[]`, `any` is `false` and `all` is `true` |
| `unique(items)` | the items without repeats, keeping the first of each |
| `group_by(items, fn)` | a map of lists (see [Groups](../data/#groups)) |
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
["apple", "Fig", "pear"]
```

```tide
type Item { name, price }
let cart = [Item("Tea", 3.25), Item("Cake", 4.50)]
let by_price = sort(cart, by: item => item.price, largest_first: true)
print(map(by_price, item => item.name))

let scores = [72, 95, 88]
print(max(scores))
print(max([]) ?? 0)
print(reverse(scores))
print(contains(scores, 95))
print(contains("sea glass", "glass"))
```

```text title="Output"
["Cake", "Tea"]
95
0
[88, 95, 72]
true
true
```

```tide
let names = ["Ana", "Sam", "Kim", "Lee"]
print(slice(names, 1, 2))
print(slice(names, 3, 10))
print(find(names, name => starts_with(name, "K")))
print(find(names, name => name.length > 5) ?? "nobody")
```

```text title="Output"
["Ana", "Sam"]
["Kim", "Lee"]
Kim
nobody
```

```tide
let scores = [72, 95, 88, 72]
print(any(scores, s => s > 90))
print(all(scores, s => s > 90))
print(unique(scores))
print(position_of(scores, 88))
```

```text title="Output"
true
false
[72, 95, 88]
3
```

`map`, `filter` and the others take any function: one made in your program, an arrow, or a built-in like `upper`. Every built-in takes the value it works on first, so it fits a `then` pipeline: `text then trim then split(" ")`.

## Chance

| Function | Gives |
| --- | --- |
| `random(numbers)` | a random number from a range: `random(1 to 6)` can give 6, `random(1 until 6)` can't. Any list of numbers works |
| `pick(items)` | a random item from any list |
| `shuffle(items)` | a new list with the items in a random order |

Every number or item is as likely as the others. An empty list is an error. A range used here is a list, so it can have at most 1,000,000 numbers.

```tide
let roll = random(1 to 6)
print(roll >= 1 and roll <= 6)
let color = pick(["red", "green", "blue"])
print(color.is_empty)
```

```text title="Output"
true
false
```

## Facts

Facts about a value are read without parentheses.

| Fact | Works on | Gives |
| --- | --- | --- |
| `.length` | `String`, `List`, `Map` | the number of characters (as people see them), items or keys |
| `.is_empty` | `String`, `List`, `Map` | `true` if there are none |
| `.first`, `.last` | `List` | the first or last item, or `none` if the list is empty |
| `.keys`, `.values` | `Map` | a list of its keys or its values, in order |
| `.year`, `.weekday` and more | `Date`, `DateTime` | the [parts of a date](../dates/#parts-of-a-date) |
| `.result` | `Task` | what the call gave, waiting for it if needed (see [Tasks](../tasks/)) |
| `.message` | `Error` | its text (see [Errors](../errors/#expected-failures-else-err)) |

## Methods

| Method | Works on | Does |
| --- | --- | --- |
| `.add(item)` | a `List` made with `var` | puts `item` on the end |
| `.insert_at(position, item)` | a `List` made with `var` | puts `item` at `position`, moving the rest along |
| `.remove_at(position)` | a `List` made with `var` | takes out the item at `position` |
| `.has(key)` | a `Map` | gives `true` if the key is there |
| `.remove(key)` | a `Map` made with `var` | takes the key out, if it's there |
