---
title: Syntax
description: Comments, statements and new lines, names, blocks and keywords.
sidebar:
  order: 1
---

## Comments

| Write | Means |
| --- | --- |
| `# text` | A comment: ignored to the end of the line |
| `## text` | A doc comment, describing the function or value below it |

`//` is whole-number division, never a comment.

## Statements and new lines

A new line ends a statement; there are no semicolons. A line carries on to the next one when:

- it ends with an operator (`+`, `==`, `=`, `=>`, …), a comma, an open bracket, or `and`, `or`, `not`;
- the next line starts with `and`, `or`, `then` or `.`;
- it's inside `( )` or `[ ]`, which never end a statement, so long lists and calls can wrap freely.

```tide
let ready = true
let total = [
  1,
  2,
  3,
]
if ready
  and total.length == 3 {
  print("All set")
}
```

```text title="Output"
All set
```

Trailing commas are allowed in lists, calls and parameter lists.

## Blocks

Braces make a block: `if ready { … }`. The `{` goes on the same line as what it belongs to. There are no parentheses around conditions. A block's last line is its value.

## Names

Names use ASCII letters, digits and `_`, and can't start with a digit. The style is `snake_case`: `total_price`, `max_score`. Making the same name twice in one block is an error; an inner block may reuse a name from an outer one.

## Numbers

Write `1_000_000` to make long numbers readable; the underscores are ignored. A number with a point is a `Decimal`: `4.50`.

## Keywords

These words have a special meaning and can't be used as names:

`and` `assert` `break` `continue` `else` `false` `for` `if` `in` `let` `match` `none` `not` `or` `repeat` `return` `start` `test` `then` `to` `together` `true` `type` `until` `use` `var` `while` `with`

`use` is reserved for a feature coming in a later version.

## Hidden characters

The invisible Unicode characters that change text direction (U+202A–U+202E and U+2066–U+2069) are an error anywhere in a program, even in comments and strings. They can make code look different from what it really does.
