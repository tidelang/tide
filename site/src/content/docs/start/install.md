---
title: Install Tide
description: Install the tide command and run your first program.
---

Tide runs in your terminal through the `tide` command. You'll need [Node.js](https://nodejs.org/) 24 or newer: Tide runs on it, and uses its built-in tools for [files](../../reference/files/#how-it-works), typing, the web, the clock and random numbers. Nothing else is installed with it. [What Tide runs on](../under-the-hood/) has the details.

```sh
npm install -g @tidelang/tide
tide --version
```

To try Tide without installing anything, use [Tidepool](../../tidepool/), which runs it in your browser.

## In one project only

`-g` installs Tide for your whole computer. To keep it inside one project instead, leave that out:

```sh
npm install @tidelang/tide
npx @tidelang/tide run hello.tide
```

There's no `tide` command then, so write `npx @tidelang/tide` wherever these docs say `tide`. Use the full name: the package called just `tide` on npm is something else.

## Your first program

Save this as `hello.tide`:

```tide
let name = "Tide"
print("Hello, {name}!")
```

Then run it:

```sh
tide run hello.tide
```

```text title="Output"
Hello, Tide!
```

## Use it with an AI agent

Tide comes with a guide that teaches AI agents to write it, whichever one you use. Run this in your project's folder to add it:

```sh
tide agents
```

[Tide with AI agents](../agents/) says what that does, and what to do for an agent that doesn't find it.

## Look up an error

Every error has a code, like `E201`. `tide explain` with the code tells you what went wrong and how to fix it, with an example. The same explanations are on the [error codes](../../errors/) pages.

```sh
tide explain E201
```

## Ask what code does

`tide explain` with a file and a line number says what that line does, in plain English. Without the number, it explains the whole program. See [Explaining code](../../reference/explain/).

```sh
tide explain hello.tide:2
```

```text
print("Hello, {name}!")

Shows "Hello, {name}!" on its own line.
The {…} is replaced with the value of name.
```

## Find mistakes

Tide looks for mistakes before it runs a program. `tide check` only looks: it shows every mistake it finds, warns about values that might be missing, and runs nothing. See [Checking before running](../../reference/checking/).

```sh
tide check hello.tide
```

## Tidy your code

`tide fmt` fixes a program's spacing and indenting, so you don't have to. It never changes what the program does. See [Formatting](../../reference/formatting/) for the style.

```sh
tide fmt hello.tide
```

To only find out whether a program is tidy, use `tide fmt --check hello.tide`.

## Try code line by line

`tide repl` opens a prompt where each line runs as soon as you press Enter. Variables stay around between lines, and a line that opens a `{` waits until you close it. Type `exit` or press Ctrl+D to leave.

```sh
tide repl
```

## Scripts that run themselves

On macOS and Linux, a file whose first line is `#!/usr/bin/env tide` runs on its own once it's executable:

```sh
chmod +x hello.tide
./hello.tide
```

## Commands

| Command | What it does |
| --- | --- |
| `tide run hello.tide` | Runs a program |
| `tide run hello.tide june 2026` | Runs a program with [arguments](../../reference/files/#arguments) |
| `tide run --allow ~/Music hello.tide` | Lets it use the files in another folder too (see [Running programs safely](../safety/#the-flags)) |
| `tide run --allow-web hello.tide` | Lets it use the web without limits (see [Running programs safely](../safety/#the-flags)) |
| `tide hello.tide` | The same as `tide run hello.tide`, used by scripts that start with `#!/usr/bin/env tide` |
| `tide test cart.tide` | Runs a program, then its `test` blocks, without changing any files (see [Tests](../../reference/tests/)) |
| `tide check cart.tide` | Finds mistakes without running the program (see [Checking before running](../../reference/checking/)) |
| `tide check --json cart.tide` | The same, as JSON for [other programs to read](../../reference/checking/#for-other-programs) |
| `tide fmt cart.tide` | Tidies a program into Tide's one style (see [Formatting](../../reference/formatting/)) |
| `tide fmt --check cart.tide` | Says whether a program is tidy, without changing it |
| `tide explain cart.tide:4` | Says what line 4 does in plain English; without `:4`, every line (see [Explaining code](../../reference/explain/)) |
| `tide explain E201` | Explains an error code |
| `tide agents` | Adds the guide for AI agents to your project (see [Tide with AI agents](../agents/)) |
| `tide agents --global` | Adds it for all your projects |
| `tide repl` | Opens a prompt to try code line by line |
| `tide --version` | Shows the installed version |
| `tide --help` | Lists the commands |
