---
title: Testing your code
description: Write test blocks that check your functions, and run them with tide test.
sidebar:
  order: 18
---

How do you know a function works? You try it. A `test` block writes that try down, so it can run again whenever the code changes:

<!-- tide: test -->
```tide
total(prices) = prices then sum

test "adds up the prices" {
  assert total([4.50, 2.25]) == 6.75
}

test "an empty list costs nothing" {
  assert total([]) == 0
}
```

```text title="Output"
✅ "adds up the prices"
✅ "an empty list costs nothing"

All 2 tests pass.
```

`assert` checks that something is `true`. Run the tests with:

```text
tide test cart.tide
```

`tide run` skips tests, so they can sit right next to the code they check.

## A failing test

When a test fails, Tide shows what it checked and what it got. Here `grade` forgot that 90 is an A:

<!-- tide: test -->
```tide
grade(score) {
  match score {
    91 to 100 => "A"
    _ => "Keep going!"
  }
}

test "90 is an A" {
  assert grade(90) == "A"
}
```

```text title="Output"
❌ "90 is an A"
   Error E220 on line 9, column 3 in main.tide
   assert grade(90) == "A", but grade(90) gave "Keep going!".

     9 |   assert grade(90) == "A"
       |   ^^^^^^^^^^^^^^^^^^^^^^^
   More: tide explain E220

0 of 1 test passes.
```

Change `91` to `90`, and the test passes. Every test that passes is a mistake that can't sneak back in.
