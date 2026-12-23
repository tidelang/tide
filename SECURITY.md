# Security

## Reporting a problem

Please report security problems privately, not in a public issue: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. You'll get a reply within a week.

Useful things to include: the Tide version (`tide --version`), your Node.js version, and a small `.tide` program or steps that show the problem.

## What counts

In a terminal, a Tide program can print, ask for input, use the files in the folder `tide` is run from, and get public web pages with `fetch`. Without a flag from the person running it, it can't:

- use files outside that folder, or hidden files (`--allow` permits one)
- use `fetch` after looking at files, or to reach the computer's own network (`--allow-web` permits both)

It can never write a `.tide` program or run other programs. Anything that breaks these limits is a security problem, and so is anything that lets someone tamper with the `@tidelang/tide` package or this repository.

What's left to the person running a program, or letting an AI agent run one, is in [Running programs safely](https://tidelang.github.io/tide/start/safety/). `tide explain file.tide` says what each line does without running it.

Supported versions: the latest release on npm.
