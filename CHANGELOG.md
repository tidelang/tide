# Changelog

What changed in each version, newest first. Add to **Unreleased** with every change; when releasing, rename it to the version number (`tests/docs.test.ts` checks the current version has an entry).

## Unreleased

- Text and list functions, the start of the standard library: `split`, `join`, `trim`, `upper`, `lower`, `sort`, `sum`, `map` and `filter`. Each takes the value it works on first and gives back a new value, never changing the one it was given. `split(text)` finds the words, and `split(text, "")` gives the characters.
- `decimal(value)` turns text like `"4.50"` into a Decimal, keeping the places typed, to go with `int()`.
- An error about a built-in's value now underlines that value, not the whole call: `int(typed)` points at `typed`.
- Text now compares ignoring case, in `<` and `sort`: `"adam" < "Zoe"` is `true`, and case only breaks ties (`"Apple" < "apple"`). Before, every capital came before every small letter.
- `return` outside a function ends the program quietly, instead of being an error. The spec's tour uses it to stop after a mistake.
- The spec now settles every open spec gap: the text and list functions, `decimal()`, text order, top-level `return`, and Tidepool's highlighter. `then` pipelines move to v0.2, since the tour (v0.2's goal) uses them.
- The Tide docs site, in `site/`: a home page, install guide, Why Tide?, a 13-lesson Tour of Tide, an 11-page language reference, the roadmap and this changelog. Built with Starlight and deployed to GitHub Pages at https://tidelang.github.io/tide/. Every Tide code block on it is run by the tests and must print what the page says.
- Tidepool, a playground on the docs site that runs Tide in your browser: an editor with Run and Stop, answers for `input()`, the programs from `examples/` to start from, and Share links that hold the program in the page address. Programs run in a Web Worker, so one that never stops can't freeze the page. Code is coloured as you type, in the same colours as the docs, even while it's half finished.
- Syntax highlighting for Tide: a TextMate grammar (`syntax/tide.tmLanguage.json`) with the Tide Light and Tide Dark themes from the spec, used by the docs site and ready for a VS Code extension.

## 0.1.0

