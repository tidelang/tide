---
title: Control flow
description: if and else, the four loops, and and/or/not.
sidebar:
  order: 7
---

## if and else

```tide
let n = 7
if n > 10 {
  print("big")
} else if n > 5 {
  print("medium")
} else {
  print("small")
}
```

```text title="Output"
medium
```

- No parentheses around the condition; braces are required.
- The condition must be a `Bool`. `0`, `""`, `[]` and `none` are not false: they're errors.
- `if` is an expression. Its value is the last line of the block that ran, so `let label = if score > 90 { "A" } else { "B" }` works. With no `else` and a false condition, the value is `none`.

## Logic

| Write | True when |
| --- | --- |
| `a and b` | both are true; `b` isn't worked out if `a` is false |
| `a or b` | either is true; `b` isn't worked out if `a` is true |
| `not a` | `a` is false |

Both sides must be `Bool`. `not` comes first, then `and`, then `or`: `not raining or have_umbrella` means `(not raining) or have_umbrella`.

## Loops

| Loop | Runs |
| --- | --- |
| `repeat 3 { … }` | the block 3 times (any `Int` expression works) |
| `while condition { … }` | the block as long as the condition is `true` |
| `for item in list { … }` | the block once per item |
| `for item, n in list { … }` | the same, with `n` counting from 1 |
| `for i in 1 to 10 { … }` | the block for each number, 10 included |
| `for i in 1 until 10 { … }` | the block for each number, stopping at 9 |

Loop variables are fresh each time round and can't be reassigned. A `for` loop goes through a copy of the list, so changing the list inside the loop doesn't change what it loops over.
