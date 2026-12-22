---
title: Pipelines
description: Pass a value along a line of steps with then, reading top to bottom.
sidebar:
  order: 9
---

Tidying text often takes several steps. Written inside out, the first step ends up last:

```tide
let name = "  Ada LOVELACE  "
print(split(lower(trim(name)), " "))
```

```text title="Output"
["ada", "lovelace"]
```

`then` turns that around. The value on the left goes into the step on the right, and the steps read in the order they happen:

```tide
let name = "  Ada LOVELACE  "
print(name then trim then lower then split(" "))
```

```text title="Output"
["ada", "lovelace"]
```

## Steps with more values

When a step is a call, the value goes in first, before the values in the brackets. So `name then split(" ")` means `split(name, " ")`, and `scores then map(s => s + 5)` means `map(scores, s => s + 5)`.

A long pipeline reads best with one step per line. A line that starts with `then` carries on the line before it:

```tide
let scores = [72, 95, 88, 61]
let passed = scores
  then filter(s => s >= 70)
  then sort
print(passed)
```

```text title="Output"
[72, 88, 95]
```

## Any function can be a step

Your own functions and arrows work as steps, just like built-ins:

```tide
double(n) = n * 2
print([4, 5, 6] then sum then double)
print(10 then n => n + 1)
```

```text title="Output"
30
11
```

A step is one function or call. To use what a pipeline gives in a bigger expression, put it in brackets:

```tide
let typed = "   "
if (typed then trim) == "" {
  print("Nothing typed")
}
```

```text title="Output"
Nothing typed
```
