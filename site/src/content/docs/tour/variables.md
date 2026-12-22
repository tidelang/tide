---
title: Variables
description: let for values that stay the same, var for values that change.
sidebar:
  order: 3
---

A variable gives a value a name. Tide has two ways to make one:

- `let` makes a name whose value never changes.
- `var` makes a name whose value can change.

```tide
let max = 10
var count = 0
count = count + 1
count = count + 1
print("{count} of {max}")
```

```text title="Output"
2 of 10
```

Changing a `let` is an error, and the error tells you how to fix it:

```tide
let max = 10
max = 20
```

```text title="Output"
Error E204 on line 2, column 1 in main.tide
'max' was made with let, so it can't change.

  2 | max = 20
    | ^^^

Hint: If it needs to change, make it with var: var max = …
More: tide explain E204
```

Start with `let`, and switch to `var` when a value really needs to change. Code is easier to follow when most names stay put.

## Every value is a copy

When you give a value a second name, the second name gets its own copy. Changing one never changes the other:

```tide
var a = [1, 2, 3]
var b = a
b.add(4)
print(a)
print(b)
```

```text title="Output"
[1, 2, 3]
[1, 2, 3, 4]
```

In many languages, `a` and `b` would be two names for the same list, so changing `b` would change `a` too. In Tide that can't happen.
