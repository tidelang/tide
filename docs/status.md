# Implementation status

Where the implementation stands against the spec. Update this with every change that adds, removes or changes a feature. **Last updated:** 2026-12-07 (functions and closures).

**Roadmap position:** working toward v0.1 · Foundations. Done-line "FizzBuzz and loops run" ✅ (`examples/loops.tide`). Still missing for v0.1: named arguments.

## Language

| Feature | Status | Example / test |
| --- | --- | --- |
| Full v0.1 token set (keywords, `and`/`or`/`not`, `1_000`, strings with `{…}` and `\{`, `"""`, `#` / `##`, newline continuation) | ✅ | `tests/lexer.test.ts` |
| Values: Int (BigInt), Decimal (exact), String, Bool, List, `none` | ✅ | `examples/math.tide` |
| Arithmetic `+ - * / // %`, `/` exact, `//` whole | ✅ | `examples/math.tide` |
| Comparisons, `==` by value, `!=` | ✅ | `examples/lists.tide` |
| `and` / `or` / `not` (short-circuit, Bool only) | ✅ | `tests/interpreter.test.ts` |
| String interpolation, escapes, `"""` multi-line | ✅ | `tests/lexer.test.ts` |
| List literals, 1-based indexing, negative indexes, `items[i] = x` | ✅ | `examples/lists.tide` |
| `.length` (graphemes for strings), `.is_empty`, `.add(x)` | ✅ | `examples/lists.tide` |
| `let` (frozen) / `var`, reassignment | ✅ | `examples/errors/let_frozen*.tide` |
| `if` / `else` / `else if` as expressions; block value = last line | ✅ | `examples/loops.tide` |
| `while`, `repeat N`, `for x in`, `for x, n in`, `1 to 10`, `1 until 10` | ✅ | `examples/loops.tide` |
| Value semantics (copies on assignment) | ✅ simple deep copy; copy-on-write later | `examples/copies.tide` |
| `print` (exactly one value), `input(prompt)` | ✅ | `examples/hello.tide`, `tests/interpreter.test.ts` |
| No implicit conversions, no truthiness, index 0 error | ✅ | `examples/errors/` |
| Friendly errors: line, column, source line, `^`, hint, "Did you mean …?" | ✅ | `examples/errors/` |
| Functions `add(a, b) = …` and `greet(name) { … }`, last line returned, `return`, recursion (limit 10,000 deep) | ✅ | `examples/functions.tide` |
| Arrows `x => …`, `(a, b) => …`, `() => { … }`; functions as values (stored, passed, returned, printed) | ✅ | `examples/functions.tide` |
| Closures: functions read and change outer `var`s; fresh loop variables per iteration | ✅ | `examples/closures.tide` |
| Arguments and results are copies; parameters can't be reassigned | ✅ | `examples/errors/functions_change_parameter.tide` |
| Built-ins as values (`let p = print`, `map(print)`) | ❌ | only functions made in Tide can be passed |
| Named arguments, default values (`f(a, b = 2)`) | ❌ next | `:` in a call gives "isn't supported yet" |
| Maps `["k": v]`, `[:]` | ❌ | parser gives "isn't supported yet" |
| `?` optionals, `??`, `else err` | ❌ v0.2 | `??` and `?` are lexed only |
| `match` | ❌ v0.2 | keyword reserved |
| `type` records, `with` copies | ❌ v0.2 | |
| `then` pipelines | ❌ v0.3 | keyword reserved |
| Type annotations (`: Int`) | ❌ | parser gives "isn't supported yet" |
| `use` imports, `test` blocks, `start` / `together` | ❌ later | |
| Standard library (`split`, `join`, `sort`, `map`, …, `int()`) | ❌ | |

## Tools

| Tool | Status |
| --- | --- |
| `tide run file.tide`, `tide file.tide` (shebang scripts) | ✅ |
| `tide repl` (keeps variables, multi-line input for unclosed blocks) | ✅ |
| `tide --version`, `tide --help` | ✅ |
| `tide test`, `tide fmt`, `tide explain` | ❌ later |
| Dev tooling: `npm run inspect` (tokens / tree), VS Code debug configurations, Prettier | ✅ |
| Tests at 100% coverage, enforced by `npm run check`; CI on Linux and Windows, Node 24 and 26 | ✅ |
| Dependabot, release tags, automated npm publish | ❌ see the infrastructure roadmap below |
| Syntax highlighting (`tide.tmLanguage.json`, VS Code extension) | ❌ v0.3 in the roadmap; useful earlier |
| `hosts/browser.ts`, Tidepool, docs site (`site/`) | ❌ later |

## Known limitations

- The async tree-walker is slow for very long loops (every step is a Promise). Fine for now.
- No Stop button / runaway-loop guard yet (planned hook: loop cases in `execute`).
- Errors inside a function show where the error happened, but not the chain of calls that led there.
- Decimals print without trailing zeros (`9`, not `9.00`); see `decimal-trailing-zeros` in `decisions.md`.

## Project infrastructure roadmap

In order; the first item is next.

1. **Dependabot** (next): `.github/dependabot.yml` checking npm packages and GitHub Actions weekly, with dev dependencies grouped into one pull request. CI then shows whether each update is safe.
2. **Git tags and GitHub Releases**: tag each version (`v0.1.0`) and publish a GitHub Release whose notes come from that version's `CHANGELOG.md` section. If the tool chosen reads commit prefixes (`docs/commits.md`), add a CI check on pull-request titles then.
3. **Automated npm publish**: a workflow that runs on a version tag, runs `npm run check` and the build, and publishes `@tidelang/tide` to npm with provenance.
4. **Standalone downloads** (the spec's install stage 2): `bun build --compile` binaries for macOS, Windows and Linux attached to each GitHub Release.

## Suggested next steps (language)

1. **Named arguments** (`resize(img, width: 800)`), probably with default values. This completes v0.1.
2. **Text and list basics** from the stdlib priorities: `int()`, `split`, `join`, `trim`, `upper`, `lower`, `sort`, `sum`, `map`, `filter`. `map` / `filter` take arrows; decide then whether built-ins become values too.
3. **A call chain in errors** (a short "called from line …" list), now that errors can happen deep inside functions.
4. **Maps** with `["k": v]`, which forces deciding missing-key behavior alongside `?`.
5. **Browser host + a minimal Tidepool page**, to prove the async design in a Web Worker.
