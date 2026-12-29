# Tide Language Spec

Dec 1, 2026 · Austin Klein

![Tide logo: a sea-glass wave shaped like a tilde, beside the word tide and the tagline Code that flows.](images/tide-banner.png)

## Overview

Tide is a small, friendly programming language that removes the everyday headaches of JavaScript, Python and Java. It is written in TypeScript, so the same interpreter runs in the terminal and in a browser playground on the docs site.

**Goals**

- Learnable in an afternoon by anyone who knows one other language
- Every rule fixes a real headache from another language
- Error messages that point at the problem and suggest the fix
- A live playground on the docs site soon after the first release

**Principles**

- **Explicit over magic:** no hidden type conversions, no truthiness, no hoisting
- **Safe by default:** values can't change unless marked, and there is no null
- **One obvious way:** one equality operator, one official formatter, one style

## Who Tide is for

Tide is a friendly language for learning to code and writing everyday scripts. Other directions, such as graphics, web apps and data work, come after both of these are solid.

| Audience | What they need | Tide features that serve them |
| --- | --- | --- |
| New programmers: students, self-learners, teachers | No install, forgiving rules, errors that explain themselves | Tidepool, Tour of Tide, challenges, 1-based lists, no null, friendly errors with codes, `tide explain` |
| Everyday scripters | Quick programs for files, spreadsheets and web APIs | Local CLI and standalone download, `then` pipelines, easy async, exact decimals |

**Standard library priorities**, in order, once the core language works:

1. **Text and lists:** `split`, `join`, `trim`, `upper`, `lower`, `sort`, `filter`, `map`, `sum`. Both audiences need these first.
2. **Random numbers and input:** enough for classic first programs like guess-the-number.
3. **Files:** read and write text, list a folder, rename, delete. In the CLI, a program can use the files in the folder `tide` is run from, and in any other folder named with `tide run --allow <folder>`. A program that has looked at files can't use the web after that without `--allow-web`, so it can't send them away. Code it gets with `use` doesn't count. Tidepool gets a small pretend folder in the browser so lessons can use files too.
4. **CSV and JSON:** read and write rows and records.
5. **Dates and times.**
6. **Web requests:** `fetch`, arriving with async in v0.2.

**Text and list functions** take the value they work on first (`split(text, ",")`), so `then` can pass it along, and give back a new value without changing the one they were given.

- **`split(text, by)`** gives the pieces between each `by`, keeping empty ones (`split("a,,b", ",")` is `["a", "", "b"]`). Without `by` it gives the words, split at any run of spaces, tabs or new lines; with `""` it gives the characters as people see them, as `.length` counts them.
- **`join(items, between)`** joins a List of Strings, with nothing between when `between` is left out. An item that isn't a String is an error.
- **`trim`, `upper` and `lower`** take a String and follow Unicode: `upper("straße")` is `"STRASSE"`.
- **`sort(items, by, largest_first)`** gives the items smallest first. They must be all numbers, all Strings, all Dates or all DateTimes, and Strings are ordered as `<` orders them. `by` is a function that gives what to sort each item by (`sort(cart, by: item => item.price)`), and then only what it gives has to be all one of those. `largest_first: true` turns the order around. Equal items keep their order either way.
- **`reverse(items)`** gives the items back to front.
- **`min(items)` and `max(items)`** give the smallest and largest item, in the order `sort` uses. An empty list has neither, so they give `none`, as `.first` and `.last` do: `max(scores) ?? 0`.
- **`contains(value, item)`** says whether a List has an item, or a String has some text in it: `contains(line, "error")`. It compares as `==` does, so capitals count. For a map's keys, use `has`.
- **`sum(items)`** adds numbers with `+`, so Decimals keep their places; the sum of `[]` is `0`.
- **`map(items, fn)` and `filter(items, fn)`** run a function on each item in order. `filter`'s function must give a Bool.
- **`find(items, fn)`** gives the first item for which `fn` gives `true`, or `none` if there isn't one, so `??` gives a fallback.
- **`slice(value, first, last)`** takes part of a List or a String. Positions count as in `items[…]`, both ends are included (as in `1 to 3`), and without `last` it goes to the end. Asking for more than there is gives what there is, so `slice(items, 1, 10)` works on a list of 3. Position 0 is an error.
- **`replace(text, old, new)`** replaces every match, as plain text. An empty `old` is an error.
- **`unique(items)`** drops repeats, as `==` compares, keeping the first of each. **`shuffle(items)`** gives the items in a random order.
- **`any(items, fn)` and `all(items, fn)`** say whether `fn` gives `true` for at least one item, or for every item. For an empty list, `any` is `false` and `all` is `true`.
- **`position_of(value, item)`** gives where an item first is in a List, or some text in a String, counting from 1, or `none`. It never gives -1, which is the last position in Tide.
- **`align_left(text, width)` and `align_right(text, width)`** fill text with spaces to `width` characters, and never cut it. **`repeat_text(text, times)`** repeats it.
- **`starts_with(text, beginning)` and `ends_with(text, ending)`** say whether text begins or ends that way. Capitals count.

**Number functions**

- **`abs(number)`** drops the minus sign. **`round_up(number)` and `round_down(number)`** give the whole number above or below, as an Int.
- **`average(items)`** is the sum divided by the count, or `none` for an empty list.
- **`power(number, exponent)`** takes a whole exponent from 0 to 10,000, so Ints stay exact and a typing mistake can't freeze the computer. **`sqrt(number)`** gives a Decimal to 34 digits; below zero is an error.
- **`with_commas(number)`** gives a String with a comma between every three digits, the same on every computer.

**CSV and JSON**

- **`csv(text, by)`** takes text, not a path. The first row names the columns, and each row after it is a Map. Every value is a String, so `007` stays `007`. Blank lines are skipped. A row of another length, a repeated name, a quote that's never closed or an empty text is an expected failure. `by` is what's between the cells, a comma if left out.
- **`to_csv(rows, by)`** writes a List of Maps or records. The columns are every name used, in the order they first appear; a missing value or `none` is an empty cell. Cells that start with `=` are written as they are.
- **`to_json(value, pretty)`** writes one line, or one item per line with `pretty: true`. Records are written like maps, dates as text and `none` as `null`, and numbers keep every digit. Functions, tasks, types and errors are an error.
- **`group_by(items, fn)`** gives a Map from what `fn` gives (a String or an Int) to a List of the items, in the order they first appear.

**Dates and times**

