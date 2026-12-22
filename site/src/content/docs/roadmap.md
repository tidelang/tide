---
title: Roadmap
description: What each version of Tide adds.
---

Tide grows in small versions. Each one ships when its goal works end to end.

| Version | What it adds | Done when |
| --- | --- | --- |
| **v0.1 · Foundations** (released) | `let` and `var`, `if` and `else`, loops, functions and closures, interpolation and ranges, named arguments, no hidden conversions, friendly errors and a REPL | FizzBuzz and loops run |
| **v0.2 · Safety** (released) | Values that might be missing, marked with `?` · `match` · errors as values with `else err` · `then` pipelines · records and copies with `with` · `test` blocks · error codes you can look up with `tide explain E201` · `start` and `together` for doing things at once | A small shopping-cart program runs |
| **v0.3 · Types and tools** | A type checker that [finds mistakes before your program runs](../reference/checking/) (ready) · the `tide fmt` [formatter](../reference/formatting/) (ready) · a VS Code extension · `tide explain`, which [describes code in plain English](../reference/explain/) (ready) · challenges in Tidepool, small exercises checked as you go | Mistakes are caught before running |

## Coming soon

- **A better Tidepool:** Tour examples you can edit and run in place.
- **A standard library:** text and list helpers like `split`, `join`, `sort`, `map` and `sum`, then random numbers, files, CSV and JSON, dates, and web requests.

## Later

- **Pulling values out in a `match`:** a case like `Circle(r) => r * r` that checks a record and names its fields.
- **Tide for AI agents:** a guide that lets AI coding tools write correct Tide, so you can ask for a script and read exactly what it does.

What has already changed is in the [changelog](../changelog/).
