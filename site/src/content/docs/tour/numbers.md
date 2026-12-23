---
title: Numbers
description: Whole numbers that never overflow, and decimals that are exact.
sidebar:
  order: 2
---

Tide has two kinds of numbers: whole numbers (`Int`) like `42`, and decimals (`Decimal`) like `4.50`. Both do math the way you learned it at school.

```tide
print(2 + 3 * 4)
print((2 + 3) * 4)
print(10 - 12)
```

```text title="Output"
14
20
-2
```

## Dividing

`/` always divides exactly, even with whole numbers. When you want a whole-number answer, use `//`, and `%` for what's left over:

```tide
print(7 / 2)
print(7 // 2)
print(7 % 2)
```

```text title="Output"
3.5
3
1
```

`//` rounds down, toward minus infinity, so `-7 // 2` is `-4`. Because `//` means division, comments in Tide use `#`.

## Exact decimals

Many languages store decimals in a way that can't hold `0.1` exactly, so `0.1 + 0.2` comes out as `0.30000000000000004`. Tide's decimals are exact:

```tide
print(0.1 + 0.2)
print(0.1 + 0.2 == 0.3)
```

```text title="Output"
0.3
true
```

A decimal keeps the places you wrote it with, so money looks like money:

```tide
let price = 4.50
print(price)
print(price * 2)
print(price + 2.25)
print(9.00 / 2)
```

```text title="Output"
4.50
9.00
6.75
4.50
```

Places only change how a number looks: `9.00 == 9` is `true`. A division that never ends, like `1 / 3`, shows 34 digits. To keep fewer, use `round`:

```tide
print(round(10 / 3, 2))
print(round(10 / 3))
```

```text title="Output"
3.33
3
```

## Big numbers

Whole numbers can be as big as you need; they never overflow. Underscores make long numbers easier to read:

```tide
let big = 1_000_000 * 1_000_000 * 1_000_000
print(big)
```

```text title="Output"
1000000000000000000
```
