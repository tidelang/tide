---
title: Tests
description: Check your code with test blocks and assert, and run them with tide test.
sidebar:
  order: 14
---

A `test` block checks the code next to it. `tide run` skips tests; `tide test` runs the program, then every test, and reports each one:

<!-- tide: test -->
```tide
add(a, b) = a + b

test "adds numbers" {
  assert add(2, 3) == 5
}

test "adds negatives" {
  assert add(-2, -3) == -5
}
```

```text title="Output"
✅ "adds numbers"
✅ "adds negatives"

All 2 tests pass.
```

- `test "name" { … }` goes at the top level of a file. Each test needs its own name, written out in full (no `{…}`).
- `assert check` stops the test if `check` is `false`. It must be a `Bool`.
- A test passes when it gets to the end (or to a `return`) without an error. Any error fails it, and the next test still runs.
- Tests run after the whole program, in the order they're written, and can use the program's functions and values.
- `assert` works outside tests too: a failure stops the program.

## When a test fails

The message shows what the `assert` checked and what each side gave:

<!-- tide: test -->
```tide
is_even(n) = n % 2 == 1

test "4 is even" {
  assert is_even(4) == true
}
```

```text title="Output"
❌ "4 is even"
   Error E220 on line 4, column 3 in main.tide
   assert is_even(4) == true, but is_even(4) gave false.

     4 |   assert is_even(4) == true
       |   ^^^^^^^^^^^^^^^^^^^^^^^^^
   More: tide explain E220

0 of 1 test passes.
```

## tide test

```text
tide test cart.tide
```

| Exit code | Means |
| --- | --- |
| `0` | every test passed |
| `1` | a test failed, the program has an error, or the file has no tests |

### Files stay as they are

`tide test` runs your whole program, so it can read your real files. But anything it writes, adds, renames or deletes only changes in memory, and is forgotten at the end. The program and its tests see those changes as usual. That way you can test as often as you like, and nothing on your computer changes.

When there were changes, the report ends with a reminder:

```text
No files were changed: tide test only pretends to change them. tide run really does.
```