- A **`Date`** is a day. A **`DateTime`** is a moment, in whole seconds, on the clocks of a time zone. Both cover the years 1 to 9999. `today(zone)` and `now(zone)` read the computer's clock, in its own zone if none is given.
- **`date(text)` and `datetime(text)`** read year-month-day only (`"2026-12-23"`, `"2026-12-23 14:30"`), since `03/04` means different days in different countries. Anything else, or a day that doesn't exist, is an expected failure.
- **Time zones** have full names (`"Asia/Tokyo"`), or are `"UTC"`, an offset like `"+05:30"`, or `"local"` for the computer's own. Any other name is an expected failure; short names like `EST` are left out because they mean different things in different places. The rules come from Node or the browser.
- **`datetime(text, zone, disambiguation)`**: a zone or offset in the text says where it was written; otherwise `zone` does, or else the computer's own. When both are given, the moment is shown in `zone`. If the text has an offset, that settles the moment. Text with only an offset is shown on the computer's own clock.
- **When clocks change**, one hour is skipped and another happens twice. `disambiguation` says what a time in one of them means, with the names and meanings of JavaScript's Temporal: `"compatible"` (the default) moves a skipped time on by as much as the clocks do (2:30 is 3:30) and takes the first of two; `"earlier"` moves a skipped time back (1:30) and takes the first; `"later"` moves it on and takes the second; `"reject"` makes both an expected failure. It changes nothing for other times, or when the text has an offset. `add_days` and `add_months` always use `"compatible"`.
- **`in_zone(datetime, zone)`** shows the same moment elsewhere. **`from_unix(seconds, zone)`** reads seconds since 1970 began in UTC, and `.unix` gives them.
- **`add_days` and `add_months`** move by the calendar, so a DateTime keeps its time of day. A day the new month doesn't have becomes its last one: 31 January plus a month is 28 or 29 February. **`add_hours`, `add_minutes` and `add_seconds`** add time that really passes. A minus goes back. **`days_between` and `seconds_between`** count from the first to the second.
- `date + 7` is an error with a hint, since it doesn't say 7 of what. `<`, `>` and `sort` put earlier ones first, and a Date only compares with a Date. DateTimes compare as moments, so 14:30 in Paris `==` 22:30 in Tokyo.
- They have `.year`, `.month`, `.day`, `.month_name` and `.weekday`; a DateTime also has `.hour`, `.minute`, `.second`, `.date`, `.time` (`"14:30"`), `.zone`, `.offset` (`"+09:00"`) and `.unix`. They print as `2026-12-23` and `2026-12-23 14:30:00`, with the zone after it if the program chose one, and inside a list as the code that makes them. JSON gets the offset: `"2026-12-23T14:30:00+09:00"`.

**Files and arguments**

- **`read_file(path)` and `write_file(path, text)`** work with UTF-8 text. Reading turns Windows line endings into `\n`, so splitting into lines works everywhere. Writing replaces what was in the file, and makes the file and any missing folders. **`append_file(path, text)`** adds exactly `text` to the end instead.
- **`rename_file(path, new_path)`** renames or moves a file, and fails if the new name is taken.
- **`delete_file(path)`** deletes one file for good: it doesn't go to the trash. It fails for a folder (one short call could take everything in it), for a link (it would take a file the program didn't name), and for a file that's protected against changes.
- **`list_folder(path)`** gives the names in a folder in order, without hidden files. A folder's name ends with `/`. Without `path`, it lists the folder `tide` is run from.
- **`arguments()`** gives the words after the program's name, as a List of Strings: `tide run report.tide june`. Options for `tide` itself come before the program's name, so a program's arguments can't give it more access.
- **A file that can't be used** (missing, not text, a name that's taken, a folder to delete) is an expected failure for `else err`.
- **Off limits:** files outside the folders the program is allowed to use (links are followed before checking), hidden files not named with `--allow`, and writing, renaming or deleting `.tide` files. Other tools run what's in some hidden files, a program that writes programs could get around the limit on the web, and a script that tidies up a folder should never take someone's code with it.
- **The web after files:** in the terminal, `fetch` stops working once a program has looked at any file, and never reaches addresses on the computer or its network. `--allow-web` lifts both. Fetching first and saving after needs nothing.
- **Going past a limit** is an error that `else` can't catch, so the person running the program always finds out.

**Later directions:** 2D graphics and creative coding in Tidepool, small web apps, data analysis, simple games.

## Name and identity

