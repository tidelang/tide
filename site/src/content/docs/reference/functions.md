---
title: Functions
description: Definitions, arrows, return, named arguments, defaults and closures.
sidebar:
  order: 9
---

## Defining a function

| Write | Makes |
| --- | --- |
| `add(a, b) = a + b` | a one-line function; its value is the expression |
| `greet(name) { … }` | a function with a block; its value is the last line |
| `x => x * 2` | an arrow with one parameter |
| `(a, b) => a + b` | an arrow with several parameters |
| `() => { … }` | an arrow with no parameters and a block |

A definition is a name, its parameters, then `=` or `{` **on the same line**. A call never has a block after it, so the two can't be confused. A function must be defined before the line that calls it runs.

## Giving back a value

- The value of a function is its last line. A function whose last line gives no value (like a `print` or a loop) gives back `none`.
- `return value` leaves straight away with that value; `return` on its own gives back `none`. `return` outside a function ends the program.
- Functions can call themselves, up to 10,000 calls inside each other. Past that, Tide stops with an error, which usually means the function never reaches the case that stops it.

- A type after the brackets says what a function gives back, and Tide checks it: `add(a: Int, b: Int): Int = a + b`. It's optional, like every [type](../types/).

## Calling

- Values given in order come first, then values given by name, in any order: `resize(photo, keep_ratio: true, width: 800)`.
- Each parameter gets exactly one value. A missing or extra value is an error that shows the parameter list.
- A parameter with a default, `width = 800`, can be left out. Defaults are worked out again on each call and can use earlier parameters: `area(w, h = w)`. Parameters with defaults come after those without.
- Built-ins take names too: `input(prompt: "Age? ")`.

## Arguments are copies

A function gets a copy of each argument and gives back a copy of its result, so it can never change the caller's values. Parameters can't be reassigned: make a `var` copy inside the function instead.

## Functions are values

Functions can be stored in variables and lists, passed to other functions and returned from them. A function made in your program prints as `<function add(a, b)>`, an arrow as `<function(x)>`, and a built-in as `<function upper(text)>`. Built-ins are values like any other function: `map(words, upper)`, `let shout = upper`.

A name your program defines comes before a built-in with the same name, so defining `input(q) = …` replaces `input` for that program.

## Pipelines with then

`value then step` passes the value into the step as its first value, so a line of steps reads top to bottom instead of inside out:

| Step | Means |
| --- | --- |
| `text then trim` | `trim(text)`: a function, called with the value |
| `text then split(",")` | `split(text, ",")`: a call, with the value put in front of its own values |
| `n then x => x * 2` | an arrow, called with the value |

- `then` is the loosest operator: everything on its left is the value, so `a + b then f` passes `a + b`.
- A step is one function or call. Put a pipeline in brackets to use its result: `(text then trim) == ""`.
- A line that starts with `then` continues the line before it, so long pipelines can have one step per line.

```tide
let words = "  The Quick Fox  "
  then trim
  then lower
  then split(" ")
print(words)
```

```text title="Output"
["the", "quick", "fox"]
```

## Closures

A function shares the variables around the place it was defined, instead of copying them. It sees later changes to them, can change outer `var`s, and keeps them alive after the block that made them has finished:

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
print(next())
```

```text title="Output"
2
```

Each call to `make_counter` makes a fresh `count`. This is the one place where Tide shares a value instead of copying it.
