// tide explain: what lines of code do, in English (src/explain.ts and src/english.ts).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TideError, explain, explainLine, formatLine, formatProgram } from "../src/index.js";
import { EXAMPLES_DIR, listExamples } from "./run.js";

/** The sentences for one line of a program. */
const says = (source: string, line = 1) => explainLine(source, line)!.sentences;

/** The words for an expression, from "Creates v and sets it to …." */
const words = (expression: string, before = "") => {
  const line = before === "" ? 1 : before.split("\n").length + 1;
  const [first] = says(`${before && before + "\n"}let v = ${expression}`, line);
  return /^Creates v and sets it to (.*)\.$/s.exec(first)![1];
};

/** What `if <condition> { }` checks. */
const checks = (condition: string, before = "") => {
  const [first] = says(`${before}\nif ${condition} { }`, before.split("\n").length + 1);
  return /^If (.*), does nothing\.$/.exec(first)![1];
};

it("explains the spec's example the way the spec does", () => {
  const cart =
    "## A cart\ntype Item { name, price, qty = 1 }\n\ntotal(items) = items then map(i => i.price * i.qty) then sum\n";
  expect(formatLine(explainLine(cart, 4)!)).toBe(
    `total(items) = items then map(i => i.price * i.qty) then sum

Defines a function named total that takes items.
It multiplies each item's price by its qty,
then adds those together and returns the sum.`,
  );
});

describe("values", () => {
  for (const [code, english] of [
    ["1_000", "1000"],
    ["4.50", "4.50"],
    ["-5", "-5"],
    ["-x", "minus x"],
    ["true", "true"],
    ["none", "none"],
    ['"hi\\n"', '"hi\\n"'],
    ["[]", "an empty list"],
    ['[1, -2, "a"]', 'a list of 1, -2 and "a"'],
    ["[true, none, 1.5]", "a list of true, none and 1.5"],
    ["[f(1)]", "a list of 1 item"],
    ["[1, 2, 3, 4, 5, 6, 7]", "a list of 7 items"],
    ['["{x}", 1]', "a list of 2 items"],
    ["[:]", "an empty map"],
    ['["Sam": 30, "Ana": x]', 'a map where "Sam" is 30 and "Ana" is x'],
    ["[1: f(1)]", "a map with 1 key"],
    ["[1: 1, 2: 2, 3: 3, 4: 4]", "a map with 4 keys"],
    ["1 to 3", "the numbers from 1 to 3"],
    ["1 until n", "the numbers from 1 up to but not including n"],
    ["a - b", "a minus b"],
    ["a + b + c", "a plus b plus c"],
    ["a - b - c", "(a minus b) minus c"],
    ["(a + b) * c", "(a plus b) times c"],
    ["a + b * c", "a plus (b times c)"],
    ["a / b", "a divided by b"],
    ["a // b", "a divided by b, rounded down"],
    ["a % b", "the remainder of a divided by b"],
    ["a ?? 0", "a, or 0 if that's none"],
    ["a < b", "whether a is less than b"],
    ["not a", "whether a is not true"],
    ["a and b", "whether a is true and b is true"],
    ["x.length", "the length of x"],
    ["x.is_empty", "whether x is empty"],
    ["x.first", "the first of x"],
    ["x.last", "the last of x"],
    ["item.name", "item's name"],
    ["ages.keys", "the keys of ages"],
    ["f(1).name", "the name of (the result of calling f with 1)"],
    ["p with { x: 1, y: a + 1 }", "a copy of p with x changed to 1 and y changed to (a plus 1)"],
    ["start f(1)", "a task that calls f with 1 in the background"],
    ["f(1) else { 0 }", "the result of calling f with 1"],
    ["x => x + 1", "a quick function that takes x and gives x plus 1"],
    ["() => print(1)", "a quick function that shows 1 on its own line"],
    ["() => { }", "a quick function that runs the code inside { }"],
    ["if a { 1 } else { 2 }", "1 if a is true, or 2 if not"],
    ["if a { 1 }", "a value that depends on whether a is true"],
    ["if a { 1 } else if b { 2 } else { 3 }", "a value that depends on whether a is true"],
    ["if a {\n1\n} else {\n2\n}", "a value that depends on whether a is true"],
    ["match x { _ => 1 }", "what the first case that fits x gives"],
  ]) {
    it(code, () => expect(words(code)).toBe(english));
  }

  it("only calls something the first or last item when it's a list for sure", () => {
    expect(words("a[1]", "let a = [5, 6]")).toBe("the first item in a");
    expect(words("a[-1]", "let a = [5, 6]")).toBe("the last item in a");
    expect(words("a[2]", "let a = [5, 6]")).toBe("item 2 in a");
    expect(words("a[-2]", "let a = [5, 6]")).toBe("the value at -2 in a");
    expect(words("a[n]", "let a = [5, 6]")).toBe("the value at n in a");
    expect(words("a[1]", "let a = b then sort")).toBe("the first item in a");
    expect(words("a[1]", 'let a = [1: "x"]')).toBe("the value at 1 in a");
    expect(words('a["k"]', 'let a = ["k": 1]')).toBe('the value for "k" in a');
    // These could hold anything by then.
    for (const before of ["var a = [1]\na = b", "let a = [1]\nf(a) = a", "for x, a in b { }", "let a = b then upper"]) {
      expect(words("a[1]", before)).toBe("the value at 1 in a");
    }
  });

  it("says what goes in a string's {…}", () => {
    expect(says('let v = "Hi, {name}!"').slice(0, 2)).toEqual([
      'Creates v and sets it to "Hi, {name}!".',
      "The {…} is replaced with the value of name.",
    ]);
    expect(says('print("{a} and {b + 1}")')).toEqual([
      'Shows "{a} and {b + 1}" on its own line.',
      "Each {…} is replaced, in order, with the value of a and b plus 1.",
    ]);
    expect(says('print("""\n  Hi\n  """)')).toEqual(["Shows this on its own line: text that takes several lines."]);
    expect(says('let t = """\n  Hi {a}\n  """').slice(0, 2)).toEqual([
      "Creates t and sets it to text that takes several lines.",
      "The {…} is replaced with the value of a.",
    ]);
  });
});

