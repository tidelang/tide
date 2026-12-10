// Operators and values: Tide's number rules, equality, comparisons, and how
// values look when printed. Each case is a tiny program and what it prints.
import { describe, expect, it } from "vitest";
import { runToText } from "./run.js";

const output = (source: string) => runToText(source, "test.tide");

/** Runs each `print(<expr>)` and checks the printed lines. */
async function expectPrints(cases: Record<string, string>): Promise<void> {
  for (const [expr, expected] of Object.entries(cases)) {
    expect(await output(`print(${expr})`), expr).toBe(expected + "\n");
  }
}

describe("arithmetic", () => {
  it("keeps Int arithmetic whole and exact, except /", async () => {
    await expectPrints({
      "2 + 3": "5",
      "2 - 3": "-1",
      "2 * 3": "6",
      "7 / 2": "3.5",
      "6 / 3": "2",
      "7 // 2": "3",
      "-7 // 2": "-4",
      "7 // -2": "-4",
      "-7 // -2": "3",
      "7 % 3": "1",
      "-7 % 3": "2",
      "7 % -3": "-2",
      "6 % 3": "0",
      "99999999999999999999 * 99999999999999999999": "9999999999999999999800000000000000000001",
    });
  });

  it("does exact Decimal arithmetic", async () => {
    await expectPrints({
      "0.1 + 0.2": "0.3",
      "0.3 - 0.1": "0.2",
      "1.5 * 1.5": "2.25",
      "1.5 / 0.5": "3",
      "7.5 // 2": "3",
      "-7.5 // 2": "-4",
      "7.5 % 2": "1.5",
      "-7.5 % 2": "0.5",
      "1 / 3": "0.3333333333333333333333333333333333",
      "2 / 3": "0.6666666666666666666666666666666667",
      "0.0000001 * 1": "0.0000001",
    });
  });

  it("mixes Int and Decimal into a Decimal", async () => {
    await expectPrints({ "2 * 1.5": "3", "1 + 0.5": "1.5", "0.5 - 1": "-0.5", "3 // 1.5": "2" });
  });

  it("negates numbers", async () => {
    await expectPrints({ "-(3)": "-3", "--3": "3", "-1.5": "-1.5", "-(0.5 - 1)": "0.5" });
  });

  it("joins two Strings or two Lists with +", async () => {
    await expectPrints({ '"sea" + "glass"': "seaglass", "[1] + [2, 3]": "[1, 2, 3]" });
  });

  it("refuses to divide by zero, for Ints and Decimals", async () => {
    for (const expr of ["1 / 0", "1 // 0", "1 % 0", "1 / 0.0", "1.5 % 0"]) {
      expect(await output(`print(${expr})`), expr).toContain("Can't divide by zero.");
    }
  });

  it("never converts types, and hints at interpolation when text is involved", async () => {
    const text = await output('print("Items: " + 5)');
    expect(text).toContain("Can't add a String and an Int.");
    expect(text).toContain("use interpolation");
    expect(await output('print("a" + 1.5)')).toContain("a String and a Decimal");
    expect(await output('print("a" * true)')).toContain("Can't multiply a String and a Bool.");
    expect(await output('print("a" - none)')).toContain("Can't subtract a String and none.");
    const noText = await output("print([1] - 1)");
    expect(noText).toContain("Can't subtract a List and an Int.");
    expect(noText).not.toContain("Hint");
    expect(await output("print(1 % [1])")).toContain("take the remainder of an Int and a List");
  });

  it("only makes numbers negative", async () => {
    expect(await output('print(-"a")')).toContain("Can't make a String negative.");
  });
});

describe("comparisons", () => {
  it("compares numbers, mixing Int and Decimal", async () => {
    await expectPrints({
      "1 < 2": "true",
      "2 < 1": "false",
      "2 <= 2": "true",
      "3 <= 2": "false",
      "3 > 2.5": "true",
      "2 >= 2.0": "true",
      "1.5 >= 2": "false",
    });
  });

  it("compares Strings in Unicode order", async () => {
    await expectPrints({
      '"apple" < "banana"': "true",
      '"b" < "a"': "false",
      '"a" <= "a"': "true",
      '"b" > "a"': "true",
      '"a" > "b"': "false",
      '"a" >= "b"': "false",
      '"a" < "a"': "false",
    });
  });

  it("refuses to order values of different kinds", async () => {
    const text = await output('print(1 < "2")');
    expect(text).toContain("Can't compare an Int and a String with <.");
    expect(text).toContain("Both sides need to be numbers");
  });

  it("compares by value with == and !=", async () => {
    await expectPrints({
      "1 == 1": "true",
      "2 == 2.0": "true",
      "2.0 == 2": "true",
      "1.5 == 1.50": "true",
      '1 == "1"': "false",
      '"1" == 1': "false",
      "1 != 2": "true",
      "1 != 1": "false",
      '"a" == "a"': "true",
      '"a" == "b"': "false",
      '"a" == 1': "false",
      "true == true": "true",
      "true == false": "false",
      "true == 1": "false",
      "none == none": "true",
      "none == false": "false",
      "[1, [2]] == [1, [2]]": "true",
      "[1, 2] == [1, 3]": "false",
      "[1] == [1, 2]": "false",
      "[1] == 1": "false",
      "[] == []": "true",
    });
  });

  it("treats two functions as equal only if they are the same function", async () => {
    const source = [
      "add(a, b) = a + b",
      "let same = add",
      "print(add == same)",
      "print((x => x) == (x => x))",
      "print(add == 1)",
      "print([add] == [same])",
    ].join("\n");
    expect(await output(source)).toBe("true\nfalse\nfalse\ntrue\n");
  });

  it("refuses arithmetic and ordering on functions", async () => {
    expect(await output("f() = 1\nprint(f + 1)")).toContain("Can't add a Function and an Int.");
    expect(await output("f() = 1\nprint(f < f)")).toContain("Can't compare a Function and a Function with <.");
  });
});

describe("how values print", () => {
  it("shows each kind of value", async () => {
    await expectPrints({
      none: "none",
      true: "true",
      false: "false",
      "[]": "[]",
      '[1, "a", [true, none], 2.5]': '[1, "a", [true, none], 2.5]',
    });
  });

  it("escapes Strings inside lists so they read as Tide code", async () => {
    expect(await output('print(["say \\"hi\\"", "a\\{b}", "back\\\\slash", "tab\\there", "new\\nline"])')).toBe(
      '["say \\"hi\\"", "a\\{b}", "back\\\\slash", "tab\\there", "new\\nline"]\n',
    );
  });

  it("shows a function's name and parameters", async () => {
    const source = 'greet(name) = name\nprint(greet)\nprint("{() => 1}")\nprint([(a, b) => a])';
    expect(await output(source)).toBe("<function greet(name)>\n<function()>\n[<function(a, b)>]\n");
  });

  it("shows Strings as-is when printed directly or interpolated", async () => {
    expect(await output('let s = "a\\{b}"\nprint(s)\nprint("[{s}]")')).toBe("a{b}\n[a{b}]\n");
  });
});
