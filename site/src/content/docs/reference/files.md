---
title: Files
description: Reading, writing, renaming and listing files, which files a program can use, and arguments.
sidebar:
  order: 16
---

| Function | Does |
| --- | --- |
| `read_file(path)` | gives the text in a file. Every line ending arrives as `\n`, on Windows too |
| `write_file(path, text)` | puts `text` in a file, replacing what was there. Makes the file, and any folder on the way, if needed |
| `rename_file(path, new_path)` | renames a file, or moves it to another folder. It never replaces another file |
| `list_folder(path)` | gives a list of the names in a folder, in order. A folder's name ends with `/`. Without `path`, it lists the folder you run `tide` from |
| `arguments()` | gives the words after the program's name, as a list of `String`s |

```tide
write_file("trips/2026.txt", "Lisbon\nOslo")
write_file("ideas.txt", "Kyoto")
print(list_folder())
print(list_folder("trips"))

let places = read_file("trips/2026.txt") then split("\n")
write_file("trips/2026.txt", join(places + ["Cork"], "\n"))
print(read_file("trips/2026.txt") then split("\n"))
```

```text title="Output"
["ideas.txt", "trips/"]
["2026.txt"]
["Lisbon", "Oslo", "Cork"]
```

- Paths use `/` between folders, on Windows too. `~` isn't your home folder here: only the terminal knows it.
- Files are UTF-8 text. Reading anything else, like a photo, is a failure.
- When a file can't be used, that's a failure `else` can handle ([E228](../../errors/e228/)): `read_file("notes.txt") else { "" }`.

## Which files a program can use

A program can use the files in the folder you run `tide` from, and in the folders inside it. Anything else is an [error](../../errors/e229/), even through a link, and `else` doesn't hide it.

To let a program use another folder, name it before the program. Use `--allow` once for each folder:

```sh
tide run --allow ~/Music --allow ~/Podcasts songs.tide
```

Inside those folders it can change any file. Before running a program you don't trust, read it, and run it from an empty folder.

In [Tidepool](../../tidepool/), a program gets a small pretend folder, empty at the start of every run.

## How it works

In your terminal, Tide runs on [Node.js](https://nodejs.org/) and uses Node's built-in file tools to open, read and write files, with no other packages. Node itself can reach every file you can, so the folder limit is Tide's own: it checks each path before handing it to Node. In Tidepool there's no Node, and the pretend folder is only in your browser's memory.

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
