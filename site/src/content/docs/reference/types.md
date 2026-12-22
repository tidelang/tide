---
title: Types
description: Optional type annotations, checked as the program runs.
sidebar:
  order: 10
---

Type annotations are optional. When you write one, Tide checks it while the program runs, and stops with a clear message if a value doesn't match.

| Where | Example |
| --- | --- |
| `let` | `let name: String = "Sam"` |
| `var` | `var count: Int = 0` (every later change is checked too) |
| Parameters | `add(a: Int, b: Int) = a + b` |
| Parameters with defaults | `resize(img, width: Int = 800)` |
| Arrows | `(x: Int) => x * 2` |

The types are `Int`, `Decimal`, `String`, `Bool`, `List`, `Map` and `Function`, plus any you make with `type` (see [Records and types](../records/)). A `Decimal` also accepts an `Int`, since the two mix in arithmetic.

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

```tide
average(total: Decimal, count: Int) = total / count
print(average(10, 4))
print(average(7.50, 3))
```

```text title="Output"
2.5
2.50
```

## Coming later

- **Return types and item types** (`List[Int]`) arrive with the type checker; they aren't supported yet.
- **The type checker** (v0.3) will check annotations before the program runs. The syntax won't change, only how early mistakes are caught.
