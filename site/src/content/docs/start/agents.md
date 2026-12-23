---
title: Tide with AI agents
description: Teach any AI agent or model to write Tide, and stay in charge of what it runs.
---

An AI agent can write a Tide program for you. Tide suits this well, because you can check the result yourself: the code is easy to read, and `tide explain` says what each line does in plain English.

Most AI models have seen very little Tide, so they guess from Python and JavaScript. The **Tide guide** fixes that. It's one short file with Tide's rules, the mistakes agents make, every built-in, and the steps for checking a program. Every example in it is tested.

The guide is plain text, and isn't made for any one company's AI. It works with agents from OpenAI, Google, Anthropic and others, with models that run on your own computer, and in an ordinary chat.

## The guide comes with Tide

When you [install Tide](../install/), version 0.4 or newer, the guide is installed with it. It matches the version you have, so your agent learns the functions your Tide really has. Nothing uses it until you give it to your agent.

This shows where it is on your computer:

```sh
echo "$(npm root -g)/@tidelang/tide/skills/tide/SKILL.md"
```

It's an ordinary text file, so read it before you use it, as with anything that tells an agent what to do. It's also [on this site](https://tidelang.github.io/tide/skill/SKILL.md).

## Give it to your agent

| You use | Do this |
| --- | --- |
| Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode, or another agent that reads `.agents/skills` | [Copy the guide](#copy-it-into-a-skills-folder) to `~/.agents/skills` |
| Claude Code | [Copy the guide](#copy-it-into-a-skills-folder) to `~/.claude/skills` |
| Another agent that can read files | [Point it at the guide](#point-an-agent-at-it) |
| A chat, or a model on your own computer | [Paste the guide in](#paste-it-into-a-chat-or-a-local-model) |

### Copy it into a skills folder

The guide is an [Agent Skill](https://agentskills.io/), an open format that many agents read. They load it by themselves when you mention Tide. Most look in a shared folder, `.agents/skills`. On a Mac or Linux:

```sh
mkdir -p ~/.agents/skills
cp -R "$(npm root -g)/@tidelang/tide/skills/tide" ~/.agents/skills/
```

On Windows, in PowerShell:

```powershell
New-Item -ItemType Directory -Force "$HOME\.agents\skills"
Copy-Item -Recurse -Force "$(npm root -g)\@tidelang\tide\skills\tide" "$HOME\.agents\skills"
```

Some agents have a folder of their own. For Claude Code, write `.claude` in place of `.agents` in those commands. If yours doesn't find the guide, look up "skills" in its instructions, since these folders can change.

Then start your agent again. To share the guide with everyone on a project, copy it into the project's own `.agents/skills` or `.claude/skills` folder instead.

### Point an agent at it

Many agents read a file called `AGENTS.md` in a project before they start. Add a line to it, or say the same thing in your request:

```text
Before writing Tide (.tide files), read https://tidelang.github.io/tide/skill/SKILL.md
```

If the agent can't open web pages, use the file's location on your computer instead.

### Paste it into a chat or a local model

Copy [everything in the guide](https://tidelang.github.io/tide/skill/SKILL.md) into the start of the chat, or into the model's system prompt. It's about 11,000 characters, so give a local model room for that and your program too: a context of 8,000 tokens or more.

A chat can't run Tide, so you do the checking. Run `tide check program.tide`, paste back what it finds, and ask for a fix. Small models need more rounds of this than large ones.

### After you update Tide

Copy the guide again, so it still matches the Tide you have. The one on this site is for the newest Tide. If your agent uses a function your Tide doesn't know, one of the two is out of date.

## Ask for a program

Say what you want, and mention Tide:

```text
Write a Tide program that reads expenses.csv and shows the total for each month.
Show it to me before you run it.
```

A good agent then writes the program, runs `tide check` to find mistakes, fixes them, and shows you the result.

## Check what you get

1. **Read it,** or run `tide explain report.tide` to have each line put in plain English. Neither runs the program.
2. **Try it on a copy** of files that matter.
3. **Watch for `--allow` and `--allow-web`** in the commands the agent wants to run. They let a program reach more of your computer or the web. The guide tells agents to ask you first, but an agent can get that wrong.

[Running programs safely](../safety/#if-you-let-an-ai-agent-run-commands) says more about what's up to you.

## For people who build tools

| Address | What it is |
| --- | --- |
| [`llms.txt`](https://tidelang.github.io/tide/llms.txt) | a short index of these docs, for AI models |
| [`llms-full.txt`](https://tidelang.github.io/tide/llms-full.txt) | the whole language reference in one text file |
| [`skill/SKILL.md`](https://tidelang.github.io/tide/skill/SKILL.md) | the guide, for the newest Tide |

`tide check --json` gives mistakes as [data a program can read](../../reference/checking/).
