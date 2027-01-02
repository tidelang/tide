// The text and list built-ins and decimal() (src/builtins.ts): what each
// gives back, and the friendly error for each way it can be misused. The
// examples (examples/text.tide, examples/list_functions.tide) show them the
// way a learner would use them; these tests cover the edges.
// print, input and int are tested in tests/interpreter.test.ts.
import { describe, expect, it } from "vitest";
import { BUILTINS } from "../src/builtins.js";
import { KEYWORDS } from "../src/lexer.js";
import { run } from "../src/index.js";
import { MemoryHost, runToText } from "./run.js";

async function output(source: string): Promise<string> {
  return runToText(source, "test.tide");
}

/** The error line and the line with the carets, which shows exactly what's underlined. */
async function errorAt(source: string): Promise<{ message: string; underline: string }> {
  const lines = (await output(source)).split("\n");
  return { message: lines[1], underline: lines[4].slice(6) };
}

describe("checking what a built-in was given", () => {
  it("has names for its values that a program can use", () => {
    // `f(start: 1)` can't be read, because start is a keyword.
    const clashes = [...BUILTINS.values()].flatMap(({ name, params }) =>
      params.filter((param) => KEYWORDS.has(param)).map((param) => `${name}(${param}: …)`),
    );
    expect(clashes).toEqual([]);
  });

  it("counts the values", async () => {
    expect(await output("upper()")).toContain("upper takes 1 value, but got 0.");
    expect(await output('upper("a", "b")')).toContain("upper takes 1 value, but got 2.");
    expect(await output('split("a", ",", "b")')).toContain("split takes 1 or 2 values, but got 3.");
    expect(await output("map([1])")).toContain("map is missing a value for 'fn'.");
    expect(await output("map()")).toContain("map takes 2 values, but got 0.");
    expect(await output("upper()")).toContain('Hint: For example: upper("  Sea Glass  ")');
  });

  it("takes values by name", async () => {
    expect(await output('print(split("a-b", by: "-"))')).toBe('["a", "b"]\n');
    expect(await output('print(join(between: "+", items: ["a", "b"]))')).toBe("a+b\n");
    expect(await output("print(map(fn: x => x * 2, items: [1, 2]))")).toBe("[2, 4]\n");
    expect(await output('split(by: ",")')).toContain("split is missing a value for 'text'.");
    expect(await output('split("a", sep: ",")')).toContain("split has no parameter named 'sep'.");
    expect(await output('split("a", ",", by: ",")')).toContain("'by' is given twice");
  });

  it("points at the value that's wrong, whether given in order or by name", async () => {
    expect(await errorAt('split("a b", 5)')).toEqual({
      message: "split needs a String for 'by', but this is an Int (5).",
      underline: " ".repeat(13) + "^",
    });
    expect(await errorAt('split("a b", by: 5)')).toEqual({
      message: "split needs a String for 'by', but this is an Int (5).",
      underline: " ".repeat(17) + "^",
    });
  });

  it("passes built-ins around like any function", async () => {
    expect(await output('print(map(["a", "b"], upper))')).toBe('["A", "B"]\n');
    expect(await output("print(filter([[], [1]], items => not items.is_empty))")).toBe("[[1]]\n");
    expect(await output('let shout = upper\nprint(shout("hi"))')).toBe("HI\n");
    expect(await output("print(upper)\nprint(split)")).toBe("<function upper(text)>\n<function split(text, by)>\n");
    expect(await output("print(upper == upper)\nprint(upper == lower)\nlet f: Function = sum")).toBe("true\nfalse\n");
    // A built-in given to map is named in its errors, and points at the list.
    expect(await errorAt("map([1], upper)")).toEqual({
      message: "upper needs a String for 'text', but this is an Int (1).",
      underline: "    ^^^",
    });
    expect(await output("map([1], 5)")).toContain("map needs a Function for 'fn', but this is an Int (5).");
    expect(await output("if upper { }")).toContain("call it with brackets: upper()");
    // Built-ins can't be changed in place, or replaced without a new name.
    expect(await output("upper[1] = 2")).toContain("upper is a built-in function, so it can't change.");
  });

  it("lets a program use a built-in's name for its own things", async () => {
    expect(await output("var sum = 0\nfor n in [1, 2] { sum = sum + n }\nprint(sum)")).toBe("3\n");
    expect(await output("let sum = 0\nsum([1, 2])")).toContain("This 'sum' hides the built-in sum.");
    expect(await output("sort(items) = 42\nprint(sort([2, 1]))")).toBe("42\n");
  });
});

