---
title: Errors
description: What Tide's errors look like, and what stops a program.
sidebar:
  order: 11
---

Every error shows where it happened, what went wrong and, when possible, how to fix it:

```text
Error on line 2, column 7 in main.tide
Unknown name 'totl'.

  2 | print(totl)
    |       ^^^^

Hint: Did you mean 'total'?
```

A misspelled name gets a "Did you mean …?" suggestion when a known name is close enough, counting two swapped letters as one mistake.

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
| Text that isn't a number | `int("ten")` |
| Calls more than 10,000 deep | a function that calls itself forever |
| A range list over 1,000,000 numbers | `let r = 1 to 10_000_000` |
| Code nested more than 200 levels deep, or more than 200 operators in a row | usually generated code |
| A value too big for memory | a string or number that keeps doubling |

## Habits from other languages

Code that works in other languages but not in Tide gets a hint that explains the Tide way: `&&` and `||` suggest `and` and `or`, `//` at the start of a line suggests `#` for comments, `null` suggests `none`, single quotes suggest double quotes, and `items[0]` explains that lists start at 1.

## Coming in v0.2

Some failures are expected rather than bugs, like someone typing a word where you asked for a number. v0.2 adds `else err` so a program can handle those where they happen, instead of stopping.
