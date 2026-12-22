---
title: When things go wrong
description: How to read Tide's error messages.
sidebar:
  order: 20
---

Everyone's code goes wrong, all the time. Tide's job is to tell you where, what happened, and how to fix it. Every error has the same parts:

```tide
let total = 10
print(totl)
```

```text title="Output"
Error E201 on line 2, column 7 in main.tide
Unknown name 'totl'.

  2 | print(totl)
    |       ^^^^

Hint: Did you mean 'total'?
More: tide explain E201
```

1. **Where:** the line and column, then the line itself with `^` under the problem.
2. **What:** one sentence about what went wrong.
3. **How to fix it:** a hint, whenever Tide can think of one.

## Errors instead of surprises

Some languages guess what you meant and carry on, which can hide a bug until much later. Tide stops and asks you to say what you mean:

```tide
let count = 5
print("Items: " + count)
```

```text title="Output"
Error E202 on line 2, column 17 in main.tide
Can't add a String and an Int.

  2 | print("Items: " + count)
    |                 ^

Hint: Tide never converts types for you. To put a value inside text, use interpolation: "Total: {total}"
More: tide explain E202
```

Habits from other languages get a hint too:

```tide
let items = ["first", "second"]
print(items[0])
```

```text title="Output"
Error E205 on line 2, column 13 in main.tide
There is no item 0.

  2 | print(items[0])
    |             ^

Hint: Lists start at 1 in Tide: items[1] is the first item and items[-1] is the last.
More: tide explain E205
```

## Errors inside functions

The line with the problem isn't always the line to fix. When an error happens inside a function, Tide lists the calls that led there, the nearest first:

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

Dividing is fine in `average`; the empty list came from line 5.

## Reading an error

- Start with the line and the `^`. The problem is usually right there or just before it.
- Read the hint. It's often the fix itself.
- If the error is on a line that looks fine, check the line above: a missing `}` or `"` often shows up one line later.

That's the end of the tour. The [language reference](../../reference/syntax/) has every rule in one place.
