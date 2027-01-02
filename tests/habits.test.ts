// The hints for habits from other languages (src/habits.ts). Each program
// is something a Python or JavaScript writer would type, and stays an error:
// only the hint under it changes.
import { describe, expect, it } from "vitest";
import { functionHabit, methodHabit, nameHabit, statementHabit } from "../src/habits.js";
import { runToText } from "./run.js";

/** The hint of the error a program stops with. */
async function hint(source: string): Promise<string | undefined> {
  return /^Hint: (.*)$/m.exec(await runToText(source, "test.tide"))?.[1];
}

const MAPS = 'Maps use square brackets: ["Sam": 30]. An empty one is [:]';
const USE = 'Built-ins are always there. To use code from another file, write its path: use "./helpers.tide"';
const SLICE =
  "To take part of a list or of text, use slice: slice(items, 1, 3). It counts from 1 and includes both ends.";
const COMPREHENSION =
  "To change every item, use map: map(items, x => x * 2). To keep some, use filter: filter(items, x => x > 5)";
const F_STRING = "Leave out the f: every string in Tide fills in its {…} parts.";
const BRACES = 'To show a value, use one pair of braces: "{name}". For a brace in the text itself, write \\{';

describe("hints for habits from other languages", () => {
  for (const [source, expected] of [
    // Functions
    ["print(len([1]))", "To count the items in a list, or the characters in text, read .length: items.length"],
    ["print(str(5))", 'To turn a value into text, put it in a string: "{value}"'],
    ["for i in range(5) { }", "To count, write a range: for i in 1 to 10 { … }"],
    ['toUpperCase("a")', "In Tide, that's upper(text)"],
    ['ucfirst("a")', "In Tide, that's capitalize(text)"],
    ['title("sea glass")', 'To capitalize every word: split(text) then map(capitalize) then join(" ")'],
    ['unlink("a.txt")', 'In Tide, that\'s delete_file("notes.txt")'],
    ['let fs = require("fs")', USE],
    // Names
    ['console.log("hi")', 'To show something, use print: print("Hello!")'],
    // Methods and properties that are functions in Tide
    ['print("sea".upper())', "upper is a function in Tide: upper(text)"],
    ['"ana".capitalize()', "capitalize is a function in Tide: capitalize(text)"],
    ["let xs = [1]\nxs.contains(1)", "contains is a function in Tide: contains(xs, item)"],
    ["[1, 2].map(n => n * 2)", "map is a function in Tide: map(items, fn)"],
    ["(1.5).round(1)", "round is a function in Tide: round(number, places)"],
    ["[1].max", "max is a function in Tide: max(items)"],
    ["[1].size", "To count the items in a list, or the characters in text, read .length: items.length"],
    ['" a ".strip()', "In Tide, that's trim(text)"],
    ["today().add_days(7)", "add_days is a function in Tide: add_days(day, days)"],
    ["now().add_days(7)", "add_days is a function in Tide: add_days(time, days)"],
    ['["a": 1].to_json()', "to_json is a function in Tide: to_json(ages)"],
    ["Math.floor(2.5)", "Tide's number functions stand alone, like round(2.5), abs(-5) and max(items)"],
    // Methods with another way
    ["var xs = [1]\nxs.push(2)", "To put an item at the end, use add: items.add(4)"],
    ["var xs = [1]\nxs.pop()", "Read the last item with items.last, and take it out with items.remove_at(-1)"],
    ['["a": 1].get("a")', 'Read a key with square brackets: ages["Sam"]'],
    ['["a": 1].contains("a")', 'To ask about a key, use has: ages.has("Sam")'],
    // Parts of lists and text
    ["[1, 2, 3][1 to 2]", "To take several items, use slice: slice(items, 2, 4)"],
    ['"sea"[1]', "To take characters from text, use slice: slice(text, 1, 1) is the first one."],
    ['var t = "sea"\nt[1] = "p"', "Text never changes. Make a new one, like: replace(text, old, new)"],
    // Statements
    ["const x = 5", "To name a value that never changes, use let: let max = 10"],
    ["def add(a, b):", "A function starts with its name, with no word in front: greet(name) { … }"],
    ["if true {\n} elif false {\n}", "Write else if, on the same line as the }: } else if ready { … }"],
    ["if true {\n}\nelif false {\n}", "Write else if, on the same line as the }: } else if ready { … }"],
    ["try {\n}", "Handle a failure where it happens: int(text) else err { … }"],
    ["let p = new Point(1)", "Leave out new: a type is called like a function, as in Point(1, 2)"],
    ["let a = 5 5", "Put each statement on its own line."],
    // Maps in curly braces
    ['let ages = {"Sam": 30}', MAPS],
    ['let ages = {\n  "Sam": 30,\n}', MAPS],
    ['let ages = {\n  # in years\n\n  "Sam": 30\n}', MAPS],
    ["let ages = {Sam: 30}", MAPS],
    ["let ages = {}", MAPS],
    ["print({})", MAPS],
    ["empty() { return {} }", MAPS],
    ['print("{size({})}")', MAPS],
    // Part of a list or of text
    ["let xs = [1, 2]\nprint(xs[1:3])", SLICE],
    ["let xs = [1, 2]\nprint(xs[1:])", SLICE],
    ["let xs = [1, 2]\nprint(xs[:2])", SLICE],
    ['print("tide"[::2])', SLICE],
    // Lists made from other lists
    ["print([x * 2 for x in [1, 2]])", COMPREHENSION],
    ["print(sum(x * 2 for x in [1, 2]))", COMPREHENSION],
    ["let ys = [\n  x * 2\n  for x in [1, 2]\n]", COMPREHENSION],
    // Strings
    ['print(f"hi {name}")', F_STRING],
    ['let hi = f"hi"', F_STRING],
    ['print("oh " + f"hi")', F_STRING],
    ['print(["a": 1][f"a"])', F_STRING],
    ['print((f"hi"))', F_STRING],
    ['print("{{name}}")', BRACES],
    ['print("""\n  {{}}\n  """)', BRACES],
    // Operators
    ["print(2 ** 8)", "Tide has no **. Use power instead: power(2, 8)"],
    ["var n = 1\nn += 2", "Write it out in full, like: count = count + 1"],
    ["var n = 1\nn *= 2", "Write it out in full, like: count = count * 1"],
    ["var n = 1\nn++", "Write it out in full, like: count = count + 1"],
    ["var n = 1\nprint(n--)", "Write it out in full, like: count = count - 1"],
    ["var n = 1\nn--", "Write it out in full, like: count = count - 1"],
    ["print(1 === 1)", "Tide's own is shorter: a == b"],
    ["print(1 !== 1)", "Tide's own is shorter: a != b"],
    ['print("a" in ["a"])', "To look for something in a list or in text, use contains: contains(items, x)"],
    ["if 1 in [1] { }", "To look for something in a list or in text, use contains: contains(items, x)"],
    ["let x = true ? 1 : 2", 'To choose between two values, use if: if ready { "yes" } else { "no" }'],
    ['print("{4.5:2}")', "To choose how many decimal places to show, use round: {round(price, 2)}"],
  ]) {
    it(JSON.stringify(source), async () => expect(await hint(source)).toBe(expected));
  }

  it("suggests the program's own names first, and leaves other mistakes alone", async () => {
    expect(await hint("lens(x) = x\nprint(len(5))")).toBe("Did you mean 'lens'?");
    expect(await hint('print(uper("a"))'.replaceAll("\\", ""))).toBe("Did you mean 'upper'?");
    expect(await hint("print(= 5)")).toBeUndefined();
    expect(await hint('print("{1 2}")')).toBeUndefined();
    // A { that isn't a map: a block with no condition.
    for (const source of ["if {}", "while { print(1) }"]) {
      expect(await hint(source), source).toBeUndefined();
    }
    // A real loop, after a bracket that was never closed.
    expect(await hint("print(sum([1])\nfor x in [1] { print(x) }")).toBe("Add a matching ).");
    // Only an f right up against the string is Python's.
    expect(await hint('let f = 1\nprint(f "hi")')).toBeUndefined();
    expect(await hint('let f = 1\nprint([f\n"hi"])')).toMatch(/^Put a comma/);
    // A function that doesn't work on this kind of value isn't suggested.
    expect(await hint("[1].upper()")).toBe("List methods: add, insert_at, remove_at.");
    expect(await hint("true.upper()")).toBeUndefined();
  });

  it("finds nothing for names every JavaScript object has", () => {
    for (const name of ["constructor", "toLocaleString", "__proto__"]) {
      expect([functionHabit(name), nameHabit(name), statementHabit(name)]).toEqual([undefined, undefined, undefined]);
      const target = { kind: "None", span: { line: 1, column: 1, length: 1 } } as const;
      const member = { kind: "Member", target, name, span: target.span, nameSpan: target.span } as const;
      expect(methodHabit("map", member, 0)).toBeUndefined();
    }
  });

  it("never points a function's habit at something Tide has under that name", async () => {
    const { BUILTINS } = await import("../src/builtins.js");
    for (const name of BUILTINS.keys()) expect(functionHabit(name), name).toBeUndefined();
  });
});
