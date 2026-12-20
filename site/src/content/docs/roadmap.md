---
title: Roadmap
description: What each version of Tide adds.
---

Tide grows in small versions. Each one ships when its goal works end to end.

| Version | What it adds | Done when |
| --- | --- | --- |
| **v0.1 · Foundations** (released) | `let` and `var`, `if` and `else`, loops, functions and closures, interpolation and ranges, named arguments, no hidden conversions, friendly errors and a REPL | FizzBuzz and loops run |
| **v0.2 · Safety** | Values that might be missing, marked with `?` · `match` · errors as values with `else err` · records and copies with `with` · `test` blocks · `start` and `together` for doing things at once | A small shopping-cart program runs |
| **v0.3 · Types and tools** | A type checker that runs before your program · `then` pipelines · the `tide fmt` formatter · a VS Code extension · `tide explain`, which describes code in plain English | Mistakes are caught before running |

## Coming soon

- **A better Tidepool:** syntax highlighting as you type, and Tour examples you can edit and run in place.
- **A standard library:** text and list helpers like `split`, `join`, `sort`, `map` and `sum`, then random numbers, files, CSV and JSON, dates, and web requests.

What has already changed is in the [changelog](../changelog/).
