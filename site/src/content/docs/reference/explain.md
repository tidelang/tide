---
title: Explaining code
description: See what any line of Tide does in plain English with tide explain.
sidebar:
  order: 20
---

`tide explain` says what code does in plain English. It's handy for reading someone else's program, or for checking that a line does what you meant.

Say `cart.tide` holds this program:

```tide
type Item { name, price, qty = 1 }
let cart = [Item("Tea", 3), Item("Cake", 4, qty: 2)]

total(items) = items then map(i => i.price * i.qty) then sum
if total(cart) > 10 { print("Free delivery") }
```

```text title="Output"
Free delivery
```

Put a line's number after the file's name to explain that line:

```sh
tide explain cart.tide:4
```

```text
total(items) = items then map(i => i.price * i.qty) then sum

Defines a function named total that takes items.
It multiplies each item's price by its qty,
then adds those together and returns the sum.
```

Leave the number out, `tide explain cart.tide`, to explain every line.

In [Tidepool](../../tidepool/), put the cursor on a line and press **Explain**. Select several lines to explain them all.

## How it reads

- **A line that starts a block,** like `if ready {` or `for x in items {`, explains only itself. The lines inside have their own explanations.
- **Round brackets** show what belongs together: `(a + b) * c` is "(a plus b) times c".
- **`{…}` in text** is explained after the sentence: what each one is replaced with.
- **A line that's part of something longer** says so, and a `}` says which line it closes.
- **When only running the program would tell,** it gives both answers. `for x in things` goes through items if `things` is a list, and keys if it's a map.

## Good to know

- It explains the code without running it, so nothing is printed, asked or fetched.
- There's no AI in it, and it doesn't need the internet. Tide has to understand a program to run it, and this is that same understanding put into words.
- It says *what* the code does. *Why* is a good thing to put in a comment.
- A program with a mistake in it shows the error instead, like `tide run` does.

`tide explain` also explains [error codes](../../errors/): `tide explain E201`.
