---
title: Numbers
description: Int and Decimal, the math operators, and how decimal places work.
sidebar:
  order: 3
---

## Operators

| Operator | Means | Example |
| --- | --- | --- |
| `+` `-` `*` | add, subtract, multiply | `2 + 3 * 4` is `14` |
| `/` | divide exactly | `7 / 2` is `3.5` |
| `//` | divide to a whole number, rounding down | `7 // 2` is `3`, `-7 // 2` is `-4` |
| `%` | what's left over after `//` | `7 % 2` is `1`, `-7 % 3` is `2` |
| `-` before a value | negative | `-x` |

`*`, `/`, `//` and `%` go before `+` and `-`; use brackets to change the order. `//` always gives an `Int`, even from decimals (`7.5 // 2` is `3`), and `%` takes the sign of the right side, so `(a // b) * b + a % b == a` always holds.

## Mixing Int and Decimal

An `Int` and a `Decimal` mix freely and give a `Decimal`: `2 * 1.5` is `3.0`. Both are numbers, so this isn't a hidden conversion. Dividing by zero is an error.

## Decimal places

A decimal keeps the places it was written with. Places only change how a number looks: `9.00 == 9`.

| Operation | Places in the answer | Example |
| --- | --- | --- |
| `+`, `-`, `%` | the larger of the two | `4.50 + 4.50` is `9.00` |
| `*` | the two added together | `1.5 * 1.25` is `1.875`, `4.50 * 2` is `9.00` |
| `/` that ends | the left side's minus the right side's | `9.00 / 2` is `4.50` |
| `/` that never ends | all 34 digits | `1 / 3` is `0.3333333333333333333333333333333333` |

An `Int` has 0 places.

```tide
print(4.50 + 4.50)
print(1.5 * 1.25)
print(2 * 1.5)
print(9.00 / 2)
print(10.00 - 0.25)
```

```text title="Output"
9.00
1.875
3.0
4.50
9.75
```

## Rounding

`round(x)` gives the nearest whole number as an `Int`, and `round(x, 2)` a `Decimal` with 2 places. Exactly halfway goes away from zero.

```tide
print(round(2.5))
print(round(1 / 3, 2))
print(round(3, 2))
```

```text title="Output"
3
0.33
3.00
```

## Numbers from text

Text never turns into a number on its own. `int("42")` makes an `Int` and `decimal("4.50")` makes a `Decimal`, keeping the places typed. See [Built-ins](../built-ins/#basics).

## Size

`Int` values have no limit: they never overflow. `Decimal` values are exact to about 34 significant digits. A number too big to fit in memory stops the program with an error.
