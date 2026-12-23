---
name: add-feature
description: Implement a Tide language feature, built-in or CLI command end to end (spec, lexer, parser, interpreter, examples, tests, docs). Use whenever the user asks to add or build something from the spec or roadmap, such as "add functions", "support maps" or "add a split built-in".
argument-hint: <feature, e.g. "functions and closures">
---

# Add a feature to Tide

Feature: $ARGUMENTS

## 1. Understand it before coding

- Read `docs/status.md` (what exists, what's next) and every spec section that mentions the feature: search `docs/tide-language-spec.md` for its keywords and check the syntax-rule tables, Core semantics, Decisions and Roadmap.
- Read `docs/decisions.md` for related choices already made.
- Write down the spec's rules for the feature, using the spec's own examples. Where the spec is silent, pick the simplest option and mark it `// SPEC-GAP: <key> — <why>`. If a gap would decide something big and user-visible (like what a range is as a value), ask the user first.
- Keep the slice thin: the smallest version that works end to end. Record what's left in `docs/status.md`.

## 2. Build it in pipeline order

| Stage | File | Typical change |
| --- | --- | --- |
| Lexer | `src/lexer.ts` | Keyword in `KEYWORDS`, operator in `OPERATORS` (longest first), newline-continuation sets |
| Tree | `src/ast.ts` | New node interface with a `span`, added to the `Expr` or `Stmt` union |
| Parser | `src/parser.ts` | A parse function at the right precedence level; remove the keyword from `NOT_YET`; friendly errors for likely mistakes |
| Rules | `src/rules.ts` | What the operation needs and its error, shared by the next two |
| Checker | `src/checker.ts` | What the new node could give; try the shared rule on each possible value. A built-in needs `check` and `gives` in `src/builtins.ts`. Code that may not run goes inside `maybe()`. Quiet unless certain |
| Runtime | `src/interpreter.ts`, `src/operators.ts`, `src/values.ts` | New `case` in `execute` / `evaluate` (TypeScript flags any missing case) |
| Formatter | `src/format.ts` | Only for new syntax; see "Check `tide fmt`" below |
| I/O | `src/host.ts`, `hosts/node.ts`, `MemoryHost` in `tests/run.ts` | Only if the feature talks to the outside world; `src/` never imports Node |

Keep the rules in CLAUDE.md: BigInt and `Decimal` (`src/decimal/`) only (never JS `number` for Tide values), `copyValue` on every store, no truthiness, lists from 1, every error a `TideError` with a span and a hint. `evaluate`/`execute` are async: `await` every call. Comments explain *why*, for a reader learning how languages work.

### Check `tide explain`

A new built-in needs its English in `src/english.ts`: what it gives (`GIVES`), what it does as a `then` step (`DOES`), or both. Without them it's still explained, but only as "calls round with x". A new kind of expression or statement needs its own words there or in `src/explain.ts` (TypeScript flags a missing one). Add a case to `tests/explain.test.ts`, then read `npm run dev -- explain <example>` from top to bottom: is every sentence true, and would a beginner follow it?

### Check `tide fmt`

The formatter reads the lexer's tokens, so most new syntax works by itself. For any new keyword, operator, bracket or block, check these in `src/format.ts`:

- An operator gets one space on each side. If it should sit tight (like `?` in `Int?`), add it to `NO_SPACE_BEFORE` or `NO_SPACE_AFTER`. If it can also go in front of a value, like the minus in `-5`, it needs a rule like `isMinusSign`.
- A keyword with a `{` block later in its statement, like `if` or `while`, goes in `BLOCK_WORDS`.
- A keyword that is a value, like `none`, goes in `endsValue`.
- A new bracket goes in `OPENERS` and `CLOSERS`. A new kind of comment or string needs its own look.

Then write the syntax badly spaced, and over several lines, in a scratch file, and run `npm run dev -- fmt <file>`. Add a messy → tidy case to `tests/format.test.ts` for each new piece of syntax, even if the formatter needed no change. If the style itself gains a rule, add it to `site/src/content/docs/reference/formatting.md` and to "Formatting" in the spec.

## 3. Prove it

- `examples/<feature>.tide` with a hand-written `examples/<feature>.out`, using the feature the way a learner would. Add `examples/errors/<feature>_<mistake>.tide` + `.out` for the most likely mistakes.
- Write `.out` files from what the spec says should print, then compare. If you use `npm run examples:update`, review every `.out` it changes.
- Unit tests for every edge case and every error path you added, in the matching `tests/*.test.ts` file (the table in `docs/architecture.md` says which file covers what). CLI changes go in `tests/cli.test.ts`.
- Use all of the new syntax in the example: `tests/format.test.ts` checks that `tide fmt` leaves every example outside `errors/` as it is, so that is what catches a formatter that spaces it wrongly. If it fails, decide which one is wrong before running `tide fmt` on the example.
- `npm run inspect -- ast "<snippet>"` to check the tree has the intended shape.
- `npm run coverage` must stay at 100% of statements, branches, functions and lines. Open `coverage/index.html` to find what's missing. Never lower the thresholds; see "Testing" in CLAUDE.md for the rare unreachable-code case.
- `npm run check` must pass.

## 4. Update the docs (part of the feature)

- `docs/status.md`: feature rows, roadmap position, "Suggested next steps".
- `CHANGELOG.md` under **Unreleased**.
- `docs/decisions.md`: a row per new SPEC-GAP (the tests enforce this).
- `docs/architecture.md` if a file was added or a design choice changed; `README.md` if usage changed; `CLAUDE.md` if you hit a trap a future session should know.
- The guide for AI agents, `skills/tide/SKILL.md`: a new built-in, property, method or keyword goes in its lists (`tests/skill.test.ts` fails without it). Add a rule or a row under "Habits to drop" only if an agent would get it wrong: the file must stay under 12 KB.
- The scorecard (`scorecard/`), only for a major feature that changes how agents write programs and that no task touches: see "When to change it" in `docs/agents.md`. Don't run it; tell the owner it changed.
- The docs site (`site/src/content/docs/`): the matching page in `reference/`, and the tour lesson if learners will use it. Every ```` ```tide ```` block there needs a hand-written Output block (see `docs/site.md`); `tests/site.test.ts` runs them. A new keyword also goes in `syntax/tide.tmLanguage.json`.

## 5. Done loop: repeat until a whole pass is clean

Run the loop in "Definition of done" in CLAUDE.md: check → build and run for real → review → fix and repeat. For a feature, also check in the review:

- Every spec rule you wrote down in step 1 has a test that would fail if that rule broke.
- The examples read like something a learner would actually write, and the error examples cover the mistakes they'd actually make.
- `docs/status.md` describes the feature as it now is, including what's left.

Don't report until a pass is clean. After 5 passes that aren't clean, stop and report what's failing instead of loosening a test or threshold.

## 6. Report

What works (with a short snippet and its output), every SPEC-GAP decision, how many passes of the done loop it took and what they caught, and what's left. Never stage or commit; the owner does git. End with a suggested commit message in the format in `docs/commits.md` (usually `feat(<scope>): …`).