describe("conditions", () => {
  for (const [code, english] of [
    ["a == 1", "a is 1"],
    ["a != 1", "a is not 1"],
    ["a <= 1", "a is at most 1"],
    ["a > 1", "a is more than 1"],
    ["a >= b + 1", "a is at least b plus 1"],
    ["n % 2 == 0", "the remainder of n divided by 2 is 0"],
    ["f(1) == 2", "the result of calling f with 1 is 2"],
    ["(a ?? 0) == 0", "(a, or 0 if that's none) is 0"],
    ["ready", "ready is true"],
    ["a and b or c", "(a is true and b is true) or c is true"],
    ["a and (b or c)", "a is true and (b is true or c is true)"],
    ["a and b and c", "a is true and b is true and c is true"],
    ["not a.is_empty", "a is not empty"],
    ["not (a or b)", "it's not true that (a is true or b is true)"],
    ["not not a", "it's not true that (a is not true)"],
    ['ages.has("Sam")', 'ages has "Sam"'],
    ["f(a).is_empty", "(the result of calling f with a) is empty"],
  ]) {
    it(code, () => expect(checks(code)).toBe(english));
  }
});

describe("calls", () => {
  for (const [code, english] of [
    ["f()", "the result of calling f"],
    ["f(a + 1, size: 2)", "the result of calling f with (a plus 1) and 2 as size"],
    ["f(g(1))", "the result of calling f with (the result of calling g with 1)"],
    ["small.area()", "the result of calling area on small"],
    ['ages.has("Sam")', 'whether ages has "Sam"'],
    ["input()", "a line the person types"],
    ['int(input("Age? "))', 'what the person types after seeing "Age? ", turned into a whole number'],
    ["decimal(a)", "a, turned into a decimal number"],
    ["json(a)", "the data in a, read as JSON"],
    ["fetch(url)", "the web page at url"],
    ['read_file("a.txt")', 'the text in the file "a.txt"'],
    ["list_folder()", "the names of what's in the folder the program is run from"],
    ['list_folder("photos")', 'the names of what\'s in the folder "photos"'],
    ["arguments()", "the words written after the program's name"],
    ["split(a)", "the words in a"],
    ['split(a, by: ",")', 'the pieces of a between each ","'],
    ['split(a, "")', "the characters in a"],
    ["join(a)", "the text in a joined together"],
    ['join(a, "-")', 'the text in a joined together with "-" in between'],
    ["trim(a)", "a without the spaces around it"],
    ["upper(a)", "a in capital letters"],
    ["lower(a)", "a in small letters"],
    ["capitalize(a)", "a with its first letter as a capital"],
    ["sort(a)", "a in order, smallest first"],
    ["sort(a, by: x => x.price)", "a in order of each item's price, smallest first"],
    ["sort(a, largest_first: true)", "a in order, largest first"],
    [
      "sort(a, key, down)",
      "a in order of what key gives for each item, largest first if down is true, or smallest first if not",
    ],
    ["reverse(a)", "a in reverse order"],
    ["min(a)", "the smallest of a"],
    ["max(a)", "the largest of a"],
    ["round(a)", "a rounded to the nearest whole number"],
    ["round(a, 1)", "a rounded to 1 decimal place"],
    ["round(a, places: 2)", "a rounded to 2 decimal places"],
    ["contains(a, 2)", "whether a contains 2"],
    ["not contains(a, 2)", "whether it's not true that (a contains 2)"],
    ["contains(a)", "the result of calling contains with a"],
    ['starts_with(a, "x")', 'whether a starts with "x"'],
    ["ends_with(text: a, ending: b)", "whether a ends with b"],
    ['replace(a, "x", "y")', 'a with every "x" replaced by "y"'],
    ["slice(a, 2, 4)", "the part of a from position 2 to position 4"],
    ["slice(a, -3)", "the part of a from position -3 to the end"],
    ["slice(a, 2, -1)", "the part of a from position 2 to the end"],
    ["find(a, x => x.price > 5)", "the first item in a where its price is more than 5"],
    ["find(a, good)", "the first item in a where good gives true for it"],
    ["find(a)", "the result of calling find with a"],
    ["group_by(a, x => x.city)", "the items in a in groups, by each item's city"],
    ["group_by(a)", "the result of calling group_by with a"],
    ["any(a, x => x.ready)", "whether a has an item where its ready is true"],
    ["all(a, x => x > 5)", "whether a has only items where it is more than 5"],
    ["any(a)", "the result of calling any with a"],
    ["csv(a)", "the rows in a, read as CSV"],
    ["to_csv(a)", "a written as CSV"],
    ["to_json(a)", "a written as JSON"],
    ["today()", "today's date"],
    ["now()", "the date and time right now"],
    ['now("Asia/Tokyo")', 'the date and time right now in "Asia/Tokyo"'],
    ['today("Asia/Tokyo")', 'today\'s date in "Asia/Tokyo"'],
    ["datetime(a, b)", "the date and time in a in b"],
    [
      'datetime(a, b, "later")',
      'the date and time in a in b (using "later" if the clocks skip that time or show it twice)',
    ],
    ["in_zone(a, b)", "a on the clocks of b"],
    ["from_unix(0)", "the time 0 seconds after 1970 began"],
    ["add_hours(a, 2)", "the time 2 hours after a"],
    ["add_minutes(a, 1)", "the time 1 minute after a"],
    ["date(a)", "the date in a"],
    ["datetime(a)", "the date and time in a"],
    ["add_days(a, 1)", "the date 1 day after a"],
    ["add_months(a, b)", "the date b months after a"],
    ["add_seconds(a, 90)", "the time 90 seconds after a"],
    ["days_between(a, b)", "the number of days from a to b"],
    ["seconds_between(a, b)", "the number of seconds from a to b"],
    ["unique(a)", "a without repeats"],
    ["shuffle(a)", "a in a random order"],
    ["position_of(a, 5)", "the position of 5 in a"],
    ["abs(a)", "a without its minus sign, if it has one"],
    ["round_up(a)", "a rounded up to a whole number"],
    ["round_down(a)", "a rounded down to a whole number"],
    ["with_commas(a)", "a written with commas"],
    ["average(a)", "the average of a"],
    ["power(a, 2)", "a to the power of 2"],
    ["sqrt(a)", "the square root of a"],
    ["align_left(a, 8)", "a with spaces after it, to fill 8 characters"],
    ["align_right(a, 8)", "a with spaces before it, to fill 8 characters"],
    ["repeat_text(a, 3)", "a repeated 3 times"],

    ["sum(a)", "the sum of a"],
    ["random(1 to 6)", "a random number from 1 to 6"],
    ["random(a)", "a random number from a"],
    ["pick(a)", "a random item from a"],
    ["wait(1)", "the result of calling wait with 1"],
    ["map(a)", "the result of calling map with a"],
  ]) {
    it(code, () => expect(words(code)).toBe(english));
  }

  it("describes making a record by its fields' names", () => {
    const type = "type Point { x, y }";
    expect(words("Point(1, y: 2)", type)).toBe("a new Point with 1 as its x and 2 as its y");
    expect(words("Point()", type)).toBe("a new Point");
    expect(words("Point(1, 2, 3)", type)).toBe("a new Point with 1 as its x, 2 as its y and 3 as its extra value");
    expect(says(`${type}\nPoint(1, 2)`, 2)).toEqual(["Works out a new Point with 1 as its x and 2 as its y."]);
  });

  it("knows when the program's own name hides a built-in's", () => {
    expect(words("sum(a)", "sum(a) = 1")).toBe("the result of calling sum with a");
    expect(words("sum(a)", "f() else sum { }")).toBe("the result of calling sum with a");
    const type = "type Box {\n  add(x) = x\n  has(x) = true\n}";
    expect(says(`${type}\nb.add(1)`, 5)).toEqual(["Calls add on b with 1."]);
    expect(words("b.has(1)", type)).toBe("the result of calling has on b with 1");
  });

  for (const [code, english] of [
    ["print(score)", "Shows score on its own line."],
    ["print(a + b)", "Shows this on its own line: a plus b."],
    ["wait(1)", "Waits 1 second."],
    ["wait(2.5)", "Waits 2.5 seconds."],
    ["wait(n)", "Waits for this many seconds: n."],
    ['fail("No.")', 'Fails with the message "No.", for an else to handle.'],
    ["items.add(4)", "Adds 4 to the end of items."],
    ['ages.remove("Sam")', 'Removes "Sam" from ages.'],
    ['ages.has("Sam")', 'Works out whether ages has "Sam".'],
    ['greet("Sam")', 'Calls greet with "Sam".'],
    ["items.zebra(2)", "Calls zebra on items with 2."],
    ["start f(1)", "Starts a task that calls f with 1, and carries on without waiting."],
    ["1 + 2", "Works out 1 plus 2."],
  ]) {
    it(code, () => expect(says(code)).toEqual([english]));
  }
});