describe("text", () => {
  it("trims, and changes case following Unicode", async () => {
    expect(await output('print("[{trim("\\t hi there \\n")}]")')).toBe("[hi there]\n");
    expect(await output('print(upper("straße"))')).toBe("STRASSE\n");
    expect(await output('print(lower("ÉCOLE"))')).toBe("école\n");
  });

  it("capitalizes the first letter, and leaves the rest alone", async () => {
    expect(await output('print(capitalize("ana"))')).toBe("Ana\n");
    expect(await output('print(capitalize("low tide"))')).toBe("Low tide\n");
    expect(await output('print(capitalize("mcKay"))')).toBe("McKay\n");
    expect(await output('print(capitalize("ANA" then lower))')).toBe("Ana\n");
    expect(await output('print(capitalize("élan"))\nprint(capitalize("e\u0301lan"))')).toBe("Élan\nE\u0301lan\n");
    // A letter JavaScript stores as two: 𐐨 and its capital 𐐀.
    expect(await output('print(capitalize("𐐨a"))')).toBe("𐐀a\n");
    expect(await output('print("[{capitalize("")}]")')).toBe("[]\n");
    for (const same of ["Ana", " ana", "3 cats", "👋🏽 hi", "東京"]) {
      expect(await output(`print("[{capitalize("${same}")}]")`)).toBe(`[${same}]\n`);
    }
    expect(await output('print(split("sea glass") then map(capitalize) then join(" "))')).toBe("Sea Glass\n");
    expect(await output("capitalize(5)")).toContain("capitalize needs a String for 'text', but this is an Int (5).");
    expect(await output("capitalize()")).toContain('Hint: For example: capitalize("ana")');
  });

  it("explains text built-ins given something else", async () => {
    const result = await output("upper(42)");
    expect(result).toContain("upper needs a String for 'text', but this is an Int (42).");
    expect(result).toContain('Hint: To put a value inside text, use interpolation: "{…}"');
    expect(await output("trim([1])")).toContain("trim needs a String for 'text', but this is a List.");
    expect(await output("lower(none)")).toContain("lower needs a String for 'text', but this is none.");
  });

  it("splits at every separator, keeping empty pieces", async () => {
    expect(await output('print(split("a,,b,", ","))')).toBe('["a", "", "b", ""]\n');
    expect(await output('print(split("", ","))')).toBe('[""]\n');
    expect(await output('print(split("a and b", " and "))')).toBe('["a", "b"]\n');
    // The separator is plain text, never a pattern.
    expect(await output('print(split("1.5.2", "."))')).toBe('["1", "5", "2"]\n');
  });

  it("splits into words with no separator", async () => {
    expect(await output('print(split(" one\\ttwo\\n three  "))')).toBe('["one", "two", "three"]\n');
    expect(await output('print(split("   "))')).toBe("[]\n");
    expect(await output('print(split(""))')).toBe("[]\n");
  });

  it('splits into characters as people see them with ""', async () => {
    expect(await output('print(split("👋🏽 hi", ""))')).toBe('["👋🏽", " ", "h", "i"]\n');
    expect(await output('print(split("", ""))')).toBe("[]\n");
  });

  it("joins Strings, with or without something between", async () => {
    expect(await output('print(join(["a", "b", "c"], ", "))')).toBe("a, b, c\n");
    expect(await output('print(join(["a", "b"]))')).toBe("ab\n");
    expect(await output('print(join([], "-"))')).toBe("\n");
  });

  it("explains what join can't join", async () => {
    expect(await output('join("abc", ",")')).toContain(
      "join needs a List for 'items', but this is a String (\"abc\").",
    );
    expect(await output('join(["a"], 1)')).toContain("join needs a String for 'between', but this is an Int (1).");
    const result = await output('join(["a", true])');
    expect(result).toContain("join can only join Strings, but item 2 is a Bool (true).");
    expect(result).toContain('Hint: Turn each item into text first: join(map(items, x => "{x}"), ", ")');
  });
});

