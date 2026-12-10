# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

| Key | Where | Decision | Why |
| --- | --- | --- | --- |
| `remainder-operator` | `src/operators.ts` | `%` gives the remainder, rounding down like `//`, so the result has the sign of the right side (`-7 % 3` is `2`) | The v0.1 done-line is "FizzBuzz runs", which needs a remainder |
| `floor-division` | `src/operators.ts` | `//` rounds toward minus infinity (`-7 // 2` is `-4`), and always returns an Int, even for Decimals (`7.5 // 2` is `3`) | Matches Python; "gives a whole number" suggests Int |
| `not-equals` | `src/operators.ts` | `!=` exists | `not a == b` reads poorly; every other language has it |
| `int-decimal-mixing` | `src/operators.ts` | Int and Decimal mix in arithmetic and give a Decimal (`2 * 1.5` is `3`) | Not the text-vs-number conversion the spec forbids; the tour multiplies a Decimal price by an Int qty |
| `mixed-equality` | `src/values.ts` | `2 == 2.0` is true; values of other different types are simply unequal (`"5" == 5` is `false`, not an error) | Comparing with `none` must work; `false` is unsurprising |
| `string-ordering` | `src/operators.ts` | `<` `>` work on two Strings, by Unicode code order | Sorting names is common; mixed types are still an error |
| `joining-with-plus` | `src/operators.ts` | `+` joins two Strings or two Lists | Natural, and still never mixes types |
| `decimal-trailing-zeros` | `src/values.ts` | Decimals don't keep trailing zeros: `4.50 + 4.50` prints `9`, not the `9.00` the tour shows | decimal.js doesn't track scale; settle when the tour becomes a test (v0.2) |
| `list-display` | `src/values.ts` | Strings inside a printed list are quoted: `["a", "b"]` | Unambiguous, and valid Tide code |
| `newlines-in-brackets` | `src/lexer.ts` | New lines inside `( )` and `[ ]` are ignored; inside `{ }` they still end statements | Lets `]` sit on its own line without a trailing comma |
| `multiline-indent` | `src/lexer.ts` | `"""` text starts on the next line; a closing `"""` on its own line adds no final newline; the smallest indentation of non-blank lines is removed | The spec says "indentation trimmed" without details; this matches Swift and Kotlin's `trimIndent` |
| `escape-close-brace` | `src/lexer.ts` | `\}` is accepted as well as `\{` | Symmetry; a bare `}` in a string is also fine |
| `ascii-names` | `src/lexer.ts` | Names use ASCII letters, digits and `_` | Simplest; Unicode names can come later |
| `redeclare` | `src/interpreter.ts` | Making the same name twice in one block is an error; an inner block may reuse a name; the REPL allows retyping | "Loud, early errors", but the REPL must stay pleasant |
| `loop-variables-frozen` | `src/interpreter.ts` | `for` loop variables behave like `let` | Changing them would do nothing useful; make a `var` copy instead |
| `range-values` | `src/interpreter.ts` | `1 to 10` only works in a `for` loop for now; elsewhere it's an error with a hint | The spec doesn't say what a range is as a value (a List? its own type?) |
| `input-at-end` | `src/interpreter.ts` | `input()` after the input has ended is an error | Becomes a handleable error with `else err` in v0.2 |
| `closures-share-variables` | `src/interpreter.ts` | A function holds on to the variables around its definition, not copies: it sees later changes and can change outer `var`s. Copying a function (`let b = a`) shares those variables | Owner's choice (2026-12-07), like Swift and JavaScript, so `add_point()` and `make_counter()` work as learners expect. Belongs in the spec's Core semantics |
| `parameters-frozen` | `src/interpreter.ts` | Parameters behave like `let`; changing one is an error suggesting a `var` copy or returning the new value | Parameters are copies, so a change could never reach the caller; an error beats a change that silently vanishes |
| `recursion-limit` | `src/interpreter.ts` | More than 10,000 function calls inside each other stops with a friendly error | The spec says too-deep recursion stops but not how deep; Python's 1,000 is tight for learners' recursive exercises |
| `top-level-return` | `src/parser.ts` | `return` outside a function is a parse error | The tour uses `return` at the top level inside `else err` to stop the program; settle that with errors-as-values in v0.2 |
| `arrow-block-body` | `src/parser.ts` | An arrow's body can be a block: `x => { … }` | The spec only shows `x => expression`; closures that keep state (`make_counter`) need several lines |
| `function-display` | `src/values.ts` | A function prints as `<function add(a, b)>`; an arrow as `<function(x)>` | Shows what a learner needs to call it |
| `function-equality` | `src/values.ts` | Two functions are `==` only if they are the same function (`let f = add` then `f == add`) | Comparing what two functions do is impossible in general |

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- Keywords reserved now but not built yet: `match`, `type`, `use`, `test`, `then`. Using one gives "isn't supported yet". `start`, `together` and `with` are *not* reserved until v0.2 settles them.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. The standard library will add common names like `sum`, which learners also use for variables.
- Built-ins like `print` aren't values yet (`let p = print` is an error); only functions made in Tide can be stored and passed.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