describe("pipelines", () => {
  /** The steps after "Takes a,". */
  const steps = (code: string) =>
    says(`a then ${code}`)[0]
      .replace(/^Takes a,\nthen /, "")
      .replace(/\.$/, "")
      .split(",\nthen ");

  for (const [code, ...english] of [
    [
      "trim then upper then lower",
      "removes the spaces around it",
      "puts that in capital letters",
      "puts that in small letters",
    ],
    ["int", "turns it into a whole number"],
    ["decimal", "turns it into a decimal number"],
    ["read_file then trim", "reads the text in the file it", "removes the spaces around that"],
    ["list_folder", "lists what's in the folder it"],
    ["fetch then json", "gets the web page at it", "reads that as JSON"],
    ["split then sort", "splits it into words", "sorts those, smallest first"],
    ['split("") then join', "splits it into characters", "joins those together"],
    ['split(",") then join("-")', 'splits it at each ","', 'joins those together with "-" in between'],
    ["sum then double", "adds its items together", "calls double with that"],
    [
      "sort(by: x => x.price, largest_first: false) then reverse",
      "sorts its items by each item's price, smallest first",
      "puts those in reverse order",
    ],
    [
      "sort(by: x => { }, largest_first: true)",
      "sorts its items by what a quick function gives for each item, largest first",
    ],
    [
      'replace("x", "y") then slice(1, 3)',
      'replaces every "x" in it with "y"',
      "takes the part of that from position 1 to position 3",
    ],
    ['starts_with("x")', 'checks whether it starts with "x"'],
    ['ends_with("x")', 'checks whether it ends with "x"'],
    ["find(x => x.ready)", "finds the first item in it where its ready is true"],
    ["group_by(x => x.city)", "groups its items by each item's city"],
    ["any(x => x.ready)", "checks whether it has an item where its ready is true"],
    ["split then any(good)", "splits it into words", "checks whether those have an item where good gives true for it"],
    ["all(x => x.ready)", "checks whether it has only items where its ready is true"],
    ["csv", "reads the rows in it as CSV"],
    ["to_csv", "writes it as CSV"],
    ["to_json", "writes it as JSON"],
    ["date", "reads the date in it"],
    ["datetime", "reads the date and time in it"],
    ["add_days(7)", "finds the date 7 days after it"],
    ["add_months(1)", "finds the date 1 month after it"],
    ["add_seconds(5)", "finds the time 5 seconds after it"],
    ["add_hours(2)", "finds the time 2 hours after it"],
    ["add_minutes(1)", "finds the time 1 minute after it"],
    ['in_zone("UTC")', 'finds what the clocks of "UTC" show at it'],
    ["from_unix", "finds the time it seconds after 1970 began"],
    ["days_between(b)", "counts the days from it to b"],
    ["seconds_between(b)", "counts the seconds from it to b"],
    ["capitalize", "gives it a capital first letter"],
    ["unique", "drops the repeats from its items"],
    ["shuffle", "puts its items in a random order"],
    ["position_of(5)", "finds the position of 5 in it"],
    ["abs", "drops the minus sign from it, if it has one"],
    ["round_up", "rounds it up to a whole number"],
    ["round_down", "rounds it down to a whole number"],
    ["with_commas", "writes it with commas"],
    ["average", "finds the average of its items"],
    ["power(2)", "raises it to the power of 2"],
    ["sqrt", "finds the square root of it"],
    ["align_left(8)", "puts spaces after it, to fill 8 characters"],
    ["align_right(8)", "puts spaces before it, to fill 8 characters"],
    ["repeat_text(3)", "repeats it 3 times"],
    ["find", "calls find with it"],
    ["min then round", "finds the smallest of its items", "rounds that to the nearest whole number"],
    ["max then round(2)", "finds the largest of its items", "rounds that to 2 decimal places"],
    ['contains("x")', 'checks whether it contains "x"'],
    ["pick then random", "picks a random item from it", "picks a random number from that"],
    ["scale(2, by: 3)", "calls scale with it, 2 and 3 as by"],
    ["print", "shows it on its own line"],
    ["input", "calls input with it"],
    ["x => x.length", "works out the length of it"],
    ["x => print(x)", "shows it on its own line"],
    ["(x, y) => x", "runs a quick function on it"],
    ["x => { }", "runs a quick function on it"],
    ["map(x => x.name)", "gets each item's name"],
    ['map(d => d["high"])', 'gets the value for "high" in each item'],
    ["map(x => x + x)", "adds itself to each item"],
    ["map(x => x - 1)", "subtracts 1 from each item"],
    ["map(x => x / 2)", "divides each item by 2"],
    ["map(x => x % 2)", "turns each item into the remainder of the item divided by 2"],
    ["map(x => 2 * x)", "turns each item into 2 times the item"],
    ["map(x => x.is_empty)", "turns each item into whether the item is empty"],
    ["map(x => print(x))", "shows this on its own line: the item"],
    ["map(x => map(b, x => x + 1))", "turns each item into a result worked out in steps"],
    ["map(upper)", "uses upper on each item"],
    ["map(x => { })", "runs a quick function on each item"],
    ["map", "calls map with it"],
    ["filter", "calls filter with it"],
    ["filter(x => x.price > 5)", "keeps each item only if its price is more than 5"],
    ["filter(good)", "keeps each item only if good gives true for it"],
    ["filter(x => { })", "keeps each item only if a quick function gives true for it"],
  ]) {
    it(`a then ${code}`, () => expect(steps(code)).toEqual(english));
  }

  it("lists the steps after the sentence when a pipeline is part of something", () => {
    expect(says("print(map(a, x => x + 1))")).toEqual([
      "Shows this on its own line: a result worked out in steps.",
      "First it takes a,\nthen adds 1 to each item.",
    ]);
  });

  it("explains a step on its own line", () => {
    const source = "let a = b\n  then trim\n  then map(x => {\n    x\n  })";
    expect(says(source, 2)).toEqual(["Then removes the spaces around it."]);
    expect(says(source, 3)).toEqual(["Then gets each item."]);
    expect(says(source, 4)).toEqual(["Gives back x."]);
    expect(says(source, 5)).toEqual(["Closes the { from line 3."]);
  });
});

