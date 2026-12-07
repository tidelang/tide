---
name: trace
description: Teach how Tide's implementation handles some Tide code by tracing it through the lexer, parser and interpreter, with real output and file:line references. Use when the user wants to understand or learn the code, asks how something works or why Tide does something ("walk me through", "how does interpolation work", "trace this").
argument-hint: <Tide code or a feature, e.g. "print(1 + 2 * 3)">
---

# Trace Tide code through the implementation

The owner is learning how programming languages work from this code. The goal is understanding: don't edit any files.

1. **Pick a tiny snippet.** Use `$ARGUMENTS`. If it names a feature rather than code, write the smallest snippet that uses it.
2. **Show each stage's real output**, not a description of it:
   - Tokens: `npm run inspect -- tokens "<code>"`
   - Tree: `npm run inspect -- ast "<code>"`
   - Result: run it from a scratch file outside the repo with `npm run dev -- run <file>`
3. **Walk one path through the code.** For each stage, name the functions involved with `file:line` (search for them; don't trust remembered line numbers), what decision each makes, and why, linking to the spec rule where there is one. Follow the path this snippet takes, not every branch.
4. **End with something hands-on**, for example:
   - a conditional breakpoint in `execute` in `src/interpreter.ts` with `stmt.span.line === N`, run with the "Tide: run the open .tide file" debug configuration
   - a one-line change to try, and which test will fail when they make it

A short guided path with real output beats an essay.
