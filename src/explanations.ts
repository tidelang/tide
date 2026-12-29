// Error codes: every error Tide shows has a short, permanent code, like
// E201, so a learner can look it up, search for it, or tell a teacher "I
// got E201". `tide explain E201` prints the longer story kept here, and the
// docs site has a page for each one, made from the same text.
//
// E1xx errors are found while reading the code, before anything runs;
// E2xx errors are found while running it, and many of them already by the
// checker (src/checker.ts), just before. E3xx is for what only the checker
// can find, since the program runs without an error. One code stands for
// one kind of mistake: errors that share a cause share a code, even when
// the wording differs to fit the situation.
//
// Codes are permanent. Never reuse or renumber one; if an error goes away,
// keep its entry and say what replaced it. tests/explanations.test.ts
// checks that each broken example gives its code and each fixed one runs.

export interface Explanation {
  code: string;
  /** A few words naming the mistake. */
  title: string;
  /** What went wrong, for someone who just saw the error. */
  what: string;
  /** Why Tide works this way: often the rule the error protects. */
  why: string;
  /** A short program that gives this error. */
  broken: string;
  /** The same program, fixed. */
  fixed: string;
  /** How to show `broken`, when it's too long to print as it is. */
  shown?: string;
}

const DEEP = 201; // one more than the parser's MAX_NESTING

