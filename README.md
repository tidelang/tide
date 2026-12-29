![Tide: Code that flows.](docs/images/tide-banner.png)

Tide is a small, friendly programming language for learning to code and writing everyday scripts.
Lists start at 1, `7 / 2` is `3.5`, `0.1 + 0.2 == 0.3` is `true`, and every error points at the problem and suggests a fix.

```
let name = "Tide"
print("Hello, {name}!")

for fruit, n in ["apple", "banana"] {
  print("{n}. {fruit}")
}
```

> **Status:** young, but ready to write real programs with: the core language, safety features (`match`, `else err`, records, `test` blocks), programs in several files, tasks with `start` and `together`, a checker that finds mistakes before a program runs, a formatter, and `tide explain`, which puts code into plain English. The docs site, with the Tour of Tide, the language reference and Tidepool (a playground that runs Tide in your browser), is at https://tidelang.github.io/tide/. See [docs/status.md](docs/status.md) for exactly what works.

## Install

Tide needs [Node.js](https://nodejs.org/) 24 or newer. It runs on Node and uses its built-in tools for files, input, web requests, the clock and random numbers, with no other packages. [What Tide runs on](https://tidelang.github.io/tide/start/under-the-hood/) has the full list.

```sh
npm install -g @tidelang/tide
tide run hello.tide              # run a program
tide run --allow ~/Music a.tide  # let it use files in another folder too
tide run --allow-web a.tide      # let it use the web after looking at files
tide test cart.tide              # run a program's test blocks
tide check cart.tide             # find mistakes without running the program
tide fmt cart.tide               # tidy a program into the one official style
tide fmt --check cart.tide       # only say whether it's tidy
tide explain cart.tide:4         # what a line of code does, in plain English
tide explain E201                # the story behind an error code
tide agents                      # teach the AI agents in this project to write Tide
tide repl                        # try code line by line
tide --help
```

To install Tide in one project only, use `npm install @tidelang/tide` there, and write `npx @tidelang/tide` where these commands say `tide`.

Programs can only use the folder you run them from, unless you add a flag. [Running programs safely](https://tidelang.github.io/tide/start/safety/) explains the flags, and what to watch for when an AI agent runs commands. [Tide with AI agents](https://tidelang.github.io/tide/start/agents/) is about the guide that teaches an agent to write Tide: run `tide agents` in your project to add it.

A file that starts with `#!/usr/bin/env tide` runs on its own once it's executable (`chmod +x hello.tide`, then `./hello.tide`).

## A quick taste

```
# Functions need no keyword; the last line is the result.
add(a, b) = a + b

# Named arguments and default values make calls read clearly.
greet(name, greeting = "Hello") = "{greeting}, {name}!"
print(greet("Sam", greeting: "Hi"))     # Hi, Sam!

# Decimals are exact and keep their places, so money looks like money.
let price = 4.50
print(price * 2)                         # 9.00

# Lists start at 1. Types are optional, and checked when you write them.
let scores: List = [90, 85, 72]
print(scores[1])                         # 90

# Built-ins give back new values and never change yours.
print(sort(scores))                      # [72, 85, 90]
print(filter(scores, s => s >= 80))      # [90, 85]
print(sum(scores))                       # 247

# input() gives text; int() turns it into a number. Nothing converts silently.
let age = int(input("Age? "))
print("Next year you'll be {age + 1}")
```

The [examples](examples/) folder has a short program for each feature, with its output beside it. The full language is described in [the spec](docs/tide-language-spec.md).

## Working on Tide

Needs Node.js 24 or newer. With [nvm](https://github.com/nvm-sh/nvm), `nvm use` switches to the version this project develops on (from `.nvmrc`).

```sh
npm install
npm run build
npm link                         # makes your local `tide` command work anywhere
tide run examples/hello.tide
```

While developing, skip the build with `npm run dev -- run examples/hello.tide`.

Install scripts of dependencies are turned off (`.npmrc`) as a security measure; nothing in this project needs them. See [docs/security.md](docs/security.md), and [SECURITY.md](SECURITY.md) to report a problem.

| Command | What it does |
| --- | --- |
| `npm run check` | Everything that must pass: type-check, formatting check, and tests with 100% coverage |
| `npm run coverage` | Runs the tests and reports coverage (open `coverage/index.html` to see it line by line) |
| `npm test` | Runs the unit tests and every example in `examples/` |
| `npm run build` | Compiles TypeScript to `dist/` |
| `npm run format` | Formats the TypeScript and JSON with Prettier |
| `npm run inspect -- ast "print(1 + 2)"` | Shows the syntax tree for some code (or `tokens` for the lexer's tokens) |
| `npm run examples:update` | Rewrites each `examples/*.out` from the current output (check the diff!) |
| `npm run browser:check` | Tests Tidepool and the Tour in real Chrome (see [docs/maintenance.md](docs/maintenance.md)) |
| `npm run site:dev` | Previews the docs site locally, after `cd site && npm ci` once (see [docs/site.md](docs/site.md)) |

## How it works

Tide is a tree-walking interpreter written in TypeScript. A program goes through four stages:

```
source text → lexer → tokens → parser → syntax tree → checker → interpreter → output
```

1. **Lexer** (`src/lexer.ts`) reads characters and produces tokens: `let`, `total`, `=`, `42`, a string, the end of a line. It also decides which line breaks end a statement.
2. **Parser** (`src/parser.ts`) reads tokens and builds a syntax tree (node types in `src/ast.ts`), so `1 + 2 * 3` becomes "add 1 to (multiply 2 by 3)".
3. **Checker** (`src/checker.ts`) walks the tree without running it, working out what each value could be, and stops the program if a line that's sure to run can't work.
4. **Interpreter** (`src/interpreter.ts`) walks the tree and runs it, using the values in `src/values.ts` and the operator rules in `src/operators.ts`. Problems at any stage become friendly messages via `src/errors.ts`.
5. **Output** goes through a `Host` (`src/host.ts`), so the core never touches the terminal directly. `hosts/node.ts` is the terminal host and `cli/tide.ts` is the `tide` command; `hosts/browser.ts` runs Tide in a Web Worker for Tidepool, the playground on the docs site.

## Stepping through the code

`.vscode/launch.json` has debug configurations that run the TypeScript source directly, so breakpoints in `src/` work without building. Open the Run and Debug panel (Cmd+Shift+D), pick one and press F5:

| Configuration | What it runs |
| --- | --- |
| Tide: run the open .tide file | `tide run` on whichever `.tide` file is open in the editor |
| Tide: run an example | `tide run` on a path you type (default `examples/hello.tide`) |
| Tide: REPL | `tide repl` in the terminal panel, so you can debug one line at a time |
| Tests: run the open test file | vitest on the open file in `tests/` |

Good first breakpoints: `run` in `src/index.ts`, `lexTokens` in `src/lexer.ts`, `parseStatement` in `src/parser.ts`, and `evaluate` in `src/interpreter.ts`.

More detail: [docs/architecture.md](docs/architecture.md). The language itself: [docs/tide-language-spec.md](docs/tide-language-spec.md).

## License

MIT © 2026 Austin Klein