describe("statements", () => {
  it("let, var and types", () => {
    expect(says("let a: Int = 1")).toEqual([
      "Creates a and sets it to 1.",
      "a has to be an Int.",
      "a can't change later, because it's made with let.",
    ]);
    expect(says("var a: String? = none")).toEqual([
      "Creates a and sets it to none.",
      "a has to be a String or none.",
      "a can change later, because it's made with var.",
    ]);
  });

  for (const [code, ...english] of [
    ["a = 2", "Changes a to 2."],
    ["a = a + 1", "Adds 1 to a."],
    ["a = a - b", "Subtracts b from a."],
    ["a = a * 2", "Changes a to a times 2."],
    ["a = b + 1", "Changes a to b plus 1."],
    ["a = 1 + a", "Changes a to 1 plus a."],
    ['ages["Sam"] = 3', 'Sets the value for "Sam" in ages to 3.'],
    ["door.height = 3", "Sets door's height to 3."],
    ["a = int(b) else { 0 }", "Changes a to b, turned into a whole number.", "If that fails, uses 0 instead."],
    [
      "f(1) else err { print(err) }",
      "Calls f with 1.",
      "If that fails, shows err on its own line instead, with the error in err.",
    ],
    [
      "f(1) else err {\n1\n}",
      "Calls f with 1.",
      "If that fails, runs the code inside { } instead, with the error in err.",
    ],
    ["return", "Ends the program here."],
    ["while a { break }", "As long as a is true, repeats this: leaves the loop."],
    ["repeat 2 { continue }", "Does this 2 times: skips the rest of this round of the loop."],
    ["a.insert_at(1, b)", "Puts b into a at position 1."],
    ["a.insert_at(b)", "Calls insert_at on a with b."],
    ['append_file("a.txt", b)', 'Adds b to the end of the file "a.txt".'],
    ['write_file("a.txt", b)', 'Writes b to the file "a.txt", replacing what was in it.'],
    ['rename_file("a.txt", "b.txt")', 'Renames the file "a.txt" to "b.txt".'],
    ['delete_file("a.txt")', 'Deletes the file "a.txt" for good.'],
    ["a.remove_at(2)", "Removes the item at position 2 from a."],
    ["return 1", "Ends the program here, after working out 1."],
    ["assert a == 1", "Checks that a is 1, and stops with an error if not."],
    ['test "adds" { }', 'Defines a test named "adds". tide test runs it, and tide run skips it.'],
    ["type P { x: Int = 1, y }", "Defines a new type of value named P with x (an Int, 1 if left out) and y."],
    ["type P { f() = 1 }", "Defines a new type of value named P."],
    [
      "if a { print(1) } else { print(2) }",
      "If a is true, shows 1 on its own line.",
      "Otherwise, shows 2 on its own line.",
    ],
    ["if a { f() } else if b { g() }", "If a is true, calls f.", "Otherwise, if b is true, calls g."],
    ["if a { } else { if b { g() } }", "If a is true, does nothing.", "Otherwise, if b is true, calls g."],
    ["match a { _ => 1 }", "Finds the first case that fits a, and uses only that one."],
    ["while a { b() }", "As long as a is true, repeats this: calls b."],
    ["while a {\nb()\n}", "As long as a is true, runs the code inside { } again and again."],
    ["while true {\nb()\n}", "Runs the code inside { } forever, until something like break or return stops it."],
    ["while false { }", "As long as false is true, repeats this: does nothing."],
    ["repeat 1 { b() }", "Does this once: calls b."],
    ["repeat 3 {\nb()\n}", "Runs the code inside { } 3 times."],
    ["repeat n {\nb()\n}", "Runs the code inside { } again and again, this many times: n."],
    [
      "for i in 1 to 3 { b() }",
      "Does this once for each number from 1 to 3: calls b.",
      "Each time, i is the next number.",
    ],
    [
      "for i, n in 5 to 7 {\nb()\n}",
      "Runs the code inside { } once for each number from 5 to 7.",
      "Each time, i is the next number, and n counts the rounds: 1, 2, 3 and so on.",
    ],
    [
      "for x in [1, 2] { b() }",
      "Does this once for each item in a list of 1 and 2: calls b.",
      "Each time, x is the next item.",
    ],
    [
      "for x, n in sort(a) { b() }",
      "Does this once for each item in a in order, smallest first: calls b.",
      "Each time, x is the next item and n is its position: 1, 2, 3 and so on.",
    ],
    [
      "for k in [1: 2] { b() }",
      "Does this once for each key in a map where 1 is 2: calls b.",
      "Each time, k is the next key.",
    ],
    [
      "for k, v in [1: 2] { b() }",
      "Does this once for each key in a map where 1 is 2: calls b.",
      "Each time, k is the next key and v is its value.",
    ],
    [
      "for x in a { b() }",
      "Does this once for each item in a: calls b.",
      "Each time, x is the next item.",
      "(If it's a map, x is the next key.)",
    ],
    [
      "for x, n in a { b() }",
      "Does this once for each item in a: calls b.",
      "Each time, x is the next item and n is its position: 1, 2, 3 and so on.",
      "(If it's a map, x is the next key and n is its value.)",
    ],
    [
      "together for x in [1] { f(x) }",
      "Does this once for each item in a list of 1: calls f with x and gives back the result.",
      "Each time, x is the next item.",
      "All the rounds run at the same time.",
    ],
  ]) {
    it(code, () => expect(says(code)).toEqual(english));
  }

  it("together as a value", () => {
    expect(says("let a = together for x in [1] {\nx\n}")).toEqual([
      "Creates a and sets it to a list with what each round gives.",
      "Runs the code inside { } once for each item in a list of 1.",
      "Each time, x is the next item.",
      "All the rounds run at the same time.",
      "a can't change later, because it's made with let.",
    ]);
  });
});