- Code containing hidden Unicode direction characters (used in "Trojan Source" attacks) is refused with a friendly error.
- The npm package is smaller: no source maps, and every build starts from an empty `dist/`.
- Security guardrails: CI actions pinned to commits, install scripts turned off (`.npmrc`), registry signatures checked in CI, Dependabot with a 7-day cooldown, `SECURITY.md`, and `tests/security.test.ts` to keep them in place. See `docs/security.md`.
- Named arguments: `resize(img, width: 800)`. Values given by name come after those given in order, in any order, for functions, arrows, built-ins and methods.
- Default values: `resize(img, width = 800)` makes `width` optional; a default is worked out on each call and can use earlier parameters.
- Type annotations, checked while the program runs: `var count: Int = 0` (later changes are checked too), `add(a: Int, b: Int) = a + b`, `(x: Int) => …`. A `Decimal` annotation also accepts an Int.
- `int(value)` turns text like `"42"` or a Decimal (dropping the decimals) into an Int.
- Names that JavaScript objects have built in (`constructor`, `toString`, `__proto__`) work like any other name instead of crashing or giving strange values.
- Code nested more than 200 levels deep, more than 200 operators in a row, values nested thousands deep, and numbers or text too big for memory now stop with a friendly error instead of "Internal error in Tide".
- Decimals keep their decimal places: `4.50 + 4.50` prints `9.00`, `1.5 * 1.25` is `1.875`, `9.00 / 2` is `4.50`, and `2 * 1.5` is now `3.0` (it printed `3`). Places only change how a number looks: `9.00 == 9`.
- Ranges work outside `for` loops as Lists: `let r = 1 to 5` is `[1, 2, 3, 4, 5]`. A range made into a List can have at most 1,000,000 numbers; `for` loops have no limit.
- The spec now covers 22 choices that were open spec gaps (number rules, equality and ordering, printing, names, closures, what can't change). Two remain for v0.2: top-level `return` and `input()` at the end of input.
- Functions: `add(a, b) = a + b` and `greet(name) { … }`, with the last line as the result and `return` to leave early. Recursion works up to 10,000 calls deep, then stops with a friendly error.
- Arrows: `x => x * 2`, `(a, b) => a + b` and `() => { … }`. Functions are values: store them in variables and lists, pass them, return them, print them (`<function add(a, b)>`).
- Closures: functions use and can change the variables around their definition, and each loop iteration's closures keep that iteration's value.
- Arguments and results are copies, and parameters can't be reassigned (the error suggests a `var` copy or returning the new value).
- A program's own names come before built-ins, so `input(q) = …` replaces `input`.
- Friendlier errors: wrong number of arguments (with the parameter list), calling a function before its definition, a `{` on its own line, `return` outside a function, a function used as a condition without `()`, and "can't change" messages that say whether a name is a parameter, loop variable or function. A named argument (`f(x: 1)`) says it isn't supported yet.
- Requires Node 24 or newer; development uses Node 26 (`.nvmrc`). The npm package is `@tidelang/tide` (`tide-lang` was taken); the command is `tide`.
- The CLI's logic lives in `cli/main.ts` behind a `CliIO` interface so it can be tested in-process; `NodeHost` takes its streams as arguments.
- Assigning to a name that doesn't exist (`count = 1`) hints `var count = …`.
- "Did you mean …?" counts two swapped neighbouring letters as one mistake, so `rnu` suggests `run`.
- Fixed: the terminal host could crash with "readline was closed" when asked for input after the input stream ended, even with lines still buffered.
- Fixed: `npm run build` after deleting `dist/` left the `tide` command without execute permission.
- Tests at 100% coverage (statements, branches, functions, lines), enforced by `npm run check`; `npm run coverage` for the report. Test files for the lexer, parser, interpreter, operators and values, errors, the terminal host and the CLI (in-process and as a real process). Vitest 5.
- Dev tooling: `npm run check` and `npm run format` (Prettier, `.editorconfig`, `.gitattributes` for LF line endings), `npm run inspect -- tokens|ast "<code>"`, and VS Code debug configurations for stepping through the interpreter.
- GitHub Actions CI on Linux and Windows with Node 24 and 26: read-only permissions, superseded pull-request runs cancelled.
- Claude Code setup: project skills (`add-feature`, `fix-bug`, `trace`, `ready-to-commit`, `release`), a Stop hook that runs `npm run check`, and permissions that block git writes. CLAUDE.md defines a "Definition of done" loop the skills end with.
- Docs: doc size limits enforced by `tests/docs.test.ts` (split a doc by topic when it grows past them), and commit messages in Conventional Commits format (`docs/commits.md`).

## 0.0.1

The first thin slice, end to end.

- Project setup: TypeScript (strict), `tsc` build to `dist/`, `tsx` for development, `vitest` for tests, `decimal.js` for exact decimals. MIT license.
- Lexer with the full v0.1 token set: keywords, word logic operators, numbers with underscores, strings with `{…}` interpolation and escapes, `"""` multi-line strings, `#` and `##` comments, and the newline continuation rule.
- Parser and interpreter for: Int, Decimal, String, Bool, List and `none`; arithmetic with exact `/` and whole-number `//` (plus `%`); comparisons and by-value `==`; `and` / `or` / `not`; interpolation; list literals, 1-based and negative indexing, `.length`, `.is_empty`, `.add`; `let` / `var` and reassignment; `if` / `else` as expressions; `while`, `repeat`, `for x in`, `for x, n in`, `to` / `until` ranges.
- Value semantics: assigning a list copies it.
- Built-ins `print` (exactly one value) and `input(prompt)`, through the `Host` interface; an async interpreter that can pause on host calls.
- Friendly errors with line, column, the source line, a `^` marker and hints, including "Did you mean …?".
- CLI: `tide run`, `tide <file>`, `tide repl`, `tide --version`, `tide --help`.
- Examples with expected output, and tests: lexer, interpreter, examples, and docs-sync checks.
