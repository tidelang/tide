---
title: What Tide runs on
description: What Tide uses from Node.js and your browser, and what is Tide's own.
---

Tide needs one thing on your computer: [Node.js](https://nodejs.org/) 24 or newer, a free program that runs JavaScript outside a browser. Installing Tide adds no other packages.

A programming language can't open a file or read the clock by itself: it asks something that can. In your terminal, Tide asks Node. In [Tidepool](../../tidepool/), it asks your browser, so there's nothing to install at all.

## What Tide asks for

| In your program | In your terminal, from Node | In Tidepool, from your browser |
| --- | --- | --- |
| `print`, `input` | the terminal window | the page |
| `read_file`, `write_file`, `append_file`, `rename_file`, `delete_file`, `list_folder` | your real files, within [Tide's limits](../safety/) | nothing: a pretend folder in memory, empty at the start of every run |
| `fetch` | web requests | web requests, but only to sites that let browser pages read them |
| `wait` | a timer | a timer |
| `today`, `now`, and everything about time zones | your computer's clock, and Node's list of the world's time zones | the same clock, and the browser's list |
| `random`, `pick`, `shuffle` | random numbers that can't be guessed | the same kind |
| `arguments` | the words after the program's name | always an empty list |

Both also know the rules of written text for Tide, such as which characters an emoji is made of (`.length`) and the capital of `é` (`upper`). Those rules come from [Unicode](https://home.unicode.org/), the standard for text, and grow a little each year, so `.length` of a brand-new emoji can depend on how new your Node or browser is.

## What is Tide's own

Everything else is Tide's own code, and works the same everywhere: reading and checking your program, running it, exact numbers, the calendar behind dates, CSV, JSON and every list and text function.

## What this means for you

- **Keep Node up to date.** Security fixes for files and web requests come from Node, not from Tide. `node --version` shows which one you have, and [nodejs.org](https://nodejs.org/) has the newest.
- **Time zones come from Node too.** Countries change their clock rules most years, and the new rules arrive with a new Node or browser. An old one can be an hour out.
- **The limits are Tide's, not Node's.** Node can reach every file you can. Tide checks each path and web address before asking. [Running programs safely](../safety/) lists the limits, and what's still up to you.
- **Any up-to-date browser should run Tidepool.** An automatic check runs the examples in Chrome, and Safari and Firefox get a quick look by hand before each release. Older versions aren't tested, so if Tidepool misbehaves, update your browser first. If it still goes wrong, please [tell us](https://github.com/tidelang/tide/issues).
- **If Node or a browser changes** something Tide uses, a new version of Tide may be needed. Tide is tested automatically on Node 24 and 26, on Linux and Windows, and developed on a Mac.
