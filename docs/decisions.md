# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

| Key | Where | Decision | Why |
| --- | --- | --- | --- |
| `capitalize` | `src/builtins.ts` | `capitalize(text)` makes the first character a capital and leaves the rest alone, so `"mcKay"` gives `"McKay"`. Text that starts with a space or a digit stays as it is | The spec only has `upper` and `lower`, for all of a text. Python's version also makes the rest small, which would spoil names like McKay and NASA; `lower` first does that when it's wanted |

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- `use math` gives "only works with files": a bare name is kept for libraries, so programs written today keep working if those arrive.
- `use` gives code, not data, so it doesn't close the web to a program (the owner's choice). The other answer would have made every program in several files need `--allow-web` to `fetch`. What that leaves open is in `docs/security.md`.
- In a `match` case, a bare name inside `Circle(…)` is new, and one on its own is a value to compare with. A name there can't mean "compare with this", so write the check in the case's block.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. That matters for built-ins with common names like `sum`, which learners also use for variables.
- `return` outside a function ends the program; in the REPL it ends only the code just entered, and the REPL keeps going.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