describe("sort", () => {
  it("gives a new List, smallest first, and leaves the original alone", async () => {
    expect(await output("let xs = [3, 1, 2]\nprint(sort(xs))\nprint(xs)")).toBe("[1, 2, 3]\n[3, 1, 2]\n");
    expect(await output("print(sort([2, 1.5, -3, 1.50]))")).toBe("[-3, 1.5, 1.50, 2]\n");
    expect(await output("print(sort([]))")).toBe("[]\n");
  });

  it("puts text in the same order as <, keeping equal items in order", async () => {
    // Case only breaks ties: "B" sorts among the b's, before the small ones.
    expect(await output('print(sort(["b", "a", "B", "Zoe", "adam"]))')).toBe('["a", "adam", "B", "b", "Zoe"]\n');
  });

  it("explains lists it can't put in order", async () => {
    expect(await output("sort(5)")).toContain("sort needs a List for 'items', but this is an Int (5).");
    expect(await output("sort([1, [2]])")).toContain(
      "sort can only put numbers, Strings or dates in order, but item 2 is a List.",
    );
    const mixed = await output('sort([1, "a"])');
    expect(mixed).toContain("sort can't put numbers and Strings in order together.");
    expect(mixed).toContain("Hint: A list to sort needs items that are all one kind, like all numbers.");
  });
});

describe("sort with by and largest_first", () => {
  const items = 'type Item { name, price }\nlet items = [Item("b", 2), Item("a", 2.0), Item("c", 1)]\n';
  const names = (list: string) => output(`${items}print(map(${list}, i => i.name))`);

  it("sorts by what a function gives, keeping equal items in order both ways", async () => {
    expect(await names("sort(items, by: i => i.price)")).toBe('["c", "b", "a"]\n');
    expect(await names("sort(items, i => i.price, true)")).toBe('["b", "a", "c"]\n');
    expect(await names("sort(items, by: i => i.name, largest_first: false)")).toBe('["a", "b", "c"]\n');
    expect(await names("items then sort(by: i => i.name, largest_first: true)")).toBe('["c", "b", "a"]\n');
  });

  it("turns the order around without by", async () => {
    expect(await output("print(sort([1, 3, 2], largest_first: true))")).toBe("[3, 2, 1]\n");
    expect(await output('print(sort(["a", "Z", "m"], largest_first: true))')).toBe('["Z", "m", "a"]\n');
  });

  it("takes any function, and runs it once for each item", async () => {
    expect(await output('print(sort(["b", "A"], by: lower))')).toBe('["A", "b"]\n');
    const program = 'let xs = sort([3, 1, 2], by: n => {\n  print("saw {n}")\n  -n\n})\nprint(xs)';
    expect(await output(program)).toBe("saw 3\nsaw 1\nsaw 2\n[3, 2, 1]\n");
    expect(await output("print(sort([], by: n => n))")).toBe("[]\n");
  });

  it("gives copies", async () => {
    const program = "let grid = [[2], [1]]\nvar made = sort(grid, by: row => row[1])\nmade[1].add(5)\nprint(made)\n";
    expect(await output(program + "print(grid)")).toBe("[[1, 5], [2]]\n[[2], [1]]\n");
  });

  it("explains misuse", async () => {
    const text = await output('sort([1], by: "price")');
    expect(text).toContain("sort needs a Function for 'by', but this is a String (\"price\").");
    expect(text).toContain("Hint: For example: sort(items, by: item => item.price)");
    expect(await output("sort([1], largest_first: 1)")).toContain("sort needs a Bool for 'largest_first'");
    expect(await output("sort([1, none])")).toContain("use ??");
    const key = await output("sort([1], by: n => [n])");
    expect(key).toContain("The function given to sort must give a number, a String or a date, but it gave a List");
    expect(key).toContain("Hint: Give back what to sort by");
    expect(await output("sort([1], by: n => none)")).toContain("use ??");
    const mixed = await output('sort([1, 2], by: n => if n == 1 { "a" } else { 2 })');
    expect(mixed).toContain("sort can't put numbers and Strings in order together.");
    expect(mixed).toContain("Hint: The function must give values that are all one kind, like all numbers.");
  });
});

