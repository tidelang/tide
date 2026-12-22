---
title: Handling failures
description: Deal with things that can go wrong, like a word typed where a number was wanted, using else err.
sidebar:
  order: 17
---

Some things can fail even when your code is right. Someone asked for their age might type `twelve`. Tide calls these *expected failures*, and lets you handle them right where they happen, with `else`:

<!-- tide: input twelve -->
```tide
let age = int(input("How old are you? ")) else err {
  print("That's not a number: {err}")
  0
}
print("Age: {age}")
```

Typing `twelve` prints:

```text title="Output"
That's not a number: int can't turn "twelve" into a whole number.
Age: 0
```

The block after `else err` runs only when something fails. `err` holds what went wrong, and the block's last line becomes the value instead, here `0`.

## Just a fallback

When you don't need to know what went wrong, leave out the name:

```tide
let price = decimal("about five") else { 0.00 }
print(price)
```

```text title="Output"
0.00
```

## Stopping early

Sometimes there's no sensible fallback. `return` in the block ends the program (or leaves the function you're in):

<!-- tide: input old -->
```tide
let age = int(input("Age? ")) else err {
  print("Please type a number next time.")
  return
}
print("Next year you'll be {age + 1}.")
```

Typing `old` prints:

```text title="Output"
Please type a number next time.
```

## Failing on purpose

Your own functions can fail too, with `fail`. Whoever calls them decides what to do:

```tide
parse_age(text) {
  let age = int(text)
  if age < 0 {
    fail("An age can't be negative.")
  }
  age
}

for text in ["30", "-4"] {
  let age = parse_age(text) else err {
    print("Skipping {text}: {err}")
    -1
  }
  print(age)
}
```

```text title="Output"
30
Skipping -4: An age can't be negative.
-1
```

## Failures aren't bugs

`else` only handles expected failures. A bug, like reading past the end of a list, still stops the program, because it's something to fix, not something to handle:

```tide
let scores = []
let first = scores[1] else { 0 }
```

```text title="Output"
Error E205 on line 2, column 20 in main.tide
There is no item 1: the list has 0 items.

  2 | let first = scores[1] else { 0 }
    |                    ^

Hint: The list is empty.
More: tide explain E205
```
