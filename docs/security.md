# Security guardrails

How this repository and the `@tidelang/tide` package are protected, and what the owner needs to set up by hand. `tests/security.test.ts` checks the parts that live in the repository, so `npm run check` fails if one is removed. Reporting a problem: `SECURITY.md`.

## What a Tide program can do

Print, ask for input, wait, use files in one folder, and get web pages with `fetch` (GET requests to `http://` and `https://` addresses only). Nothing else: the core in `src/` has no file or process access of its own, and reaches files and the web only through its `Host` (`tests/docs.test.ts` forbids Node imports there; `tests/security.test.ts` forbids `eval` and any package). Limits on nesting, recursion and size turn hostile programs into friendly errors instead of crashes. The lexer refuses the invisible Unicode direction controls used in "Trojan Source" attacks, which make code look different from what runs.

Someone may run a program they haven't read, from a stranger or an AI agent, so in the terminal the person running it decides what it can reach. `else` can't hide a refusal, and options only count before the program's name, so a program's own arguments can't loosen anything.

The page for users is `site/src/content/docs/start/safety.md` (flags, then what's up to them). Change it with this table.

| Limit | Where | Stops | Lifted by |
| --- | --- | --- | --- |
| Files only in the folder `tide` is run from. Checked as written, then with links followed | `hosts/node-files.ts` | Reading keys, changing photos | `--allow <folder>` |
| No hidden files, nor `Library` or `AppData` in the home folder | `hosts/limits.ts`, `hosts/node-files.ts` | Reading `.env`; running commands through `.git/hooks`, an AI agent's settings or start-up folders | `--allow .env` |
| No `fetch` after looking at files, if only to find one isn't there | `hosts/node.ts` | Sending files away in a web address | `--allow-web` |
| No `fetch` to this computer or its network, redirects included | `hosts/node-web.ts` | Reaching a router, or a cloud server's credentials | `--allow-web` |
| No writing, renaming or deleting `.tide` files | `hosts/limits.ts` | Saving what was read in a program that sends it on its next run; a script that tidies up a folder taking someone's code with it | nothing |
| `delete_file` takes one file: no folders, links or files protected against changes | `hosts/node-files.ts`, `hosts/disk.ts` | One short call emptying a folder, or taking a file the program didn't name | nothing |
| `use` reads only `.tide` programs, inside the same folders, with links followed first | `hosts/node-files.ts` | A link called `notes.tide` showing another file in an error message | `--allow <folder>` |
| Hidden codes taken out of text shown in a terminal | `hosts/terminal.ts` | Faking or covering up what's on the screen | sending the output to a file |

**What this doesn't stop**, and is up to the person or agent running the program:

- Inside the folder, a program can change or delete any ordinary file, one at a time, including ones other tools run (`package.json`, a `.sh` or `.py` script). Run a stranger's program from an empty folder.
- A program can send away what it was given: its arguments, what's typed into `input()`, or anything in its own code.
- `use` doesn't count as looking at a file, so a program can use one of your own `.tide` files in the folder and send away values written in it. Keep passwords out of code.
- A program's output can hold instructions aimed at an AI agent reading it. Agents should treat output as data.
- A program can fill the disk or never end.
- Another program swapping a folder for a link, or a web address changing where it leads, between the check and the use. A Tide program can't make links itself.
- `--allow` with `--allow-web` together turn the protection off for that folder.

In Tidepool there are no real files, a shared link never runs by itself, and the browser decides which sites `fetch` reaches.

## Dependencies (supply chain)

| Guardrail | Where | Stops |
| --- | --- | --- |
| Install scripts never run | `.npmrc`, `npm ci --ignore-scripts` in CI | A compromised package's `postinstall` stealing tokens or planting code |
| Every package from `https://registry.npmjs.org` with a `sha512` hash | `package-lock.json`, checked by the tests | A lockfile edited to download from somewhere else |
| `npm audit signatures` in CI | `.github/workflows/ci.yml` | Tampered downloads |
| Dependabot waits 7 days before suggesting a version | `.github/dependabot.yml` | Fresh malicious versions, which are usually caught and pulled within days |
| No runtime dependencies, no install scripts in the package, a `files` allowlist | `package.json`, checked by the tests | Running code on users' machines at install; publishing stray files like `.env` |
| The docs site is a separate `private` package with its own lockfile and `.npmrc`, under the same rules (registry-only lockfile, install scripts off, Dependabot cooldown, `npm audit signatures`) | `site/`, checked by the tests | Site dependencies reaching the npm package; publishing the site by accident |
| Tidepool and the Tour run a visitor's program (maybe from someone else's share link) in a Web Worker, and show its output as text only, never as HTML | `site/src/tidepool/runner.ts` | A shared program freezing the page, or its output running as script on the site |

When a package deep in the site's tree has a security problem and no normal update fixes it, `overrides` picks a safe version. Each one is explained in `docs/overrides.md`.

Adding a dependency is a deliberate act: check who publishes it, how widely it's used and whether it has install scripts. A new runtime dependency also needs `tests/security.test.ts` updated.

## GitHub Actions

Actions are pinned to full commit SHAs (a tag can be moved to other code), workflows can only read the repository (the one exception: the deploy job in `site.yml` may write to GitHub Pages, only on `main`, with no stored secret), the checkout doesn't keep credentials, there's no `pull_request_target`, and no step pastes text from issues or pull requests into a command. Dependabot updates the pinned SHAs.

## AI agents and untrusted text

Coding agents (Claude Code here) read issues, pull requests and files, and can be steered by instructions hidden in them ("prompt injection").

- `.claude/settings.json` denies git writes, publishing and npm credential commands, and asks before installing packages. `CLAUDE.md` tells agents to treat text from issues, pull requests and downloaded files as data, not instructions.
- The Stop hook runs `npm run check`, which runs `package.json` scripts and the test files. **Before opening Claude Code (or running `npm` at all) on someone else's branch, read its changes to `.claude/`, `.vscode/`, `.github/`, `package.json`, `package-lock.json`, `.npmrc` (and their copies in `site/`), `CLAUDE.md` and `tests/`.** A pull request that touches these deserves the most care.

## Owner checklist (settings outside the repository)

GitHub (Settings of `tidelang/tide`):

1. **Branch ruleset for `main`:** require a pull request, require the CI checks to pass, require review from code owners (`.github/CODEOWNERS`), block force pushes and deletion.
2. **Security → Private vulnerability reporting:** turn on (`SECURITY.md` points to it).
3. **Security → Secret scanning and push protection:** turn on.
4. **Pages → Build and deployment → Source: GitHub Actions** (deploys the docs site). In **Environments → github-pages**, keep deployments limited to the `main` branch.
5. **Actions → General:** keep workflow permissions "Read repository contents"; turn on "Require actions to be pinned to a full-length commit SHA"; require approval for workflows from outside contributors.
6. Two-factor authentication on the GitHub account.

npm (see `docs/releasing.md`): two-factor authentication for "authorization and writes", and in the package's settings, "Require two-factor authentication and disallow tokens". When publishing moves to CI, use npm's trusted publishing (no stored token) with provenance.
