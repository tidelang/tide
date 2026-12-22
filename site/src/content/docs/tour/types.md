---
title: Types
description: Optional type annotations, checked while your program runs.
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

Today, types are checked as the program runs. A later version of Tide will check them before it runs, using the same syntax, so nothing you write now will need to change.
