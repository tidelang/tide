---
title: Hello, Tide
description: Print things, put values inside text, and write comments.
sidebar:
  order: 1
---

Every program starts somewhere. In Tide, `print` shows one value on its own line:

```tide
print("Hello, Tide!")
print(42)
```

```text title="Output"
Hello, Tide!
42
```

Every example in this Tour is yours to change: click in the code, edit it and press **Run**. **Reset** puts the lesson's code back.

## Values inside text

Put any value inside a string with `{ }`. Tide works out what's inside the braces and puts it in the text:

```tide
let name = "Sam"
let apples = 3
print("{name} has {apples} apples.")
print("Next week: {apples * 2} apples.")
```

```text title="Output"
Sam has 3 apples.
Next week: 6 apples.
```

`print` takes exactly one value, so this is how you show several things at once. To show a brace itself, write `\{`.

## Comments

A `#` starts a comment: Tide ignores the rest of the line. Use comments to explain *why* the code does something.

```tide
# Greet everyone in the room.
print("Hi, all!") # comments can go at the end of a line too
```

```text title="Output"
Hi, all!
```

A comment that starts with `##` is a doc comment, used to describe the function or value below it.

## One statement per line

There are no semicolons: a new line ends a statement. A line that obviously isn't finished, because it ends with an operator like `+`, a comma or an open bracket, carries on to the next line:

```tide
let total = 1 +
  2 +
  3
print(total)
```

```text title="Output"
6
```
