# Changelog

What changed in each version, newest first. Add to **Unreleased** with every change; when releasing, rename it to the version number (`tests/docs.test.ts` checks the current version has an entry).

## Unreleased

- **Every example in the Tour can be changed and run right in the lesson**, on the docs site, with Stop and Reset. The lesson's own output stays beside yours to compare.
- **Challenges:** every Tour lesson ends with short exercises. **Check** tells you which of the challenge's tests your code passes, and your browser remembers your code and what you've solved.
- **Programs in several files:** `use "./shapes.tide"` runs another file and gives you what it makes as `shapes.area(2)`, types included: `shapes.Circle`. Names that start with `_` stay private to their file. A missing file stops the program before it starts, and errors say which file they're in (new codes `E127`, `E128` and `E235`). It works in the terminal, not yet in Tidepool.
- **A `match` case can take a record apart:** `Circle(r) => r * r` fits a `Circle` and names its field. Fields can go by name, and patterns inside each other: `Line(Point(x, _), end)` (new code `E126`). **If a case compared with a new record made from a name, like `Point(x, 0)`, `x` is now a new name.** Compare in the case's block instead.
- Hints for `import`, `from`, `require` and `export`.
- `delete_file("draft.txt")` deletes a file for good. It takes one file at a time, and never a folder, a link, a file that's protected against changes, or a Tide program. In `tide test` it only pretends to.
- A program can't rename a Tide program any more, as it already couldn't write one.
- `tide fmt --check cart.tide` says whether a program is tidy without changing it, with exit code 1 if it isn't. `tide fmt` now stops at an option it doesn't know, before it changes anything.
- More hints for habits from other languages: a map in curly braces (`{"Sam": 30}` or `{}`), `items[1:3]`, `[x * 2 for x in items]`, `f"…"` and `"{{name}}"`.
- `tide agents` gives the AI agents you use the guide to writing Tide: run it in your project, or `tide agents --global` for all of them. Run it again after updating Tide. It asks before replacing a guide you edited.
- `tide test` no longer changes files. The program still reads the real ones and sees what it wrote, but that stays in memory, so tests can run as often as you like. **If you used `tide test` to make a file, use `tide run`.**
- `capitalize("ana")` gives `"Ana"`. Only the first letter changes. For every word: `split(text) then map(capitalize) then join(" ")`.
- A failed `assert` no longer repeats a list, a map or a negative number that's written out in it: `items is [1] and [2] is [2]` is now `items is [1]`.
- `sum` and `average` suggest `decimal`, not `int`, for text like `"3.50"`.
- A forgotten comma in a list, a map or a call over several lines gets a hint.
- The guide and the docs say what to type when Tide is installed inside a project: `npx @tidelang/tide`.
- The guide answers what an agent had to guess in its first real project: commas in long lists, `else` blocks with several lines, `Date?`, comparing lists, and what `tide test` runs.

## 0.4.0

