# Implementation status

Where the implementation stands against the spec. Update this with every change that adds, removes or changes a feature. **Last updated:** 2026-12-20 (text and list built-ins added).

**Roadmap position:** v0.1 · Foundations is complete: version 0.1.0 is published on npm as `@tidelang/tide` (the `tide` command; `docs/releasing.md`). Done-line "FizzBuzz and loops run" ✅ (`examples/loops.tide`). The docs site is built (`site/`, see `docs/site.md`), with a first version of Tidepool.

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
| `.length` (graphemes for strings), `.is_empty`, `.add(x)` | ✅ | `examples/lists.tide` |
| `let` (frozen) / `var`, reassignment | ✅ | `examples/errors/let_frozen*.tide` |
| `if` / `else` / `else if` as expressions; block value = last line | ✅ | `examples/loops.tide` |
| `while`, `repeat N`, `for x in`, `for x, n in`, `1 to 10`, `1 until 10` | ✅ | `examples/loops.tide` |
| Ranges as values are Lists (`1 to 5` is `[1, 2, 3, 4, 5]`), at most 1,000,000 numbers | ✅ | `examples/ranges.tide` |
| Value semantics (copies on assignment) | ✅ simple deep copy; copy-on-write later | `examples/copies.tide` |
| `print` (exactly one value), `input(prompt)` | ✅ | `examples/hello.tide`, `tests/interpreter.test.ts` |
| `int(value)`: text or a Decimal to an Int; `decimal(value)`: text or an Int to a Decimal, keeping the places typed | ✅ | `examples/numbers_from_text.tide` |
| No implicit conversions, no truthiness, index 0 error | ✅ | `examples/errors/` |
| Friendly errors: line, column, source line, `^`, hint, "Did you mean …?" | ✅ | `examples/errors/` |
| Functions `add(a, b) = …` and `greet(name) { … }`, last line returned, `return`, recursion (limit 10,000 deep) | ✅ | `examples/functions.tide` |
| Arrows `x => …`, `(a, b) => …`, `() => { … }`; functions as values (stored, passed, returned, printed) | ✅ | `examples/functions.tide` |
| Closures: functions read and change outer `var`s; fresh loop variables per iteration | ✅ | `examples/closures.tide` |
| Arguments and results are copies; parameters can't be reassigned | ✅ | `examples/errors/functions_change_parameter.tide` |
| Built-ins as values (`let p = print`, `map(words, upper)`) | ❌ | only functions made in Tide can be passed; the error hints to wrap one in an arrow |
| Named arguments (`resize(img, width: 800)`) and default values (`f(a, b = 2)`), for functions, arrows, built-ins and methods | ✅ | `examples/named_arguments.tide` |
| Type annotations `: Int` on `let`, `var`, parameters and arrows, checked while running | ✅ | `examples/types.tide` |
| Maps `["k": v]`, `[:]` | ❌ | parser gives "isn't supported yet" |
| `?` optionals, `??`, `else err` | ❌ v0.2 | `??` and `?` are lexed only |
| `match` | ❌ v0.2 | keyword reserved |
| `type` records, `with` copies | ❌ v0.2 | |
| `then` pipelines | ❌ v0.3 | keyword reserved |
| Return types, `Int?`, `List[Int]`; the type checker | ❌ v0.3 | `Int?` and `List[Int]` get an error saying they aren't supported yet; a return type (`f(x): Int = …`) gets a plain "Unexpected ':'" |
| `use` imports, `test` blocks, `start` / `together` | ❌ later | |
| Standard library, text and lists: `split`, `join`, `trim`, `upper`, `lower`, `sort`, `sum`, `map`, `filter` (`src/builtins.ts`) | ✅ | `examples/text.tide`, `examples/list_functions.tide`, `tests/builtins.test.ts` |
| More of the standard library: sorting by a key or largest first, `min` / `max`, `reverse`, `contains`; random numbers; files, CSV and JSON, dates, web requests | ❌ | |

## Tools

