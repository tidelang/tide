---
title: Formatting
description: Tidy your code into Tide's one official style with tide fmt.
sidebar:
  order: 19
---

`tide fmt` tidies a program: the spacing, the indenting and the blank lines. It changes how the code looks, never what it does.

```sh
tide fmt cart.tide
```

It turns this:

```text
total(prices)=prices then sum
let cart=[ 4.50,2.25 ]


if total( cart )>5{
print("Free delivery")   # over 5
}
```

into this, and saves the file:

```tide
total(prices) = prices then sum
let cart = [4.50, 2.25]

if total(cart) > 5 {
  print("Free delivery") # over 5
}
```

```text title="Output"
Free delivery
```

There are no settings. Every Tide program can look the same, so there's nothing to argue about and one less thing to think about.

## The style

| What | How |
| --- | --- |
| Indenting | Two spaces inside each `{ }`, `[ ]` or `( )` that runs over several lines, and for the rest of a long statement |
| Operators | One space on each side: `a + b`, `x => x * 2`. A minus sign stays with its number: `-5` |
| Commas and colons | A space after, none before: `greet("Sam", greeting: "Hi")` |
| Brackets | No spaces just inside `( )` and `[ ]`, one just inside `{ }` |
| Blank lines | At most one in a row, and none at the start or end of a block or the file |
| Comments | One space after the code. On neighbouring lines, they line up |

## What it leaves alone

- **Your line breaks.** It never splits a long line or joins short ones.
- **The words in your comments,** and everything inside quotes, `{…}` included.
- **Names.** Tide's style is `snake_case` for names and `PascalCase` for types, but renaming is up to you.
- **Files with a mistake in them.** It shows the error, like `tide run` does, and doesn't change the file.

## Several files

Give it as many files as you like: `tide fmt cart.tide shop.tide`. In most terminals, `tide fmt *.tide` tidies every Tide file in the folder.

| Exit code | Means |
| --- | --- |
| `0` | every file is tidy now |
| `1` | a file couldn't be read, has a mistake in it, or couldn't be saved |

## Only checking

`tide fmt --check` changes nothing. It says which files aren't tidy, so a script can stop when one isn't:

```sh
tide fmt --check *.tide
```

```text
cart.tide is already tidy.
shop.tide isn't tidy. To tidy it, run: tide fmt shop.tide
```

The exit code is `0` if every file is tidy, and `1` if one isn't, couldn't be read or has a mistake in it.