describe("reverse", () => {
  it("gives the items back to front, as copies", async () => {
    const program = "let grid = [[1], [2]]\nvar made = reverse(grid)\nmade[1].add(5)\nprint(made)\nprint(grid)";
    expect(await output(program)).toBe("[[2, 5], [1]]\n[[1], [2]]\n");
    expect(await output("print(reverse([]))")).toBe("[]\n");
  });

  it("says how to turn text around", async () => {
    expect(await output('reverse("abc")')).toContain("Hint: To turn text around, split it into characters: join(");
    expect(await output('print(join(reverse(split("abc", ""))))')).toBe("cba\n");
    expect(await output("reverse(5)")).not.toContain("Hint");
  });
});

describe("min and max", () => {
  it("find the smallest and largest, in the same order as <", async () => {
    expect(await output("print(min([3, 1.5, 2]))\nprint(max([3, 1.5, 2]))")).toBe("1.5\n3\n");
    expect(await output('print(min(["b", "A", "c"]))\nprint(max(["b", "A", "C"]))')).toBe("A\nC\n");
    // The first wins a tie.
    expect(await output("print(min([2.0, 2]))\nprint(max([2.0, 2]))")).toBe("2.0\n2.0\n");
  });

  it("give none for an empty list", async () => {
    expect(await output("print(min([]))\nprint(max([]) ?? 0)")).toBe("none\n0\n");
  });

  it("explain misuse", async () => {
    expect(await output("max(3, 5)")).toContain("Hint: For example: max([3, 1, 2])");
    expect(await output("min(3)")).toContain("Hint: Put the values in a list: min([3, 1, 2])");
    const map = await output('max([1, ["a": 1]])');
    expect(map).toContain("max can only compare numbers, Strings or dates, but item 2 is a Map.");
    expect(map).toContain("Hint: Give it what to compare: max(map(items, item => item.price))");
    expect(await output('min([1, "a"])')).toContain(
      "Hint: A list to compare needs items that are all one kind, like all numbers.",
    );
  });
});

describe("contains", () => {
  it("looks for an item as == does", async () => {
    expect(await output("print(contains([1, 2], 2.0))\nprint(contains([1, 2], 3))")).toBe("true\nfalse\n");
    expect(await output("print(contains([[1], [2]], [2]))\nprint(contains([1, none], none))")).toBe("true\ntrue\n");
    expect(await output('print(contains([1], "1"))\nprint(contains(["Tea"], "tea"))')).toBe("false\nfalse\n");
  });

  it("looks for text inside text", async () => {
    expect(await output('print(contains("sea glass", "a g"))\nprint(contains("Sea", "sea"))')).toBe("true\nfalse\n");
    expect(await output('print(contains("sea", ""))')).toBe("true\n");
  });

  it("explains misuse", async () => {
    expect(await output('contains("a1", 1)')).toContain("contains needs a String for 'item', but this is an Int (1).");
    const map = await output('contains(["a": 1], "a")');
    expect(map).toContain("contains looks inside a List or a String, but this is a Map.");
    expect(map).toContain('Hint: To ask whether a Map has a key, use has: ages.has("Sam")');
    expect(await output("contains(none, 1)")).toContain("use ??");
    expect(await output("contains(5, 1)")).not.toContain("Hint");
  });
});

describe("replace, starts_with and ends_with", () => {
  it("replaces every match, as plain text", async () => {
    expect(await output('print(replace("a-b-c", "-", "+"))')).toBe("a+b+c\n");
    expect(await output('print(replace("1.5", ".", ""))')).toBe("15\n");
    expect(await output('print(replace("aa", "b", "c"))')).toBe("aa\n");
    // JavaScript would read $& as "the match" if it were given as text.
    expect(await output('print(replace("5", "5", "$&$1"))')).toBe("$&$1\n");
    expect(await output('print("a b" then replace(" ", "_"))')).toBe("a_b\n");
  });

  it("ask about the ends of text, capitals included", async () => {
    expect(await output('print(starts_with("Sea", "S"))\nprint(starts_with("Sea", "s"))')).toBe("true\nfalse\n");
    expect(await output('print(ends_with("a.csv", ".csv"))\nprint(ends_with("a", "ba"))')).toBe("true\nfalse\n");
  });

  it("explain misuse", async () => {
    expect((await errorAt('replace("a", "", "b")')).message).toBe(
      "replace needs some text to look for, but 'old' is empty.",
    );
    expect(await output('replace("a", "b")')).toContain("replace is missing a value for 'new'.");
    expect(await output('replace("a1", 1, "b")')).toContain(
      "replace needs a String for 'old', but this is an Int (1).",
    );
    expect(await output('starts_with("a", 1)')).toContain("starts_with needs a String for 'beginning'");
    expect(await output('ends_with([1], "a")')).toContain("ends_with needs a String for 'text', but this is a List");
    expect(await output('ends_with("a")')).toContain("ends_with is missing a value for 'ending'.");
  });
});