The name is **Tide**. One small experimental language already uses it: [Stanislas7/tide](https://github.com/Stanislas7/tide), a C project with a handful of commits that also uses `.tide` files. Nearby names are [TidalCycles](https://tidalcycles.org/), a music live-coding language, and [Tidal-Lang](https://github.com/Tidal-Lang), a hobby language written in Rust. Quill was ruled out because a near-identical [beginner language that compiles to JavaScript](https://github.com/tradebuddyhq/quill) already exists.

| Item | Choice |
| --- | --- |
| File extension | `.tide` |
| Commands | `tide run main.tide` · `tide repl` · `tide test` · `tide check` · `tide fmt` · `tide explain` |
| npm package | `@tidelang/tide`, in the `tidelang` npm organization (`tide-lang` was taken by another account in Nov 2026) |
| Tagline | Code that flows. |
| Playground name | Tidepool |
| Logo | One bold sea-glass wave, shaped like a tilde (`~`), on a night-sea tile (`images/tide-mark.svg`, `images/tide-banner.svg`); wordmark set in Outfit |

## Syntax rules

Tide has almost no keywords or symbols to memorize: words where other languages use symbols, no keyword to declare a function, and no parentheses around conditions. Each rule below removes one specific annoyance.

| # | Rule | Example | Headache it fixes |
| --- | --- | --- | --- |
| 1 | Braces for blocks; a new line ends a statement; no parentheses around conditions | `if ready { go() }` | Python tabs-vs-spaces and paste breakage; C missing-semicolon errors |
| 2 | `let` can't change, `var` can | `let max = 10` · `var count = 0` | Accidental overwrites; JavaScript's `var` / `let` / `const` confusion |
| 3 | Functions need no keyword; the last line is returned | `add(a, b) = a + b` · `greet(name) { print("Hi, {name}!") }` | `function` / `def` / `fn` boilerplate and forgotten `return` |
| 4 | Quick functions with an arrow | `x => x * 2` · `(a, b) => a + b` | JavaScript's many function syntaxes; Python's limited `lambda` |
| 5 | Words for logic | `if ready and not done or forced` | `&&`, `\|\|` and `!` symbol soup |
| 6 | One `==`, comparing by value | `[1, 2] == [1, 2]` is `true` | JavaScript `==` vs `===`; Java `==` vs `.equals()` |
| 7 | Double quotes only; `{name}` interpolation; `\{` for a literal brace; `"""` for multi-line text with indentation trimmed | `"Hello, {name}!"` | Quote-style debates and clumsy `+` concatenation |
| 8 | Lists start at 1; negative numbers count from the end | `items[1]` is the first · `items[-1]` is the last | Zero-based off-by-one mistakes |
| 9 | Ranges you can read aloud | `1 to 10` includes 10 · `1 until 10` stops at 9 | Guessing whether the end is included |
| 10 | Maps use square brackets with `:` | `let ages = ["Sam": 30, "Ana": 28]` · empty: `[:]` | JavaScript object-vs-Map confusion |
| 11 | Four loops, all plain words | `for x in items` · `for x, n in items` (n from 1) · `while busy` · `repeat 3 { … }` | C-style `for (i = 0; i < n; i++)` noise |
| 12 | Named arguments | `resize(img, width: 800, keep_ratio: true)` | Mystery calls like `resize(img, 800, true)` |
| 13 | Underscores in long numbers | `1_000_000` | Miscounting zeros |
| 14 | Trailing commas allowed everywhere | `[a, b, c,]` | Errors after reordering lines |
| 15 | `#` for comments, `##` for doc comments | `## Adds two numbers` | Docs that drift from code; frees `//` for whole-number division |

A function definition is a name, its parameters and then `=` or `{` on the same line. A call never has a block after it, so the parser can always tell the two apart.

**Details of the syntax rules**

- **Names** use ASCII letters, digits and `_`, so two names that look alike (Latin `a`, Cyrillic `а`) can never be different names. Strings can hold any text.
- **Hidden direction characters** (the Unicode bidirectional controls U+202A–U+202E and U+2066–U+2069) are an error anywhere in a program, even in comments and strings: they can make code look different from what it does (the "Trojan Source" attack).
- **New lines inside `( )` and `[ ]`** never end a statement, so a long list or call can wrap and end with `]` or `)` on its own line, with or without a trailing comma. Inside `{ }` they end statements as usual.
- **Named arguments** come after the values given in order, in any order among themselves, and any parameter can be given by name: `resize(img, keep_ratio: true, width: 800)`. Each parameter gets one value. Built-ins take names too: `input(prompt: "Age? ")`.
- **Default values** make a parameter optional: `resize(img, width = 800, keep_ratio = true)`. A default is worked out again on every call that leaves the parameter out, and can use the parameters before it: `area(w, h = w)`. Parameters with defaults come after those without.
- **Arrows** can have a block body when they need several lines: `x => { … }`, `() => { … }`. As with any block, the last line is the value.
- **`!=`** means "not equal". It's the one symbol Tide keeps for logic, because `not a == b` reads poorly.
- **`+`** adds numbers and also joins two Strings (`"sea" + "glass"`) or two Lists (`[1] + [2, 3]`). Mixing types is still an error.
- **`int(value)`** is how text becomes a number, since Tide never converts on its own: `int("42")` is `42` (spaces around the digits are fine), and `int(4.9)` drops the part after the point, giving `4` (`int(-4.9)` is `-4`). Text that isn't a whole number, like `int("4.5")`, is an error; from v0.2 it's an expected failure for `else err`.
- **`decimal(value)`** is `int`'s partner: `decimal("4.50")` is the Decimal `4.50`, keeping the places typed, and `decimal(5)` turns an Int into a Decimal. Text that isn't a number is an error; from v0.2 it's an expected failure for `else err`.
- **`round(number, places)`** rounds to the nearest: `round(2.6)` is the Int `3`. With `places`, 0 or more, it gives a Decimal that always shows that many: `round(10 / 3, 2)` is `3.33` and `round(3, 2)` is `3.00`, so prices line up. Exactly halfway goes away from zero, as taught at school: `round(2.5)` is `3` and `round(-2.5)` is `-3`. Text is an error: turn it into a number first.
- **`input(prompt)`** after the input has run out (a file piped in has ended) is an error; from v0.2 it's an expected failure for `else err`.
- **`return` outside a function** ends the program quietly, wherever it is. The tour uses it to stop after an error: `else err { print(…); return }`.
- **`break`** leaves the innermost loop, and **`continue`** goes on to its next round. Outside a loop, in a function made inside one, or directly in a `together` loop, they're an error before the program runs.
- **Ranges** used anywhere except a `for` loop are Lists: `1 to 5` is `[1, 2, 3, 4, 5]`, `5 to 1` is `[]`. A range made into a List can have at most 1,000,000 numbers, so a typo like `1 to 1_000_000_000` stops with an error instead of freezing. A `for` loop counts through a range without building it, so it has no limit.
- **Multi-line text:** nothing may follow an opening `"""` on its line; the text starts on the next line. A closing `"""` on its own line adds no final new line, and the smallest indentation of the non-blank lines is removed from every line. `\}` is accepted as well as `\{`, though a `}` never needs escaping.

## How it works

Tide's behavior favors loud, early errors over silent surprises: anything ambiguous is an error with a helpful message.

| # | Rule | Example | Headache it fixes |
| --- | --- | --- | --- |
| 16 | No null: possibly-missing values are marked `?` and must be handled | `ages["Kim"] ?? 0` | Null-pointer crashes, the "billion-dollar mistake" |
| 17 | No implicit conversions | `"5" + 1` is an error; write `int("5") + 1` | JavaScript's `"51"` surprises |
| 18 | No truthiness: `if` needs a real yes/no | `if items.is_empty { … }` | `0`, `""` and `[]` silently counting as false |
| 19 | `/` always divides exactly; `//` gives a whole number | `7 / 2` is `3.5` · `7 // 2` is `3` | C's and old Python's surprise `7 / 2 == 3` |
| 20 | Integers never overflow; decimals are exact | `0.1 + 0.2 == 0.3` is `true` | Floating-point rounding and integer overflow |
| 21 | Everything is an expression; a block's last line is its value | `let label = if score > 90 { "A" } else { "B" }` | Needing a separate ternary operator |
| 22 | `match` instead of `switch` | `match day { "Sat", "Sun" => "weekend" … }` | Fall-through bugs and forgotten cases |
| 23 | Errors are values handled where they happen | `let n = int(text) else err { … }` | Surprise exceptions thrown from three files away |
| 24 | Block scope only, no hoisting, fresh loop variables | A closure in a loop sees that iteration's value | JavaScript hoisting and closure-in-a-loop bugs |
| 25 | Types are plain shapes: no `new`, no constructor, `self` is just there | `type Point { x, y }` · `Point(x: 1, y: 2)` | Class, constructor and `this` boilerplate |
| 26 | Facts about a value are read without parentheses | `items.length` · `items.first` · `name.is_empty` | Python `len(x)` vs `x.length` vs `x.size()` |
| 27 | Errors that teach | `Unknown name 'lenght'. Did you mean 'length'?` | Cryptic messages with no line or hint |

Methods live inside their type and can use `self` without listing it:

```
type Rect {
  width, height
  area() = self.width * self.height
}
```

**Details of how it works**

- **Making a record** works like a call: values go by name (`Item(name: "Tea", price: 3)`) or in order (`Point(1, 2)`), with the same defaults and type checks as parameters.
- **A record's fields** can change in place when the record is in a `var` (`point.x = 5`), as a list's items can. In a `let` they can't. A field with a type is checked on every change.
- **A method can't change its record.** `self` is a copy that can't change, so a method gives back a new record: `add(item) = self with { items: self.items + [item] }`. To keep it, put it back: `cart = cart.add("tea")`. `cart.add("tea")` alone runs and does nothing useful, so `tide check` warns about it (`E301`). A field that holds a function can be called like a method.
- **A type's name** starts with a capital and can't be a built-in type's name, so `: Point` and a misspelled `: strng` can be told apart. A type can be used in annotations before the line that makes it.
- **Map keys** are Strings or Ints, kept apart: `1` and `"1"` are different keys. Nothing else can be a key, which avoids deciding whether `2` and `2.0` are the same one.
- **What a map can do:** `.length`, `.is_empty`, `.keys` and `.values` (copies, in the order the keys were added), `has(key)`, and `remove(key)`, which does nothing for a missing key. `ages["Kim"] = 41` adds or changes a key.
- **Loops over a map:** `for name in ages` goes through the keys and `for name, age in ages` gives each value too, in the order the keys were added.
- **`items.insert_at(position, item)`** puts an item *at* that position, up to one past the end, and **`items.remove_at(position)`** takes one out. Both change a list made with `var`, count positions as `items[…]` does and give `none`. A position that isn't there is an error.
- **`and` and `or`** work out the right side only when it's needed: `false and …` is `false`, and `true or …` is `true`, whatever comes next.
- **`??`** binds tighter than comparisons and looser than ranges and arithmetic: `count ?? 0 == 0` is `(count ?? 0) == 0`, and `a ?? b + 1` is `a ?? (b + 1)`. The right side is worked out only when the left is `none`.
- **`items.first` and `items.last`** give a list's first and last items, or `none` for an empty list, so `scores.last ?? 0` works. `items[1]` on an empty list is still an error. To change one, use its position: `items[1] = …`.
- **A `match` case** is `_`, a range, or a value compared with `==`. A name on its own in a case is a value to compare with, never a new variable. A range of whole numbers also fits the decimals inside it (`89.5` fits `80 until 90`). Cases are tried from top to bottom, and only as needed. A case after `_` is an error, and so is a value no case fits.
- **Taking a record apart:** a case like `Circle(r) => r * r` fits a `Circle`, and `r` is a new name for its field. In the brackets, fields come in order or by name (`Rect(height: h)`), like the call that makes one, and the rest can be left out. A bare name there is always new, `_` skips a field, and anything else is a pattern of its own: `Rect(0, h)`, `Line(Point(x, _))`. The names last for that case only, and hold copies that can't change. Patterns that share a case must make the same names. `Circle()` fits any `Circle`; `Circle` alone is an error, since it would compare the value with the type. A type from another file works too: `shapes.Circle(r)`. Only types the program makes with `type` can be taken apart.
- **`else err`** catches an expected failure anywhere in the value before it, even inside functions it calls. The block's last line becomes the value, and the name is optional: `int(text) else { 0 }`. `err` shows as its message, which is also `err.message`. Bugs, like `items[0]` or a wrong type, are never caught.
- **`fail(message)`** makes a program's own expected failure, handled the same way as `int("abc")`. `fail(err)` passes a failure on.
- **An error inside a function** lists the calls that led there, innermost first: `'average' was called from line 5.` The same call many times in a row is one line, and a list of more than 10 is cut in the middle.

**Built-ins for chance, waiting and the web**

- **`random(1 to 6)`** gives a random number from a range, or from any List of numbers. **`pick(items)`** gives a random item from any List. An empty List is an error.
- **`wait(seconds)`** pauses for 0 to 86,400 seconds (a day), as an Int or a Decimal, while other tasks run.
- **`fetch(url)`** gives a `Response` with `status`, `ok` (true for 200 to 299) and `text`. Any answer counts, even a 404. Only no answer is an expected failure: no connection, a bad address, or 30 seconds without a reply. The address starts with `https://` or `http://`. `Response` can be used in annotations, like a type the program made; a `type Response { … }` of its own takes its place.
- **`json(text)`** reads JSON, like the text of a web API's answer: a Map for `{…}`, a List for `[…]`, `none` for `null`, an Int for a whole number and an exact Decimal for any other. When a key comes twice, the last one wins. Text that isn't JSON is an expected failure, and so is JSON nested more than 200 levels deep or with an exponent past 1,000.

## Core semantics

Tide is garbage-collected and strongly typed with gradual checking, and every value behaves like a copy. These choices shape the interpreter from its first line.

| Decision | Rule | Why |
| --- | --- | --- |
| Memory | Garbage-collected by the JavaScript host; no manual memory management | Nothing to free, no leaks to chase |
| Copies | Assigning or passing a value always behaves like a copy. `let` values are frozen; `var` values can change in place (`items.add(3)`) without touching anyone else's copy. Copy-on-write keeps it fast | No "I changed `b` and `a` changed too" bugs |
| Closures | A function shares the variables around its definition instead of copying them: it sees later changes and can change outer `var`s, even after the block that made them has finished. A copy of a function shares them too. This is the one place Tide shares instead of copying | `add_points()` and `make_counter()` work as learners expect, as in Swift and JavaScript |
| What can't change | Only `var` names can be reassigned. Parameters and `for` loop variables behave like `let`: they are copies, so changing one could never reach the caller or the list, and an error says so | A change that silently vanishes is worse than an error |
| Names in a block | Making the same name twice in one block is an error; an inner block may reuse a name. The REPL lets you retype a line | Usually a typo or a missing `var` |
| Pausable interpreter | Evaluation can pause and resume; Tidepool runs Tide in a Web Worker | `input()` works in the browser, a Stop button, a runaway-loop guard, and the base for async |
| Numbers | `Int` uses `BigInt`; `Decimal` is exact to about 34 significant digits (built on `BigInt`, with no packages); `1 / 3` prints rounded. An `Int` and a `Decimal` can be mixed and give a `Decimal` (`2 * 1.5` is `3.0`): both are numbers, so this isn't a hidden conversion | `0.1 + 0.2 == 0.3` with rules simple enough to explain |
| Decimal places | A `Decimal` keeps the places it was written with (`4.50` prints `4.50`). `+`, `-` and `%` keep the larger number of places (`4.50 + 4.50` is `9.00`); `*` adds them (`1.5 * 1.25` is `1.875`, `4.50 * 2` is `9.00`); an exact `/` keeps the left side's places minus the right side's (`9.00 / 2` is `4.50`, `7 / 2` is `3.5`), and one that never ends uses all 34 digits. An `Int` has 0 places. Places change only how a number looks: `9.00 == 9` | Money and measurements print the way people write them, as in Python's `decimal` |
| Whole-number division | `//` rounds down, toward minus infinity (`-7 // 2` is `-4`), and always gives an `Int`, even from Decimals (`7.5 // 2` is `3`). `%` is the matching remainder, with the sign of the right side (`-7 % 3` is `2`), so `(a // b) * b + a % b == a` | One consistent rule, as in Python |
| Equality and order | `==` compares numbers by value (`2 == 2.0` is `true`); values of different types are simply unequal (`"5" == 5` is `false`), never an error, so comparing with `none` always works. Two functions are equal only if they are the same function. `<` and `>` work on two numbers, two Strings, two Dates or two DateTimes; Strings compare by their letters ignoring case, with case only breaking ties (`"adam" < "Zoe"`, `"Apple" < "apple"`). Letters compare by Unicode code once lowercased, the same on every computer, so accented letters come after `z` | Predictable, and no surprise errors from `==` |
| Multi-line statements | A line continues if it ends with an operator, comma or open bracket, or the next line starts with `then`, `and`, `or` or `.` | Long `then` chains read naturally |
| Types match by name | An `Item` and a `Product` with the same fields are different types | Clearer errors |
| Two kinds of errors | Expected failures return errors for `else err`; bugs (index past the end, divide by zero, too-deep recursion: more than 10,000 calls inside each other) stop with a friendly message at the line. So does code nested more than 200 levels deep (brackets, blocks, `-`, `not`, strings inside `{…}`) or with more than 200 operators in a row, and anything too big for memory | Recoverable problems and real bugs never get mixed up |
| Characters | `.length` counts characters as people see them (`Intl.Segmenter`) | `"👋🏽".length` is 1, not 4 |
| Modules | One file is one module; every top-level name can be used from another file with `use`, except names starting with `_`. See "Programs in several files" | No export lists to maintain |

```
var a = [1, 2, 3]
var b = a           # b is a copy
b.add(4)
print(a)            # [1, 2, 3]
print(b)            # [1, 2, 3, 4]

let frozen = [1, 2]
frozen.add(3)       # error: frozen was made with let; use var to change it
```

## Async and concurrency (v0.2)

Tide has no `async` or `await`: any function can wait, and two words, `start` and `together`, run things at the same time.

```
# No async, no await: waiting just happens
let page = fetch("https://example.com")
print(page.status)

# Start work in the background, use it when ready
let weather = start fetch(weather_url)
let news = start fetch(news_url)
let today = json(weather.result.text)   # waits only if not done yet
print("Today: {today["temp"]}")

# Run every loop at the same time; results come back in order
let pages = together for url in urls { fetch(url) }
```

- **No two kinds of functions:** in JavaScript, one `async` function forces `async` onto every caller. In Tide, waiting is invisible, like in Go.
- **`start`** runs a call in the background and returns a task; `task.result` waits only if the task isn't finished.
- **`together for`** runs every iteration at once and returns the results in their original order. If an iteration fails, the others still finish. Then the first failure, in the loop's order, is passed on for `else` to handle.
- **Safe by default:** because values behave like copies, tasks can't change each other's data, so there are no locks to learn.
- **Tasks take turns:** one runs until it waits (`wait`, `fetch`, a `.result`, `together`), so code between two waits is never interrupted. Values are copied into and out of a task. A started function can still change the outer `var`s it sees, as any function can. `input()` pauses everything, so two tasks never ask at once.
- **A program waits for its tasks:** it ends (as a test does) only when every task it started is done, so nothing they print is lost. A task that failed with nobody reading its `.result` then stops the program with its error. `return` inside `together` is an error.
- **Failed tasks** hand their error to `else err` when you read `.result`.
- **Built on the pausable interpreter:** Tide switches between paused tasks itself, with no threads needed.

Under the hood: integers use JavaScript `BigInt`, and decimals are stored as exact values rather than JavaScript's binary floats, so host quirks don't leak into Tide.

## Fun extras

These come after the core works; each is a small, satisfying feature to build.

- **`then` pipelines (signature feature):** `text then trim then lower then split(" ")` passes each result to the next step, reading top to bottom instead of inside out. It replaces the `|>` symbol other languages use, in keeping with Tide's words-over-symbols rule and its tagline, Code that flows. `then` binds loosest of all, even below `or`. A step is one function or call: a name, a call, an arrow, or something like `steps[1]`. A step written as a call gets the value in front of its own values. An operator after a step (`text then trim == ""`) is an error asking for brackets: `(text then trim) == ""`.
- **`tide explain` (signature feature):** turns any line of Tide into plain English. See the next section.
- **Built-in tests:** `test "adds numbers" { assert add(2, 3) == 5 }` blocks sit next to the code and run with `tide test`. See "Tests" below.
- **Challenges:** small exercises in Tidepool, checked by hidden `test` blocks. See "Challenges" below.
- **Error codes:** every error has a short code, and `tide explain E201` tells its whole story. See "Error codes" below.
- **Copy with changes:** `let moved = point with { x: 5 }` makes an updated copy without changing the original.
- **One way to import:** `use "./helpers.tide"`. No paths to configure and no `import * from` variations.
- **One formatter:** `tide fmt` settles style debates for good, like Go's `gofmt`. One naming style too: `snake_case` for names, `PascalCase` for types. See "Formatting" below.

## Programs in several files

`use "./shapes.tide"` runs the code in another file and makes what it has available through the file's name:

```
use "./shapes.tide"
let c: shapes.Circle = shapes.Circle(2)
print(shapes.area(c))
```

- **The file's name goes in front**, always: whoever reads `shapes.area` can see where `area` is from, and two files can have the same names. The name isn't a value, so `shapes` alone is an error. The file needs a name Tide can read: not `my-shapes.tide` or `test.tide`.
- **Where it goes:** at the top level of a file, not in a block. The path is plain text that starts with `./` or `../`, from the folder of the file it's written in, and ends in `.tide`.
- **When it runs:** all the files are found and read before the program starts, so a missing one never stops it halfway. Each file runs once, at the first `use` that reaches it, however many files use it. A `return` at its top level ends only that file. Two files can't use each other, directly or through more files.
- **What can be used:** every name made at the file's top level, except names that start with `_` and the files it uses itself. Only the code in a file can change its `var`s. From outside, `shapes.count` gives the value it has now.
- **Tests** in a used file belong to that file: `tide test shapes.tide` runs them.
- **Limits:** a program can use files in the folders it's allowed to use, and no hidden ones, like any file. Using code doesn't count as looking at a file, so `fetch` still works after it. The file has to be a `.tide` program, even when a link leads to it.
- **Not built:** `use math`, for libraries, is kept free. In Tidepool, a program is one file.

## Tests

- **Where they go:** at the top level only, each with a different name in plain text.
- **How they run:** `tide test` runs the program first, then each test in order. A test has its own block inside the program's, so it sees the program's names. A change it makes to a program `var` is seen by the tests after it. A test is found even after an early `return`, and a `return` inside a test ends it as passed.
- **Files stay as they are:** `tide test` reads real files, but what the program and its tests write, add, rename or delete is only changed in memory, so testing can be repeated safely. The program sees its own changes, and `tide test` says so if there were any.
- **Exit code:** 1 if a test fails, the program has an error or there are no tests.
- **`assert`** needs a true or false. When a comparison fails, the message shows each side that isn't written out as a value: a call or pipeline "gave" its value, and anything else "is" it, as in `assert total(cart) == 9.00, but total(cart) gave 8.50.` Any other check says "but it was false". `assert` works outside tests too, where a failure stops the program.

## Formatting

`tide fmt` keeps your line breaks, since a new line can end a statement, and fixes the space around things: two spaces per level, one space around operators, at most one blank line in a row, and comments on neighboring lines lined up. It has no settings. It doesn't split long lines, rename anything (that could break code using the name) or touch the inside of strings. It rewrites the files it's given, and leaves one with a mistake alone. `tide fmt --check` changes nothing and only says which files aren't tidy, with exit code 1 if there are any. An option it doesn't know stops it before it changes a file.

## tide explain

`tide explain` describes what code does in plain English, in the terminal and through an Explain button in Tidepool. It is built from the syntax tree, with no AI or internet needed, so it is instant and always matches what the code really does.

```
$ tide explain cart.tide:4
total(items) = items then map(i => i.price * i.qty) then sum

Defines a function named total that takes items.
It multiplies each item's price by its qty,
then adds those together and returns the sum.
```

- `tide explain file.tide` explains every line; `tide explain file.tide:4` explains one line.
- Each kind of syntax-tree node gets one English template ("Defines a function named …", "Repeats … 3 times"), filled in from the tree.
- A line that starts a block explains only itself, since the lines inside have their own explanations. A line that's part of something longer (a list's item, a `then` step, a `}`) says what part it is. Comments and blank lines are left out when explaining a whole file.
- Where only running the code would tell (is it a list or a map?), the words fit both.
- Error messages end with a hint to run `tide explain` on their error code (see "Error codes").
- Explaining lines ships in v0.3, once the syntax is stable; explaining error codes comes first, in v0.2.

