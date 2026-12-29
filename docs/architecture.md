# How the Tide implementation fits together

This describes the code as it is **now**. The language itself is defined in `tide-language-spec.md`; what's built so far is in `status.md`; choices the spec doesn't cover are in `decisions.md`.

## The pipeline

```
source text ──► lexer ──► tokens ──► parser ──► syntax tree ──► checker ──► interpreter ──► output (via Host)
             src/lexer.ts         src/parser.ts   src/ast.ts   src/checker.ts   src/interpreter.ts
```

A program can `use` other files: `src/files.ts` finds and parses them all before the checker starts. `run()` in `src/index.ts` does all of it in one call and turns any `TideError` into a friendly message.

## File map

`tests/docs.test.ts` checks that every `.ts` file in `src/`, `hosts/`, `cli/` and `scripts/` is listed here.

| File | What it does |
| --- | --- |
| `src/index.ts` | Public API: `run(source, { host })` plus re-exports. Everything a host program needs |
| `src/highlight.ts` | Colours code for Tidepool's editor: a forgiving reader that shares the lexer's rules but never stops at a mistake, so half-typed code still gets colours. Also looks up each kind's colour in the theme files in `syntax/`. Like `hosts/browser.ts`, it's left out of the npm package |
| `src/lexer.ts` | Text → tokens. Handles string interpolation, the newline/continuation rule, comments, and friendly errors for `&&`, `!`, `'`, `;` |
| `src/parser.ts` | Tokens → syntax tree, by recursive descent (one function per precedence level). |
| `src/ast.ts` | The syntax tree's node types. Every node has a `kind` and a `span` |
| `src/files.ts` | The files a program uses: asks the `Host` for each, parses it once, stops at a circle, and notes on every span which file it's from |
| `src/checker.ts` | The type checker: walks the tree with *possible* values ("some Int") instead of real ones, and reports what can't work. `run()` calls it before the interpreter; `tide check` shows all it finds |
| `src/rules.ts` | What each operation needs and the error when it gets something else, once, for both the checker and the interpreter |
| `src/habits.ts` | Hints for habits from other languages (`len(items)`, `"sea".upper()`, `const`), by word. Used by the parser and `src/rules.ts`; they never change what is an error |
| `src/interpreter.ts` | Walks the tree and runs it: statements, expressions, function calls, `return`, `break` and `continue`, and methods. Calls built-ins with each value in its parameter's place |
| `src/builtins.ts` | The everyday built-in functions (basics, files, the web, chance, text and lists), and the list of all of them. Each is split into `check` (what it was given) and `run`, so the checker can ask the first without the second |
| `src/builtins/shared.ts` | What a built-in is (`Builtin`), and what they share: checking the values given, running a function on each item, using files |
| `src/builtins/order.ts` | Putting values in order, for `sort`, `min` and `max` |
| `src/builtins/data.ts` | `csv`, `to_csv`, `to_json`, `group_by` |
| `src/builtins/dates.ts` | The date and time built-ins, from `today` to `seconds_between` |
| `src/builtins/helpers.ts` | Small helpers for lists (`unique`, `any`, `all`, `shuffle`, `position_of`), numbers (`abs`, `round_up`, `round_down`, `average`, `power`, `sqrt`, `with_commas`) and text (`align_left`, `align_right`, `repeat_text`) |
| `src/json.ts` | JSON text → Tide values, and back. Its own small parser, because JavaScript's would turn exact numbers into floats |
| `src/csv.ts` | CSV text → a list of maps, and rows of cells → CSV text |
| `src/dates.ts` | The calendar: dates as day numbers, so moving and comparing them is whole-number arithmetic. Our own, not JavaScript's `Date` |
| `src/zones.ts` | Time zones: from a moment to what a clock shows and back, with the skipped and repeated hours when clocks change |
| `src/environment.ts` | Scopes: `Environment` (the names made in one block, linked to the enclosing one) and `Binding` (a value plus how it was made: `let`, `var`, parameter, loop variable, name in a `match` case, function, type or used file) |
| `src/operators.ts` | What `+ - * / // %` and comparisons do: the number rules and "no implicit conversions" |
| `src/values.ts` | Runtime values (Int, Decimal, String, Bool, List, none, Function), display, equality, copying, grapheme-aware length and characters |
| `src/decimal/decimal.ts` | Exact decimal numbers: reading, writing, arithmetic and comparing. The folder uses nothing else in the project |
| `src/decimal/digits.ts` | What decimals are built from: counting and dropping digits of whole numbers, rounding, dividing down |
| `src/errors.ts` | `TideError`, the error formatter (line, column, source line, `^`, hint), "Did you mean …?" and counting words ("1 or 2 values") |
| `src/host.ts` | The `Host` interface: `print`, async `input`, `wait` and `fetch`, `files`, the program's `args`, `clock` (the time and the zones), and `random` (so tests can fix the clock and the dice). The core's only door to the outside world |
| `src/tasks.ts` | `Turns`: tasks (`start`, `together`) take turns, so only one runs at a time and each gives up its turn only while it waits |
| `src/explanations.ts` | Every error code (E1xx while reading, E2xx while running, E3xx only from the checker) with its title, story, broken example and fix; `tide explain` and the docs site's error pages are made from it |
| `src/format.ts` | `tide fmt`: rewrites code in the one official style, from the tokens and the comments between them (the tree has forgotten the comments) |
| `src/explain.ts` | `tide explain cart.tide:4`: decides which lines have something to say, and writes a sentence for each kind of statement |
| `src/english.ts` | Puts expressions into English for `explain.ts`: as a value, a yes-or-no, something done, or the steps of a pipeline |
| `src/version.ts` | The version string (a test keeps it equal to `package.json`) |
| `hosts/browser.ts` | `Host` for Tidepool: `WorkerHost` turns `print` and `input` into messages between the Web Worker and the page (the message types live here too), plus the share-link encoding (`#code=…`). No browser globals, so the tests drive it directly. The docs site bundles it; `tsconfig.build.json` leaves it out of the npm package |
| `hosts/node-files.ts` | Real files for `NodeHost`, and the limit on them: every path is checked as written, then again with links followed |
| `hosts/limits.ts` | What's off limits even inside the folder, for real and pretend files: hidden files, and changing programs |
| `hosts/node-web.ts` | Which web addresses need `--allow-web`: those on this computer or its network |
| `hosts/terminal.ts` | Takes the hidden codes out of text shown in a terminal |
| `hosts/disk.ts` | Where `NodeFiles` puts changes: on the disk, or for `tide test` in memory on top of it |
| `hosts/memory-files.ts` | A pretend folder in memory, for Tidepool and the tests. Left out of the npm package |
| `hosts/clock.ts` | The clock and the world's time zones, from `Date.now` and `Intl`, shared by both hosts |
| `hosts/web.ts` | Real waiting (`setTimeout`), chance and web requests (`fetch`, with a 30-second timeout), shared by both hosts |
| `hosts/node.ts` | `Host` for the terminal, using Node's `readline`. Shared line reader for the REPL and `input()`. Takes streams as arguments so tests can drive it |
| `cli/main.ts` | The `tide` command's logic: `run`, `test`, `check`, `fmt`, `explain`, `agents`, `repl`, `--version`, `--help`, and `tide file.tide` for shebang scripts. All I/O goes through a `CliIO`, so tests run it in-process |
| `cli/agents.ts` | `tide agents`: copies the guide for AI agents to where they look for it (`docs/agents.md`) |
| `cli/tide.ts` | The executable entry point: calls `main` with the real terminal and sets the exit code |
| `scripts/browser-check.ts` | `npm run browser:check`: runs every example, and what comes from the browser, in Tidepool in real Chrome (`docs/maintenance.md`) |
| `scripts/scorecard.ts` | `npm run scorecard`: sets up the tasks in `scorecard/` for AI agents, and scores what they write (`docs/agents.md`) |
| `scripts/inspect.ts` | Dev tool: `npm run inspect -- tokens "<code>"` (or `ast`) prints a snippet's or file's tokens or tree |