- Spreadsheets: `csv(text)` reads CSV into a list of maps, and `to_csv(rows)` writes maps or records. A row with the wrong number of cells is a failure for `else` that names the line (new code `E231`).
- `to_json(value)` writes JSON, and `to_json(value, pretty: true)` puts each item on its own line. Numbers keep every digit.
- `group_by(rows, row => row["city"])` puts items in groups, as a map of lists.
- Dates and times: `today()`, `now()`, `date("2026-12-23")`, `datetime("2026-12-23 14:30")`, `add_days`, `add_months`, `add_hours`, `add_minutes`, `add_seconds`, `days_between` and `seconds_between`. Dates can be compared and sorted, and have parts like `.year` and `.weekday`. Text that isn't a date is a failure for `else` (new code `E232`). **`Date` and `DateTime` are built-in types now**, so a program with its own type by either name needs another one.
- Time zones: `now("Asia/Tokyo")`, `today(zone)`, `datetime(text, zone)`, `in_zone(datetime, zone)` and `from_unix(seconds)`, with the hours that are skipped or repeated when clocks change handled: `disambiguation:` can be `"compatible"` (the default), `"earlier"`, `"later"` or `"reject"`. A `DateTime` knows its `.zone`, `.offset`, `.time` and `.unix`. An unknown zone (new code `E233`) and a rejected time (`E234`) are failures for `else`.
- Lists: `unique`, `any`, `all`, `shuffle` and `position_of`.
- Numbers: `abs`, `round_up`, `round_down`, `average`, `power`, `sqrt` and `with_commas`.
- Text for reports: `align_left(name, 12)` and `align_right("{total}", 8)` line up columns, and `repeat_text("-", 20)` draws a line.
- More hints for habits from other languages, like `Math.floor`, `JSON.stringify`, `strftime` and `padStart`.
- Files: `read_file`, `write_file`, `append_file` (which adds to the end), `rename_file` and `list_folder`. A missing file is a failure for `else` (new code `E228`): `read_file("notes.txt") else { "" }`.
- A program can only use files in the folder `tide` is run from. `tide run --allow ~/Music songs.tide` lets it use another folder too (new code `E229`). In Tidepool, each program gets a small pretend folder.
- A program that has looked at your files can't use `fetch` after that, so it can't send them to anyone, and `fetch` can't reach addresses on your own computer or network. `tide run --allow-web report.tide` allows both (new code `E230`). Fetching first and then saving to a file needs nothing.
- Hidden files, like `.env`, are off limits unless named with `--allow`, and a program can't write another Tide program.
- A new page on the docs site, Running programs safely: every flag, and what's up to you, especially when an AI agent runs commands.
- Another new page, What Tide runs on: what comes from Node and your browser, and what is Tide's own.
- A guide that teaches any AI agent or model to write Tide (`skills/tide/SKILL.md`, also in the npm package), with a new page on the docs site, Tide with AI agents. The site has `llms.txt` and `llms-full.txt` too: the docs as plain text for AI models.
- Text shown in a terminal can't use hidden codes to change colors or cover up other text.
- `random` and `pick` can't be guessed, so they're safe for making a password.
- `arguments()` gives the words after a program's name: `tide run report.tide june 2026`.
- `break` leaves a loop early, and `continue` skips to its next round: `let n = int(text) else { continue }`. Outside a loop they're an error (new code `E125`). **They're keywords now**, so a program that uses either as a name needs another one.
- Text: `replace(text, old, new)`, `starts_with(text, beginning)` and `ends_with(text, ending)`.
- `slice` takes part of a list or of text, `slice(items, 2, 4)`, counting from the end with a minus: `slice(file, -3)`.
- `find(items, i => i.price > 5)` gives the first item that fits, or `none`.
- Lists made with `var` can change at any position: `items.insert_at(2, "tea")` and `items.remove_at(1)`.
- Hints for habits from other languages. `"sea".upper()`, `len(items)`, `n += 1`, `elif`, `const` and many more are still errors, but the hint now shows Tide's way of writing it.
- `tide check --json cart.tide` gives what it finds as JSON, for editors, scripts and AI agents to read: each mistake's file, line, column, code, message and hint.
- `sort` can go by anything you work out from an item, `sort(items, by: i => i.price)`, and put the largest first, `sort(scores, largest_first: true)`.
- More list functions: `min` and `max` (which give `none` for an empty list), `reverse`, and `contains`, which looks for an item in a list or for text inside text: `contains(line, "error")`.
- `round(2.6)` gives the nearest whole number, and `round(price, 2)` keeps 2 decimal places and always shows them, so money looks like money. Exactly halfway goes away from zero, as taught at school: `round(2.5)` is `3`.
- Fixed: a program whose output stops being read, like `tide run long.tide | head -3`, crashed with an error from Node, or kept running forever if it never paused. It now stops quietly.

## 0.3.0

- Tide now looks for mistakes before it runs a program: unknown names, values that don't mix (`"5" + 1`), wrong calls, missing fields, changes to a `let`, and values that don't fit a type. When one is on a line that's sure to run, the program doesn't start, so it prints nothing first. A program that would have worked is never stopped.
- `tide check cart.tide` shows every mistake found, inside functions and `test` blocks too, without running anything. It also warns about a value that might be `none` where that wouldn't work, like `ages["Kim"] + 1`, and about a `match` with a missing case, like `6` for a dice roll.
- `tide check` warns about a changed copy of a record that nothing keeps, like `cart.add("tea")` instead of `cart = cart.add("tea")` (new code `E301`).
- Types can say what a list or a map holds, `List[Int]` and `Map[String, Int]`, and what a function gives back: `add(a: Int, b: Int): Int = a + b`. Everything put in the list later is checked too.
- `items.first` and `items.last` give a list's first and last items, or `none` when it's empty: `scores.last ?? 0`.
- `Response`, what `fetch` gives, can be used as a type: `show(page: Response) { … }`.
- Tide no longer needs any other package to run. Its exact decimals are its own code now, instead of decimal.js.
- Fixed: `//` and `%` could give a wrong answer for Decimals when the exact one needed more than 34 digits to work out.
- Fixed: a Decimal that grew past any useful size could crash Tide. It now gets a friendly error past 999,999 digits.
- Fixed: a key of the wrong kind given to a map method by a pipeline (`1.5 then ages.has()`) crashed Tide instead of showing an error.
- Fixed: a file saved with an invisible mark at the start (a "BOM", which some Windows editors add) gave an error on line 1.
- `tide explain cart.tide:4` says what a line of code does in plain English, and `tide explain cart.tide` explains the whole program. It doesn't run the code, and works offline.
- Tidepool has an Explain button for the line the cursor is on, or the lines selected, and line numbers beside the code.
- `tide fmt cart.tide` tidies a program into Tide's one official style: spacing, indenting, blank lines and lined-up comments. It never changes what the program does, and leaves a file with a mistake in it alone.
- A VS Code extension, in `vscode/`: syntax highlighting, comment toggling, bracket closing, indenting, and the Tide Dark and Tide Light themes. It installs from this repository for now (`docs/vscode.md`).
- A new, simpler logo: one bold wave, shaped like a tilde (`~`).
- Random numbers: `random(1 to 6)` gives a number from a range, and `pick(["red", "green"])` an item from any list.
- `json(text)` turns JSON, like a web API's answer, into maps and lists: `json(page.text)`. Numbers stay exact, `null` becomes `none`, and text that isn't JSON is a failure for `else err` (new code `E227`).
- An error inside a function now lists the calls that led to it, like `'average' was called from line 5.`