describe("functions", () => {
  for (const [code, ...english] of [
    [
      "add(a, b: Int, c = 1) = a + b",
      "Defines a function named add that takes a, b (an Int) and c (1 if left out).",
      "It returns a plus b.",
    ],
    [
      "total(xs: List[Int], m: Map[String, List[Int?]]?): Decimal? = 1.5",
      "Defines a function named total that takes xs (a List of Ints) and m (a Map of Strings to Lists of Ints (or none) or none) and gives back a Decimal or none.",
      "It returns 1.5.",
    ],
    ["f() { }", "Defines a function named f that takes no values.", "Its code runs each time it's called."],
    ["f() {\n1\n}", "Defines a function named f that takes no values.", "Its code runs each time it's called."],
    ["f() { 1 }", "Defines a function named f that takes no values.", "It returns 1."],
    ["f(x) = print(x)", "Defines a function named f that takes x.", "It shows x on its own line."],
    ["f(x) = g(x)", "Defines a function named f that takes x.", "It returns the result of calling g with x."],
    [
      "f(x) = int(x) else { 0 }",
      "Defines a function named f that takes x.",
      "It returns x, turned into a whole number.",
      "If that fails, uses 0 instead.",
    ],
    [
      "f(x) = y then trim",
      "Defines a function named f that takes x.",
      "It takes y,\nthen removes the spaces around it and returns the result.",
    ],
    [
      "f(x, y) = x then trim",
      "Defines a function named f that takes x and y.",
      "It takes x,\nthen removes the spaces around it and returns the result.",
    ],
  ]) {
    it(code, () => expect(says(code)).toEqual(english));
  }

  it("says what a function's last line gives", () => {
    const source = "f(x) {\n  x\n  g(x)\n  x then trim\n  if x {\n    1\n  } else {\n    return x else { 2 }\n  }\n}";
    expect(says(source, 2)).toEqual(["Works out x."]);
    expect(says(source, 3)).toEqual(["Calls g with x."]);
    expect(says(source, 4)).toEqual(["Takes x,\nthen removes the spaces around it."]);
    expect(says(source, 6)).toEqual(["Gives back 1."]);
    expect(says(source, 7)).toEqual(["Otherwise, runs the code inside { }."]);
    expect(says(source, 8)).toEqual(["Leaves the function and gives back x.", "If that fails, uses 2 instead."]);
    expect(says("f(x) {\n  x then trim\n}", 2)).toEqual([
      "Takes x,\nthen removes the spaces around it and gives back the result.",
    ]);
    expect(says("f() {\n  return\n}", 2)).toEqual(["Leaves the function."]);
  });

  it("calls self this value", () => {
    const source = "type P {\n  x\n  double() = self.x * 2\n  same() = self\n  long() = self.length\n}";
    expect(says(source, 3)[1]).toBe("It returns its own x times 2.");
    expect(says(source, 4)[1]).toBe("It returns this value.");
    expect(says(source, 5)[1]).toBe("It returns the length of this value.");
  });
});

