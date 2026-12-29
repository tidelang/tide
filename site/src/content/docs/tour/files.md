---
title: Files
description: Save text in a file, read it back, and handle one that isn't there.
sidebar:
  order: 20
---

What a program prints is gone when you close the window. To keep something, write it to a file:

```tide
write_file("list.txt", "tea\nmilk")
print(read_file("list.txt"))
```

```text title="Output"
tea
milk
```

`write_file` makes the file, or replaces what was in it. The `\n` starts a new line. To add to the end and keep the rest, use `append_file("list.txt", "\nbread")`.

## Line by line

`read_file` gives all of the text at once. Split it at each new line to go through the lines:

```tide
write_file("scores.txt", "70\n85\n92")

let lines = read_file("scores.txt") then split("\n")
let scores = map(lines, line => int(line))
print(sum(scores))
```

```text title="Output"
247
```

A file only holds text, so `int` turns each line into a number.

## When a file isn't there

A missing file is a failure, so `else` can handle it, as with [any other](../failures/):

```tide
let name = read_file("name.txt") else { "friend" }
print("Hello, {name}!")
```

```text title="Output"
Hello, friend!
```

## Where files live

Paths start in the folder you run `tide` from, and a program can't use files outside that folder. That way, trying someone else's program doesn't put the rest of your computer at risk. [Running programs safely](../../start/safety/) shows how to allow more, and what to check first.

On this page and in [Tidepool](../../tidepool/), a program gets a small pretend folder instead. It's empty at the start of every run, and never touches your computer.
