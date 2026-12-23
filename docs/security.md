# Security guardrails

How this repository and the `@tidelang/tide` package are protected, and what the owner needs to set up by hand. `tests/security.test.ts` checks the parts that live in the repository, so `npm run check` fails if one is removed. Reporting a problem: `SECURITY.md`.

## What a Tide program can do

Print, ask for input, wait, use files in one folder, and get web pages with `fetch` (GET requests to `http://` and `https://` addresses only). Nothing else: the core in `src/` has no file or process access of its own, and reaches files and the web only through its `Host` (`tests/docs.test.ts` forbids Node imports there; `tests/security.test.ts` forbids `eval` and any package). `fetch` can reach anything the computer can, local addresses included, and an address can carry what someone typed, so a stranger's program is worth reading first. Limits on nesting, recursion and size turn hostile programs into friendly errors instead of crashes. The lexer refuses the invisible Unicode direction controls used in "Trojan Source" attacks, which make code look different from what runs.

**Files** (`hosts/node-files.ts`, tested in `tests/files.test.ts`): a program can read and change what's in the folder `tide` is run from, and in folders named with `--allow` before the file. Paths are checked as written, then again with links followed, and a refusal can't be hidden with `else`. What this doesn't stop:

- Inside the folder a program can change anything, itself, hidden files and scripts included. Run a stranger's program from an empty folder, not from your home folder or a project.
- A program can `fetch` an address holding what it read, so it can send the folder's files away.
- Another program swapping a folder for a link between the check and the use. A Tide program can't make links itself.

## Dependencies (supply chain)

| Guardrail | Where | Stops |
| --- | --- | --- |
| Install scripts never run | `.npmrc`, `npm ci --ignore-scripts` in CI | A compromised package's `postinstall` stealing tokens or planting code |
| Every package from `https://registry.npmjs.org` with a `sha512` hash | `package-lock.json`, checked by the tests | A lockfile edited to download from somewhere else |
| `npm audit signatures` in CI | `.github/workflows/ci.yml` | Tampered downloads |
| Dependabot waits 7 days before suggesting a version | `.github/dependabot.yml` | Fresh malicious versions, which are usually caught and pulled within days |
| No runtime dependencies, no install scripts in the package, a `files` allowlist | `package.json`, checked by the tests | Running code on users' machines at install; publishing stray files like `.env` |
| The docs site is a separate `private` package with its own lockfile and `.npmrc`, under the same rules (registry-only lockfile, install scripts off, Dependabot cooldown, `npm audit signatures`) | `site/`, checked by the tests | Site dependencies reaching the npm package; publishing the site by accident |
| Tidepool runs a visitor's program (maybe from someone else's share link) in a Web Worker, and shows its output as text only, never as HTML | `site/src/components/Tidepool.astro` | A shared program freezing the page, or its output running as script on the site |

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
