# Decisions the spec doesn't cover yet

When the spec (`docs/tide-language-spec.md`) is silent, the code picks the simplest option and marks the spot with `// SPEC-GAP: <key> — <explanation>`. Every key is listed here. `tests/docs.test.ts` fails if a key in the code is missing from this table, or if a key here no longer appears in the code.

**When a gap is settled:** update the spec, change the code to match, remove the `SPEC-GAP` comment and delete its row here.

| Key | Where | Decision | Why |
| --- | --- | --- | --- |
| `loop-exits` | `src/parser.ts` | `break` leaves the innermost loop and `continue` goes on to its next round. Outside a loop, in a function inside one, or in a `together` loop, they're an error before the program runs (`E125`) | The rule most languages share. A function may be called from anywhere, and the rounds of `together` run at once, so neither has a "next round" |
| `replace-all` | `src/builtins.ts` | `replace(text, old, new)` replaces every match, as plain text. An empty `old` is an error | Replacing only the first surprises JavaScript learners. "Nothing" is found between all characters, which nobody means |
| `slice` | `src/builtins.ts` | `slice(value, first, last)` takes part of a List or a String. Positions count as in `items[…]`, both ends are included, `last` can be left out, and asking for too much gives what there is. Position 0 is an error | One function for both. Including both ends matches `1 to 3`, and "the first 10" should work on a list of 3 |
| `find-none` | `src/builtins.ts` | `find(items, fn)` gives the first item that fits, or `none` | Like a missing map key, so `??` gives a fallback |
| `list-positions` | `src/interpreter.ts` | `items.insert_at(position, item)` puts the item *at* that position (up to one past the end), and `items.remove_at(position)` takes one out. Both need a `var` and give `none`; a position that isn't there is an error | The names say it's a position, so `remove_at(2)` can't be read as "remove the value 2" |
| `file-text` | `src/builtins.ts` | Files are UTF-8 text, and `read_file` turns Windows line endings into `\n`. Anything else is a failure (`E228`) | Otherwise an unseen `\r` stays on the end of every line on Windows |
| `file-writes` | `src/builtins.ts` | `write_file` replaces what was in the file and makes missing folders; `rename_file` moves a file, and fails if the new name is taken. Nothing deletes a file | Saving again is the usual reason to write. Losing another file to a rename is never what's meant |
| `folder-names` | `src/builtins.ts` | `list_folder(path)` gives names in order, hidden files too, and a folder's name ends with `/`. Without `path`, it lists the folder `tide` is run from | Systems list folders in different orders. The `/` tells folders apart with nothing new to learn |
| `file-limit` | `src/builtins.ts` | A path outside the allowed folders is a plain error (`E229`), so `else` doesn't catch it. Links are followed before checking | Hiding it with `else` would leave the person running the program unaware that it tried |
| `arguments` | `src/builtins.ts` | `arguments()` gives the words after the program's name as a list of Strings. Options for `tide` itself come before the file | Text from outside is always a String, as with `input()`. Words meant for a program can't give it more access |

## Other choices worth knowing (inside the spec, but not obvious)

- `else` must be on the same line as the `}` before it. This follows directly from "a new line ends a statement" and gets a friendly error.
- `use` is a keyword already, though imports aren't built yet: using it gives "isn't supported yet". That way no program can use it as a name and break later.
- A program's own names come before built-ins: `input(q) = …` replaces `input`, and `let print = 5` makes `print(…)` an error that says the built-in is hidden. That matters for built-ins with common names like `sum`, which learners also use for variables.
- `return` outside a function ends the program; in the REPL it ends only the code just entered, and the REPL keeps going.
- Comparisons can't be chained (`a < b < c` is an error with a hint), since languages disagree on what it means.
