// The small built-ins in src/builtins/helpers.ts.
import { describe, expect, it } from "vitest";
import { runToText } from "./run.js";

const output = (source: string) => runToText(source, "test.tide");
const show = async (expression: string) => (await output(`print(${expression})`)).trimEnd();

describe("lists", () => {
  it("unique keeps the first of each, as == compares", async () => {
    expect(await show('unique(["b", "a", "b", "B"])')).toBe('["b", "a", "B"]');
    expect(await show('unique([1, 1.0, "1", [1], [1], none, none, true])')).toBe('[1, "1", [1], none, true]');
    expect(await output("let xs = [[1]]\nvar ys = unique(xs)\nys[1].add(2)\nprint(xs)")).toBe("[[1]]\n");
    expect(await show('unique("aa")')).toContain("unique needs a List for 'items'");
  });

  it("any and all stop as soon as they know", async () => {
    const seen = "var seen = []\nlet check = n => {\n  seen.add(n)\n  n > 1\n}\n";
    expect(await output(`${seen}print(any([1, 2, 3], check))\nprint(seen)`)).toBe("true\n[1, 2]\n");
    expect(await output(`${seen}print(all([1, 2, 3], check))\nprint(seen)`)).toBe("false\n[1]\n");
    expect(await show("[any([], n => n > 1), all([], n => n > 1)]")).toBe("[false, true]");
    expect(await show("[any([1], n => n > 1), all([2], n => n > 1)]")).toBe("[false, true]");
    expect(await show("any([1], n => n)")).toContain("The function given to any must give true or false");
    expect(await show("all([1], 5)")).toContain("For example: all(numbers, n => n > 2)");
  });

  it("shuffle gives the same items in a new list", async () => {
    expect(await output("let xs = 1 to 20\nlet ys = shuffle(xs)\nprint(ys == xs)\nprint(sort(ys) == xs)")).toBe(
      "false\ntrue\n",
    );
    expect(await show("shuffle([])")).toBe("[]");
    // Every order of three items comes up about as often as any other.
    const counts = `var counts = [:]
repeat 600 {
  let key = join(shuffle(["a", "b", "c"]))
  counts[key] = (counts[key] ?? 0) + 1
}
print(counts.length)
print(all(counts.values, n => n > 60 and n < 140))`;
    expect(await output(counts)).toBe("6\ntrue\n");
  });

  it("position_of finds the first match, or none", async () => {
    expect(await show('position_of(["a", "b", "b"], "b")')).toBe("2");
    expect(await show("position_of([1], 2)")).toBe("none");
    expect(await show('position_of("👋🏽 hello", "l")')).toBe("5");
    expect(await show('position_of("a", "z")')).toBe("none");
    expect(await show('position_of("a", 1)')).toContain("position_of needs a String for 'item'");
    expect(await show("position_of(5, 1)")).toContain("position_of needs a List for 'value'");
  });
});

describe("numbers", () => {
  it("abs, round_up and round_down", async () => {
    expect(await show("[abs(-5), abs(5), abs(-4.50), abs(0)]")).toBe("[5, 5, 4.50, 0]");
    expect(await show("[round_up(2.1), round_up(-2.1), round_up(2.0), round_up(7)]")).toBe("[3, -2, 2, 7]");
    expect(await show("[round_down(2.9), round_down(-2.1), round_down(7)]")).toBe("[2, -3, 7]");
    expect(await show('abs("5")')).toContain("Hint: Turn text into a number first: abs(decimal(text))");
    expect(await show("abs(none)")).toContain("use ??");
    expect(await show("abs(true)")).not.toContain("Hint");
  });

  it("average", async () => {
    expect(await show("average([1, 2])")).toBe("1.5");
    expect(await show("average([4.50, 5.50])")).toBe("5.00");
    expect(await show("average([])")).toBe("none");
    const text = await show('average([1, "2"])');
    expect(text).toContain("average can only add numbers, but item 2 is a String");
    expect(text).toContain("average(map(items, x => int(x)))");
  });

  it("power multiplies exactly", async () => {
    expect(await show("[power(2, 0), power(2, 1), power(3, 13), power(-2, 3), power(1.1, 2)]")).toBe(
      "[1, 2, 1594323, -8, 1.21]",
    );
    expect(await show("power(10, 40)")).toBe("1" + "0".repeat(40));
    expect(await show("power(2, -1)")).toContain("For a negative power, divide");
    const huge = await show("power(2, 10_001)");
    expect(huge).toContain("power needs an 'exponent' from 0 to 10,000");
    expect(huge).not.toContain("Hint");
    expect(await show("power(2, 0.5)")).toContain("power needs an Int for 'exponent'");
  });

  it("sqrt", async () => {
    expect(await show("[sqrt(16), sqrt(0), sqrt(6.25), sqrt(1_000_000)]")).toBe("[4, 0, 2.5, 1000]");
    expect(await show("sqrt(2)")).toBe("1.414213562373095048801688724209698");
    expect(await show("sqrt(-4)")).toContain("A number below zero has no square root, but this is -4.");
  });

  it("with_commas", async () => {
    expect(await show('join(map([0, 999, 1000, -1234567, 1234.5678, 0.1234], with_commas), " ")')).toBe(
      "0 999 1,000 -1,234,567 1,234.5678 0.1234",
    );
  });
});

describe("text", () => {
  it("aligns by characters as people see them, and never cuts text", async () => {
    expect(await show('"[{align_left("👋🏽é", 4)}][{align_right("ab", 4)}]"')).toBe("[👋🏽é  ][  ab]");
    expect(await show('"[{align_left("long", 2)}][{align_right("long", 0)}]"')).toBe("[long][long]");
    expect(await show("align_right(5, 3)")).toContain('To line up a number, put it in a string: align_right("{n}", 8)');
    expect(await show('align_left("a", 2.5)')).toContain("align_left needs an Int for 'width'");
    expect(await show('align_left("a", -1)')).toContain(
      "align_left needs a 'width' from 0 to 1,000,000, but this is -1.",
    );
  });

  it("repeat_text", async () => {
    expect(await show('repeat_text("ab", 3)')).toBe("ababab");
    expect(await show('repeat_text("ab", 0) == ""')).toBe("true");
    expect(await show('repeat_text("ab", 1_000_001)')).toContain("repeat_text needs a 'times' from 0 to 1,000,000");
    expect(await show('repeat_text(repeat_text("abcdefghij", 1_000_000), 1_000_000)')).toContain(
      "This text is too long",
    );
    expect(await show('repeat_text("ab", "3")')).toContain("repeat_text needs an Int for 'times'");
  });
});
