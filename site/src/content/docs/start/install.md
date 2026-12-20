---
title: Install Tide
description: Install the tide command and run your first program.
---

Tide runs in your terminal through the `tide` command. You'll need [Node.js](https://nodejs.org/) 24 or newer.

```sh
npm install -g @tidelang/tide
tide --version
```

A playground that runs Tide in your browser, called Tidepool, is on its way. Until then, the terminal is the place to try it.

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
| `tide hello.tide` | The same, used by scripts that start with `#!/usr/bin/env tide` |
| `tide repl` | Opens a prompt to try code line by line |
| `tide --version` | Shows the installed version |
| `tide --help` | Lists the commands |
