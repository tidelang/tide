---
title: Types
description: Optional type annotations, checked before and while the program runs.
sidebar:
  order: 10
---

Type annotations are optional. When you write one, Tide checks it [before the program runs](../checking/) where it can, and again while it runs, and stops with a clear message if a value doesn't match.

| Where | Example |
| --- | --- |
| `let` | `let name: String = "Sam"` |
| `var` | `var count: Int = 0` (every later change is checked too) |
| Parameters | `add(a: Int, b: Int) = a + b` |
| Parameters with defaults | `resize(img, width: Int = 800)` |
| Arrows | `(x: Int) => x * 2` |
| What a function gives back | `add(a: Int, b: Int): Int = a + b` |
| Fields of a [record](../records/) | `type Item { name: String, price: Decimal }` |

The types are `Int`, `Decimal`, `String`, `Bool`, `List`, `Map`, `Function`, `Date` and `DateTime` (see [Dates and times](../dates/)), `Error` (from `else err`), `Task` (from `start`) and `Response` (from `fetch`), plus any you make with `type` (see [Records and types](../records/)). A `Decimal` also accepts an `Int`, since the two mix in arithmetic.

```tide
average(total: Decimal, count: Int) = total / count
print(average(10, 4))
print(average(7.50, 3))
```

```text title="Output"
2.5
2.50
```

## Values that may be missing

A `?` after a type means the value may also be `none`. Without it, `none` is an error, so a missing value is caught where it arrives:

```tide
var nickname: String? = none
print(nickname ?? "no nickname")
nickname = "Sammy"
print(nickname ?? "no nickname")
```

```text title="Output"
no nickname
Sammy
```

## What a list or map holds

`List` on its own holds anything. `List[Int]` holds only Ints, and `Map[String, Int]` has String keys and Int values. Everything you put in later is checked too:

```tide
var scores: List[Int] = [80, 90]
scores.add(100)
print(scores)
scores.add("ten")
```

```text title="Output"
Error E210 on line 4, column 12 in main.tide
Each item in this List[Int] should be an Int, but this is a String ("ten").

  4 | scores.add("ten")
    |            ^^^^^

Hint: To turn text into a whole number, use int: int(…)
More: tide explain E210
```

They fit inside each other, and work with `?` and your own types: `List[List[Int]]`, `Map[String, Item?]`. The type belongs to the variable, so a copy in a variable without a type can hold anything.

## What a function gives back

Put a type after the brackets, before the `=` or `{`:

```tide
find(names: List[String], wanted: String): Int? {
  for name, n in names {
    if name == wanted { return n }
  }
  none
}
print(find(["Ana", "Ben"], "Ben"))
```

```text title="Output"
2
```

`Int?` says the answer may be `none`, so [`tide check`](../checking/) can warn you when you forget about that. You don't have to write any of this: Tide works out most of it from the code. A type is a promise that it checks.
