# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

| Key | Where | Decision | Why |
| --- | --- | --- | --- |
| `forgiving-highlighter` | `src/highlight.ts` | Tidepool colours code with its own forgiving reader that shares the lexer's keywords and rules, not with the lexer itself; a test keeps the two in agreement | The spec says Tidepool highlights with Tide's own lexer, but the lexer stops at the first error, and code being typed almost always has one. Settle by updating that sentence in the spec, or by giving the lexer a mode that keeps going after errors |
| `input-at-end` | `src/interpreter.ts` | `input()` after the input has ended is an error that stops the program | Settle in v0.2: make it an expected failure handled with `else err` (see "Waiting for v0.2" in `status.md`) |
| `int-failure` | `src/interpreter.ts` | `int("abc")` stops the program with an error | Settle in v0.2: the spec's `int(text) else err` makes it an expected failure (see "Waiting for v0.2" in `status.md`) |
| `top-level-return` | `src/parser.ts` | `return` outside a function is a parse error | Settle in v0.2: the tour uses `return` at the top level inside `else err` to stop the program (see "Waiting for v0.2" in `status.md`) |

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- Keywords reserved now but not built yet: `match`, `type`, `use`, `test`, `then`. Using one gives "isn't supported yet". `start`, `together` and `with` are *not* reserved until v0.2 settles them.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. The standard library will add common names like `sum`, which learners also use for variables.
- Built-ins like `print` aren't values yet (`let p = print` is an error); only functions made in Tide can be stored and passed.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
