# Implementation status

Where the implementation stands against the spec. Update this with every change that adds, removes or changes a feature. **Last updated:** 2026-12-28 (version 0.4.0).

**Roadmap position:** v0.1 · Foundations, v0.2 · Safety, v0.3 · Types and tools and v0.4 · Everyday scripts are complete; version 0.4.0 is the current release of `@tidelang/tide` on npm (the `tide` command; `docs/releasing.md`). v0.1's done-line "FizzBuzz and loops run" ✅ (`examples/loops.tide`). The docs site is built and deployed (`site/`, see `docs/site.md`), with Tidepool. v0.4 · Everyday scripts is built (0.4.0): list and text helpers, `break` and `continue`, files, CSV and JSON, dates. Its done-line "a script turns a CSV file into a report" ✅ (`examples/csv_report.tide`). Next after it: v0.5 · Learning by doing. Its Tour examples and first challenges are built (unreleased); the extension and the other challenges are below.

**v0.2 · Safety** is built (0.2.0): `then`, `match`, maps with `?` and `??`, records with `with`, `else err`, `test` blocks with `tide test`, `start` / `together` with `wait` and `fetch`, and error codes with `tide explain`. Done-line "the tour program runs" ✅ (`examples/tests/tour.tide`, the spec's tour run with its test).

**v0.3 · Types and tools** is built (0.3.0): the type checker with `tide check` and its warnings, item and return types, `tide fmt`, `tide explain` for lines of code, the VS Code extension (not in its store yet), random numbers, `json`, and no runtime dependencies. Done-line "errors caught before running" ✅ (`examples/errors/checked_first.tide`).

## Language

| Feature | Status | Example / test |
| --- | --- | --- |
| Full v0.1 token set (keywords, `and`/`or`/`not`, `1_000`, strings with `{…}` and `\{`, `"""`, `#` / `##`, newline continuation) | ✅ | `tests/lexer.test.ts` |
| Values: Int (BigInt), Decimal (exact), String, Bool, List, `none` | ✅ | `examples/math.tide` |
| Arithmetic `+ - * / // %`, `/` exact, `//` whole | ✅ | `examples/math.tide` |
| Decimals keep their places (`4.50 + 4.50` is `9.00`, `9.00 / 2` is `4.50`) | ✅ | `examples/decimals.tide` |
| Comparisons, `==` by value, `!=` | ✅ | `examples/lists.tide` |
| `and` / `or` / `not` (short-circuit, Bool only) | ✅ | `tests/interpreter.test.ts` |
| String interpolation, escapes, `"""` multi-line | ✅ | `tests/lexer.test.ts` |
| List literals, 1-based indexing, negative indexes, `items[i] = x` | ✅ | `examples/lists.tide` |
| `.length` (graphemes for strings), `.is_empty`, `.first` / `.last` (`none` for an empty list), `.add(x)` | ✅ | `examples/lists.tide` |
| `let` (frozen) / `var`, reassignment | ✅ | `examples/errors/let_frozen*.tide` |
| `if` / `else` / `else if` as expressions; block value = last line | ✅ | `examples/loops.tide` |
| `while`, `repeat N`, `for x in`, `for x, n in`, `1 to 10`, `1 until 10` | ✅ | `examples/loops.tide` |
| `break` and `continue`, in any loop but `together` (`E125`) | ✅ | `examples/leaving_loops.tide`, `examples/errors/break_in_function.tide` |
| Ranges as values are Lists (`1 to 5` is `[1, 2, 3, 4, 5]`), at most 1,000,000 numbers | ✅ | `examples/ranges.tide` |
| Value semantics (copies on assignment) | ✅ simple deep copy; copy-on-write later | `examples/copies.tide` |
| `print` (exactly one value), `input(prompt)` | ✅ | `examples/hello.tide`, `tests/interpreter.test.ts` |
| `int(value)`: text or a Decimal to an Int; `decimal(value)`: text or an Int to a Decimal, keeping the places typed | ✅ | `examples/numbers_from_text.tide` |
| No implicit conversions, no truthiness, index 0 error | ✅ | `examples/errors/` |
| Friendly errors: line, column, source line, `^`, hint, "Did you mean …?" | ✅ | `examples/errors/` |
| Functions `add(a, b) = …` and `greet(name) { … }`, last line returned, `return` (outside a function it ends the program), recursion (limit 10,000 deep) | ✅ | `examples/functions.tide` |
| Arrows `x => …`, `(a, b) => …`, `() => { … }`; functions as values (stored, passed, returned, printed) | ✅ | `examples/functions.tide` |
| Closures: functions read and change outer `var`s; fresh loop variables per iteration | ✅ | `examples/closures.tide` |
| Arguments and results are copies; parameters can't be reassigned | ✅ | `examples/errors/functions_change_parameter.tide` |
| Built-ins as values (`let shout = upper`, `map(words, upper)`) | ✅ | `examples/pipelines.tide` |
| Named arguments (`resize(img, width: 800)`) and default values (`f(a, b = 2)`), for functions, arrows, built-ins and methods | ✅ | `examples/named_arguments.tide` |
| Type annotations `: Int` on `let`, `var`, parameters and arrows, checked before and while running | ✅ | `examples/types.tide` |
| Maps `["k": v]`, `[:]`: lookup (missing key gives `none`), `m[k] = v`, `.has`, `.remove`, `.keys`, `.values`, loops | ✅ | `examples/maps.tide` |
| `??` fallbacks and optional types `Int?` | ✅ | `examples/maps.tide` |
| Errors as values: `else err { … }`, `fail(message)`, `Error` values; `int`, `decimal` and `input` fail in expected ways | ✅ | `examples/failures.tide` |
| `match` with values, ranges, several patterns per case and `_`; no case fitting is an error | ✅ | `examples/match.tide` |
| `match` cases that take a record apart: `Circle(r) => r * r`, by field name, inside each other (`E126`) | ✅ | `examples/match_records.tide`, `examples/errors/match_bare_type.tide` |
| `type` records with fields, defaults, methods and `self`; `with` copies; field changes in a `var`; types in annotations | ✅ | `examples/records.tide` |
| `then` pipelines: `text then trim then split(" ")` | ✅ | `examples/pipelines.tide` |
| Type checker, part 1: names, operators, conditions, calls, fields, annotations, `let`; `tide check` | ✅ | `tests/checker.test.ts`, `examples/errors/checked_first.tide` |
| Type checker, part 2: what lists and maps hold, what functions give back, warnings for a `none` nobody handled | ✅ | `tests/checker.test.ts` |
| Type checker, part 3: warnings for missing `match` cases, naming the values where they're known | ✅ | `tests/checker.test.ts` |
| Type checker: a warning for a changed copy of a record that nothing keeps, `cart.add("tea")` (`E301`) | ✅ | `tests/checker.test.ts` |
| Item types `List[Int]` and `Map[String, Int]`; return types `f(x): Int = …` | ✅ | `examples/typed_lists.tide`, `examples/errors/list_wrong_item.tide`, `examples/errors/wrong_result.tide` |
| `test "name" { … }` blocks and `assert`, with messages showing what each side gave | ✅ | `examples/tests/cart.tide` |
| Tasks: `start f(x)`, `task.result`, `together for`; tasks take turns (`src/tasks.ts`); a program waits for its tasks | ✅ | `examples/tasks.tide` |
| `wait(seconds)` and `fetch(url)` (a `Response` with `status`, `ok`, `text`; also a type for annotations) | ✅ | `examples/fetch.tide` |
| `random(1 to 6)` and `pick(items)` | ✅ | `examples/random.tide`, `examples/guess.tide` |
| `json(text)`: JSON into maps and lists, with exact numbers (`src/json.ts`) | ✅ | `examples/json.tide`, `tests/json.test.ts` |
| Errors list the function calls that led to them | ✅ | `examples/errors/call_chain.tide` |
| `use "./shapes.tide"`: programs in several files, with names and types through the file's name, `shapes.area(c)` (`src/files.ts`; `E127`, `E128`, `E235`) | ✅ | `examples/use/shop.tide`, `examples/errors/use_name_alone.tide`, `tests/use.test.ts` |
| `use math`: libraries by name | ❌ later (`E117`) | |
| Standard library, text and lists: `split`, `join`, `trim`, `upper`, `lower`, `sort`, `sum`, `map`, `filter` (`src/builtins.ts`) | ✅ | `examples/text.tide`, `examples/list_functions.tide`, `tests/builtins.test.ts` |
| `sort` with `by` and `largest_first`, `min`, `max`, `reverse`, `contains` (lists and text) | ✅ | `examples/list_helpers.tide`, `tests/builtins.test.ts` |
| `capitalize` for the first letter | ✅ | `examples/text.tide`, `tests/builtins.test.ts` |
| `replace`, `starts_with`, `ends_with`, `slice` (lists and text), `find`; `.insert_at` and `.remove_at` on lists | ✅ | `examples/parts.tide`, `tests/builtins.test.ts` |
| Hints for habits from other languages: `len(x)`, `"sea".upper()`, `n += 1`, `elif`, `const` (`src/habits.ts`), and for `{"a": 1}`, `items[1:3]`, `[x for x in items]`, `f"…"` and `{{…}}` (`src/parser.ts`) | ✅ | `tests/habits.test.ts`, `examples/errors/method_habit.tide` |
| `round(number, places)`, halves away from zero | ✅ | `examples/list_helpers.tide`, `tests/builtins.test.ts` |
| Files: `read_file`, `write_file`, `append_file`, `rename_file`, `delete_file` (one file, never a folder, a link or a program), `list_folder` (`E228`), limited to the folder `tide` is run from, without hidden files (`E229`); `fetch` limited after looking at files (`E230`); `arguments()` | ✅ | `examples/files.tide`, `examples/errors/file_outside.tide`, `tests/files.test.ts` |
| Data: `csv`, `to_csv`, `to_json`, `group_by` (`src/csv.ts`, `src/json.ts`; `E231`) | ✅ | `examples/csv_report.tide`, `examples/errors/csv_short_row.tide`, `tests/data.test.ts` |
| Dates: `Date` and `DateTime` values with parts, `today`, `now`, `date`, `datetime`, `add_days`, `add_months`, `add_hours`, `add_minutes`, `add_seconds`, `days_between`, `seconds_between` (`src/dates.ts`; `E232`) | ✅ | `examples/dates.tide`, `examples/errors/date_plus_number.tide` |
| Time zones: every DateTime has one; `in_zone`, `from_unix`, a `zone` for `today`, `now` and `datetime`, `disambiguation` for skipped and repeated hours (`src/zones.ts`; `E233`, `E234`) | ✅ | `examples/time_zones.tide`, `examples/errors/unknown_time_zone.tide`, `examples/errors/repeated_time.tide` |
| Helpers: `unique`, `any`, `all`, `shuffle`, `position_of`, `abs`, `round_up`, `round_down`, `average`, `power`, `sqrt`, `with_commas`, `align_left`, `align_right`, `repeat_text` | ✅ | `examples/small_helpers.tide`, `tests/helpers.test.ts` |

## Tools

| Tool | Status |
| --- | --- |
| `tide run file.tide`, `tide file.tide` (shebang scripts) | ✅ |
| `tide run --allow <folder> file.tide` (and `tide test`): files in another folder too; `--allow-web`: `fetch` without limits; words after the file go to `arguments()` | ✅ `tests/cli.test.ts` |
| `tide repl` (keeps variables, multi-line input for unclosed blocks) | ✅ |
| `tide --version`, `tide --help` | ✅ |
| `tide test file.tide`: runs the program, then its tests; exit code 1 if any fails. Changes to files stay in memory (`hosts/disk.ts`) | ✅ `tests/files.test.ts` |
| `tide check file.tide …`: shows every mistake and warning found without running; exit code 1 if there are mistakes | ✅ `tests/cli.test.ts` |
| `tide check --json file.tide …`: the same findings as JSON, in a versioned shape (`CheckReport` in `cli/main.ts`) | ✅ `tests/cli.test.ts` |
| `tide fmt file.tide …`: tidies files in place, keeping their line breaks. `tide fmt --check` only says which aren't tidy | ✅ `tests/format.test.ts`, `tests/cli.test.ts` |
| `tide explain file.tide:4` and `tide explain file.tide`: what lines of code do, in English; an Explain button in Tidepool | ✅ `tests/explain.test.ts` |
| Error codes (`E101`–`E128` while reading, `E201`–`E235` while running, `E301` only from `tide check`), `tide explain E201`, a docs page per code (`site/src/pages/errors/`), all from `src/explanations.ts` | ✅ `tests/explanations.test.ts` |
| `tide agents`, `tide agents --global`: copies the guide for AI agents into a project or the home folder | ✅ `tests/agents.test.ts` |
| For AI agents (`docs/agents.md`): the guide `skills/tide/SKILL.md`, and `llms.txt` and `llms-full.txt` on the site | ✅ `tests/skill.test.ts` |
| Scorecard for AI agents (`/scorecard`, `scripts/scorecard.ts`): ten tasks for fresh agents that have only the guide, before each release | ✅ with Claude, `tests/scorecard.test.ts`; ❌ other models |
| `npm run browser:check`: Tidepool in real Chrome, every example and what the browser provides, and every example and challenge in the Tour (`docs/maintenance.md`). By hand, not in CI | ✅ |
| Dev tooling: `npm run inspect` (tokens / tree), VS Code debug configurations, Prettier | ✅ |
| Tests at 100% coverage, enforced by `npm run check`; CI on Linux and Windows, Node 24 and 26 | ✅ |
| Security guardrails: pinned CI actions, Dependabot with a 7-day cooldown, no install scripts, `tests/security.test.ts` (see `docs/security.md`) | ✅ |
| Release tags, automated npm publish | ❌ see the infrastructure roadmap below |
| Docs site (`site/`): home, install, running programs safely, what Tide runs on, Why Tide?, 22-lesson Tour of Tide, 22-page language reference, a page per error code, roadmap, changelog; every Tide code block tested; deployed to GitHub Pages by `.github/workflows/site.yml` | ✅ `tests/site.test.ts`, `docs/site.md` |
| Syntax highlighting: `syntax/tide.tmLanguage.json` with the Tide Light and Tide Dark themes, used by the docs site | ✅ `tests/site.test.ts` |
| VS Code extension (`vscode/`, see `docs/vscode.md`): highlighting, comment toggling, bracket closing, indenting, the two Tide themes | ✅ works locally; not published yet (steps in `docs/vscode.md`). `tests/vscode.test.ts` |
| Standard library page generated from `##` doc comments | ❌ waits for the standard library |
| Tidepool (`site/src/content/docs/tidepool.mdx`, `hosts/browser.ts`): editor, Run, Stop, `input()`, examples from `examples/`, share links; runs in a Web Worker and stops after 5,000 lines of output | ✅ `tests/browser-host.test.ts` |
| Tidepool highlights code as you type, in the docs' colours (`src/highlight.ts`) | ✅ `tests/highlight.test.ts` |
| Tidepool: line numbers | ✅ |
| Every Tour example can be edited and run in its lesson, with Stop and Reset (`site/src/components/TourExamples.astro`) | ✅ `npm run browser:check`, `tests/site.test.ts` |
| Tidepool's Test button runs a program's `test` blocks and shows the report | ✅ `tests/browser-host.test.ts` |
| Tidepool links an error's code to its docs page | ✅ |
| Challenges at the end of every Tour lesson: Check runs hidden tests, and the browser remembers your code and what you solved (`docs/challenges.md`) | ✅ `tests/challenges.test.ts`, `npm run browser:check` |
| A page listing every challenge, links that open one in Tidepool | ❌ v0.5 |

## Known limitations

- The async tree-walker is slow for very long loops (every step is a Promise). Fine for now.
- When nobody reads a program's output any more (`tide run long.tide | head -3`), it stops. On Windows that may only be noticed once the program pauses, so a loop that prints forever could need Ctrl+C (not tested there).
- Times stop at whole seconds, and dates are only in the everyday (Gregorian) calendar, with English names for months and weekdays.
- `fetch` only gets pages; it can't send data. Text patterns (regular expressions) aren't built.
- There's no way to delete a folder, make an empty one, or keep Tidepool's pretend files after a program ends.
- A program run from another folder (`tide run ../shop/app.tide`) needs `--allow ../shop` for its `use`s, since files are limited to the folder `tide` is run from.
- `tide check` has no `--allow`, so it only warns about a `use` outside the folder, and can't look inside that file. Tidepool runs one file, so `use` doesn't work there.
- Only records can be taken apart in a `match` case, not lists or maps.
- The CLI has no runaway-loop guard (Ctrl+C stops it). Tidepool's Stop button ends the program's Web Worker.
- The editor in Tidepool and the Tour is a text box with colours behind it: no auto-indent or bracket matching. That would need a real editor (CodeMirror, as the spec suggests), and the owner's OK as a dependency.
- Changes to a Tour example are gone when you leave the page. Changes to a challenge stay, but only in that browser. Explain and Share are only in Tidepool.
- In the REPL, an error inside a function made on an earlier line shows the current line's code, since each entry's lines are counted from 1.
- In Tidepool, `fetch` only gets sites that let browser pages read them (most don't). A browser reports that the same way as no connection, so the error names both.

## Project infrastructure roadmap

In order; the first item is next.

1. **GitHub Releases** (next): each version is already tagged by hand (`v0.4.0`); publish a GitHub Release for the tag, with notes from that version's `CHANGELOG.md` section. If the tool chosen reads commit prefixes (`docs/commits.md`), add a CI check on pull-request titles then.
2. **Automated npm publish**: a workflow that runs on a version tag, runs `npm run check` and the build, and publishes `@tidelang/tide` with npm trusted publishing (no stored token) and provenance.
3. **Standalone downloads** (the spec's install stage 2): `bun build --compile` binaries for macOS, Windows and Linux attached to each GitHub Release.
4. **The Chrome check in CI**: run `npm run browser:check` on every push. Start with it as a warning that can't block a merge or a deploy, since it needs the internet and a brief problem there would fail it. Make it required once it has proved steady. Until then it runs by hand (`docs/maintenance.md`).
5. **More browser testing** (maybe): run `npm run browser:check` in Firefox and Safari too, and in older versions of all three. Worth doing if a bug slips through; until then a quick look by hand is enough (`docs/maintenance.md`).
6. **A guaranteed Temporal comparison in CI**: `tests/zones.test.ts` compares every clock change with Temporal wherever Node has it, so CI's Node 26 jobs run it and the Node 24 ones skip it. Make CI fail if no job ran it, so it can't quietly stop, and perhaps run it on a schedule with the newest Node, to notice new zone rules.

## Suggested next steps (language)

1. **v0.5 · Learning by doing** (the spec's Roadmap), in this order:
   1. Publishing the VS Code extension and adding it to the docs site. The steps are in `docs/vscode.md`, "Later: sharing it with everyone".
   2. A Challenges page with ticks, and links a teacher can share (`docs/challenges.md`).
2. **Later:** `use math` for libraries, and running the scorecard with other companies' models and a local one (`docs/agents.md`).
