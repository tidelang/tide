---
title: Asking questions
description: Read what someone types with input(), and turn text into numbers with int() and decimal().
sidebar:
  order: 16
---

`input` shows a question, waits for someone to type an answer and press Enter, and gives back what they typed as text:

<!-- tide: input Sam -->
```tide
let name = input("What's your name? ")
print("Nice to meet you, {name}!")
```

Typing `Sam` at the question prints:

```text title="Output"
Nice to meet you, Sam!
```

## Numbers from text

What someone types is always text, even when it looks like a number. Tide never turns text into a number on its own, so use `int` for that:

<!-- tide: input 41 -->
```tide
let age = int(input("How old are you? "))
print("Next year you'll be {age + 1}.")
```

Typing `41` prints:

```text title="Output"
Next year you'll be 42.
```

`int` is happy with spaces around the digits, and it also turns a decimal into a whole number by dropping the part after the point:

```tide
print(int("  7  ") * 6)
print(int(9.99))
print(int(-2.5))
```

```text title="Output"
42
9
-2
```

Text that isn't a whole number, like `int("ten")`, is a failure: the next lesson but one shows how to handle it with `else err`. Unhandled, it stops the program with an error that explains why.

## Decimals from text

For a number with a decimal point, like a price, use `decimal`. It keeps the places as they were typed:

<!-- tide: input 4.50 -->
```tide
let price = decimal(input("Price? "))
print("Two cost {price * 2}")
```

Typing `4.50` prints:

```text title="Output"
Two cost 9.00
```

## Guess the number

`random(1 to 10)` chooses a number for you, and `pick` chooses from any list. With `input`, that's enough for a game:

<!-- tide: skip -->
```tide
let secret = random(1 to 10)
var guess = 0
while guess != secret {
  guess = int(input("Your guess? "))
  if guess < secret { print("Higher!") }
  if guess > secret { print("Lower!") }
}
print(pick(["You got it!", "Well done!", "That's the one!"]))
```

Try it in [Tidepool](../../tidepool/): the number is different every time.
