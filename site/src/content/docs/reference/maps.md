---
title: Maps and missing values
description: Looking values up by key, none for a missing key, and ?? for a fallback.
sidebar:
  order: 6
---

A `Map` holds values looked up by key: `["Sam": 30, "Ana": 28]`. It uses square brackets like a list, with `key: value` for each item. `[:]` is the empty map. Keys are `String`s or `Int`s; `1` and `"1"` are different keys.

```tide
var ages = ["Sam": 30, "Ana": 28]
ages["Kim"] = 41
print(ages["Sam"])
print(ages["Bo"])
print(ages)
```

```text title="Output"
30
none
["Sam": 30, "Ana": 28, "Kim": 41]
```

| Write | Gives |
| --- | --- |
| `ages["Sam"]` | the value for `"Sam"`, or `none` if there's no such key |
| `ages["Sam"] = 31` | adds the key, or changes its value (only for `var`) |
| `ages.has("Sam")` | `true` if the key is there |
| `ages.remove("Sam")` | takes the key out, if it's there (only for `var`) |
| `ages.length`, `ages.is_empty` | how many keys, and whether there are none |
| `ages.keys`, `ages.values` | lists of the keys and of the values, in order |

- A map keeps its keys in the order they were added, for printing and loops.
- Like every value, a map is a copy: changing one never changes another.
- A key can be in a map once; a map written with the same key twice is an error.

## Loops

`for key in map` goes through the keys; `for key, value in map` gives each value too:

```tide
let prices = ["tea": 3, "cake": 5]
for item, price in prices {
  print("{item}: {price}")
}
```

```text title="Output"
tea: 3
cake: 5
```

## Missing values: ??

A missing key gives `none`, and `none` can't be added, compared or read from. `??` gives a fallback instead: `a ?? b` is `a`, or `b` when `a` is `none`. `b` is only worked out when it's needed.

```tide
var counts: Map = [:]
for word in ["sea", "sun", "sea"] {
  counts[word] = (counts[word] ?? 0) + 1
}
print(counts)
```

```text title="Output"
["sea": 2, "sun": 1]
```

`??` goes after arithmetic and before comparisons: `count ?? 0 == 0` means `(count ?? 0) == 0`. Only `none` counts as missing; `false`, `0` and `""` are values. To say a variable or parameter may hold `none`, add `?` to its type: `var nickname: String? = none` (see [Types](../types/)).