describe("match cases", () => {
  const source = 'let v = match a {\n  1, 2, 3 => "x"\n  5 to 9 => { 1 }\n  "b" => {\n    f()\n  }\n  _ => "{a}"\n}';
  for (const [line, ...english] of [
    [2, 'If a is 1, 2 or 3, gives back "x".'],
    [3, "If a is from 5 to 9, gives back 1."],
    [4, 'If a is "b", runs the code inside { }.'],
    [5, "Calls f and gives back the result."],
    [7, 'If no case above fits, gives back "{a}". The {…} is replaced with the value of a.'],
  ] as const) {
    it(`line ${line}`, () => expect(says(source, line)).toEqual(english));
  }
});

describe("match cases that take a record apart", () => {
  const types = "type Rect { width, height }\ntype Dot { }\n";
  for (const [pattern, english] of [
    ["Dot()", "is a Dot,"],
    ["Rect(w, h)", "is a Rect, naming its width w and its height h,"],
    ["Rect(height: h)", "is a Rect, naming its height h,"],
    ["Rect(0, _)", "is a Rect whose width is 0,"],
    ["Rect(1 to 5, h)", "is a Rect whose width is from 1 to 5, naming its height h,"],
    ["Rect(a), Rect(_, a)", "is a Rect (naming its width a) or a Rect (naming its height a),"],
    ["Rect(Rect(0, h))", "is a Rect whose width is a Rect and width's width is 0, naming its width's height h,"],
    [
      "Order(a, b, c, d)",
      "is an Order, naming its first field a, its second field b, its third field c and its 4th field d,",
    ],
    ["Rect(1, 2, x)", "is a Rect whose width is 1 and height is 2, naming its third field x,"],
  ]) {
    it(pattern, () => {
      expect(says(`${types}match x {\n  ${pattern} => 1\n}`, 4)[0]).toContain(`If x ${english}`);
    });
  }

  it("a name it makes hides a built-in", () => {
    expect(says(`${types}match x {\n  Rect(min) => print(min(2))\n}`, 4)[0]).toContain("calling min with 2");
  });
});

