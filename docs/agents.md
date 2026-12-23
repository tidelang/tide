# Tide for AI agents

Tide comes with a guide that teaches an AI agent to write it, and a scorecard that measures how well that works.

## What's built

| Piece | Where | Kept true by |
| --- | --- | --- |
| **The guide**, an agent skill: the steps to follow, safety rules, habits to drop, the language on a page, every built-in | `skills/tide/SKILL.md`, in the npm package, and on the site at `/tide/skill/SKILL.md` | `tests/skill.test.ts` |
| **`tide agents`**: copies the guide to where agents look for it, in a project or (`--global`) the home folder | `cli/agents.ts` | `tests/agents.test.ts` |
| **`llms.txt`**, a short index of the docs, and **`llms-full.txt`**, the reference and the safety page as one file (about 83 KB) | the site, made by `site/src/llms.ts` | made from the pages on every build |
| **`tide check --json`**: mistakes and warnings with a code, line, column, message and hint | the CLI | `tests/cli.test.ts` |
| **A page for people**: giving an agent the guide, and checking what it writes | `site/src/content/docs/start/agents.md` | |

## Choices, and why

- **One file, under 12 KB.** An agent loads the whole guide each time it writes Tide, so everything in it costs space. Rare details stay in `llms-full.txt`, which the guide links to.
- **Mistakes come first.** Models have seen a lot of Python and JavaScript and almost no Tide. The table of habits is what the reference doesn't have. The tests run both sides of every row: the left must fail and the right must work.
- **The guide lives in this repository**, beside the code its tests check it against. It ships with the npm package, so each installed Tide has the guide that matches it, and the site serves the newest.
- **It works with any agent or model.** It's plain Markdown in the open [Agent Skills](https://agentskills.io/) format, with only the fields every agent knows, and names no product (a test checks). The site's page starts with the shared folder, `.agents/skills`, which Codex, Gemini CLI, Cursor, GitHub Copilot and OpenCode read (checked December 2026). Claude Code reads `.claude/skills`. These can change, so look again at each release, and change `PLACES` in `cli/agents.ts` with the page. Sources agree on the project folders but not on every agent's home folder, so the project is the default.
- **Copying the guide is a command, not part of installing.** An install script would break our own security rules, many people turn those off, and installing a language shouldn't quietly change what someone's agent reads. `tide agents` ends each copy with a comment holding a fingerprint, so a later run replaces an old copy without asking, and asks about an edited one.
- **It tells agents to ask before `--allow` or `--allow-web`.** That's a request, not a lock: `docs/security.md` has what Tide enforces.
- **`llms.txt` sits under `/tide/`**, since that's where the site is. Tools that look only at the top of a domain won't find it until the site has its own, so the guide and the site link to it.

## The scorecard

It's a general check that an agent can work in Tide from the guide, not a test of every feature: `npm test` does that. Ten fresh agents get the guide and one small task each, and write a first draft before they run anything. Then a script runs their programs and compares them with the answers, on the data they had and on data they never saw.

| Task | What it tries |
| --- | --- |
| `expenses` | a CSV file with a bad row, dates, groups, money |
| `words` | text, counting with a map, sorting by two things |
| `bank` | a type with methods, failures, `test` blocks |
| `meetings` | time zones, across clock changes |
| `stock` | JSON in and out, changing data inside data |
| `repair` | fixing a program full of Python and JavaScript habits |
| `library` | changing someone else's working program: a type, dates, money |
| `quiz` | asking a person questions, wrong answers, input that ends |
| `folder` | listing a folder, reading several files, writing one |
| `together` | doing things at the same time, when some fail |

**It passes** when every finished program is right and at least 8 in 10 first drafts are.

**When to run it:** before every release (the `release` skill does), and after a big change to the language or the guide. It isn't in CI or `npm run check`, because each run uses the owner's Claude plan and can come out differently. To run it, type `/scorecard` in Claude Code. The parts that cost nothing are in `npm test`: `tests/scorecard.test.ts` checks that every task can still be solved and that the marking notices mistakes.

**When to change it:** when Tide gains a big new *way of working*, like programs in several files, that no task touches, or when agents keep getting something wrong in real use. A new built-in doesn't need a task. Keep it to about a dozen, since each one costs a run: change a task or replace one before adding another. When a change to Tide breaks a task, `npm test` says so.

**To add a task,** make a folder in `scorecard/` (`scripts/scorecard.ts` says what goes in it) and a row above. Work out the answers without Tide, and say in TASK.md exactly what to print, so that a wrong answer is the agent's mistake and not the task's.

### Results

| Date | Tide | Model | First drafts | Finished |
| --- | --- | --- | --- | --- |
| 2026-12-23 | before 0.4 | Claude Opus 5.6, the first five tasks | 5 of 5 | 5 of 5 |
| 2026-12-23 | before 0.4 | Claude Opus 5.6, all ten tasks | 9 of 10 | 10 of 10 |

The wrong first draft, in `meetings`, used the keyword `start` as a name (E111). The guide lists it as a keyword, and the error was enough to fix it in one change.

The agents run inside this project, and most reported that `CLAUDE.md`, which holds some of Tide's rules, was in their view. So these scores are a good sign, not proof that the guide is enough alone.

The agents also said what they had to guess. They guessed rightly each time, and the guide has been filled in since: testing with `== none`, reading a file line by line, what `by` takes in `sort` and what ties do, `round` keeping its zeros, passing a function's name, dates and zones, input that ends, testing a failure, giving back two values, and failures inside `together`. The owner skipped the run for 0.4.0, to save tokens.

Instead, the owner gave an agent a small project outside this repository, with Tide 0.4.0 from npm and only the guide: a sales report from a CSV file with mistakes in it. Every number was right, and its 8 tests passed. It had one error on the way, a list over several lines without commas, and `tide check` was enough to fix it. The guide now covers that and the other five things it had to guess, and the error has a hint. Its `tide test` also rewrote the report's real file, which is why `tide test` now leaves files alone. No agent has tried the guide since.

### Later: other models

For now it runs with the owner's own Claude. The guide is for any model, so it should be tried with other companies' models and at least one that runs locally. The folders from `npm run scorecard -- setup` already work for any agent: each has a START.md that says what to do. Other models may need a key and cost money. The owner starts those runs, sets a limit, and keeps the key out of the repository. Running outside this project would also keep `CLAUDE.md` out of view.

Hints that are missing today, which weaker models may run into: `{"a": 1}` and `{}` for a map, `items[1:3]`, `[x for x in items]`, `f"…"`, and `{{` in text.
