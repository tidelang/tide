---
title: Why Tide?
description: The everyday headaches of other languages, and how Tide avoids them.
---

Every rule in Tide exists to fix a real headache from another language. Here are some of them, side by side.

## Decimals that add up

In JavaScript and Python, decimals are stored in binary, which can't hold `0.1` exactly:

```js
0.1 + 0.2          // 0.30000000000000004
0.1 + 0.2 === 0.3  // false
```

Tide's decimals are exact, and they keep their places, so money looks like money:

```tide
print(0.1 + 0.2 == 0.3)
print(4.50 * 2)
```

```text title="Output"
true
9.00
```

## No guessing between types

JavaScript quietly converts between text and numbers, in different directions for different operators:

```js
"5" + 1   // "51"
"5" - 1   // 4
```

Tide never converts on its own. `"5" + 1` is an error that shows how to say what you meant:

```tide
print(int("5") + 1)
print("5" + "1")
```

```text title="Output"
6
51
```

## Division you can predict

In C and Java, and in Python before version 3, `7 / 2` is `3`: dividing two whole numbers throws away the rest. In Tide, `/` always divides exactly, and `//` is there when you want a whole number:

```tide
print(7 / 2)
print(7 // 2)
```

```text title="Output"
3.5
3
```

## Lists that count like people

Most languages start counting at 0, so the first item is `items[0]` and the last is `items[items.length - 1]`. Tide counts from 1, and negative positions count back from the end:

```tide
let items = ["first", "middle", "last"]
print(items[1])
print(items[-1])
```

```text title="Output"
first
last
```

## True means true

JavaScript and Python disagree about which values count as false. An empty list is "falsy" in Python but "truthy" in JavaScript:

```python
if []:            # Python: doesn't run
    print("yes")
```

```js
if ([]) {         // JavaScript: runs
  console.log("yes")
}
```

In Tide, a condition must be a real `true` or `false`, so you say exactly what you're asking:

```tide
let items = []
print(items.is_empty)
print(items.length > 0)
```

```text title="Output"
true
false
```

## One equals sign that compares values

JavaScript has `==` and `===`, and neither compares lists by their contents. Java's `==` on strings compares whether they're the same object, not the same text. Tide has one `==`, and it compares values:

```tide
print([1, 2] == [1, 2])
print("tide" == "ti" + "de")
```

```text title="Output"
true
true
```

## Changing a copy never changes the original

In JavaScript and Python, `b = a` makes a second name for the same list, so changing `b` changes `a`:

```js
const a = [1, 2, 3]
const b = a
b.push(4)
a   // [1, 2, 3, 4]
```

In Tide, every value behaves like a copy:

```tide
var a = [1, 2, 3]
var b = a
b.add(4)
print(a)
```

```text title="Output"
[1, 2, 3]
```

## Whole numbers that never overflow

JavaScript's numbers lose whole-number accuracy past 9,007,199,254,740,991, so `2 ** 53 + 1` comes out as `9007199254740992`. Tide's whole numbers grow as big as they need to:

```tide
let big = 9_007_199_254_740_992 + 1
print(big)
```

```text title="Output"
9007199254740993
```

## Words instead of symbol soup

`&&`, `||` and `!` become `and`, `or` and `not`. There's no keyword to write a function, no parentheses around conditions, and no semicolons:

```tide
let ready = true
let done = false
if ready and not done {
  print("Let's go!")
}
```

```text title="Output"
Let's go!
```

Ready to try it? [Take the tour](../tour/hello/).
