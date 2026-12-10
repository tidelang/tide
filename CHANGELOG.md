# Changelog

What changed in each version, newest first. Add to **Unreleased** with every change; when releasing, rename it to the version number (`tests/docs.test.ts` checks the current version has an entry).

## Unreleased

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
