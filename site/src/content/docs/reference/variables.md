---
title: Variables
description: let and var, what can change, and where names are visible.
sidebar:
  order: 7
---

| Write | Makes |
| --- | --- |
| `let name = value` | a name that never changes; its value is frozen too, so a `let` list can't be added to |
| `var name = value` | a name that can be given a new value, and whose value can change in place |
| `name = value` | gives an existing `var` a new value |
| `let name: Type = value` | either of the above with a type (see [Types](../types/)) |

Giving a value to a name that doesn't exist yet is an error with a hint to use `var`, so a typo never silently makes a new variable.

## What can't change

Only names made with `var` can be reassigned. Function parameters and `for` loop variables behave like `let`: they are copies, so changing one could never reach the caller or the list, and Tide says so with an error.

## Where names are visible

- A name is visible from the line that makes it to the end of its block, including inner blocks. Nothing is visible before the line that makes it.
- Making the same name twice in one block is an error. An inner block can make a name that hides an outer one.
- Each time round a loop gets fresh variables.

```tide
let x = 1
if true {
  let x = 2
  print(x)
}
print(x)
```

```text title="Output"
2
1
```

## Copies

`var b = a` gives `b` its own copy of `a`'s value. Changing `b` (`b.add(4)`, `b[1] = 0`) never changes `a`.