## Tests and tooling

Coverage is 100% of statements, branches, functions and lines, and `npm run check` fails if it drops (thresholds in `vitest.config.ts`). The only excluded files hold no runnable code (`src/ast.ts`, `src/host.ts`) or are the three-line entry point `cli/tide.ts`, which the real-process CLI tests run.

| Test file | What it covers |
| --- | --- |
| `tests/examples.test.ts` | Runs every `examples/**/*.tide` and compares with its `.out`: whole programs, as a user sees them. A `.in` file beside one answers its `input()`s; those in `examples/tests/` run the way `tide test` does |
| `tests/highlight.test.ts` | The highlighter: agrees with the lexer on every token of every example and docs block, half-typed code, theme colours |
| `tests/lexer.test.ts` | Tokens, newline continuation, strings and interpolation, lexer errors; lexes every example |
| `tests/parser.test.ts` | Tree shapes, precedence, parser errors, and hand-built token streams the lexer never produces |
| `tests/use.test.ts` | Programs in several files: names, paths, circles, errors that say which file, and the checker across files |
| `tests/interpreter.test.ts` | Scopes, `input()`, `int()`, REPL behavior, runtime errors and hints |
| `tests/checker.test.ts` | What the type checker finds, and when it must stay quiet. The bigger test for false alarms is `runToText` (`tests/run.ts`): every program the tests run is checked too, and one that runs fine must have no mistakes or warnings |
| `tests/decimal.test.ts` | `src/decimal/`: answers worked out by hand, and thousands of random sums compared with decimal.js (installed for this test only) |
| `tests/builtins.test.ts` | The text and list built-ins and `decimal()`: results, values by name, and every misuse error |
| `tests/habits.test.ts` | The hints for habits from other languages, one program each |
| `tests/explain.test.ts` | `tide explain` for code: the words for each kind of expression and statement, the spec's example, and every line of every example |
| `tests/format.test.ts` | `tide fmt`: spacing, lines and comments, and that every example means the same when tidied and is already tidy |
| `tests/json.test.ts` | Reading JSON: exact numbers, every problem and its place, limits, and the `json` built-in |
| `tests/operators.test.ts` | Number rules, equality, comparisons, how values print |
| `tests/errors.test.ts` | Error formatting, "Did you mean …?", `run()` error handling |
| `tests/data.test.ts` | Reading and writing CSV, writing JSON, `group_by` |
| `tests/dates.test.ts` | The calendar against JavaScript's, for every month of 9,999 years; the date built-ins and values |
| `tests/zones.test.ts` | Time zones: computers in different zones, clock changes, real processes with `TZ` set, and every change from 1970 to 2040 against Temporal (Node 26) |
| `tests/helpers.test.ts` | The small helpers for lists, numbers and text |
| `tests/files.test.ts` | Files: the same tests on real and pretend ones, every way out of the folder (`..`, full paths, links), and the built-ins |
| `tests/browser-host.test.ts` | Tidepool's host: messages in and out for a run, `input()` round trips, errors, share links |
| `tests/node-host.test.ts` | The terminal host, through in-memory streams; real waiting and fetching (`hosts/web.ts`) against a web server on 127.0.0.1 |
| `tests/cli.test.ts` | The `tide` command: in-process through `main()` with fake I/O, and as a real process (exit codes, stderr, piped input) |
| `tests/agents.test.ts` | `tide agents`, on a real disk |
| `tests/docs.test.ts` | Docs-sync checks: SPEC-GAP rows, the file map, the version, no Node imports in `src/`, and doc size limits. A doc split into `docs/<name>/` is read together with `docs/<name>.md` |
| `tests/site.test.ts` | Runs every Tide code block on the docs site and compares it with the page's Output block; checks the highlighting grammar's keywords against the lexer's (see `docs/site.md`) |
| `tests/scorecard.test.ts` | The scorecard's tasks can be solved, and its marking notices mistakes; no AI needed |
| `tests/skill.test.ts` | The guide for AI agents: its code, its table of mistakes, and that it lists every built-in and keyword. `tests/snippets.ts` finds and runs the code blocks for both |
| `tests/explanations.test.ts` | Each error code's broken example gives that code and its fix runs; every code is used; `tide explain`'s text |
| `tests/vscode.test.ts` | The VS Code extension: its copies match the originals, and every file it names exists |
| `tests/security.test.ts` | Supply-chain guardrails: lockfile sources, `.npmrc`, what the package publishes, pinned CI actions, Claude Code permissions (see `docs/security.md`) |
| `tests/run.ts` | Shared helpers (`MemoryHost`, `runToText`); `npm run examples:update` rewrites the `.out` files |

