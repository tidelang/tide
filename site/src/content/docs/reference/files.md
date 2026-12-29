---
title: Files
description: Reading, writing, renaming, deleting and listing files, what a program is allowed to use, and arguments.
sidebar:
  order: 16
---

| Function | Does |
| --- | --- |
| `read_file(path)` | gives the text in a file. Every line ending arrives as `\n`, on Windows too |
| `write_file(path, text)` | puts `text` in a file, replacing what was there. Makes the file, and any folder on the way, if needed |
| `append_file(path, text)` | adds `text` to the end of a file, making it if needed. It adds only what you give it, so end a line with `\n` |
| `rename_file(path, new_path)` | renames a file, or moves it to another folder. It never replaces another file |
| `delete_file(path)` | deletes one file for good. It doesn't go to the trash |
| `list_folder(path)` | gives a list of the names in a folder, in order. A folder's name ends with `/`. Without `path`, it lists the folder you run `tide` from |
| `arguments()` | gives the words after the program's name, as a list of `String`s |

```tide
write_file("trips/2026.txt", "Lisbon\nOslo")
write_file("ideas.txt", "Kyoto")
print(list_folder())
print(list_folder("trips"))

append_file("trips/2026.txt", "\nCork")
print(read_file("trips/2026.txt") then split("\n"))
```

```text title="Output"
["ideas.txt", "trips/"]
["2026.txt"]
["Lisbon", "Oslo", "Cork"]
```

- Paths use `/` between folders, on Windows too. `~` isn't your home folder here: only the terminal knows it.
- Files are UTF-8 text. Reading anything else, like a photo, is a failure.
- [`tide test`](../tests/#files-stay-as-they-are) never changes your files. What a program writes then is only kept in memory.
- When a file can't be used, that's a failure `else` can handle ([E228](../../errors/e228/)): `read_file("notes.txt") else { "" }`.

## Deleting a file

`delete_file` can't be undone, so it only does the one thing you wrote:

```tide
write_file("draft.txt", "Dear Kim")
write_file("letters/may.txt", "Dear Ana")
delete_file("draft.txt")
print(list_folder())

delete_file("letters") else err { print(err.message) }
```

```text title="Output"
["letters/"]
delete_file couldn't use "letters": it's a folder, not a file.
```

- It takes one file at a time, never a folder with everything in it.
- It doesn't delete a link, since the file it leads to has another name, or a file that's protected against changes. Like a missing file, these are failures `else` can handle.
- It never deletes a Tide program, so a script that tidies up a folder can't take your code with it.
- Try it with [`tide test`](../tests/#files-stay-as-they-are) first: there the file only seems to be gone.

## Which files a program can use

A program can use the files in the folder you run `tide` from, and in the folders inside it. Anything else is an [error](../../errors/e229/), even through a link, and `else` doesn't hide it.

To let a program use another folder, name it before the program. Use `--allow` once for each folder:

```sh
tide run --allow ~/Music --allow ~/Podcasts songs.tide
```

Two kinds of files are off limits even inside the folder:

- **Hidden files**, whose names start with a dot, like `.env`. They often hold passwords, or settings that other tools obey. `list_folder` leaves them out. To allow one, name it: `tide run --allow .env setup.tide`. The `Library` and `AppData` folders in your home folder count as hidden too.
- **Changing Tide programs:** a program can read a `.tide` file, but not make, change, rename or delete one.

Using code from another file is separate: see [Programs in several files](../several-files/).

## Files and the web

A web address can carry text, so a program that has read your files could send them to anyone. That's why, once a program has looked at a file or a folder, [`fetch`](../tasks/#fetch) stops working ([E230](../../errors/e230/)). The other way round is always fine: fetch a page, then save it. Getting code with [`use`](../several-files/) doesn't count as looking at a file.

If you trust a program with both, say so when you run it:

```sh
tide run --allow-web report.tide
```

All the flags, and what's up to you when you run someone else's program or let an AI agent run commands, are in [Running programs safely](../../start/safety/).

## How it works

In your terminal, Tide runs on [Node.js](https://nodejs.org/) and uses Node's built-in file tools to open, read and write files, with no other packages. Node itself can reach every file you can, so the limits on this page are Tide's own: it checks each path and web address before handing it to Node. In Tidepool there's no Node, and the pretend folder is only in your browser's memory. [What Tide runs on](../../start/under-the-hood/) covers the rest of the language.

## Arguments

What you write after the program's name goes to the program:

```sh
tide run report.tide june 2026
```

Here `arguments()` gives `["june", "2026"]`. They're always text, so use `int` for a number. With none, the list is empty:

```tide
let month = arguments().first ?? "january"
print("Report for {month}")
```

```text title="Output"
Report for january
```
