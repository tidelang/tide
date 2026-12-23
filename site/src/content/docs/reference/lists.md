---
title: Lists
description: Positions starting at 1, changing lists, ranges and joining.
sidebar:
  order: 5
---

A `List` holds values in order: `[1, 2, 3]`. Items can be any values, including other lists, and needn't be the same type. `[]` is the empty list.

## Positions

| Write | Gives |
| --- | --- |
| `items[1]` | the first item |
| `items[2]` | the second item |
| `items[-1]` | the last item |
| `items[-2]` | the one before the last |
| `items[0]` | an error, with a hint that lists start at 1 |
| `items.first`, `items.last` | the first or last item, or `none` if the list is empty |

Asking for a position past the end is an error too. `.first` and `.last` are for lists that may be empty: `scores.last ?? 0` gives a fallback.

```tide
let scores = [70, 85, 92]
print(scores.first)
print(scores.last)
print([].last ?? 0)
```

```text title="Output"
70
92
0
```

## Facts and changes

| Write | Does |
| --- | --- |
| `items.length` | the number of items |
| `items.is_empty` | `true` if there are no items |
| `items.add(x)` | puts `x` on the end (the list must be a `var`) |
| `items.insert_at(i, x)` | puts `x` at position `i`, moving the items from there on along by one (the list must be a `var`) |
| `items.remove_at(i)` | takes out the item at position `i` (the list must be a `var`) |
| `items[i] = x` | replaces item `i` (the list must be a `var`) |
| `a + b` | a new list with the items of `a`, then those of `b` |

```tide
var grid = [[1, 2], [3, 4]]
grid[2][1] = 30
grid.add([5, 6])
print(grid)
print(grid[2][1])
print(grid.length)
```

```text title="Output"
[[1, 2], [30, 4], [5, 6]]
30
3
```

Positions count from the end with a minus here too: `items.remove_at(-1)` takes out the last item. To take items out by what they are, keep the others: `filter(items, x => x != "tea")`.

```tide
var line = ["Ana", "Sam", "Kim"]
line.insert_at(2, "Lee")
print(line)
line.remove_at(-1)
print(line)
```

```text title="Output"
["Ana", "Lee", "Sam", "Kim"]
["Ana", "Lee", "Sam"]
```

## Ranges

| Write | Gives |
| --- | --- |
| `1 to 5` | `[1, 2, 3, 4, 5]`: includes the end |
| `1 until 5` | `[1, 2, 3, 4]`: stops before the end |
| `5 to 1` | `[]`: ranges only count up |

A range used anywhere except a `for` loop makes a list, which can have at most 1,000,000 numbers, so a typo like `1 to 1_000_000_000` stops with an error instead of freezing. A `for` loop counts through a range without building the list, so it has no limit.

## List functions

`sort`, `reverse`, `min`, `max`, `sum`, `contains`, `slice`, `find`, `map`, `filter`, `split` and `join` are on the [Built-ins](../built-ins/#lists) page. Each gives back a new value and never changes the list it's given.

## Copies

Storing a list anywhere (a variable, another list, an argument) stores a copy. Changing a copy never changes the original, and a list made with `let` can't change at all.
