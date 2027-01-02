---
title: Text
description: Strings, interpolation, escapes and multi-line text.
sidebar:
  order: 4
---

Text in Tide is a `String`, always written in double quotes. Every string can hold values in `{ }`:

```tide
let city = "Lisbon"
let days = 4
print("{days} days in {city}")
```

```text title="Output"
4 days in Lisbon
```

## Joining and measuring

`+` joins two strings. `.length` counts characters the way people see them, and `.is_empty` tells you if there are none:

```tide
let word = "sea" + "glass"
print(word)
print(word.length)
print("".is_empty)
print("👋🏽".length)
```

```text title="Output"
seaglass
8
true
1
```

That last one is a single emoji built from two pieces. Many languages count it as 2 or 4; Tide counts what you see.

## Tidying text

`trim` removes spaces from both ends, and `upper` and `lower` change the case. `capitalize` changes only the first letter. Each gives back new text and leaves the original alone:

```tide
let name = "  Ada Lovelace "
print("[{trim(name)}]")
print(upper("tide"))
print(lower("TIDE"))
print(capitalize("low tide"))
```

```text title="Output"
[Ada Lovelace]
TIDE
tide
Low tide
```

## No silent conversions

`+` won't mix a string with a number, because guessing what you meant is how other languages end up printing `"51"` for `"5" + 1`. Put the number inside the text instead:

```tide
let count = 5
print("Items: {count}")
```

```text title="Output"
Items: 5
```

## Special characters

A backslash writes characters that are hard to type inside quotes:

| Write | To get |
| --- | --- |
| `\n` | a new line |
| `\t` | a tab |
| `\"` | a double quote |
| `\\` | a backslash |
| `\{` | a `{` that isn't a value |

```tide
print("She said \"hi\"")
print("Use \{name} to put a value in text")
```

```text title="Output"
She said "hi"
Use {name} to put a value in text
```

## Text over several lines

Three double quotes start text that runs over several lines. The text starts on the line after the opening `"""`, and the indentation they share is removed:

```tide
let poem = """
  The tide comes in,
  the tide goes out.
  """
print(poem)
```

```text title="Output"
The tide comes in,
the tide goes out.
```