describe("slice", () => {
  it("takes the items from one position to another, both included", async () => {
    for (const [call, part] of [
      ["2, 3", "[2, 3]"],
      ["2", "[2, 3, 4]"],
      ["-2", "[3, 4]"],
      ["2, -2", "[2, 3]"],
      ["-3, -2", "[2, 3]"],
      ["first: 1, last: 1", "[1]"],
      ["3, 2", "[]"],
      ["3, 99", "[3, 4]"],
      ["-99, 1", "[1]"],
      ["9", "[]"],
      ["1, -9", "[]"],
      ["1, 99999999999999999999", "[1, 2, 3, 4]"],
    ]) {
      expect(await output(`print(slice([1, 2, 3, 4], ${call}))`), call).toBe(`${part}\n`);
    }
  });

  it("takes characters as people see them, and copies items", async () => {
    expect(await output('print(slice("👋🏽 hi", 1, 1))\nprint(slice("seaglass", -5))')).toBe("👋🏽\nglass\n");
    const program = "let grid = [[1], [2]]\nvar part = slice(grid, 1, 1)\npart[1].add(5)\nprint(part)\nprint(grid)";
    expect(await output(program)).toBe("[[1, 5]]\n[[1], [2]]\n");
  });

  it("explains misuse", async () => {
    const zero = await output("slice([1], 0, 1)");
    expect(zero).toContain("There is no position 0.");
    expect(zero).toContain("Hint: Positions start at 1 in Tide");
    expect(await output("slice([1], 1, 1.5)")).toContain("slice needs an Int for 'last', but this is a Decimal (1.5).");
    expect(await output("slice(5, 1)")).toContain("slice takes part of a List or a String, but this is an Int (5).");
    expect(await output("slice(none, 1)")).toContain("use ??");
    expect(await output("slice([1])")).toContain("slice is missing a value for 'first'.");
  });
});

describe("find", () => {
  it("gives the first item that fits, and looks no further", async () => {
    const program = 'let n = find([1, 2, 3], n => {\n  print("saw {n}")\n  n > 1\n})\nprint(n)';
    expect(await output(program)).toBe("saw 1\nsaw 2\n2\n");
    expect(await output("print(find([1], n => n > 5))\nprint(find([], n => true) ?? 0)")).toBe("none\n0\n");
    const copy = "let grid = [[1]]\nvar row = find(grid, r => true) ?? []\nrow.add(2)\nprint(grid)";
    expect(await output(copy)).toBe("[[1]]\n");
  });

  it("explains misuse", async () => {
    expect(await output("find([1], 1)")).toContain("Hint: For example: find(numbers, n => n > 2)");
    const answer = await output("find([1], n => n)");
    expect(answer).toContain("The function given to find must give true or false, but it gave an Int (1).");
    expect(answer).toContain("Hint: Give back a comparison, like: find(numbers, n => n > 2)");
  });
});