## Error codes

Every error Tide shows has a short, permanent code, so a learner can look it up, search for it, or tell a teacher "I got E201" instead of pasting the whole message.

```
Error E201 on line 3, column 7 in cart.tide
Unknown name 'totl'.

  3 | print(totl)
    |       ^^^^

Hint: Did you mean 'total'?
More: tide explain E201
```

- **Shape:** `E` and three digits, grouped by when the mistake is found: `E1xx` while reading the code (a missing `}`, `//` used as a comment) and `E2xx` while running it (an unknown name, `items[0]`, `"5" + 1`). The type checker finds many `E2xx` mistakes before running and gives them the same codes. `E3xx` is for what only the checker can find, because the program runs without an error, like a changed copy nobody keeps (`E301`).
- **Permanent:** a code is never reused or renumbered. If an error goes away, its code stays retired and its page says what replaced it.
- **One code, one mistake:** errors that share a cause share a code, even when the wording differs to fit the situation; the message and hint still name the exact problem.
- **`tide explain E201`** prints the longer story: what went wrong, why Tide works this way (often the rule it protects, like no hidden conversions), a short example that causes it and the same example fixed. It works offline, from text bundled with Tide.
- **Docs pages:** the same text is a page on the docs site for each code, with a list of every code. In Tidepool, the code in an error is a link to its page.
- **Tested:** each explanation's broken example must give its code and its fixed example must run, so the pages never drift from what Tide really does.

