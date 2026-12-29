---
title: Choosing with match
description: Pick a result by comparing one value against several cases.
sidebar:
  order: 13
---

A long `if … else if … else if` chain that checks one value can be written as a `match`. It tries each case from the top, and the first one that fits gives the answer:

```tide
let score = 84
let grade = match score {
  90 to 100 => "A"
  80 until 90 => "B"
  70 until 80 => "C"
  _ => "Keep going!"
}
print(grade)
```

```text title="Output"
B
```

`_` fits anything, so it catches every value the other cases miss. Put it last.

## Several values in one case

Separate values with commas when they share an answer:

```tide
let day = "Sat"
print(match day {
  "Sat", "Sun" => "weekend"
  _ => "weekday"
})
```

```text title="Output"
weekend
```

## Doing more in a case

A case can run a block. Like any block, its last line is its value:

```tide
let roll = 6
match roll {
  6 => {
    print("Six!")
    print("Roll again.")
  }
  _ => print("You rolled {roll}.")
}
```

```text title="Output"
Six!
Roll again.
```

Later in the Tour, a case also [names the fields of a record](../records/#records-in-a-match).

## When nothing fits

If no case fits, Tide stops and tells you, instead of quietly carrying on. A forgotten case is usually a bug, and `tide check` [warns about it](../../reference/checking/) before you run anything:

```tide
let answer = "maybe"
let reply = match answer {
  "yes" => "Great!"
  "no" => "Okay."
}
```

```text title="Output"
Error E216 on line 2, column 19 in main.tide
No case in this match fits a String ("maybe").

  2 | let reply = match answer {
    |                   ^^^^^^

Hint: Add a last case with _ to catch everything else: _ => …
More: tide explain E216
```