| Tool | Status |
| --- | --- |
| `tide run file.tide`, `tide file.tide` (shebang scripts) | ✅ |
| `tide repl` (keeps variables, multi-line input for unclosed blocks) | ✅ |
| `tide --version`, `tide --help` | ✅ |
| `tide test`, `tide fmt`, `tide explain` | ❌ later |
| Dev tooling: `npm run inspect` (tokens / tree), VS Code debug configurations, Prettier | ✅ |
| Tests at 100% coverage, enforced by `npm run check`; CI on Linux and Windows, Node 24 and 26 | ✅ |
| Security guardrails: pinned CI actions, Dependabot with a 7-day cooldown, no install scripts, `tests/security.test.ts` (see `docs/security.md`) | ✅ |
| Release tags, automated npm publish | ❌ see the infrastructure roadmap below |
| Docs site (`site/`): home, install, Why Tide?, 13-lesson Tour of Tide, 11-page language reference, roadmap, changelog; every Tide code block tested; deployed to GitHub Pages by `.github/workflows/site.yml` | ✅ `tests/site.test.ts`, `docs/site.md` |
| Syntax highlighting: `syntax/tide.tmLanguage.json` with the Tide Light and Tide Dark themes, used by the docs site | ✅ `tests/site.test.ts` |
| VS Code extension (using the same grammar) | ❌ v0.3 in the roadmap |
| Standard library page generated from `##` doc comments | ❌ waits for the standard library |
| Tidepool (`site/src/content/docs/tidepool.mdx`, `hosts/browser.ts`): editor, Run, Stop, `input()`, examples from `examples/`, share links; runs in a Web Worker and stops after 5,000 lines of output | ✅ `tests/browser-host.test.ts` |
| Tidepool highlights code as you type, in the docs' colours (`src/highlight.ts`) | ✅ `tests/highlight.test.ts` |
| Tidepool: Explain button, editable Tour examples | ❌ |

## Known limitations

- The async tree-walker is slow for very long loops (every step is a Promise). Fine for now.
- The CLI has no runaway-loop guard (Ctrl+C stops it). Tidepool's Stop button ends the program's Web Worker.
- Tidepool's editor is a text box with colours behind it: no line numbers, auto-indent or bracket matching.
- Errors inside a function show where the error happened, but not the chain of calls that led there.

## Waiting for v0.2

Left open on purpose until errors-as-values (`else err`) exist. Settle each when v0.2 starts, then delete its `SPEC-GAP` and its row in `decisions.md`.

1. **`top-level-return`:** `return` outside a function is a parse error today (`parseReturn` in `src/parser.ts`). The tour uses `return` at the top level inside `else err` to stop the program. Decide whether a top-level `return` stops the whole program, and whether that's allowed anywhere or only inside `else err`.
2. **`input-at-end`:** `input()` after the input has ended stops the program with an error (`input` in `src/builtins.ts`). Make it an expected failure that `let line = input("> ") else err { … }` can handle.
3. **`int-failure`** and **`decimal-builtin`:** `int("abc")` and `decimal("abc")` stop the program with an error (`src/builtins.ts`). Make them expected failures for `let n = int(text) else err { … }`, as the spec's rule 23 shows.
4. **The tour as a test:** v0.2's done-line is "the tour program runs". When it does, add it as an example and check its expected output against the comments in the spec's tour (`Total: 9.00` already works with decimal places).

## Project infrastructure roadmap

In order; the first item is next.

1. **Git tags and GitHub Releases** (next): tag each version (`v0.1.0`) and publish a GitHub Release whose notes come from that version's `CHANGELOG.md` section. If the tool chosen reads commit prefixes (`docs/commits.md`), add a CI check on pull-request titles then.
2. **Automated npm publish**: a workflow that runs on a version tag, runs `npm run check` and the build, and publishes `@tidelang/tide` with npm trusted publishing (no stored token) and provenance.
3. **Standalone downloads** (the spec's install stage 2): `bun build --compile` binaries for macOS, Windows and Linux attached to each GitHub Release.

## Suggested next steps (language)

1. **Built-ins as values**, so `map(words, upper)` works without an arrow: a function value that wraps a `Builtin` (it needs a `typeName`, `repr`, equality and a way to be called from `callFunction`'s callers).
2. **Random numbers** (the stdlib's second priority, for guess-the-number), then the rest of the list helpers above.
3. **A call chain in errors** (a short "called from line …" list), now that errors can happen deep inside functions.
4. **Maps** with `["k": v]`, which forces deciding missing-key behavior alongside `?`.
5. **A better Tidepool:** Tour examples you can edit and run in place. Line numbers and auto-indent would need a real editor (CodeMirror, as the spec suggests, needs the owner's OK as a dependency).