- **Type-checking:** `tsconfig.json` covers everything (including tests and scripts) with `noEmit`; `tsconfig.build.json` compiles only `src/`, `hosts/` and `cli/` to `dist/`.
- **Formatting:** Prettier (`.prettierrc.json`, width 120) for TypeScript, JSON and the site's config. Markdown, MDX and `examples/` are excluded (see `.prettierignore`). The lexer's token tables use `// prettier-ignore` to stay grouped.
- **Node:** requires Node 24 or newer (`engines` in `package.json`); development uses Node 26, the active LTS (`.nvmrc`). `@types/node` tracks the minimum (24) so code can't use newer APIs by accident.
- **CI:** `.github/workflows/ci.yml` runs `npm run check`, the build and a CLI smoke test on Linux and Windows with Node 24 and 26. It runs on pushes to `main` and on pull requests, with read-only permissions, and cancels superseded pull-request runs. `.github/workflows/site.yml` builds the docs site and deploys it to GitHub Pages.
- **Docs site:** `site/` is a separate private package (Starlight), with highlighting from `syntax/`. Its pages, tested code blocks and deployment are described in `docs/site.md`.
- **VS Code extension:** `vscode/` holds only settings files and copies of the grammar, themes and logo. See `docs/vscode.md`.
- **Debugging:** `.vscode/launch.json` runs the CLI or vitest from source through `node --import tsx`, so breakpoints in `.ts` files work.
- **Claude Code:** `.claude/settings.json` blocks git writes and runs `.claude/hooks/check-on-stop.sh` (which runs `npm run check`) whenever Claude finishes a turn; project skills live in `.claude/skills/`.

