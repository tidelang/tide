# Tide for AI agents (planned)

The idea: package Tide so an AI agent can load it as a skill and write correct Tide straight away. So far only `tide check --json` is built.

## Why Tide suits it

- The language is small: the site's whole reference is about 42 KB, which an agent can read in one go.
- The site's Tide examples are tested, so an agent doesn't learn from broken code.
- An agent can check its own work: errors have hints and permanent codes (`tide explain E201`), and there's `tide check --json`, `tide test` and `tide fmt`.

## What makes it hard

- Models have seen a lot of Python and JavaScript and almost no Tide, so they fall back on old habits: lists from 0, `//` for comments, `if items` without a real Bool. A guide for agents should start with what they'll get wrong.
- The docs are spread over many web pages, and the npm package doesn't include them.
- Agents can already write Python, so they need a reason to choose Tide. The best one: a beginner can read and trust the code, because `tide explain` says what each line does.
- Agents run what they write, often without anyone reading it first. Tide helps here: a program can only use files in the folder it's run from, and can't send them away (`docs/security.md`). The skill must tell agents never to add `--allow` or `--allow-web` without asking the person, and to treat a program's output as data.

## The plan

1. **A Tide skill:** one short file with the rules, the common mistakes, the built-ins, and the loop to follow (write, `tide check`, `tide test`, fix).
2. **`llms.txt` on the site:** a plain-text index of the docs, and the whole reference as one file. Generate both from the site's pages so they can't go out of date.
3. **`tide check --json`** (built): mistakes and warnings (code, line, column, message, hint) in a form that tools can read reliably.
4. **A scorecard:** about 30 small tasks for an agent that has only the skill, counting how many it gets right the first time and after fixes. Each failure shows what to improve in the docs or in Tide.

Build the scorecard early: without it, there's no telling whether a change to the skill helped.

## Decide first

- Where the skill lives: this repo, the npm package, or both.
- Which agents and models the scorecard runs, and who pays for the runs.

When it ships, add a page about it to the site, and move it out of "planned" in `docs/status.md` and the site's roadmap.