describe("code from another file", () => {
  const use = 'use "./shapes.tide"\n';
  it("the use itself, without opening the file", () => {
    expect(says(use, 1)).toEqual([
      "Uses the code in another file, ./shapes.tide.",
      "What it makes is written with shapes. in front, like shapes.something.",
    ]);
  });

  for (const [code, english] of [
    ["print(shapes.count)", "count from shapes."],
    ["print(shapes.area(2))", "the result of calling area from shapes with 2."],
    ["start shapes.go()", "go from shapes"],
    ["sides then map(shapes.area)", "area from shapes on each item"],
    ["sides then shapes.total", "calls total from shapes with"],
    // A parameter can hide the file's name. Then it's a value like any other.
    ["f(shapes) = shapes.count", "the count of shapes."],
  ]) {
    it(code, () => expect(says(use + code, 2).join(" ")).toContain(english));
  }
});

describe("lines that are part of something", () => {
  it("list items, map entries and fields", () => {
    const list = "let a = [\n  1, f(2),\n  3 +\n    4,\n]";
    expect(says(list, 2)).toEqual(["In the list: 1 and (the result of calling f with 2)."]);
    expect(says(list, 3)).toEqual(["In the list: 3 plus 4."]);
    expect(says('let a = [\n  1: "{b}",\n]', 2)).toEqual([
      'In the map: 1 is "{b}".',
      "The {…} is replaced with the value of b.",
    ]);
    expect(says("type P {\n  x, y\n  z = 1\n}", 2)).toEqual(["Fields: x and y."]);
    expect(says("type P {\n  x, y\n  z = 1\n}", 3)).toEqual(["A field: z (1 if left out)."]);
  });

  it("else if", () => {
    const source = "if a {\n  1\n} else if b {\n  2\n}";
    expect(says(source, 1)).toEqual(["If a is true, runs the code inside { }."]);
    expect(says(source, 3)).toEqual(["Otherwise, if b is true, runs the code inside { }."]);
    expect(says(source, 5)).toEqual(["Closes the { from line 3."]);
  });

  it("the middle of a longer statement points at its start", () => {
    const source = "f(x => {\n  g()\n},\n  2,\n)";
    expect(says(source, 4)).toEqual([
      "Part of the code that starts on line 1:",
      "f(x => {",
      "",
      "Calls f with (a quick function that takes x and calls g) and 2.",
    ]);
    expect(says(source, 5)).toEqual(["Closes the ( from line 1."]);
  });

  it("blank lines and comments, but not what looks like them in a string", () => {
    expect(says("a\n\n  # note", 2)).toEqual(["This line is blank."]);
    expect(says("a\n\n  # note", 3)).toEqual(["A comment: a note for people. Tide skips it."]);
    const text = 'let t = """\n  # hi\n\n  """';
    for (const line of [2, 3, 4]) expect(says(text, line)[0]).toBe("Part of the code that starts on line 1:");
  });
});

