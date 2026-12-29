---
title: Programs in several files
description: Using code from another file with use, what it gives you, and how its names work.
sidebar:
  order: 22
---

`use` runs the code in another file and gives you what it makes. Here `shapes.tide` is next to the program:

```tide
use "./shapes.tide"

let plate = shapes.Circle(2)
print(shapes.area(plate))

# shapes.tide
type Circle { radius: Decimal }
area(c: Circle) = 3.14 * c.radius * c.radius
```

```text title="Output"
12.56
```

What's in the file goes by the file's name, `shapes`, with a dot. So you can always see where `area` comes from, and your program can have an `area` of its own.

## The path

- It starts with `./` for the folder this file is in, or `../` for the one around it, with `/` between folders on Windows too: `use "./helpers/dates.tide"`.
- It ends in `.tide`, and is written out in full: no `{…}` in it.
- The file's name has to work as a name in Tide: `my_shapes.tide`, not `my-shapes.tide` ([E127](../../errors/e127/)).
- `use` goes at the top level of a file, usually at the very top, not inside a block.

## What you can use

| Write | Means |
| --- | --- |
| `shapes.area(plate)` | call a function in the file |
| `map(plates, shapes.area)` | pass one on, like any function |
| `shapes.Circle(2)` | make a record of a type in the file |
| `plate: shapes.Circle` | the same type in an annotation |
| `shapes.Circle(r) => …` | the same type in a [`match` case](../records/#taking-a-record-apart) |
| `shapes.count` | what a variable in the file holds right now |

- **Private names:** a name that starts with `_`, like `_round_up`, is only for the file itself ([E235](../../errors/e235/)).
- **Only a file changes its own variables.** From outside, `shapes.count = 5` is an error. Give the file a function that makes the change, and call that.
- `shapes` alone isn't a value, so it can't be printed or passed on.
- A file's own `use`s aren't passed on. If you need `colors.tide` too, `use` it yourself.

## When it runs

- Tide finds and reads every file before the program starts. A missing file ([E228](../../errors/e228/)) stops it before it has done anything.
- Each file runs once, from top to bottom, however many files use it. They all share its variables.
- Two files can't use each other ([E128](../../errors/e128/)). Move what both need into a third file.
- An error says which file it's in, and [`tide check`](../checking/) looks through all of them.

## Tests

A file can keep its [tests](../tests/) next to its code. They don't run in programs that use it. Run them with `tide test shapes.tide`.

## Which files

The limits are the same as for [other files](../files/#which-files-a-program-can-use): the folder you run `tide` from, and the ones inside it. So run a program from its own folder, or allow that folder:

```sh
tide run --allow ../shop ../shop/app.tide
```

Using code isn't counted as looking at your files, so [`fetch`](../tasks/#fetch) still works.

In [Tidepool](../../tidepool/), a program is only one file. To use more, save them on your computer.
