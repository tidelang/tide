---
title: Checking before running
description: Tide looks for mistakes in the whole program before it runs any of it.
sidebar:
  order: 19
---

Before a program runs, Tide reads all of it and looks for mistakes. If it finds one that would stop your program, it shows it, and nothing runs. So a typo on the last line shows up right away, not after the program has asked five questions.

```tide
let price = 4.50
print("Your order:")
print("Total: " + price)
```

```text title="Output"
Error E202 on line 3, column 17 in main.tide
Can't add a String and a Decimal.

  3 | print("Total: " + price)
    |                 ^

Hint: Tide never converts types for you. To put a value inside text, use interpolation: "Total: {total}"
More: tide explain E202
```

`"Your order:"` is never printed: the mistake was found first.

## See every mistake

`tide run` shows the first mistake that would stop the program. `tide check` shows them all, without running anything, and looks inside functions and [`test` blocks](../tests/) too:

```sh
tide check cart.tide
```

```text
No mistakes found in cart.tide.
```

It exits with code 1 if it finds any, so scripts can use it.

## What it finds

- Names that don't exist, and names made twice in one block.
- Values that don't mix, like `"5" + 1`, and conditions that aren't `true` or `false`.
- Calls with too many values, too few, or the wrong kind.
- Fields, properties and methods that don't exist.
- Changes to something made with `let`.
- The wrong thing in a list or a map, like `sum(["a", "b"])`.
- Values that don't fit a [type](../types/).

You don't have to write types for this to work. Tide works out what lists hold and what functions give back from the code. Adding types helps it find more, because a parameter without one could be anything:

```tide
double(n: Int): Int = n * 2
print(double(21))
```

```text title="Output"
42
```

With `n: Int`, writing `double("21")` is found before the program runs.

## Warnings about none

Looking up a key that isn't in a [map](../maps/) gives `none`, and `none + 1` stops the program. When a value might be `none` and nothing deals with that, `tide check` shows a warning:

<!-- tide: input Sam -->
```tide
let ages = ["Sam": 30]
let name = input("Name? ")
print(ages[name] + 1)
```

```text
Warning E202 on line 3, column 18 in ages.tide
A value here might be none, and that would stop the program: Can't add none and an Int.

  3 | print(ages[name] + 1)
    |                  ^

Hint: Use ?? to say what to use instead, like: count ?? 0. Or check first: if count != none { … }
More: tide explain E202
```

A warning isn't a mistake: `tide run` doesn't show it, and `tide check` still exits with code 0. Any of these ends it:

- A fallback: `(ages[name] ?? 0) + 1`
- Asking first: `if ages[name] != none { … }` or `if ages.has(name) { … }`

## Warnings about match

A [`match`](../control-flow/) stops the program when no case fits. `tide check` warns when that could happen, and names what's missing if it can:

```tide
match random(1 to 6) {
  1 to 3 => print("Low")
  4, 5 => print("High")
  _ => print("Six!")
}
```

Without the last case, the warning says `This match has no case for 6`. A match needs a `_` unless its cases cover every value it could get: `true` and `false`, or a few values written in the code, like the numbers of a dice roll.

## Warnings about lost changes

A [method](../records/) can't change the record it's called on: it gives back a changed copy. `tide check` warns when nothing keeps that copy:

```tide
type Cart {
  items = []
  add(item) = self with { items: self.items + [item] }
}
var cart = Cart()
cart.add("tea")
print(cart.items)
```

The cart is still empty at the end, so this prints `[]`. The warning says what to write instead:

```text
Warning E301 on line 6, column 1 in cart.tide
'add' doesn't change cart: it gives back a new Cart, and nothing keeps it.

  6 | cart.add("tea")
    | ^^^^^^^^^^^^^^^

Hint: To keep it, write: cart = cart.add(…)
More: tide explain E301
```

## It never gets in the way

Tide keeps a program from starting only when it would have failed anyway: something can't work, and its line is sure to run. A mistake inside a function or an `if` doesn't stop the program from starting, because that line may never run. `tide check` shows it, and so does Tide if the program gets there.

When it can't tell, it says nothing and checks again while the program runs. So "No mistakes found" doesn't promise there are none. Mistakes that depend on the values, like `items[9]` in a short list, are only found while running.

The [REPL](../../start/install/) skips this check, because it runs each line as you type it.

## For other programs

`tide check --json` gives the same findings as JSON, for editors, scripts and AI agents:

```sh
tide check --json cart.tide
```

```json
{
  "version": 1,
  "ok": false,
  "findings": [
    {
      "file": "cart.tide",
      "severity": "error",
      "code": "E201",
      "message": "Unknown name 'totl'.",
      "hint": "Did you mean 'total'?",
      "line": 2,
      "column": 7,
      "length": 4
    }
  ],
  "unreadable": []
}
```

| Field | Holds |
| --- | --- |
| `version` | the number of this format. New fields may appear, but it goes up if a change could break a program that reads it |
| `ok` | `true` if there are no mistakes and every file could be opened. Warnings alone are fine |
| `findings` | every mistake and warning, file by file |
| `severity` | `"error"` for a mistake, `"warning"` for a warning |
| `hint` | how to fix it, or `null` |
| `line`, `column`, `length` | where it is, counting from 1. Columns count as in JavaScript and VS Code, so most emoji take up two |
| `unreadable` | the files that couldn't be opened |

You can give it several files, and there's always one answer for all of them. The exit code is 0 when `ok` is `true`, and 1 when it isn't. Code that can't be read at all, like an unclosed `[`, gives only its first mistake.
