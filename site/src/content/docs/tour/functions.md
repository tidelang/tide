---
title: Functions
description: Write functions without a keyword, return the last line, and pass functions around.
sidebar:
  order: 8
---

A function is a name, its parameters in brackets, then `=` and what it gives back. There's no `function` or `def` keyword to remember:

```tide
add(a, b) = a + b
square(n) = n * n

print(add(2, 3))
print(square(12))
```

```text title="Output"
5
144
```

## Longer functions

When a function needs several lines, use `{ }` instead of `=`. Its last line is the value it gives back, so there's no `return` to forget:

```tide
greet(name) {
  let message = "Hi, {name}!"
  message
}
print(greet("Sam"))
```

```text title="Output"
Hi, Sam!
```

The `{` has to be on the same line as the name. A function that only does something, like printing, gives back `none`.

## Leaving early

`return` leaves a function straight away with a value:

```tide
describe(n) {
  if n < 0 {
    return "negative"
  }
  if n == 0 {
    return "zero"
  }
  "positive"
}
print(describe(-5))
print(describe(0))
print(describe(7))
```

```text title="Output"
negative
zero
positive
```

## Functions that call themselves

A function can call itself, which is handy for problems built out of smaller copies of themselves:

```tide
factorial(n) = if n <= 1 { 1 } else { n * factorial(n - 1) }
print(factorial(20))
```

```text title="Output"
2432902008176640000
```

## Quick functions with an arrow

An arrow makes a function without a name. Put it in a variable, or hand it straight to another function:

```tide
let double = x => x * 2
let area = (width, height) => width * height
print(double(21))
print(area(3, 4))
```

```text title="Output"
42
12
```

## Functions are values

A function can be stored, passed to another function and returned, like any other value:

```tide
twice(f, x) = f(f(x))
let double = x => x * 2
print(twice(double, 5))
print(twice(n => n + 10, 1))
print(twice)
```

```text title="Output"
20
21
<function twice(f, x)>
```

## Doing something to every item

`map` runs a function on every item of a list and collects the answers. `filter` keeps the items the function says `true` for:

```tide
let prices = [4, 10, 25]
print(map(prices, p => p * 2))
print(filter(prices, p => p > 5))
```

```text title="Output"
[8, 20, 50]
[10, 25]
```

Built-in functions are values too, so you can pass one straight in:

```tide
print(map(["sea", "glass"], upper))
```

```text title="Output"
["SEA", "GLASS"]
```

`sort` can take a function too. It says what to sort each item by:

```tide
let words = ["seaweed", "fig", "coral"]
print(sort(words, by: w => w.length))
print(sort(words, by: w => w.length, largest_first: true))
```

```text title="Output"
["fig", "coral", "seaweed"]
["seaweed", "coral", "fig"]
```

## Arguments are copies

A function gets its own copy of every argument, so it can never change yours by accident. Parameters can't be reassigned either; make a `var` copy when you need to change one:

```tide
with_extra(items) {
  var copy = items
  copy.add("extra")
  copy
}
let mine = ["a", "b"]
print(with_extra(mine))
print(mine)
```

```text title="Output"
["a", "b", "extra"]
["a", "b"]
```
