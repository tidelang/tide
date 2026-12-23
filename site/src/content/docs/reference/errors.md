---
title: Errors
description: What Tide's errors look like, what stops a program, and handling expected failures with else err.
sidebar:
  order: 13
---

Every error shows where it happened, what went wrong and, when possible, how to fix it:

```text
Error E201 on line 2, column 7 in main.tide
Unknown name 'totl'.

  2 | print(totl)
    |       ^^^^

Hint: Did you mean 'total'?
More: tide explain E201
```

A misspelled name gets a "Did you mean …?" suggestion when a known name is close enough, counting two swapped letters as one mistake.

## The calls that led there

An error inside a function lists the calls that led to it, the nearest first:

```tide
average(scores) = sum(scores) / scores.length
report(name, scores) {
  print("{name}: {average(scores)}")
}
report("Kim", [])
```

```text title="Output"
Error E207 on line 1, column 31 in main.tide
Can't divide by zero.

  1 | average(scores) = sum(scores) / scores.length
    |                               ^

'average' was called from line 3.
'report' was called from line 5.

Hint: Check that the number on the right isn't 0 first.
More: tide explain E207
```

A function that calls itself many times gets one line with a count, and a list of more than 10 is cut in the middle.

## Error codes

Every error has a short, permanent code, like `E201`. `tide explain E201` tells its whole story: what went wrong, why Tide works this way, and an example with its fix. Each code also has a page: see [all the error codes](../../errors/). Codes starting with `E1` are about how the code is written. Those starting with `E2` are about what it does, found while it runs or [before](../checking/) when Tide can tell. `E3` codes are warnings that only `tide check` gives.

## What stops a program

| Problem | Example |
| --- | --- |
| A name that doesn't exist | `print(totl)` |
| Mixing types | `"5" + 1` |
| A condition that isn't `true` or `false` | `if items.length { … }` |
| Changing something that can't change | a `let`, a parameter or a loop variable |
| A position that doesn't exist | `items[0]`, or past the end |
| Dividing by zero | `10 / 0`, `10 // 0`, `10 % 0` |
| The wrong number of arguments | `add(1)` when `add` takes two |
| An expected failure nothing handles | `int("ten")` without `else` (see below) |
| Calls more than 10,000 deep | a function that calls itself forever |
| A range list over 1,000,000 numbers | `let r = 1 to 10_000_000` |
| Code nested more than 200 levels deep, or more than 200 operators in a row | usually generated code |
| A value too big for memory | a string or number that keeps doubling |

## Habits from other languages

Code that works in other languages but not in Tide gets a hint that explains the Tide way: `&&` and `||` suggest `and` and `or`, `//` at the start of a line suggests `#` for comments, `null` suggests `none`, single quotes suggest double quotes, and `items[0]` explains that lists start at 1.

## Expected failures: else err

Some things can fail even in a correct program, like turning what someone typed into a number. These are *expected failures*, and `else` handles them right where they happen:

```tide
let count = int("twelve") else err {
  print("That's not a number: {err}")
  0
}
print(count)
```

```text title="Output"
That's not a number: int can't turn "twelve" into a whole number.
0
```

| Fails when | Example |
| --- | --- |
| `int` or `decimal` gets text that isn't a number | `int("ten")` |
| `json` gets text that isn't JSON | `json("oops")` |
| `csv` gets text whose rows don't fit its first one | `csv("a,b\n1")` |
| `date` or `datetime` gets text that isn't a date | `date("2026-02-30")` |
| A time zone that doesn't exist | `now("Tokyo")` |
| `"reject"` is given a time that clocks skip or show twice | `datetime("2026-11-01 01:30", "America/New_York", "reject")` |
| `fetch` gets no answer | `fetch("https://no-such-site.invalid/")` |
| `input()` finds no more input (a file piped in has ended) | `input("> ")` |
| Your own code calls `fail(message)` | `fail("The cart is empty.")` |

- `value else err { … }` runs the block when `value` fails, with the error as `err`. The block's last line is the value, so `int(text) else { 0 }` gives a fallback. The name is optional.
- `err` is an `Error`: it shows as its message (`"{err}"`), and `err.message` is that text.
- A failure inside a function travels out of it to the `else` around the call. `fail(err)` passes an error on.
- Without an `else`, a failure stops the program like any error.
- Bugs, like `items[0]`, dividing by zero or a value of the wrong type, are never handled by `else`: they stop the program so they get fixed.
- `return` inside the block leaves the function, or ends the program at the top level: `else err { print(err); return }`.
