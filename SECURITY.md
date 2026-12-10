# Security

## Reporting a problem

Please report security problems privately, not in a public issue: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. You'll get a reply within a week.

Useful things to include: the Tide version (`tide --version`), your Node.js version, and a small `.tide` program or steps that show the problem.

## What counts

Tide programs are meant to be safe to run: a `.tide` file can only print and ask for input. It can't read or write files, use the network, or run other programs. Anything that breaks that is a security problem, and so is anything that lets someone tamper with the `@tidelang/tide` package or this repository.

Supported versions: the latest release on npm.