## Key design choices

**The checker is an interpreter of possibilities.** An expression's type is a list of values it could be, one per kind, with stand-ins (`SOME` in `src/values.ts`) for "an Int, value unknown". The checker tries the interpreter's own rules (`src/rules.ts`, `src/operators.ts`, a built-in's `check`) on each, and reports a mistake only when all of them fail. So the two can't disagree, and a new rule goes in one place. A `var` can hold different kinds over time, and what a function gives back can depend on functions after it, so the program is checked in rounds until nothing new turns up (`Learned`). What lists, maps and tasks hold is kept beside their stand-ins (`INSIDE`), as possibilities again, and so are the few values something can be when all are written in the code (`WRITTEN`); for a `var` that's everything the program ever puts in it.

**The checker never blocks a working program.** Each finding is "stops" (on a line that's sure to run, so the program would fail anyway), "mistake" (its line may never run) or "warning" (only a `none`, or a value a `match` has no case for, would fail). `run()` acts on the first kind only; `tide check` shows all three.

**The core has no I/O.** `src/` never imports Node or browser APIs (a test enforces it). Output and input go through `Host`, so the same core runs in the terminal (`hosts/node.ts`) and in Tidepool (`hosts/browser.ts`).

**Node does the work outside the core.** In the terminal, Tide uses what's built into Node, with no other package. Only `hosts/` and `cli/` touch it:

| Tide | Terminal | Tidepool |
| --- | --- | --- |
| `read_file`, `write_file`, `append_file`, `rename_file`, `delete_file`, `list_folder` | `node:fs/promises` and `node:path`, behind Tide's own folder limit (`hosts/node-files.ts`, `hosts/disk.ts`) | a pretend folder in memory (`hosts/memory-files.ts`) |
| `print`, `input` | `process.stdout`, `node:readline` | messages to the page |
| `fetch`, `wait` | Node's `fetch` and `setTimeout` (`hosts/web.ts`), and `node:dns` and `node:net` to refuse private addresses | the browser's own |
| `today`, `now` and time zones | `Date.now`, and the zone rules in `Intl.DateTimeFormat` (`hosts/clock.ts`) | the browser's own, in the same file |
| `random`, `pick`, `shuffle` | `crypto.getRandomValues` | `crypto.getRandomValues` |
| `arguments` | `process.argv` | always empty |

What to do when one of these changes is in `docs/maintenance.md`. Everything else is Tide's own code in `src/`: CSV, JSON, the calendar and decimals use no package and nothing from Node. The core does use what's built into JavaScript itself, the same in Node and browsers: `BigInt`, `Map`, `Intl.Segmenter` (characters as people see them), `toUpperCase`/`toLowerCase` (Unicode capitals), and `JSON.parse`/`JSON.stringify` for text in quotes only, never for numbers.

**The interpreter is async all the way down.** Every `evaluate`/`execute` is an `async` function, so any expression can `await` a host call (`input()`, `wait`, `fetch`, a task's `.result`) and resume where it left off. This is what lets Tidepool run Tide in a Web Worker and wait for the page to send an `input()` answer. It's slower than a synchronous walk; a bytecode VM is on the roadmap if speed matters. Tidepool's Stop button ends the whole worker, so the interpreter needs no stop check of its own; a runaway-loop guard for the CLI would belong in the loop cases of `execute`.

**Values are tagged objects, never raw JS values.** `{ kind: "int", value: 7n }`. Ints are `BigInt`, Decimals are our own (`src/decimal/`): the digits as a `BigInt` and a power of ten, with results rounded to 34 significant digits, halves to even. This keeps JavaScript's number quirks out. `9.00` and `9` are the same number, so a Decimal value also stores its `places` (how many decimal places it shows); the rules for each operator are in `src/operators.ts`, and `decimal()` in `src/values.ts` keeps places within the 34 exact digits. `places` is a display digit count, not a Tide value, so it's a plain JS `number`.

**Tests are collected, not run, by `run`.** `Interpreter.run` notes the program's top-level `test` blocks before running anything, and running one is a no-op; `runTests()` runs them afterwards in the program's scope. `src/index.ts` wraps both as `runTests(source)` with a ready-made report, used by `tide test` and the docs site's tests.

**Copies happen on store.** `copyValue` (in `values.ts`) runs whenever a value is stored in a variable, a list item or a loop variable, so no two places share a list. In-place changes (`items.add`, `items[i] = …`) only touch the variable's own copy. Copy-on-write would replace this later without changing callers.

**Errors carry a span and an optional hint.** Every stage throws `TideError`. A `TideFailure` (a subclass) is an expected failure, like `int("abc")`: `else err` catches only those, so a bug is never handled by accident. `incomplete: true` marks errors caused only by the code ending early (unclosed `{`, a line ending in `+`); the REPL uses it to ask for another line.

**Every error has a permanent code.** `TideError`'s first argument is an `ErrorCode` (`E1xx` found while reading, `E2xx` while running, `E3xx` only by the checker), typed from the catalog in `src/explanations.ts`, so a code without an explanation doesn't compile. One code covers one kind of mistake, not one message. `tide explain` and the docs site's pages per code (`site/src/pages/errors/`) read the same catalog, and `tests/explanations.test.ts` runs each code's broken and fixed examples. A code is never reused or renumbered.

**Errors collect their calls on the way out.** When a `TideError` leaves a function, `callFunction` adds that call to `error.calls` (`noteCall`), and `formatError` lists them. No call stack is kept while a program runs well. A task's error can be read more than once, so `.result` throws a `copy()`.

**Newlines are decided in the lexer.** The lexer holds a newline as "pending" and only emits it if the statement really ends (see `continuesAfter` / `continuesBefore`), so the parser only sees meaningful newlines.

**Scopes.** Each block, each loop iteration and each function call gets a fresh `Environment`; lookups walk outward. `Binding.kind` records how a name was made; only `var` can change, and the kind picks the error message.

**A used file is a scope, not a value.** `shapes` in `shapes.area` is a `Binding` with a `file` (an `Environment`), so no rule about values had to learn a new kind. Each file has its own top scope and runs once. Its spans carry its `SourceFile`; the main program's carry none. Files are found before anything runs, so the checker sees into them all.

**Functions are closures.** A function value holds the `Environment` it was made in, and each call's scope is a child of that one, not of the caller's. So a function sees (and can change) the variables around its definition, even after the block that made them has finished. The parser spots a definition by looking past the matching `)` for `=` or `{` (`definitionFollows`), and an arrow by looking for `=>` after a name or a matching `)`.

**Calls bind values by name.** A `CallExpr` has `args` (in order) and `named` (`width: 800`). `callFunction` matches both to the parameters, fills the gaps from defaults (worked out in the call's own scope, so they can use earlier parameters), then checks type annotations. Built-ins and methods list their parameter names (`Builtin.params` in `src/builtins.ts`); `byPosition` puts each value given by name in its parameter's place, and each built-in checks its own values so its errors can underline the exact value that's wrong.

**Type annotations are checked while running too.** The checker can't always tell, so `requireType` checks each value when it arrives: when a `let`/`var` is made, when a typed `var` changes (the annotation is kept on its `Binding`), when a parameter or field is filled, and when a function with a return type gives a value back. A list or map stored under a type like `List[Int]` carries it (`holds` in `src/values.ts`), so `.add` and `[…] =` can check what's put in. `copyValue` drops it, because the type belongs to the variable and not the value; a record's fields keep theirs.

**Limits keep JavaScript's stack safe.** The lexer and parser call themselves once per level of nesting, and running a tree recurses once per level of depth, so `MAX_NESTING` (200, in `src/lexer.ts`) caps nesting and operators in a row with a friendly error. A `RangeError` while running (stack, BigInt or string size) becomes a `TideError` at the statement that hit it (`tooBigError`).

**Names are looked up in Maps.** Built-ins, properties and type words live in `Map`s, never plain objects, which would also answer to `constructor` or `__proto__`.

**`return` is thrown.** A `ReturnSignal` (not a `TideError`) jumps out of any loops and blocks and is caught by the call it belongs to. A `return` outside any function is caught by `Interpreter.run`, which ends the program there. Each call `await`s while working out what it calls, before running the body, which lets JavaScript's stack unwind, so deep recursion only hits Tide's own limit (`MAX_CALL_DEPTH`).