describe("round", () => {
  it("gives the nearest whole number as an Int", async () => {
    for (const [number, rounded] of [
      ["2.4", "2"],
      ["2.5", "3"],
      ["3.5", "4"],
      ["-2.5", "-3"],
      ["-0.4", "0"],
      ["7", "7"],
      ["0.00001", "0"],
    ]) {
      expect(await output(`let n: Int = round(${number})\nprint(n)`), number).toBe(`${rounded}\n`);
    }
  });

  it("keeps the decimal places asked for, and always shows them", async () => {
    for (const [call, rounded] of [
      ["round(3.14159, 2)", "3.14"],
      ["round(2.675, 2)", "2.68"], // 2.67 in languages whose decimals aren't exact
      ["round(1 / 3, 4)", "0.3333"],
      ["round(3, 2)", "3.00"],
      ["round(4.5, 2)", "4.50"],
      ["round(0.999, 2)", "1.00"],
      ["round(2.6, 0)", "3"],
      ["round(places: 1, number: 0.25)", "0.3"],
      ["2.345 then round(2)", "2.35"],
    ]) {
      expect(await output(`let n: Decimal = ${call}\nprint(n)`), call).toBe(`${rounded}\n`);
    }
  });

  it("explains misuse", async () => {
    expect(await output('round("4.56")')).toContain("Hint: Turn text into a number first: round(decimal(");
    expect(await output("round(none)")).toContain("use ??");
    expect(await output("round([1])")).toContain("round needs a number, but this is a List.");
    expect(await output("round(1.5, 1.0)")).toContain("round needs an Int for 'places', but this is a Decimal (1.0).");
    const negative = await output("round(1234, -2)");
    expect(negative).toContain("round can't keep -2 decimal places.");
    expect(negative).toContain("Hint: Use 0 or more. To round to tens, divide first: round(n / 10) * 10");
  });
});

describe("sum", () => {
  it("adds with the rules of +", async () => {
    expect(await output("print(sum([1, 2, 3]))")).toBe("6\n");
    expect(await output("print(sum([]))")).toBe("0\n");
    expect(await output("print(sum([0.1, 0.2]) == 0.3)")).toBe("true\n");
    expect(await output("print(sum([1, 2.50]))")).toBe("3.50\n");
    expect(await output("print(sum([99999999999999999999, 1]))")).toBe("100000000000000000000\n");
  });

  it("explains items it can't add, with a hint that fits", async () => {
    const numbers = await output('sum(["1", " 2.5 "])');
    expect(numbers).toContain('sum can only add numbers, but item 1 is a String ("1").');
    expect(numbers).toContain("These look like numbers written as text.");
    expect(numbers).toContain("sum(map(items, x => decimal(x)))");
    expect(await output('average([1, "2"])')).toContain("average(map(items, x => int(x)))");
    const words = await output('sum([1, "two"])');
    expect(words).toContain('sum can only add numbers, but item 2 is a String ("two").');
    expect(words).toContain('Hint: To put text together, use join: join(items, "")');
    const bool = await output("sum([true])");
    expect(bool).toContain("sum can only add numbers, but item 1 is a Bool (true).");
    expect(bool).not.toContain("Hint");
    expect(await output('sum("123")')).toContain("sum needs a List for 'items', but this is a String (\"123\").");
  });
});

describe("map and filter", () => {
  it("run a function on every item, in order", async () => {
    const program = 'let seen = map([1, 2, 3], n => {\n  print("saw {n}")\n  n * n\n})\nprint(seen)';
    expect(await output(program)).toBe("saw 1\nsaw 2\nsaw 3\n[1, 4, 9]\n");
    expect(await output("print(filter([1, 2, 3, 4], n => n % 2 == 0))")).toBe("[2, 4]\n");
    expect(await output("print(map([], n => n))")).toBe("[]\n");
  });

  it("take named functions and closures", async () => {
    expect(await output("double(x) = x * 2\nprint(map([1, 2], double))")).toBe("[2, 4]\n");
    expect(await output("let limit = 2\nprint(filter([1, 2, 3], n => n > limit))")).toBe("[3]\n");
  });

  it("give copies, so the result and the original never share a list", async () => {
    const program =
      "let grid = [[1], [2]]\nvar kept = filter(grid, row => true)\nkept[1].add(5)\nprint(kept)\nprint(grid)";
    expect(await output(program)).toBe("[[1, 5], [2]]\n[[1], [2]]\n");
  });

  it("explain a missing or wrong function", async () => {
    const notFunction = await output("map([1], 2)");
    expect(notFunction).toContain("map needs a Function for 'fn', but this is an Int (2).");
    expect(notFunction).toContain("Hint: For example: map(numbers, n => n * 2)");
    expect(await output("filter([1], 2)")).toContain("Hint: For example: filter(numbers, n => n > 2)");
    expect(await output("filter(5, n => true)")).toContain("filter needs a List for 'items', but this is an Int (5).");
  });

  it("explain a function that takes the wrong number of values", async () => {
    const arrow = await output("map([1], (a, b) => a + b)");
    expect(arrow).toContain("The function given to map takes 2 values, but got 1.");
    expect(arrow).toContain("Hint: It needs: (a, b)");
    expect(await output("add(a, b) = a + b\nmap([1], add)")).toContain("'add' takes 2 values, but got 1.");
  });

  it("point a type mistake in the function at the list the item came from", async () => {
    expect(await errorAt("map([1, 2], (x: String) => x)")).toEqual({
      message: "'x' should be a String, but this is an Int (1).",
      underline: "    ^^^^^^",
    });
  });

  it("filter needs a real true or false", async () => {
    const result = await output('filter(["a"], s => s.length)');
    expect(result).toContain("The function given to filter must give true or false, but it gave an Int (1).");
    expect(result).toContain("Hint: Give back a comparison, like: filter(numbers, n => n > 2)");
  });
});

