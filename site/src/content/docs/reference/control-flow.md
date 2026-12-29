---
title: Control flow
description: if and else, match, the four loops, break and continue, and and/or/not.
sidebar:
  order: 8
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

## match

```tide
let score = 84
let grade = match score {
  90 to 100 => "A"
  80 until 90 => "B"
  _ => "Keep going!"
}
print(grade)
```

```text title="Output"
B
```

- The cases are tried top to bottom, and the first that fits gives the value. Each case is on its own line: patterns, `=>`, then an expression or a `{ }` block.
- A pattern is `_` (fits anything), a range (`90 to 100` fits numbers inside it, decimals too), or a value compared with `==`. A name on its own is a value to compare with, not a new variable.
- `Circle(r)` fits a record and names its fields: see [Taking a record apart](../records/#taking-a-record-apart).
- Several patterns can share a case: `"Sat", "Sun" => "weekend"`.
- If no case fits, the program stops with an error, so a forgotten case never slips by. Add `_ => …` last to catch everything else. A case after `_` is an error, since it could never run.
- Like `if`, `match` is an expression, so its value can be stored or printed.

## Logic

| Write | True when |
| --- | --- |
| `a and b` | both are true; `b` isn't worked out if `a` is false |
| `a or b` | either is true; `b` isn't worked out if `a` is true |
| `not a` | `a` is false |

Both sides must be `Bool`. `not` comes first, then `and`, then `or`: `not raining or have_umbrella` means `(not raining) or have_umbrella`.

The right side is worked out only if it's needed, so `best == none or score > best` is safe: when `best` is `none`, the comparison never runs.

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

### break and continue

| Write | Does |
| --- | --- |
| `break` | leaves the loop |
| `continue` | skips the rest of this round and goes on with the next |

```tide
for text in ["4", "oops", "6", "stop", "8"] {
  if text == "stop" { break }
  let n = int(text) else { continue }
  print(n * 10)
}
```

```text title="Output"
40
60
```

- In a loop inside another loop, they work on the inner one.
- Outside a loop they're an [error](../../errors/e125/). A function made inside a loop is on its own, so it can't leave the loop: use `return` to leave the function.
- They can't be used directly inside `together for`, whose rounds all run at once.
- In a `match` case, put them in a block: `"stop" => { break }`.