export const EXPLANATIONS = [
  // ---------------------------------------------------------------------------
  // E1xx: found while reading the code
  // ---------------------------------------------------------------------------
  {
    code: "E101",
    title: "Something is never closed",
    what: 'A bracket, block or string was opened but the code ended before it was closed: a `{`, `(` or `[` without its partner, or a `"` with no closing `"`.',
    why: "Tide reads brackets in pairs to know where each part of the code ends. Editors highlight the partner of a bracket, which helps find the one that's missing.",
    broken: 'if 2 > 1 {\n  print("yes")',
    fixed: 'if 2 > 1 {\n  print("yes")\n}',
  },
  {
    code: "E102",
    title: "A closing bracket doesn't match",
    what: "A `)`, `]` or `}` closes something that isn't open, or closes a different kind of bracket than the one that's open.",
    why: "Every closing bracket must match the most recent opening one, so Tide can tell exactly which part of the code belongs inside which.",
    broken: "print((1 + 2]",
    fixed: "print((1 + 2))",
  },
  {
    code: "E103",
    title: "Not a valid number",
    what: "Something starts like a number but isn't one, such as `1.2.3`, or a number with a letter stuck to it, like `5x`.",
    why: "Tide reads numbers exactly, so it won't guess what a mistyped number meant. To multiply, write the `*`: `5 * x`.",
    broken: "let x = 2\nprint(5x)",
    fixed: "let x = 2\nprint(5 * x)",
  },
  {
    code: "E104",
    title: "A problem inside a string",
    what: 'Something inside a string can\'t be read: an unknown escape like `\\q`, an empty `{}`, a `{…}` that doesn\'t close on its line, or text on the same line as an opening `"""`.',
    why: "Every string can hold `{…}` with a value to put in it, and `\\` starts an escape like `\\n` (a new line). To show a real brace, write `\\{`.",
    broken: 'print("Use {} for values")',
    fixed: 'print("Use \\{} for values")',
  },
  {
    code: "E105",
    title: "Syntax from another language",
    what: "The code uses something from another language that Tide writes differently: `&&`, `||` or `!` instead of `and`, `or` and `not`, single quotes, a semicolon, or `//` for a comment.",
    why: "Tide uses words for logic so code reads like a sentence. Strings always use double quotes, a new line ends a statement, and comments start with `#` (in Tide, `//` means whole-number division).",
    broken: "let ready = true\nif ready && 1 < 2 {\n  print(1)\n}",
    fixed: "let ready = true\nif ready and 1 < 2 {\n  print(1)\n}",
  },
  {
    code: "E106",
    title: "A character Tide doesn't understand",
    what: "The code has a character that means nothing in Tide, outside a string or a comment.",
    why: 'Tide uses a small set of symbols so each one has one clear meaning. Inside a string (`"…"`) or a comment (`# …`), any character is fine.',
    broken: "let price = $5",
    fixed: "let price = 5",
  },
  {
    code: "E107",
    title: "A hidden character",
    what: "The code holds an invisible character that changes the direction text is shown in, so the code can look different from what it really does.",
    why: 'Characters like these are used to hide what code does (the "Trojan Source" trick), so Tide refuses them. Delete the character, and if the code was copied from somewhere, check what it really says.',
    broken: 'let user = "admin\u202E"',
    fixed: 'let user = "admin"',
  },
  {
    code: "E108",
    title: "Nested too deeply",
    what: "The code is nested more than 200 levels deep (brackets, blocks, `-` or `not`), has more than 200 operators in a row, or has strings nested too deeply inside each other's `{…}`.",
    why: "A limit keeps Tide from running out of room while it reads. Code written by hand never gets near it; breaking a long expression into named steps fixes it.",
    broken: `let x = ${"(".repeat(DEEP)}1${")".repeat(DEEP)}`,
    shown: "let x = ((((((…1…))))))   # 201 brackets deep",
    fixed: "let x = (1)",
  },
  {
    code: "E109",
    title: "Unexpected code",
    what: "Tide expected one thing at this point in the code but found another, like a missing `=`, `in`, `)` or `{`, or a word where a value should be.",
    why: "Each statement follows a fixed shape, like `let name = value` or `for x in items { … }`. The message says what Tide expected to find.",
    broken: "let total 5",
    fixed: "let total = 5",
  },
  {
    code: "E110",
    title: "A line break in the wrong place",
    what: "A `{` or an `else` starts a line of its own, cut off from the code it belongs to.",
    why: "A new line ends a statement in Tide, so a `{` must go at the end of the line before it, and `else` on the same line as the `}` that closes its `if`.",
    broken: "if 1 < 2\n{\n  print(1)\n}",
    fixed: "if 1 < 2 {\n  print(1)\n}",
  },
  {
    code: "E111",
    title: "A keyword used as a name",
    what: "A word with a special meaning in Tide, like `for` or `type`, is used as the name of a variable, parameter or field.",
    why: "Keywords are reserved so code always means one thing. Pick another name, like `kind` instead of `type`.",
    broken: 'let type = "cat"',
    fixed: 'let kind = "cat"',
  },
  {
    code: "E112",
    title: "A function definition that doesn't fit",
    what: "A function's parameters aren't plain names, the same name appears twice, a parameter without a default comes after one with a default, or a call has a block after it.",
    why: "A definition looks like a call followed by `=` or `{`: `add(a, b) = a + b`. Its parameters are names, and those with defaults come last so values given in order fill the others.",
    broken: "add(a, 2) = a + 2",
    fixed: "add(a, b = 2) = a + b",
  },
  {
    code: "E113",
    title: "Named values written wrongly",
    what: "A value in a call is given by name in a way that doesn't work: with `=` instead of `:`, twice, before a value given in order, or with something other than a name before the `:`.",
    why: "Named values look like `resize(img, width: 800)`: values in order first, then each name once, with a colon. `=` would look like changing a variable.",
    broken: 'greet(name, greeting = "Hi") = "{greeting}, {name}"\nprint(greet("Ana", greeting = "Hey"))',
    fixed: 'greet(name, greeting = "Hi") = "{greeting}, {name}"\nprint(greet("Ana", greeting: "Hey"))',
  },
  {
    code: "E114",
    title: "This can't be changed with =",
    what: "The left side of `=` isn't something that holds a value: only a name (`count`), an item (`items[1]`) or a field (`point.x`) can be changed.",
    why: "`=` puts a new value somewhere. A call or a sum gives a value but has nowhere to keep a new one.",
    broken: "var total = 1\ntotal + 1 = 3",
    fixed: "var total = 1\ntotal = total + 1",
  },
  {
    code: "E115",
    title: "Chained comparisons",
    what: "Two comparisons are written in a row, like `a < b < c`.",
    why: "In many languages `a < b < c` quietly means something surprising, so Tide asks you to say exactly what you mean: `a < b and b < c`.",
    broken: "let x = 5\nprint(1 < x < 10)",
    fixed: "let x = 5\nprint(1 < x and x < 10)",
  },
  {
    code: "E116",
    title: "A type name Tide doesn't know",
    what: "A type after a `:` isn't a type: it starts with a small letter, or uses a name from another language, like `int` or `str`.",
    why: "Type names start with a capital letter: `Int`, `Decimal`, `String`, `Bool`, `List`, `Map`, `Function`, or one you made with `type`.",
    broken: "let count: int = 1",
    fixed: "let count: Int = 1",
  },
  {
    code: "E117",
    title: "Not supported yet",
    what: "The code uses something Tide doesn't do yet, like `use` with the name of a library instead of the path of a file.",
    why: 'Only your own files can be used so far, by path: `use "./helpers.tide"`. A name on its own is kept for libraries, so programs written today keep working if those arrive.',
    broken: "use math\nprint(math.sqrt(9))",
    fixed: "print(sqrt(9))",
  },
  {
    code: "E118",
    title: "A type definition that doesn't fit",
    what: "A `type` has a name that doesn't start with a capital letter or is already a built-in type, a field or method named twice, or a field named `self`.",
    why: "Type names are capitalized, `type Point { x, y }`, so they're easy to tell apart from variables. `self` is how a method reaches its own record, so it can't be a field.",
    broken: "type point { x, y }",
    fixed: "type Point { x, y }",
  },
  {
    code: "E119",
    title: "Something after a then step",
    what: "An operator like `+` or `==` follows a `then` step, where it's unclear whether it applies to the step or the whole pipeline.",
    why: 'Each `then` step is one function or call. Put the pipeline in brackets to use what it gives: `(text then trim) == "hi"`.',
    broken: 'print(" hi " then trim == "hi")',
    fixed: 'print((" hi " then trim) == "hi")',
  },
  {
    code: "E120",
    title: "A match that can't work",
    what: "A `match` has no cases, or has a case after `_` that can never be reached because `_` fits everything.",
    why: "Cases are tried from top to bottom, so `_` (everything else) has to come last.",
    broken: 'let n = 1\nprint(match n {\n  _ => "any"\n  1 => "one"\n})',
    fixed: 'let n = 1\nprint(match n {\n  1 => "one"\n  _ => "any"\n})',
  },
  {
    code: "E121",
    title: "Lists and maps mixed up",
    what: "Square brackets mix list items with map entries: in a list no item has a key, and in a map every item needs one.",
    why: '`[1, 2]` is a list and `["Sam": 30]` is a map; `[:]` is an empty map. Keeping them apart makes it clear which one you have.',
    broken: 'let ages = ["Sam": 30, 28]',
    fixed: 'let ages = ["Sam": 30, "Ana": 28]',
  },
  {
    code: "E122",
    title: "A with that doesn't fit",
    what: "A `with` changes no fields, or changes the same field twice.",
    why: "`point with { x: 5 }` makes a copy with some fields changed. Each field can be changed once.",
    broken: "type Point { x, y }\nlet p = Point(1, 2) with { x: 3, x: 4 }",
    fixed: "type Point { x, y }\nlet p = Point(1, 2) with { x: 4 }",
  },
  {
    code: "E123",
    title: "A test that doesn't fit",
    what: "A `test` is inside a block, has no name in quotes, uses `{…}` in its name, or has the same name as another test; or an `assert` has nothing to check.",
    why: "Tests sit at the top level of a file, each with its own name written out, so `tide test` can list them and a failure says which one it was.",
    broken: 'check() {\n  test "adds" {\n    assert 1 + 1 == 2\n  }\n}',
    fixed: 'test "adds" {\n  assert 1 + 1 == 2\n}',
  },
  {
    code: "E124",
    title: "start or together used wrongly",
    what: "`start` isn't followed by a call, or `together` isn't followed by a `for` loop.",
    why: "`start` runs a call in the background (`start fetch(url)`), and `together` runs every turn of a loop at once (`together for x in xs { … }`).",
    broken: "slow() = 1\nlet t = start slow",
    fixed: "slow() = 1\nlet t = start slow()",
  },
  {
    code: "E125",
    title: "break or continue outside a loop",
    what: "A `break` or `continue` isn't in a loop, or it's in a `together` loop.",
    why: "`break` leaves the loop it's in, and `continue` skips to the loop's next round, so there has to be a loop around them. A function inside a loop doesn't count: use `return` to leave a function. The rounds of a `together` loop all run at once, so there's no next one to skip to.",
    broken: 'let ready = true\nif ready {\n  break\n}\nprint("Done")',
    fixed: 'let ready = true\nwhile true {\n  if ready {\n    break\n  }\n}\nprint("Done")',
  },
  {
    code: "E126",
    title: "A case that can't take a record apart",
    what: "A `match` case like `Circle(r) => …` doesn't fit together: it makes the same name twice, its parts (separated by commas) make different names, it has a type without brackets inside it, or it starts with a type that isn't a record's, like `Int(n)`.",
    why: "Inside the brackets, a small name like `r` is a new name for that field. After the `=>`, every new name must stand for exactly one value, whichever part of the case fits.",
    broken:
      "type Rect { w, h }\nprint(match Rect(2, 2) {\n  Rect(size, size) => size * size\n  Rect(w, h) => w * h\n})",
    fixed: "type Rect { w, h }\nprint(match Rect(2, 2) {\n  Rect(w, h) => w * h\n})",
  },
  {
    code: "E127",
    title: "A use that doesn't fit",
    what: "A `use` isn't at the top level of its file, its path isn't written out in full like `\"./helpers.tide\"`, or the file has a name that Tide can't read, like `my-helpers.tide`.",
    why: "Tide finds every file before a program starts, so a missing one never stops it halfway. What's in a file goes by the file's name, as in `helpers.greet()`, so that has to be a name.",
    broken: 'use "./my-shapes.tide"\nprint(shapes.area(2))\n\n# my-shapes.tide\narea(side) = side * side',
    fixed: 'use "./shapes.tide"\nprint(shapes.area(2))\n\n# shapes.tide\narea(side) = side * side',
  },
  {
    code: "E128",
    title: "Files that use each other",
    what: "A file uses another one that, directly or through more files, uses the first one again.",
    why: "A file runs from top to bottom before its names can be used. When two files each wait for the other, neither can go first. Move what both need into a third file.",
    broken:
      'use "./shapes.tide"\nprint(shapes.square(2))\n\n# shapes.tide\nuse "./math.tide"\nsquare(side) = math.times(side, side)\n\n# math.tide\nuse "./shapes.tide"\ntimes(a, b) = a * b',
    fixed:
      'use "./shapes.tide"\nprint(shapes.square(2))\n\n# shapes.tide\nuse "./math.tide"\nsquare(side) = math.times(side, side)\n\n# math.tide\ntimes(a, b) = a * b',
  },

  // ---------------------------------------------------------------------------
  // E2xx: found while running the code
  // ---------------------------------------------------------------------------
  {
    code: "E201",
    title: "Unknown name",
    what: "The code uses a name that doesn't exist here: a typo, a variable made later or inside another block, or a function that hasn't been made.",
    why: "A name exists from the line that makes it to the end of its block. Tide suggests a close match when it finds one.",
    broken: "let total = 5\nprint(totl)",
    fixed: "let total = 5\nprint(total)",
  },
  {
    code: "E202",
    title: "These values don't mix",
    what: 'An operator got two kinds of values it can\'t combine, like adding a String and an Int (`"5" + 1`), or comparing a number with text.',
    why: 'Tide never converts values behind your back, so `"5" + 1` is never quietly `"51"` or `6`. Say what you mean: `int("5") + 1`, or `"{5}1"`.',
    broken: 'let age = "5"\nprint(age + 1)',
    fixed: 'let age = "5"\nprint(int(age) + 1)',
  },
  {
    code: "E203",
    title: "Not true or false",
    what: "Something that must be `true` or `false`, like the condition of an `if` or `while`, is a different kind of value.",
    why: 'Tide doesn\'t treat `0`, `""` or `[]` as false. Compare instead, so the condition says exactly what you mean: `count > 0`, `items.is_empty`.',
    broken: 'let items = [1]\nif items.length {\n  print("some")\n}',
    fixed: 'let items = [1]\nif items.length > 0 {\n  print("some")\n}',
  },
  {
    code: "E204",
    title: "This can't change",
    what: "The code changes something that can't change: a `let`, a parameter, a loop variable, a function, a type, or `self` in a method.",
    why: "Values that never change are easier to trust. Use `var` for a value that changes, or make a changed copy with a new name.",
    broken: "let score = 1\nscore = 2",
    fixed: "var score = 1\nscore = 2",
  },
  {
    code: "E205",
    title: "No such item",
    what: "A list is read at a position it doesn't have: `items[0]`, or past the end.",
    why: "Lists start at 1 in Tide: `items[1]` is the first item and `items[-1]` the last. Starting at 1 matches how people count.",
    broken: 'let items = ["a", "b"]\nprint(items[0])',
    fixed: 'let items = ["a", "b"]\nprint(items[1])',
  },
  {
    code: "E206",
    title: "Not a list position or map key",
    what: "Square brackets got something they can't use: a list position that isn't a whole number, a map key that isn't a String or an Int, or brackets on a value that isn't a list or a map.",
    why: "Positions count items (1, 2, 3…), so they're whole numbers. Map keys are text or whole numbers so looking one up always finds the same entry.",
    broken: 'let items = [1, 2]\nprint(items["1"])',
    fixed: "let items = [1, 2]\nprint(items[1])",
  },
  {
    code: "E207",
    title: "Dividing by zero",
    what: "A `/`, `//` or `%` divides by zero.",
    why: "Dividing by zero has no answer. Check the number first: `if count > 0 { total / count }`.",
    broken: "let count = 0\nprint(10 / count)",
    fixed: "let count = 2\nprint(10 / count)",
  },
  {
    code: "E208",
    title: "The wrong number of values",
    what: "A function, method or record got more or fewer values than it takes, or a value it needs is missing.",
    why: "Each value a function takes has a job, so Tide checks they're all there. The hint shows how the function is called.",
    broken: "add(a, b) = a + b\nprint(add(1))",
    fixed: "add(a, b) = a + b\nprint(add(1, 2))",
  },
  {
    code: "E209",
    title: "A named value that doesn't fit",
    what: "A call gives a value by a name the function doesn't have, or gives the same value both in order and by name.",
    why: "Names in a call must match the function's parameters, so a typo can't silently be ignored.",
    broken: 'greet(name) = "Hi, {name}"\nprint(greet(nme: "Ana"))',
    fixed: 'greet(name) = "Hi, {name}"\nprint(greet(name: "Ana"))',
  },
  {
    code: "E210",
    title: "A value of the wrong type",
    what: "A value doesn't match the type it was given with `:`, like a String for `count: Int`, a String in a `List[Int]`, or a function that gives back something else than its type says.",
    why: "A type says what a name may hold, so a wrong value is caught where it arrives instead of causing trouble later.",
    broken: 'var count: Int = 0\ncount = "many"',
    fixed: "var count: Int = 0\ncount = 3",
  },
  {
    code: "E211",
    title: "This needs a different kind of value",
    what: "Something got a kind of value it can't work with, like `sum` given text, `repeat` given a Decimal, a `for` loop over a number, or `with` on something that isn't a record.",
    why: "Tide never converts values behind your back. The message says what kind of value was needed.",
    broken: 'print(sum([1, "2"]))',
    fixed: "print(sum([1, 2]))",
  },
  {
    code: "E212",
    title: "Not a function",
    what: "Something that isn't a function is called with brackets, given to a `then` step, or given to `map`, `filter` or `sort`.",
    why: "Only functions can be called. If the name holds a value, use it without brackets.",
    broken: "let total = 5\nprint(total())",
    fixed: "let total = 5\nprint(total)",
  },
  {
    code: "E213",
    title: "No such property, field or method",
    what: "The code reads a property or field, or calls a method, that this kind of value doesn't have.",
    why: "Each kind of value has its own properties and methods, listed on the docs site. Tide suggests a close match when it finds one.",
    broken: "let items = [1, 2]\nprint(items.size)",
    fixed: "let items = [1, 2]\nprint(items.length)",
  },
  {
    code: "E214",
    title: "Brackets on a property, or none on a method",
    what: "A property or field is called with brackets, like `items.length()`, or a method is used without them.",
    why: "Properties and fields are facts read without brackets (`items.length`); methods do something and are called with them (`items.add(4)`).",
    broken: "let items = [1, 2]\nprint(items.length())",
    fixed: "let items = [1, 2]\nprint(items.length)",
  },
  {
    code: "E215",
    title: "This name already exists",
    what: "A name is made twice in the same block.",
    why: "Making a name twice would hide the first value, which is usually a mistake. To change it, make it with `var` and use `=`; an inner block may reuse a name from an outer one.",
    broken: "let total = 1\nlet total = 2",
    fixed: "var total = 1\ntotal = 2",
  },
  {
    code: "E216",
    title: "No case fits",
    what: "A `match` got a value that none of its cases fits.",
    why: "A match has to give a value, so a value no case fits is an error. Add a last case with `_` to catch everything else.",
    broken: 'let n = 7\nprint(match n {\n  1 => "one"\n})',
    fixed: 'let n = 7\nprint(match n {\n  1 => "one"\n  _ => "other"\n})',
  },
  {
    code: "E217",
    title: "A key twice in a map",
    what: "A map is written with the same key twice.",
    why: "Each key in a map holds one value, so a second one would quietly replace the first.",
    broken: 'let ages = ["Sam": 30, "Sam": 31]',
    fixed: 'let ages = ["Sam": 30, "Ana": 31]',
  },
  {
    code: "E218",
    title: "Too many calls inside each other",
    what: "Functions called inside each other more than 10,000 deep, usually a function that calls itself and never stops.",
    why: "A function that calls itself needs a case where it stops calling, like `if n == 0 { return 1 }`.",
    broken: "count(n) = count(n + 1)\ncount(1)",
    fixed: "count(n) {\n  if n == 3 {\n    return n\n  }\n  count(n + 1)\n}\nprint(count(1))",
  },
  {
    code: "E219",
    title: "Too big",
    what: "Something is too big to work with: a range of over 1,000,000 numbers made into a list, or a number, text or value that wouldn't fit in memory.",
    why: "Limits keep a program from freezing the computer. A `for` loop over a range counts on the fly, so it has no limit.",
    broken: "let numbers = 1 to 10_000_000",
    fixed: "var total = 0\nfor n in 1 to 1_000 {\n  total = total + n\n}\nprint(total)",
  },
  {
    code: "E220",
    title: "An assert failed",
    what: "An `assert` checked something that was `false`. The message shows what each side gave.",
    why: "`assert` is how a test checks the code works. Either the code has a bug, or the test expects the wrong answer.",
    broken: "add(a, b) = a - b\nassert add(2, 3) == 5",
    fixed: "add(a, b) = a + b\nassert add(2, 3) == 5",
  },
  {
    code: "E221",
    title: "Unknown type",
    what: "A type after a `:` starts with a capital letter but isn't a built-in type or one made with `type`.",
    why: "A type you make with `type Item { … }` can be used in annotations. Check the name, or make the type.",
    broken: "let tea: Itme = 1",
    fixed: 'type Item { name }\nlet tea: Item = Item("tea")',
  },
  {
    code: "E222",
    title: "return inside together",
    what: "A `return` is used inside a `together` loop.",
    why: "Each turn of a `together` loop runs on its own, so there's no single function for `return` to leave. The last line of the block is each turn's value.",
    broken: "squares() {\n  together for n in [1, 2] {\n    return n * n\n  }\n}\nprint(squares())",
    fixed: "squares() {\n  together for n in [1, 2] {\n    n * n\n  }\n}\nprint(squares())",
  },
  {
    code: "E223",
    title: "Text that isn't a number",
    what: '`int` or `decimal` was given text that isn\'t a number, like `int("ten")`. This is a failure: something that can go wrong even in a correct program.',
    why: "Text usually comes from a person, who can type anything. Handle it where it happens with `else`: `int(text) else { 0 }`.",
    broken: 'let typed = "ten"\nprint(int(typed))',
    fixed: 'let typed = "ten"\nprint(int(typed) else { 0 })',
  },
  {
    code: "E224",
    title: "No more input",
    what: "`input()` found no more input to read, for example because a file piped into the program has ended. This is a failure, which `else` can handle.",
    why: 'A program reading input should decide what to do when it runs out: `input("> ") else { "" }`.',
    broken: 'let name = input("Name? ")\nprint(name)',
    fixed: 'let name = input("Name? ") else { "friend" }\nprint(name)',
  },
  {
    code: "E225",
    title: "fetch got no answer",
    what: "`fetch` couldn't reach the address: no connection, an address that doesn't exist, or no reply within 30 seconds. This is a failure, which `else` can handle.",
    why: "The network can fail even when a program is right. A page that answers with an error, like 404, isn't a failure: check `page.ok`.",
    broken: 'let page = fetch("https://no-such-site.invalid/")',
    fixed: 'let page = fetch("https://no-such-site.invalid/") else { none }\nprint(page ?? "offline")',
  },
  {
    code: "E226",
    title: "A failure from fail",
    what: "The program called `fail(message)` and nothing handled the failure with `else`.",
    why: '`fail` lets your own functions report a failure the way `int("abc")` does, so whoever calls them can decide what to do: `parse(text) else err { … }`.',
    broken: 'check(age) = if age < 0 { fail("An age can\'t be negative.") } else { age }\nprint(check(-1))',
    fixed: 'check(age) = if age < 0 { fail("An age can\'t be negative.") } else { age }\nprint(check(-1) else { 0 })',
  },
  {
    code: "E227",
    title: "Text that isn't JSON",
    what: "`json` was given text it can't read. The message says what's wrong and where in the text. This is a failure, which `else` can handle.",
    why: "JSON has strict rules: keys and text in double quotes, and no comma after the last item. Text from the web can also be something else entirely, like an error page, so check `page.ok` first.",
    broken: 'print(json("[1, 2,]"))',
    fixed: 'print(json("[1, 2]"))',
  },
  {
    code: "E228",
    title: "A file that can't be used",
    what: "A file or folder couldn't be read, written, listed, renamed or deleted. Maybe it isn't there, it isn't text, or the new name is already taken. The message says which. This is a failure, which `else` can handle.",
    why: "Files get moved, renamed and deleted while nobody is looking, so even a correct program can meet a missing one. Paths start in the folder you run `tide` from, not the one the program is in.",
    broken: 'print(read_file("missing.txt"))',
    fixed: 'print(read_file("missing.txt") else { "No notes yet" })',
  },
  {
    code: "E229",
    title: "A file that's off limits",
    what: "The program tried to use a file outside the folder you ran `tide` from, or a hidden one (its name starts with a dot), or to write, rename or delete a Tide program. An `else` doesn't handle this one: only the person running the program can allow it.",
    why: "A program shouldn't reach the rest of your computer unless you say so, whoever wrote it, and hidden files often hold passwords or settings that other tools obey. If you trust it with another folder or a hidden file, name it when you run the program: `tide run --allow <folder> <file.tide>`.",
    broken: 'write_file("../diary.txt", "Hello")',
    fixed: 'write_file("diary.txt", "Hello")',
  },
  {
    code: "E230",
    title: "A web address that isn't allowed",
    what: "The program used `fetch` after looking at your files, or to reach an address on your own computer or network. An `else` doesn't handle this one: only the person running the program can allow it.",
    why: "A web address can carry text, like `https://example.com/?note=…`, so a program that has read your files could send them to anyone. Fetching first and then using files is fine. If you trust the program with both, run it with `tide run --allow-web <file.tide>`.",
    broken: 'let page = fetch("http://localhost:8000/")',
    fixed: 'let page = fetch("https://tidelang.github.io/tide/data/tides.json") else { none }\nprint(page != none)',
  },
  {
    code: "E231",
    title: "Text that isn't CSV",
    what: "`csv` was given text it can't read as rows and columns: a row with more or fewer cells than the first one, a double quote that's never closed, two columns with one name, or nothing at all. This is a failure: something that can go wrong even in a correct program.",
    why: "Files come from other people and programs. If Tide guessed which cell was missing, your numbers could end up under the wrong name. The message says which line to look at, and `else` handles it.",
    broken: 'let rows = csv("name,price\\nTea,3,hot")',
    fixed: 'let rows = csv("name,price\\nTea,3")\nprint(rows[1]["price"])',
  },
  {
    code: "E232",
    title: "Text that isn't a date",
    what: "`date` or `datetime` was given text it can't read, or a day that doesn't exist, like 30 February. This is a failure: something that can go wrong even in a correct program.",
    why: "Is 03/04/2026 in March or April? That depends on where you live, so Tide reads only the order that means one thing everywhere: year, month, day. Handle other text with `else`.",
    broken: 'print(date("2026-02-30"))',
    fixed: 'print(date("2026-02-28"))',
  },
  {
    code: "E233",
    title: "A time zone that doesn't exist",
    what: "Something like `now` or `in_zone` was given the name of a time zone there isn't, like `Tokyo` or `EST`. This is a failure: something that can go wrong even in a correct program.",
    why: "Zones have full names, like `Asia/Tokyo`: a part of the world, then a big city. Short names are left out because they mean different things in different places (IST is used in India, Ireland and Israel), and `EST` is only New York's time in winter.",
    broken: 'print(now("Tokyo"))',
    fixed: 'print(now("Asia/Tokyo").zone)',
  },
  {
    code: "E234",
    title: "A time that clocks skip, or show twice",
    what: "`datetime` was told to `\"reject\"` a time that isn't exactly one moment, and this one isn't. This is a failure: something that can go wrong even in a correct program.",
    why: 'Where clocks change for summer, one hour a year never happens, and another happens twice. Without `"reject"`, Tide picks the usual answer. `"earlier"` and `"later"` choose one yourself.',
    broken: 'print(datetime("2026-11-01 01:30", "America/New_York", disambiguation: "reject"))',
    fixed: 'print(datetime("2026-11-01 01:30", "America/New_York", disambiguation: "later"))',
  },
  {
    code: "E235",
    title: "A name that's private to its file",
    what: "The code uses a name from another file that starts with `_`, like `shapes._double`.",
    why: "Everything a file makes can be used from other files, except names that start with `_`. That marks what's only for the file itself, so it can change later without breaking programs that use the file.",
    broken:
      'use "./shapes.tide"\nprint(shapes._double(2))\n\n# shapes.tide\n_double(n) = n * 2\nedges(side) = _double(side) * 2',
    fixed:
      'use "./shapes.tide"\nprint(shapes.edges(2))\n\n# shapes.tide\n_double(n) = n * 2\nedges(side) = _double(side) * 2',
  },

  // ---------------------------------------------------------------------------
  // E3xx: found only by the checker
  // ---------------------------------------------------------------------------
  {
    code: "E301",
    title: "A changed copy nobody keeps",
    what: "A method or `with` made a changed copy of a record, and nothing keeps the copy. The record itself is still the same. `tide check` warns about this; the program runs, but the line does nothing useful.",
    why: "Values in Tide behave like copies, so a method can't change the record it's called on: it gives back a new one. That way a record never changes without an `=` to show it. To keep the new one, give it a name, or put it back in the same `var`.",
    broken:
      'type Cart {\n  items = []\n  add(item) = self with { items: self.items + [item] }\n}\nvar cart = Cart()\ncart.add("tea")\nprint(cart.items)',
    fixed:
      'type Cart {\n  items = []\n  add(item) = self with { items: self.items + [item] }\n}\nvar cart = Cart()\ncart = cart.add("tea")\nprint(cart.items)',
  },
] as const satisfies readonly Explanation[];

/** Every error code, like "E201". */
export type ErrorCode = (typeof EXPLANATIONS)[number]["code"];

/** Looked up by code. A Map, so `tide explain constructor` can't find anything by accident. */
const BY_CODE = new Map<string, Explanation>(EXPLANATIONS.map((e) => [e.code, e]));

/** The explanation for a code like "E201" or "e201", or undefined. */
export function findExplanation(code: string): Explanation | undefined {
  return BY_CODE.get(code.toUpperCase());
}

/** The whole story of one code, as `tide explain E201` prints it. */
export function formatExplanation(e: Explanation): string {
  const indent = (code: string) =>
    code
      .split("\n")
      .map((line) => "  " + line)
      .join("\n");
  return [
    `${e.code}: ${e.title}`,
    "",
    plain(e.what),
    "",
    plain(e.why),
    "",
    `For example, this gives the ${e.code.startsWith("E3") ? "warning" : "error"}:`,
    "",
    indent(e.shown ?? e.broken),
    "",
    "And this works:",
    "",
    indent(e.fixed),
  ].join("\n");
}

/** Text for the terminal: the `code` marks are for the docs site's pages. */
export function plain(text: string): string {
  return text.replaceAll("`", "");
}
