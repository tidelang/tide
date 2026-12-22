---
title: Closures
description: Functions remember the variables around them.
sidebar:
  order: 10
---

A function can use the variables around the place it was written, and change them if they were made with `var`:

```tide
var score = 0
add_points(points) {
  score = score + points
}
add_points(10)
add_points(5)
print("Score: {score}")
```

```text title="Output"
Score: 15
```

This is the one place Tide shares a value instead of copying it: the function and the code around it see the same `score`.

## Functions that remember

A function made inside another function keeps that call's variables, even after the call has finished. Each call makes a fresh set, so each counter below counts on its own:

```tide
make_counter() {
  var count = 0
  () => {
    count = count + 1
    count
  }
}
let next = make_counter()
next()
next()
print("Counter: {next()}")

let other = make_counter()
print("Other: {other()}")
```

```text title="Output"
Counter: 3
Other: 1
```

A function that remembers the variables around it is called a *closure*.

## Closures in loops

Every time round a loop gets its own fresh loop variable, so a closure made in a loop keeps that round's value:

```tide
var sayers = []
for i in 1 to 3 {
  sayers.add(() => "Number {i}!")
}
for say in sayers {
  print(say())
}
```

```text title="Output"
Number 1!
Number 2!
Number 3!
```

In older JavaScript, all three would say "Number 4!". In Tide, each one remembers its own number.
