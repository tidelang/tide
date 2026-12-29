# What each test file covers

Part of [architecture.md](../architecture.md). Put a new test in the file that covers its part of Tide.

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
| `tests/challenges.test.ts` | Every challenge can be solved and isn't solved already; reading and checking them; what the site remembers (`docs/challenges.md`) |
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
