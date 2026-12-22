---
title: Lists
description: Lists start at 1, negative positions count from the end, and ranges make lists of numbers.
sidebar:
  order: 6
---

A list holds values in order, inside square brackets. The first item is number 1, just as you'd count them:

```tide
let fruits = ["apple", "banana", "cherry"]
print(fruits[1])
print(fruits[2])
print(fruits[-1])
print(fruits.length)
```

```text title="Output"
apple
banana
cherry
3
```

Negative positions count from the end: `fruits[-1]` is the last item and `fruits[-2]` the one before it. Asking for item `0` is an error with a hint, because it's almost always a habit carried over from a language that counts from 0.

`fruits.first` and `fruits.last` read the two ends by name. On an empty list they give `none`, Tide's word for "no value", instead of an error.

## Changing a list

A list made with `var` can change. `.add` puts an item on the end, and you can replace an item by its position:

```tide
var scores = [70, 85]
scores.add(92)
scores[1] = 75
print(scores)
print(scores.is_empty)
```

```text title="Output"
[75, 85, 92]
false
```

A list made with `let` is frozen: `.add` and `scores[1] = …` are errors.

## Lists you can read aloud

`to` and `until` make a list of numbers. `1 to 5` includes 5; `1 until 5` stops just before it:

```tide
print(1 to 5)
print(1 until 5)
print(5 to 1)
```

```text title="Output"
[1, 2, 3, 4, 5]
[1, 2, 3, 4]
[]
```

## Joining lists

`+` joins two lists into a new one:

```tide
let morning = ["coffee", "toast"]
let lunch = ["soup"]
print(morning + lunch)
```

```text title="Output"
["coffee", "toast", "soup"]
```

Strings inside a list print with their quotes, so `["1"]` and `[1]` never look the same.

## Sorting and adding up

`sort` gives the items smallest first, and `sum` adds them up. Both give back something new, so the list itself doesn't change:

```tide
let scores = [88, 72, 95]
print(sort(scores))
print(sum(scores))
print(scores)
```

```text title="Output"
[72, 88, 95]
255
[88, 72, 95]
```

`sort` puts text in order too, as long as the items are all numbers or all text.

## From text to a list and back

`split` cuts text into a list wherever a separator appears, and `join` puts a list of text back together. With nothing to split by, `split` finds the words:

```tide
let colors = split("red,green,blue", ",")
print(colors)
print(join(colors, " / "))
print(split("one two  three"))
```

```text title="Output"
["red", "green", "blue"]
red / green / blue
["one", "two", "three"]
```