## Challenges

Challenges are small exercises in Tidepool: a task, some starter code and a **Check** button. Hidden `test` blocks decide whether the code works, so learners get answers right away without a teacher or a server.

```
Challenge: Even or odd
Write is_even(n), giving true when n is even.

is_even(n) = false

Check → 2 of 4 tests pass
  ✅ "7 is odd"
  ❌ "4 is even": assert is_even(4) == true, but is_even(4) gave false
```

- **One file each:** a challenge is a `.tide` file. A `##` doc comment at the top gives its title and task, then come the starter code and its `test` blocks. Tidepool shows the learner everything but the tests.
- **Check** runs the learner's code and then every test, showing how many pass. A failing test shows its name and what the failing `assert` compared, never the answer. An error in the learner's code is shown as usual, with its code.
- **Progress** is kept in the browser (no accounts): finished challenges get a tick, and the learner's code is still there when they come back.
- **Order:** each Tour lesson ends with a challenge or two about what it taught, and a Challenges page lists them all by topic.
- **Sharing:** a challenge has a link, like any Tidepool program, so a teacher can send one to a class.
- **Offline too:** `tide test challenge.tide` checks the same file in the terminal.
- **Tested:** each challenge ships with a solution kept out of the site, and the project's tests check that the solution passes every test and the starter code doesn't.

