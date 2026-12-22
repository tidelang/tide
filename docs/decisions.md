# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

There are no open gaps right now: every one marked so far is settled in the spec. For a new one, add a table here with a row for it:

```
| Key | Where | Decision | Why |
| --- | --- | --- | --- |
```

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- `use` is a keyword already, though imports aren't built yet: using it gives "isn't supported yet". That way no program can use it as a name and break later.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. That matters for built-ins with common names like `sum`, which learners also use for variables.
- `return` outside a function ends the program; in the REPL it ends only the code just entered, and the REPL keeps going.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
