---
name: ready-to-commit
description: Check that the working tree is ready for the owner to commit. Runs every check, reviews the changes against CLAUDE.md and the docs rules, flags files that shouldn't be committed, and drafts a commit message. Never stages or commits. Use when the user is about to commit, asks whether changes are ready, or wants a commit message.
---

# Get changes ready to commit (without committing)

The owner does all git operations themselves. Only use read-only git commands (`git status`, `git diff`, `git log`).

1. **Run the checks:** `npm run check` (types, formatting, and tests at 100% coverage) and `npm run build`, then `node dist/cli/tide.js run examples/hello.tide`. If anything in `site/`, `syntax/` or `CHANGELOG.md` changed, also `npm run site:build` (install first with `cd site && npm ci` if `site/node_modules` is missing).
2. **See what changed:** `git status` and `git diff` (plus untracked files). Flag anything that shouldn't be committed: scratch `.tide` files, personal notes, `dist/`, `.env` files, `.claude/settings.local.json`, large binaries.
3. **Review the changes** against the checklist in "Definition of done" in CLAUDE.md, plus: every changed `.out` file is an intended change, and the "Keeping the docs current" table is satisfied for everything that changed.
4. **Report:** blockers first, then smaller suggestions. Then draft a commit message in the format in `docs/commits.md` (Conventional Commits: `type(scope): subject`), with a body saying what changed and why, and a `Co-Authored-By:` trailer for Claude if Claude wrote part of the change. If the changes are really several unrelated commits, say so and draft one message per commit, with which files go in each. Finish with the exact commands for the owner to run (`git add …`, `git commit`). Don't run them.