describe("decimal()", () => {
  it("turns text into a Decimal, keeping the places typed", async () => {
    expect(await output('print(decimal("4.50"))')).toBe("4.50\n");
    expect(await output('print(decimal(" -0.125 "))')).toBe("-0.125\n");
    expect(await output('print(decimal("+1_000.5"))')).toBe("1000.5\n");
    expect(await output('print(decimal("7") / 2)')).toBe("3.5\n");
    expect(await output('print(decimal("0.1") + decimal("0.2") == 0.3)')).toBe("true\n");
  });

  it("keeps a Decimal and turns an Int into one", async () => {
    expect(await output("print(decimal(2.50))")).toBe("2.50\n");
    expect(await output("let d: Decimal = decimal(5)\nprint(d)")).toBe("5\n");
  });

  it("explains text and values it can't turn into a Decimal", async () => {
    for (const text of ['"abc"', '""', '"1,5"', '"4."', '".5"', '"1e3"']) {
      const result = await output(`decimal(${text})`);
      expect(result, text).toContain(`decimal can't turn ${text} into a Decimal.`);
      expect(result, text).toContain(
        'Only numbers written with digits can be turned into a Decimal, like decimal("4.50").',
      );
    }
    const bool = await output("decimal(true)");
    expect(bool).toContain("decimal can't turn a Bool (true) into a Decimal.");
    expect(bool).toContain('It takes text like "4.50" or a whole number like 5.');
    expect(await output("decimal()")).toContain("decimal takes 1 value, but got 0.");
  });
});

