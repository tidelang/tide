---
title: Making decisions
description: if and else, comparisons, and the words and, or and not.
sidebar:
  order: 5
---

`if` runs a block only when its condition is true. There are no parentheses around the condition:

```tide
let temperature = 31
if temperature > 30 {
  print("Hot today!")
} else if temperature < 10 {
  print("Bring a coat.")
} else {
  print("Nice out.")
}
```

```text title="Output"
Hot today!
```

## Comparing

| Write | Means |
| --- | --- |
| `a == b` | equal |
| `a != b` | not equal |
| `a < b`, `a <= b` | less than, less than or equal |
| `a > b`, `a >= b` | greater than, greater than or equal |

`==` compares values, so two lists with the same items are equal, and `2 == 2.0` is `true`. Values of different types are never equal: `"5" == 5` is `false`.

```tide
print([1, 2] == [1, 2])
print("5" == 5)
print("apple" < "banana")
```

```text title="Output"
true
false
true
```

## and, or, not

Logic uses words instead of symbols:

```tide
let raining = false
let have_umbrella = true
if not raining or have_umbrella {
  print("Let's go for a walk.")
}
```

```text title="Output"
Let's go for a walk.
```

## Conditions must be true or false

In some languages, `0`, `""` and empty lists quietly count as false. Tide doesn't guess: a condition has to be a real `true` or `false`. Say what you mean instead:

```tide
let items = []
if items.is_empty {
  print("Nothing here yet.")
}
```

```text title="Output"
Nothing here yet.
```

Writing `if items.length { … }` is an error that suggests exactly this.

## if gives a value

`if` is an expression: it gives the value of the last line of whichever block ran. That means you don't need a special operator to choose between two values:

```tide
let score = 84
let grade = if score >= 90 { "A" } else if score >= 80 { "B" } else { "C" }
print("Grade: {grade}")
```

```text title="Output"
Grade: B
```