describe("the output", () => {
  it("shows a whole program, skipping lines with nothing to say", () => {
    expect(formatProgram(explain("# hi\r\nprint(1)\r\n\r\nif a {\r\n  a then b\r\n}\r\n"))).toBe(
      `Line 2: print(1)
  Shows 1 on its own line.

Line 4: if a {
  If a is true, runs the code inside { }.

Line 5: a then b
  Takes a,
  then calls b with it.`,
    );
    expect(formatProgram(explain("# only a comment"))).toBe("There's no code in this file to explain.");
  });

  it("shows a blank line without its (empty) code", () => {
    expect(formatLine(explainLine("a\n\nb", 2)!)).toBe("This line is blank.");
  });

  it("gives null for a line the program doesn't have", () => {
    expect(explainLine("a\n", 0)).toBeNull();
    expect(explainLine("a\n", 2)).toBeNull();
    expect(explainLine("a\r\n", 1)?.code).toBe("a");
  });

  it("gives broken code its usual error", () => {
    expect(() => explain("let = 5")).toThrow(TideError);
  });
});

describe("every example", async () => {
  for (const example of await listExamples()) {
    it(`${example}: every line has something to say, in whole sentences`, async () => {
      const source = await readFile(join(EXAMPLES_DIR, example), "utf8");
      let program;
      try {
        program = explain(source);
      } catch (error) {
        expect(error).toBeInstanceOf(TideError);
        return expect(example).toMatch(/^errors/);
      }
      const explained = new Set(program.map(({ line }) => line));
      source
        .trimEnd()
        .split("\n")
        .forEach((_, i) => {
          const { line, sentences } = explainLine(source, i + 1)!;
          const text = sentences.join("\n").replace(/"[^"]*"/g, "…"); // without the program's own text
          expect(text, `line ${line}`).not.toMatch(/undefined|\[object|  /);
          if (explained.has(line)) for (const sentence of sentences) expect(sentence).toMatch(/^[A-Za-z(].*\.\)?$/s);
        });
    });
  }
});