## Syntax highlighting

Tide ships two themes, Tide Light and Tide Dark, drawn from a calm ocean palette: sea glass, deep water, sand, kelp, coral and sea urchin. `then` is the only bold word, so every pipeline stands out while the rest of the code stays quiet.

![Tide Light and Tide Dark themes showing the same code sample](images/tide-theme-preview.png)

Three rules keep it elegant: one bold word (`then`), italics only for comments, and keywords merged into one color instead of four. Every color has at least 4.5:1 contrast against its background; the lowest are strings in Tide Light (4.76) and comments in Tide Dark (5.11).

| Kind of word | Examples | Tide Light | Tide Dark | Style |
| --- | --- | --- | --- | --- |
| Pipelines | `then` | `#0B7A75` sea glass | `#5ED6C6` sea glass | Bold |
| Keywords, declarations and logic words | `if` `else` `match` `for` `while` `repeat` `return` `let` `var` `type` `use` `test` `and` `or` `not` | `#3D5A80` deep water | `#93B4DE` deep water | Regular |
| Function names where defined | `total` in `total(items) = …` | `#9A6212` sand | `#E3C07E` sand | Regular |
| Strings | `"Coffee"` | `#4A7A43` kelp | `#A9CF94` kelp | Regular |
| Interpolated variables | `{name}` inside a string | `#B5472F` coral | `#F0957F` coral | Regular |
| Values | `none` `true` `false`, numbers | `#8A4C7A` sea urchin | `#D3A6CB` sea urchin | Regular |
| Comments | `# note` | `#636D76` fog | `#7D8C98` fog | Italic |
| Doc comments | `## Adds two numbers` | `#4F5A63` | `#98A6B1` | Italic |
| Plain text | names, punctuation | `#24313A` | `#D5DDE3` | Regular |
| Background | | `#FAF8F3` warm sand | `#0F1A21` night sea | |

