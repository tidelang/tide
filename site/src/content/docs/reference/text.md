---
title: Text
description: Strings, escapes, interpolation and multi-line text.
sidebar:
  order: 4
---

A `String` is written in double quotes. Single quotes aren't strings.

## Interpolation

Every string can hold values: `"Total: {price * qty}"` works out the expression in `{ }` and puts it in the text. Any expression works, including calls and other strings.

## Escapes

| Write | To get |
| --- | --- |
| `\n` | new line |
| `\t` | tab |
| `\"` | double quote |
| `\\` | backslash |
| `\{` | a literal `{` |
| `\}` | a literal `}` (accepted, but a `}` never needs escaping) |

## Multi-line text

`"""` starts text that spans lines:

- Nothing may follow the opening `"""` on its line; the text starts on the next line.
- A closing `"""` on its own line adds no final new line.
- The smallest indentation of the non-blank lines is removed from every line.
- Interpolation and escapes work as usual.

```tide
let name = "Sam"
let note = """
  Dear {name},
    Thanks for the shells.
  """
print(note)
```

```text title="Output"
Dear Sam,
  Thanks for the shells.
```

## Working with text

| Write | Gives |
| --- | --- |
| `a + b` | the two strings joined (both must be strings) |
| `text.length` | the number of characters, counted as people see them: `"👋🏽".length` is `1` |
| `text.is_empty` | `true` if the string is `""` |
| `a == b`, `a < b` | comparison by value; `<` orders by letters ignoring case, with capitals first in a tie |

Strings can hold any text. The text functions `split`, `join`, `trim`, `upper`, `lower`, `capitalize`, `replace`, `starts_with`, `ends_with`, `contains` and `slice` are on the [Built-ins](../built-ins/#text) page.
