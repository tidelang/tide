# Commit messages

Tide uses [Conventional Commits](https://www.conventionalcommits.org/). Nothing enforces it: the owner writes commits by hand, and agents draft messages in this format (the `ready-to-commit` skill does). Enforcement is deferred until the release automation on the infrastructure roadmap in `status.md`, which may read these prefixes.

## Format

```
<type>(<optional scope>): <subject>

<optional body: what changed and why, wrapped at about 72 characters>

<optional trailers, e.g. Co-Authored-By:>
```

- **Subject:** imperative and lowercase ("add", not "Added"), no period, 60 characters or fewer including the prefix.
- **Body:** say *why*, not just what; the diff already shows what. Leave it out for small, obvious changes.
- **Breaking change:** add `!` after the type (`feat!: …`) and a `BREAKING CHANGE: …` line in the body. Before 1.0 this means a minor version bump.
- **One change per commit.** If the subject needs "and", consider two commits.

## Types

| Type | Use for | Version bump (once automated) |
| --- | --- | --- |
| `feat` | A new language feature, built-in or CLI command a user can see | minor |
| `fix` | A bug fix a user can see, including a wrong or confusing error message | patch |
| `docs` | Documentation only (`docs/`, README, CLAUDE.md, skills) | none |
| `test` | Tests or examples only, no behavior change | none |
| `refactor` | Code restructured with no behavior change | none |
| `perf` | Faster or leaner, no behavior change | patch |
| `build` | Dependencies, `package.json`, TypeScript or build config | none |
| `ci` | `.github/workflows/` | none |
| `chore` | Anything else (tooling, `.claude/` settings, housekeeping) | none |

A change that is mostly one type takes that type; the tests and docs that come with a feature don't need their own commit.

## Scopes (optional)

The part of Tide it touches: `lexer`, `parser`, `interpreter`, `cli`, `repl`, `host`, `errors`, `examples`, `deps`, `release`. Leave the scope out when a change spans several.

## Examples

```
feat(interpreter): add functions and closures
fix(repl): keep reading after a line ends with an operator
docs: explain the definition-of-done loop
build(deps): update vitest to 5.1.2
ci: test on Windows as well as Linux
feat: initial Tide implementation (lexer, parser, interpreter, CLI)
```
