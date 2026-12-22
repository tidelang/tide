---
title: Maps and missing values
description: Look things up by name with a map, and give a fallback when something is missing.
sidebar:
  order: 14
---

A list finds things by position. A map finds them by a key, like a name. It uses square brackets too, with a key and a colon in front of each value:

```tide
let ages = ["Sam": 30, "Ana": 28]
print(ages["Ana"])
```

```text title="Output"
28
```

Make the map with `var` to add or change keys:

```tide
var ages = ["Sam": 30, "Ana": 28]
ages["Kim"] = 41
ages["Sam"] = 31
print(ages)
```

```text title="Output"
["Sam": 31, "Ana": 28, "Kim": 41]
```

## Going through a map

Give a `for` loop two names to get each key and its value, in the order they were added:

```tide
let prices = ["tea": 3, "cake": 5]
for item, price in prices {
  print("{item} costs {price}")
}
```

```text title="Output"
tea costs 3
cake costs 5
```

## When a key is missing

Looking up a key that isn't there gives `none`, Tide's word for "no value". Using `none` as if it were a number is an error:

```tide
let stock = ["apples": 4]
print(stock["plums"] + 1)
```

```text title="Output"
Error E202 on line 2, column 22 in main.tide
Can't add none and an Int.

  2 | print(stock["plums"] + 1)
    |                      ^

Hint: none means there's no value here. To use a fallback when a value is missing, use ??, like: count ?? 0
More: tide explain E202
```

`??` gives a fallback. `a ?? b` is `a`, unless `a` is `none`; then it's `b`:

```tide
let stock = ["apples": 4]
print(stock["plums"] ?? 0)
print(stock["apples"] ?? 0)
```

```text title="Output"
0
4
```

That makes counting easy. A word seen for the first time starts at 0:

```tide
var counts: Map = [:]
for word in split("the cat and the hat") {
  counts[word] = (counts[word] ?? 0) + 1
}
print(counts)
```

```text title="Output"
["the": 2, "cat": 1, "and": 1, "hat": 1]
```

## Saying a value may be missing

A `?` after a type means "this, or `none`". Without it, `none` is an error:

```tide
var nickname: String? = none
print("Hi, {nickname ?? "friend"}!")
nickname = "Sam"
print("Hi, {nickname ?? "friend"}!")
```

```text title="Output"
Hi, friend!
Hi, Sam!
```
