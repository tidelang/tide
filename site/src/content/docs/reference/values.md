---
title: Values
description: Tide's kinds of values, how they compare, and how they print.
sidebar:
  order: 2
---

| Type | Examples | Notes |
| --- | --- | --- |
| `Int` | `42`, `-7`, `1_000_000` | Whole numbers of any size |
| `Decimal` | `4.50`, `0.1` | Exact decimals, about 34 significant digits |
| `String` | `"Hello, {name}!"` | Text, in double quotes |
| `Bool` | `true`, `false` | |
| `List` | `[1, 2, 3]`, `[]` | Items in order, starting at 1 |
| `Map` | `["Sam": 30]`, `[:]` | Values looked up by key |
| `Function` | `add`, `x => x * 2` | Functions are values too |
| none | `none` | "No value": what a function gives back when it has nothing to return, or a missing map key |

There is no `null`, `nil` or `undefined`. A value that may be missing is marked with `?` in its type (`String?`), and `??` gives a fallback for it: `ages["Kim"] ?? 0`.

## Equality

`==` and `!=` compare by value:

- Numbers compare by amount, whatever the type or places: `2 == 2.0` and `9.00 == 9` are `true`.
- Lists are equal when their items are equal, in the same order.
- Maps are equal when they have the same keys with equal values, in any order.
- Values of different types are simply unequal (`"5" == 5` is `false`), never an error, so comparing with `none` always works.
- Two functions are equal only if they are the same function.

## Order

`<`, `<=`, `>` and `>=` work on two numbers, two strings or two [dates](../dates/). Strings compare by their letters, ignoring case; case only breaks a tie between the same letters, with capitals first:

```tide
print(2 < 2.5)
print("adam" < "Zoe")
print("Apple" < "apple")
```

```text title="Output"
true
true
true
```

## How values print

```tide
print(42)
print(4.50)
print("text")
print(["a", 1, true, none])
print(x => x * 2)
```

```text title="Output"
42
4.50
text
["a", 1, true, none]
<function(x)>
```

A string prints as its text, but inside a list it keeps its quotes, so `["1"]` and `[1]` look different. A named function prints with its parameters, like `<function add(a, b)>`.

## Copies

Assigning or passing a value always behaves like a copy: changing one copy never changes another. The one exception is closures, which share the variables around them (see [Functions](../functions/)).
