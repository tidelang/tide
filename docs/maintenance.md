# Keeping Tide working as Node and browsers change

Tide has no packages to update at run time, but it stands on Node, on browsers and on JavaScript itself. They change slowly and rarely break anything. This page says what Tide relies on, what would notice a change, and what to do. For users, the site has `start/under-the-hood.md`; keep the two in step.

## What Tide relies on

`tests/docs.test.ts` checks that every `node:` module `hosts/` and `cli/` import is in this table.

| From | Used for | Where | If it changed | What notices |
| --- | --- | --- | --- | --- |
| `node:fs/promises`, `node:path`, `node:os` | Files, and the limits on them | `hosts/node-files.ts`, `hosts/disk.ts`, `cli/main.ts`, `cli/agents.ts` | Files fail, or **a limit could leak**: links, hidden files and Windows paths depend on exactly how these behave | `tests/files.test.ts`, on a real disk |
| `node:crypto` | Telling an edited copy of the guide from an old one | `cli/agents.ts` | `tide agents` would ask before every update | `tests/agents.test.ts` |
| `node:readline`, `node:stream`, `process` | `print`, `input`, the REPL, exit codes | `hosts/node.ts`, `cli/` | Lost lines, or a crash when output is piped | `tests/node-host.test.ts`, `tests/cli.test.ts` (real processes) |
| `node:dns/promises`, `node:net` | Refusing addresses on the user's own network | `hosts/node-web.ts` | **A private address could be reached** | `tests/node-host.test.ts` |
| `fetch`, `AbortSignal.timeout` | `fetch` | `hosts/web.ts` | Pages don't arrive. In Node, **redirects must stay visible** (`redirect: "manual"`), or a page could send Tide on to a private address | `tests/node-host.test.ts`; `npm run browser:check` |
| `setTimeout`, `crypto.getRandomValues` | `wait`, chance | `hosts/web.ts` | Programs hang, or dice stop varying | `tests/node-host.test.ts`; `npm run browser:check` |
| `Date.now`, `Intl.DateTimeFormat`, `Intl.supportedValuesOf` | The clock and time zones | `hosts/clock.ts` | Wrong times. Governments change zones every year, and the new rules arrive with a new Node or browser, so an old one can be an hour out | `tests/zones.test.ts`; `npm run browser:check`, which starts Chrome in four zones |
| Web Workers, `postMessage`, `localStorage`, the page's own elements | Tidepool, the Tour's examples and challenges | `hosts/browser.ts`, `site/src/tidepool/`, `site/src/components/` | Programs don't run, or Stop doesn't stop | `npm run browser:check` only |
| `Intl.Segmenter`, `toUpperCase`, `toLowerCase` | Characters as people see them, capitals | `src/values.ts`, `src/builtins.ts` | A new Unicode version can count a new emoji differently. That's expected, not a bug | `tests/operators.test.ts`, `tests/builtins.test.ts` |
| `BigInt`, `Map`, `JSON` for text in quotes, and the messages of a `RangeError` | Numbers, maps, JSON, "too big" errors | `src/` | The messages are the fragile part: JavaScript doesn't promise their wording, and `tooBigError` in `src/interpreter.ts` reads it. A friendly error would turn into an internal one | `tests/interpreter.test.ts` |

## What is tested, and where

| | Tested automatically | By hand, before a release | Not tested |
| --- | --- | --- | --- |
| Node | 24 and 26, on Linux and Windows, on every pull request and push to `main` (CI) | macOS, on whichever Node the owner develops with | Other versions. Node 25 should work, but odd-numbered versions are short-lived; below 24, npm warns |
| Chrome | The version installed, with `npm run browser:check` | | Older versions |
| Safari, Firefox | | The newest version, with the quick look below | Older versions |
| Edge, Brave and others built from Chrome's code | | | They should behave like Chrome |

That's enough for now because Tidepool and the Tour use only long-standing browser features, and a Tour example that can't become an editor stays an ordinary code block. If a bug ever slips through in Safari, Firefox or an older version, automate that browser (it's on the roadmap in `docs/status.md`).

## Time zones, and Temporal

Tide asks `Intl` one question, "how far ahead of UTC is this zone at this moment?", and works out the rest in `src/zones.ts`. JavaScript's newer `Temporal` would answer more, but Node 24 and some browsers don't have it. The tests use it instead: on Node 26, every clock change in every zone from 1970 to 2040 must come out the same. On Node 24 that one test is skipped, and the hand-written ones still run. Once every supported Node and browser has `Temporal`, `src/zones.ts` could become a thin layer over it.

A zone can have an old and a new name (`Asia/Calcutta`, `Asia/Kolkata`). Both work, but which one `now().zone` gives for the computer's own zone is up to Node or the browser.

## The real-browser check

`npm run browser:check` builds the site and opens Tidepool in real Chrome, with no window and an empty profile. It runs every example with the real buttons and compares the output with its `.out` file, then checks the clock, time zones, chance, waiting, web requests, files, typed answers, Stop, Explain, error links and share links. Last, it opens every Tour lesson, runs each of its examples in place, solves each challenge, and tries changing, stopping and resetting one. It takes under a minute after the build, needs Chrome and the internet, and uses no package (`scripts/browser-check.ts`). It isn't part of `npm run check` or CI yet (that's on the roadmap in `docs/status.md`), so run it by hand:

- before every release (`docs/releasing.md`)
- after changing `hosts/browser.ts`, `hosts/web.ts`, `hosts/memory-files.ts`, Tidepool or the Tour's examples, or updating Starlight

It covers Chrome, and browsers built from the same code when `CHROME` holds their path. For Safari and Firefox, open Tidepool before a release and try four things: run Hello, answer `input()` in Guess the number, press Stop during `while true { }`, and open a Share link. Then change and run an example in a Tour lesson.

## When a new Node version comes out

Node gets a new major version about once a year and supports each for a few years: see its [release schedule](https://nodejs.org/en/about/previous-releases).

1. Add the new version to the matrix in `.github/workflows/ci.yml`. If every check passes, Tide supports it.
2. When it becomes the active LTS, develop on it: `.nvmrc`, and "Node" in `CLAUDE.md` and `docs/architecture.md`.
3. When the oldest supported version stops getting security fixes, raise the minimum. `CLAUDE.md` lists the files to change together; also change it on the site's install and under-the-hood pages. It's a breaking change for users, so say so in the changelog.

## When something breaks

1. Find what changed: run the failing test on the older Node (`nvm use 24`) and the newer one.
2. Fix it in `hosts/`. The core in `src/` can't touch Node or the browser, so a fix rarely belongs there.
3. For anything in **bold** above, treat it as a security problem: see `SECURITY.md`.
4. If the test missed it, add the test first.