Each color ships in a light and a dark variant. One grammar file, `tide.tmLanguage.json` (the TextMate format), powers both the VS Code extension and the code blocks on the docs site. Tidepool's editor colors code as you type with a forgiving highlighter that reads words by the lexer's rules but keeps going past mistakes, since code being typed is rarely finished; a test checks it agrees with the lexer on every finished program.

## A quick tour

This program uses most of the language at once and doubles as the first end-to-end test.

```
## A small shopping cart in Tide
type Item { name, price, qty = 1 }

total(items) = items then map(i => i.price * i.qty) then sum

grade(score) {
  match score {
    90 to 100 => "A"
    80 to 89  => "B"
    _         => "Keep going!"
  }
}

let cart = [
  Item(name: "Coffee", price: 4.50),
  Item(name: "Bagel", price: 2.25, qty: 2),
]

print("Total: {total(cart)}")          # Total: 9.00
print("First: {cart[1].name}")         # First: Coffee

for item, n in cart {
  print("{n}. {item.name}")            # 1. Coffee  then  2. Bagel
}

print(7 / 2)                           # 3.5
print(7 // 2)                          # 3

let ages = ["Sam": 30, "Ana": 28]
let kim = ages["Kim"] ?? 0             # missing key gives none
if kim == 0 and not cart.is_empty {
  print("No age for Kim yet")
}

repeat 3 {
  print("Code that flows.")
}

let age = int(input("Age? ")) else err {
  print("That's not a number: {err}")
  return
}

test "totals add up" {
  assert total(cart) == 9.00
}
```

## Types: gradual, not all at once

Tide uses gradual typing: annotations like `: Int` are allowed from day one but checked only while the program runs until a real type checker arrives. The syntax never changes; only how early mistakes are caught does.

1. **v0.1:** annotations are optional; wrong types fail at runtime with a clear message. They can go on `let` and `var` (`var count: Int = 0`; every later change is checked too), on parameters (`add(a: Int, b: Int) = a + b`, `(x: Int) => x * 2`) and together with defaults (`width: Int = 800`). The types are `Int`, `Decimal`, `String`, `Bool`, `List` and `Function`; a `Decimal` also accepts an `Int`, since the two mix in arithmetic. Return types, `Int?` and item types like `List[Int]` wait for the type checker.
2. **v0.2:** `?` values and `match` are enforced at runtime, so a missed `none` fails loudly.
3. **v0.3:** a type checker runs before the program and catches unhandled `none`, wrong argument types and missing `match` cases without running anything. It never stops a program that would have worked. Item types (`List[Int]`, `Map[String, Int]`) and return types (`add(a: Int, b: Int): Int = a + b`) arrive with it, and stay optional.

**What the checker says**

- **It stops a program** only for a mistake on a line that's sure to run: not in a function, an `if` or after a `return`. `tide run` shows that mistake and doesn't start. `tide check` shows every mistake, inside functions and `test` blocks too. When it isn't sure, it says nothing. The REPL doesn't check first, since it sees one line at a time.
- **Warnings** appear only in `tide check`, and don't change its exit code. A warning that's usually wrong would teach people to ignore them all, so each one is careful:
  - **A `none` nobody handled**, used where `none` wouldn't work. Asking about it earlier (`x == none`, `ages.has("Kim")`) or giving it a value ends the warnings. A key from a loop, a parameter or a `var` never gets one.
  - **A `match` with a missing case.** It needs a `_` unless every possible value is known: `true` and `false`, or up to 20 values written in the code, like `random(1 to 6)`. For a parameter without a type, the cases show which kind of value is meant.
  - **A changed copy nobody keeps:** a method or `with` that gives back a new record of the same type, on a line that does nothing with it.

**Types for lists, maps and results**

- `List[Int]` says what a list holds. `Map[String, Int]` gives the keys' type, then the values'. They can hold each other, and a plain `List` holds anything.
- The type belongs to the variable, parameter or field, so everything put in it later is checked. A copy in a place without a type can hold anything.
- A return type goes after the brackets, before `=` or `{`: `add(a: Int, b: Int): Int = a + b`. Arrows can't have one.

## Roadmap

v0.1 is the goal for the first few weekends: enough to write real programs and feel the difference. Each version ships when its done-line holds.

![Tide roadmap: v0.1 Foundations, v0.2 Safety, v0.3 Types and tools, v0.4 Everyday scripts, v0.5 Learning by doing](images/roadmap.png)

| Version | Scope | Done when |
| --- | --- | --- |
| **v0.1 · Foundations** | Lexer, parser, interpreter · `let` / `var`, `if` / `else`, loops · functions and closures · interpolation and ranges · named arguments · no coercion, no truthiness · friendly errors and a REPL | FizzBuzz and loops run |
| **v0.2 · Safety** | Optional values with `?` · `match` with ranges · errors as values (`else err`) · `then` pipelines · exact decimals, big integers · record copies using `with` · built-in `test` blocks · error codes and `tide explain E201` · async: `start` and `together` | The tour program runs |
| **v0.3 · Types and tools** | Type checker before running · missing-case warnings · `tide fmt` formatter · VS Code syntax highlighting · `tide explain` for lines of code · random numbers and `json` · no packages needed to run | Errors caught before running |
| **v0.4 · Everyday scripts** | More list helpers: `min`, `max`, `reverse`, `contains`, sorting by a key or largest first · files and CSV · writing JSON · dates and times · a guide that lets AI agents write correct Tide (`agents.md`) | A script turns a CSV file into a report |
| **v0.5 · Learning by doing** | Tour examples to edit and run in place · challenges in Tidepool · the VS Code extension in its stores | A learner finishes a Tour lesson and its challenge without leaving the page |

