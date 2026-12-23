---
title: Tide with AI agents
description: Teach any AI agent or model to write Tide, and stay in charge of what it runs.
---

An AI agent can write a Tide program for you. Tide suits this well, because you can check the result yourself: the code is easy to read, and `tide explain` says what each line does in plain English.

Most AI models have seen very little Tide, so they guess from Python and JavaScript. The **Tide guide** fixes that. It's one short file with Tide's rules, the mistakes agents make, every built-in, and the steps for checking a program. Every example in it is tested.

The guide is plain text, and isn't made for any one company's AI. It works with agents from OpenAI, Google, Anthropic and others, with models that run on your own computer, and in an ordinary chat.

## Give it to your agent

[Install Tide](../install/), then run this in your project's folder:

```sh
tide agents
```

```text
Added .agents/skills/tide/SKILL.md, for Codex, Gemini CLI, Cursor, GitHub Copilot and others.
Added .claude/skills/tide/SKILL.md, for Claude Code.

Start your agent again so it finds the guide, then ask it for a Tide program.
After you update Tide, run this again to update the guide.
```

That's all most agents need. The guide is an [Agent Skill](https://agentskills.io/), an open format that many agents read, and they load it by themselves when you mention Tide. It matches the Tide you have, so your agent learns the functions yours really has.

- **For all your projects:** `tide agents --global` puts the guide in your home folder instead. Agents differ more in where they look there, so if yours doesn't find it, run `tide agents` in the project.
- **If you installed Tide inside a project,** without `-g`, write `npx @tidelang/tide agents`. See [In one project only](../install/#in-one-project-only).
- **To share it:** commit both files, and everyone on the project has the guide.
- **To remove it:** delete the two `skills/tide` folders.

They're ordinary text files, so read one before you use it, as with anything that tells an agent what to do. The guide is also [on this site](https://tidelang.github.io/tide/skill/SKILL.md).

:::note
`tide agents` is new since version 0.4.0. If your Tide says it's an unknown command, [update it](#after-you-update-tide).
:::

If your agent doesn't find the guide, look up "skills" in its instructions, since these folders can change. Or give it the guide in one of these ways.

### Point an agent at it

Many agents read a file called `AGENTS.md` in a project before they start. Add a line to it, or say the same thing in your request:

```text
Before writing Tide (.tide files), read https://tidelang.github.io/tide/skill/SKILL.md
```

If the agent can't open web pages, run `tide agents` and name the file it made: `.agents/skills/tide/SKILL.md`.

### Paste it into a chat or a local model

Copy [everything in the guide](https://tidelang.github.io/tide/skill/SKILL.md) into the start of the chat, or into the model's system prompt. It's about 11,000 characters, so give a local model room for that and your program too: a context of 8,000 tokens or more.

A chat can't run Tide, so you do the checking. Run `tide check program.tide`, paste back what it finds, and ask for a fix. Small models need more rounds of this than large ones.

### After you update Tide

Run `tide agents` again, so the guide still matches the Tide you have:

```sh
npm install -g @tidelang/tide
tide agents
```

If you edited your copy, it asks before replacing it. The guide on this site is for the newest Tide. If your agent uses a function your Tide doesn't know, one of the two is out of date.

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
