# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

None right now: every gap so far has been settled in the spec. When a new one appears, add a table here with the columns Key, Where, Decision and Why.

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- Keywords reserved now but not built yet: `match`, `type`, `use`, `test`, `then`. Using one gives "isn't supported yet". `start`, `together` and `with` are *not* reserved until v0.2 settles them.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. That matters for built-ins with common names like `sum`, which learners also use for variables.
- Built-ins like `print` aren't values yet (`let p = print` is an error); only functions made in Tide can be stored and passed.
- `return` outside a function ends the program; in the REPL it ends only the code just entered, and the REPL keeps going.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
