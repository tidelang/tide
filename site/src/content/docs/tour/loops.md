---
title: Loops
description: repeat, while, for … in, and counting with ranges.
sidebar:
  order: 7
---

Tide has four loops, all written in plain words.

## repeat

`repeat` runs a block a set number of times:

```tide
repeat 3 {
  print("Code that flows.")
}
```

```text title="Output"
Code that flows.
Code that flows.
Code that flows.
```

## while

`while` keeps going as long as its condition is true:

```tide
var count = 3
while count > 0 {
  print("{count}...")
  count = count - 1
}
print("Liftoff!")
```

```text title="Output"
3...
2...
1...
Liftoff!
```

## for … in

`for` goes through the items of a list, one at a time:

```tide
for word in ["sea", "glass", "tide"] {
  print(word)
}
```

```text title="Output"
sea
glass
tide
```

Give it a second name to get each item's position too, counting from 1:

```tide
let fruits = ["apple", "banana"]
for fruit, n in fruits {
  print("{n}. {fruit}")
}
```

```text title="Output"
1. apple
2. banana
```

## Counting

Combine `for` with a range to count. `to` includes the last number; `until` stops just before it:

```tide
for i in 1 to 3 {
  print("to: {i}")
}
for i in 1 until 3 {
  print("until: {i}")
}
```

```text title="Output"
to: 1
to: 2
to: 3
until: 1
until: 2
```

## FizzBuzz

A classic first program: count to 15, but say "Fizz" for multiples of 3, "Buzz" for multiples of 5 and "FizzBuzz" for both.

```tide
for n in 1 to 15 {
  let line = if n % 15 == 0 {
    "FizzBuzz"
  } else if n % 3 == 0 {
    "Fizz"
  } else if n % 5 == 0 {
    "Buzz"
  } else {
    "{n}"
  }
  print(line)
}
```

```text title="Output"
1
2
Fizz
4
Buzz
Fizz
7
8
Fizz
Buzz
11
Fizz
13
14
FizzBuzz
```
