---
title: Roadmap
description: What each version of Tide adds.
---

Tide grows in small versions. Each one ships when its goal works end to end.

| Version | What it adds | Done when |
| --- | --- | --- |
| **v0.1 · Foundations** (released) | `let` and `var`, `if` and `else`, loops, functions and closures, interpolation and ranges, named arguments, no hidden conversions, friendly errors and a REPL | FizzBuzz and loops run |
| **v0.2 · Safety** (released) | Values that might be missing, marked with `?` · `match` · errors as values with `else err` · `then` pipelines · records and copies with `with` · `test` blocks · error codes you can look up with `tide explain E201` · `start` and `together` for doing things at once | A small shopping-cart program runs |
| **v0.3 · Types and tools** (released) | A type checker that [finds mistakes before your program runs](../reference/checking/) · the `tide fmt` [formatter](../reference/formatting/) · a VS Code extension (works, not in its store yet) · `tide explain`, which [describes code in plain English](../reference/explain/) · random numbers and reading JSON | Mistakes are caught before running |
| **v0.4 · Everyday scripts** (released) | More list helpers, like `min`, `max`, `reverse` and sorting by a key · `break` and `continue` · parts of lists and text · files · [spreadsheets and data](../reference/data/) · [dates and times](../reference/dates/) · [a guide for AI agents](../start/agents/) | A script turns a CSV file into a report |
| **v0.5 · Learning by doing** (next) | Tour examples you can edit and run in place (ready: [try one](../tour/hello/)) · challenges, small exercises checked as you go (ready in every lesson: [try one](../tour/hello/#challenges)) · the VS Code extension in its store | A learner finishes a Tour lesson and its challenge without leaving the page |

## Later

- **Libraries with `use math`:** today, [`use`](../reference/several-files/) works with your own files.
- **Several files in Tidepool:** there, a program is one file for now.
- **Installing without Node.js:** a download that needs nothing else.
- **More browser testing:** the Chrome check of Tidepool on every change, not only before a release. Then, possibly, automatic checks of Tidepool in Firefox and Safari as well as Chrome, and in older versions of each.
- **More time zone testing:** a guarantee that every change is compared with Temporal, JavaScript's newest date tools.
- **Testing with more AI models:** before each release, fresh Claude agents write small programs with only [the guide](../start/agents/) to help them, and their programs are checked. Later, the same with other companies' models and ones that run on your own computer.

What has already changed is in the [changelog](../changelog/).
