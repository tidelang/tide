---
title: Types
description: Optional type annotations, checked before and while your program runs.
sidebar:
  order: 12
---

Every value has a type: `Int`, `Decimal`, `String`, `Bool`, `List` or `Function`. You don't have to write them, but when you do, Tide checks them:

```tide
let name: String = "Sam"
var score: Int = 0
score = score + 10
print("{name} has {score} points")
```

```text title="Output"
Sam has 10 points
```

A `var` with a type stays that type: every later change is checked too.

## Types on parameters

Types on parameters catch a wrong argument at the call, with a clear message, instead of somewhere deep inside the function:

```tide
total_price(price: Decimal, qty: Int) = price * qty
print(total_price(4.50, 3))
print(total_price(5, 2))
```

```text title="Output"
13.50
10
```

A `Decimal` accepts a whole number too, since the two mix freely in math. Arrows can have types as well: `(word: String) => "{word}!"`.

## Types for lists and results

`List[Int]` is a list that holds only Ints, and a type after a function's brackets says what it gives back:

```tide
best(scores: List[Int]): Int = sort(scores)[-1]
print(best([80, 95, 70]))
```

```text title="Output"
95
```

## When a type doesn't match

```tide
var score: Int = 0
score = "10"
```

```text title="Output"
Error E210 on line 2, column 9 in main.tide
'score' should be an Int, but this is a String ("10").

  2 | score = "10"
    |         ^^^^

Hint: To turn text into a whole number, use int: int(…)
More: tide explain E210
```

Tide found this before running anything: it looks for mistakes like this one in the whole program first. `tide check` shows them all at once (see [Checking before running](../../reference/checking/)).