## 0.2.0

- `then` pipelines: `text then trim then split(" ")` passes each result into the next step, reading top to bottom. A step written as a call gets the value first: `text then split(",")` means `split(text, ",")`.
- `match`: `match score { 90 to 100 => "A" … _ => "Keep going!" }` picks the first case that fits. Cases can list several values (`"Sat", "Sun" =>`), use ranges, or run a block, and a match with no case that fits stops with an error.
- Maps: `["Sam": 30, "Ana": 28]`, `[:]` for an empty one. A missing key gives `none`; `ages["Kim"] = 41` adds or changes a key; `.has(key)`, `.remove(key)`, `.keys`, `.values`, `.length`; `for name, age in ages`.
- `??` gives a fallback for a missing value (`ages["Kim"] ?? 0`), and a `?` after a type lets it hold `none` (`var nickname: String? = none`). Errors about `none` point at `??`.
- Records: `type Item { name, price, qty = 1 }` makes a new kind of value, `Item(name: "Coffee", price: 4.50)` makes one, and `item.name` reads a field. Types can have methods that use `self`, `point with { x: 5 }` makes a changed copy, and a record in a `var` can change its fields. Types can be used in annotations: `let tea: Item = …`.
- Errors as values: `int(text) else err { … }` handles an expected failure where it happens, with the error as `err` and the block's last line as the value (`int(text) else { 0 }`). `int` and `decimal` given text that isn't a number, and `input()` at the end of the input, are expected failures; `fail(message)` makes one. Bugs are never caught.
- Tests: `test "adds numbers" { assert add(2, 3) == 5 }` blocks sit next to the code they check. `tide run` skips them; the new `tide test file.tide` runs the program, then every test, and shows what each failing `assert` compared (`assert is_even(4) == true, but is_even(4) gave false.`).
- The spec's tour program runs as written (`examples/tests/tour.tide`), and is in Tidepool's menu.
- Docs site: Tour lessons on pipelines, `match`, maps, your own types, handling failures and testing, and reference pages for maps, records and tests.
- Tasks: `start f(x)` runs a call in the background and gives a Task; `task.result` waits for its value. `together for url in urls { … }` runs every iteration at once and keeps the loop's order. Tasks take turns, so code between two waits is never interrupted, and a program waits for its tasks before it ends.
- `wait(seconds)` pauses, and `fetch(url)` gets a web page as a `Response` with `status`, `ok` and `text`. No answer at all is a failure for `else err`. In Tidepool, `fetch` only gets sites that let browser pages read them, and its error says so.
- Tidepool has a Test button that runs a program's `test` blocks and shows the report.
- Error codes: every error has a short code that never changes, shown as `Error E201 on line 2…` with `More: tide explain E201` at the end. Codes starting with `E1` are found while reading the code, `E2` while running it.
- `tide explain E201` tells an error's whole story: what went wrong, why Tide works that way, and an example with its fix. `tide explain` lists every code. Each code also has a page on the docs site, and Tidepool links an error's code to it.
- A `{` on a line of its own after `if`, `while` or `for` now gets its own error, saying to put it at the end of the line before.
- Built-in functions are values: `map(words, upper)` and `let shout = upper` work, and a built-in prints as `<function upper(text)>`.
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