**Later**, in no fixed order:

- **`use math`**, to get a library by its name.
- **Installing without Node:** a download for each system, then package managers (see "Installing and running Tide").
- **A bytecode VM**, if speed matters.

v0.1 ships as the `tide` command on npm. The docs site and Tidepool launch after it, then grow with each release.

## Implementation in TypeScript

The whole language lives in one TypeScript package with no Node-only code, so the terminal CLI and the browser playground share every line.

![Architecture: source text flows through the lexer, parser, checker and interpreter to output; the CLI and Tidepool both import the same core](images/architecture.png)

Source text → Lexer (makes tokens) → Parser (builds a syntax tree) → Checker (looks for mistakes) → Interpreter (runs the tree) → Output. The CLI (Node.js, `tide run main.tide`) and Tidepool (browser) both import this same core.

The checker, new in v0.3, sits between the parser and the interpreter. It works out what each value could be without running anything.

```
tide/
  src/
    lexer.ts         # text -> tokens
    parser.ts        # tokens -> syntax tree (AST)
    ast.ts           # the tree's node types
    checker.ts       # finds mistakes before the program runs
    interpreter.ts   # walks the tree and runs it
    values.ts        # Int (BigInt), Decimal, String, List, none
    errors.ts        # friendly messages with line, column and hint
  hosts/node.ts      # print, input, files and fetch for the CLI
  hosts/browser.ts   # the same for Tidepool, with a pretend folder
  cli/tide.ts        # tide run / repl / test / check / fmt / explain
  examples/          # .tide programs + expected output
  tests/run.ts       # runs every example and compares output
  site/              # Starlight docs + Tidepool
```

**Build order**

1. Lexer, tested on every example file
2. Parser for expressions: numbers, strings, math, comparisons
3. Interpreter for expressions plus `print`, the first "it runs" moment
4. Statements: `let` / `var`, `if` / `else`, loops
5. Functions and closures
6. REPL and friendly error messages

## Installing and running Tide

Tide runs on your own computer from the first milestone. Everyone else installs it in three stages, from npm to a one-file download that needs nothing else.

**On your machine while you build it**

```
git clone https://github.com/tidelang/tide
cd tide
npm install
npm run build
npm link              # makes the tide command work anywhere
tide run hello.tide
```

`npm link` points at your project folder, so every rebuild shows up the next time you run `tide`.

**For everyone else**

| Stage | How people install | What they need first |
| --- | --- | --- |
| 1. npm | `npm install -g @tidelang/tide` | Node.js |
| 2. Standalone download | A file per system on the `tidelang` GitHub Releases page, plus a one-line install script; built with `bun build --compile` for macOS, Windows and Linux | Nothing |
| 3. Package managers | `brew install tide` on Mac; `scoop install tide` or `winget install tide` on Windows (names to confirm when publishing) | Homebrew, Scoop or winget |

**Commands**

| Command | What it does |
| --- | --- |
| `tide run hello.tide` | Runs a program |
| `tide run --allow photos hello.tide` | Lets a program use the files in another folder too |
| `tide run --allow-web hello.tide` | Lets a program use the web without limits, even after looking at files |
| `tide repl` | Opens an interactive prompt to try code line by line |
| `tide test` | Runs the program, then every `test` block, without changing any files |
| `tide check` | Finds mistakes without running the program |
| `tide check --json` | The same, as JSON for editors, scripts and AI agents. The shape has a version number, which goes up if a change could break what reads it |
| `tide fmt` | Formats code in the one official style |
| `tide explain hello.tide:4` | Explains a line in plain English |
| `tide explain E201` | Explains an error code: why it happens and how to fix it |
| `tide agents` | Copies the guide for AI agents into the project, where agents look for it. `tide agents --global` copies it into the home folder, for every project. It asks before replacing a guide somebody edited |
| `tide --version` | Shows the installed version |

**Script files:** a file whose first line is `#!/usr/bin/env tide` runs directly, like a shell script, once it's marked executable.

**Host layer:** the core never calls Node or the browser directly. A small host layer supplies `print`, `input`, files and `fetch`: a Node host for the CLI and a browser host for Tidepool, which also provides the pretend folder. The two stay in sync because the language itself is shared.

## Docs site and playground

The docs site launches after v0.1 and leads with Tidepool, a live editor where visitors run Tide without installing anything. Build it with [Starlight](https://starlight.astro.build/) (Astro), which turns Markdown pages into a site with search, a sidebar and dark mode.

| Page | What it holds |
| --- | --- |
| Home | Tagline, a 10-line example, and Tidepool front and center |
| Tour of Tide | Short lessons, each with an editable example that runs in place and a challenge at the end |
| Challenges | Every challenge by topic, with a tick for each one finished |
| Why Tide? | Side-by-side snippets: the JavaScript/Python headache, then the Tide version |
| Language reference | Every rule from this spec, one page per topic, and a page for each error code |
| Standard library | Built-in functions, generated from `##` doc comments |
| Changelog | What each version added, newest first |

**Tidepool:** a code editor (such as CodeMirror) plus the Tide interpreter bundled as JavaScript, running entirely in the browser, with an Explain button that runs tide explain on the selected code and a Check button for challenges. Error codes link to their pages. Share links can encode the program in the page address so people can pass examples around.

**Hosting:** GitHub Pages, Netlify or Vercel all host a static site like this on a free tier.

## Decisions

| Question | Decision |
| --- | --- |
| Implementation language | TypeScript, one package for the CLI, Tidepool and later a language server |
| Package name | `@tidelang/tide` on npm |
| GitHub home | The `tidelang` org |
| License | MIT |
| Division | `/` always exact (`7 / 2` is `3.5`); `//` for whole numbers |
| List indexes | Start at 1; `-1` is the last item; index 0 is an error with a hint |
| String quotes | Double quotes only |
| Function keyword | None: `add(a, b) = a + b` or `greet(name) { … }` |
| Printing | `print` takes exactly one value; variables go in with interpolation: `print("Total: {total}")` |
| Printing lists | Strings inside a list are quoted: `["a", "b"]`, so `["1", 1]` and `[1, 1]` look different, and the output is valid Tide |
| Printing functions | `<function add(a, b)>`; an arrow prints as `<function(x)>`. The name and parameters are what's needed to call it |
| Literal brace in a string | `\{`, matching the other escapes `\n`, `\t` and `\"` |
| Logic operators | Words: `and`, `or`, `not` |
| Maps | `["key": value]`, empty `[:]`; a missing key gives `none` |
| Copies | Assigning always behaves like a copy (see Core semantics) |
| Async | No `async`/`await`; `start` and `together` in v0.2 |