describe("wait and fetch", () => {
  it("waits on the host's clock", async () => {
    const host = new MemoryHost();
    await run("wait(0.5)\nwait(2)\nwait(0)", { host });
    expect(host.now).toBe(2500);
  });

  it("explains wrong values for wait", async () => {
    expect(await output("wait()")).toContain("wait takes 1 value, but got 0.");
    expect(await output('wait("1")')).toContain('wait needs a number of seconds, but this is a String ("1").');
    expect(await output("wait(-1)")).toContain("wait can wait from 0 to 86,400 seconds (a day), but this is -1.");
    expect(await output("wait(86401)")).toContain("but this is 86401.");
  });

  it("gets pages from the web as Response records", async () => {
    const pages = { "https://example.com/": { status: 200, text: "<h1>Hi</h1>" } };
    const host = new MemoryHost([], pages);
    await run('let p = fetch("https://example.com/")\nprint(p)\nprint(p.ok)', { host });
    expect(host.output).toEqual(['Response(status: 200, ok: true, text: "<h1>Hi</h1>")', "true"]);
    expect(host.fetched).toEqual(["https://example.com/"]);
  });

  it("lets a type say Response, unless the program makes its own", async () => {
    const pages = { "https://example.com/": { status: 200, text: "Hi" } };
    const host = new MemoryHost([], pages);
    const source = 'say(p: Response): Response? = p\nprint((say(fetch("https://example.com/")) ?? 0) == none)';
    expect((await run(source, { host })).ok).toBe(true);
    expect(host.output).toEqual(["false"]);
    // On a line that may not run, so it's the running program that says no.
    expect(await output('f(x) {\n  let p: Response = x\n}\nf(json("5"))')).toContain("'p' should be a Response");
    expect(await output('type Response { a }\nlet r: Response = Response("own")\nprint(r.a)')).toBe("own\n");
    expect(await output("let r: Respons = 1")).toContain("Did you mean 'Response'?");
    expect(await output("let r: response = 1")).toContain("Did you mean 'Response'?");
  });

  it("treats any answer as a page, with ok only for 200 to 299", async () => {
    const pages = {
      "http://a.test/199": { status: 199, text: "" },
      "http://a.test/299": { status: 299, text: "" },
      "http://a.test/300": { status: 300, text: "" },
    };
    const host = new MemoryHost([], pages);
    await run('for s in ["199", "299", "300"] {\n  print(fetch("http://a.test/{s}").ok)\n}', { host });
    expect(host.output).toEqual(["false", "true", "false"]);
  });

  it("fails, for else err, when there's no answer", async () => {
    const text = await output('fetch("https://nowhere.invalid/x")');
    expect(text).toContain(
      "fetch couldn't reach https://nowhere.invalid/x: no connection, or the address doesn't exist.",
    );
    expect(text).toContain("Hint: Check the address and the internet connection.");
    expect(text).not.toContain("Tidepool");
    expect(await output('print(fetch("https://nowhere.invalid/") else { "offline" })')).toBe("offline\n");
  });

  it("uses the host's own hint for no answer, when it gives one", async () => {
    const host = Object.assign(new MemoryHost(), {
      fetch: () => Promise.reject(Object.assign(new Error("not today"), { hint: "Try tomorrow." })),
    });
    const result = await run('fetch("https://example.com/")', { host });
    expect(result.ok ? "" : result.message).toContain("fetch couldn't reach https://example.com/: not today.");
    expect(result.ok ? "" : result.message).toContain("Hint: Try tomorrow.");
  });

  it("explains wrong values for fetch", async () => {
    expect(await output("fetch()")).toContain("fetch takes 1 value, but got 0.");
    expect(await output("fetch(5)")).toContain("fetch needs a String for 'url', but this is an Int (5).");
    expect(await output('fetch("example.com")')).toContain(
      'fetch needs a web address starting with https:// or http://, but this is "example.com".',
    );
  });
});

describe("random and pick", () => {
  /** A host whose dice always land on `fraction`. */
  const rolling = (fraction: number) => Object.assign(new MemoryHost(), { random: () => fraction });

  it("chooses every item from the first to the last", async () => {
    for (const [fraction, expected] of [
      [0, ["1", "a"]],
      [0.5, ["4", "b"]],
      [0.999999, ["6", "c"]],
    ] as const) {
      const host = rolling(fraction);
      await run('print(random(1 to 6))\nprint(pick(["a", "b", "c"]))', { host });
      expect(host.output).toEqual(expected);
    }
  });

  it("follows the range: until leaves the end out", async () => {
    const host = rolling(0.999999);
    await run("print(random(1 until 6))\nprint(random(numbers: [0.5, 1.5]))", { host });
    expect(host.output).toEqual(["5", "1.5"]);
  });

  it("gives a copy, so changing it leaves the list alone", async () => {
    const source = "let rows = [[1]]\nvar row = pick(rows)\nrow.add(2)\nprint(rows)\nprint([1] then pick)";
    expect(await output(source)).toBe("[[1]]\n1\n");
  });

  it("explains misuse", async () => {
    expect(await output("random()")).toContain("random takes 1 value, but got 0.");
    expect(await output("random(6)")).toContain("random needs a List for 'numbers', but this is an Int (6).");
    expect(await output("random(6)")).toContain("Hint: For example: random(1 to 6)");
    expect(await output('random(["a", "b"])')).toContain(
      'random chooses a number, but this List has a String ("a") in it.',
    );
    expect(await output('random(["a", "b"])')).toContain("use pick: pick(items)");
    expect(await output("random(6 to 1)")).toContain("random can't choose from an empty List.");
    expect((await errorAt("pick([])")).message).toBe("pick can't choose from an empty List.");
    expect((await errorAt("pick([])")).underline).toBe("     ^^");
  });
});
