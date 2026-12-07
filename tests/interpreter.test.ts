// Behavior tests for the parser and interpreter that don't fit neatly in an
// example file: the REPL's needs, input(), and edge cases.
import { describe, expect, it } from "vitest";
import { Interpreter, repr, run } from "../src/index.js";
import { MemoryHost, runToText } from "./run.js";

async function output(source: string): Promise<string> {
  return runToText(source, "test.tide");
}

describe("interpreter", () => {
  it("pauses for input() and carries on with the answer", async () => {
    const host = new MemoryHost(["Ana"]);
    const result = await run('let name = input("Name? ")\nprint("Hi, {name}!")', { host });
    expect(result.ok).toBe(true);
    expect(host.prompts).toEqual(["Name? "]);
    expect(host.output).toEqual(["Hi, Ana!"]);
  });

  it("reports input() past the end of the input", async () => {
    expect(await output('input("? ")')).toContain("no more input");
  });

  it("keeps variables between runs, like the REPL", async () => {
    const host = new MemoryHost();
    const interpreter = new Interpreter(host, { allowRedeclare: true });
    await run("var x = 1", { host, interpreter });
    await run("let y = 2", { host, interpreter });
    await run("let y = 3", { host, interpreter }); // retyping a line is fine in the REPL
    const result = await run("x + y", { host, interpreter });
    expect(result.ok && repr(result.value)).toBe("4");
  });

  it("marks unfinished code as incomplete so the REPL can ask for more", async () => {
    const host = new MemoryHost();
    for (const source of ["if true {", "let x = 1 +", "print(", '"""\nabc']) {
      const result = await run(source, { host });
      expect(!result.ok && result.error.incomplete, source).toBe(true);
    }
    const finished = await run("let x = 1 + )", { host });
    expect(!finished.ok && finished.error.incomplete).toBe(false);
  });

  it("uses the last line of a block as its value", async () => {
    expect(await output('let a = if 1 < 2 { "yes" } else { "no" }\nprint(a)')).toBe("yes\n");
    expect(await output("let a = if false { 1 }\nprint(a)")).toBe("none\n");
  });

  it("short-circuits and / or", async () => {
    expect(await output("let xs = [1]\nprint(xs.length > 5 and xs[9] == 1)")).toBe("false\n");
    expect(await output("print(true or 1)")).toBe("true\n");
    expect(await output("print(false or 1)")).toContain("must be true or false");
  });

  it("gives each block and loop iteration its own scope", async () => {
    expect(await output("if true { let inner = 1 }\nprint(inner)")).toContain("Unknown name 'inner'");
    expect(await output("for i in 1 to 2 { let twice = i * 2\nprint(twice) }")).toBe("2\n4\n");
  });

  it("rejects making a name twice in the same block", async () => {
    expect(await output("let x = 1\nlet x = 2")).toContain("already exists");
  });

  it("does exact and whole-number arithmetic", async () => {
    expect(await output("print(7 / 2)\nprint(7 // 2)\nprint(-7 // 2)\nprint(-7 % 3)\nprint(7.5 // 2)")).toBe(
      "3.5\n3\n-4\n2\n3\n",
    );
    expect(await output('print(2 == 2.0)\nprint("5" == 5)\nprint([1, [2]] == [1, [2]])')).toBe("true\nfalse\ntrue\n");
  });

  it("counts characters the way people see them", async () => {
    expect(await output('print("👋🏽".length)')).toBe("1\n");
  });

  it("explains unsupported features instead of failing strangely", async () => {
    expect(await output("add(a, b) = a + b")).toContain("Defining functions isn't supported yet");
    expect(await output("match x { }")).toContain("'match' isn't supported yet");
    expect(await output('let ages = ["Sam": 30]')).toContain("Maps aren't supported yet");
    expect(await output("let r = 1 to 3")).toContain("only be used in a for loop");
  });

  it("rejects chained comparisons and else on a new line", async () => {
    expect(await output("print(1 < 2 < 3)")).toContain("can't be chained");
    expect(await output("if true {\n  print(1)\n}\nelse {\n  print(2)\n}")).toContain("same line");
  });

  it("checks the arguments of built-ins", async () => {
    expect(await output("print()")).toContain("print needs a value to show.");
    expect(await output("input(5)")).toContain("input takes one String");
    expect(await output('input("a", "b")')).toContain("input takes one String");
  });

  it("checks what loops are given", async () => {
    expect(await output("repeat -1 { }")).toContain("repeat needs a whole number that isn't negative");
    expect(await output("repeat 2.5 { }")).toContain("but this is a Decimal (2.5)");
    expect(await output('for x in "abc" { }')).toContain(
      "A for loop can go through a List or a range, but this is a String",
    );
    expect(await output("for i in 1.5 to 3 { }")).toContain(
      "A range needs whole numbers (Int), but this is a Decimal (1.5)",
    );
    expect(await output('for i in 1 to "3" { }')).toContain('but this is a String ("3")');
    expect(await output("for i in 3 to 1 { print(i) }")).toBe("");
    expect(await output("repeat 0 { print(1) }")).toBe("");
  });

  it("describes non-Bool conditions", async () => {
    expect(await output("if [1] { }")).toContain("An if condition must be true or false, but this is a List.");
    expect(await output("if none { }")).toContain("but this is none.");
    expect(await output("print(not 1)")).toContain("'not' must be true or false");
  });

  it("reads properties, and explains unknown ones", async () => {
    expect(await output('print("".is_empty)\nprint("ab".is_empty)\nprint("héllo".length)')).toBe("true\nfalse\n5\n");
    expect(await output("print(5.length)")).toContain("An Int has no properties.");
    expect(await output("print(true.length)")).toContain("A Bool has no properties.");
    const unknown = await output('print("abc".size)');
    expect(unknown).toContain("Unknown property 'size' on a String.");
    expect(unknown).toContain("String values have: length, is_empty.");
    expect(await output("print([1].ad)")).toContain("Did you mean 'add'?");
  });

  it("checks calls and methods", async () => {
    expect(await output("let x = 1\nx(2)")).toContain("'x' is an Int, not a function.");
    const unknown = await output("zzz()");
    expect(unknown).toContain("Unknown function 'zzz'.");
    expect(unknown).toContain("Functions you can call right now: print, input.");
    expect(await output("(1)(2)")).toContain("This can't be called like a function.");
    expect(await output("var xs = [1]\nxs.add()")).toContain("add takes exactly one value, but got 0.");
    expect(await output("var xs = [1]\nxs.ad(2)")).toContain("Did you mean 'add'?");
    expect(await output("var xs = [1]\nxs.push(2)")).toContain("List methods: add.");
    const noMethods = await output('"abc".add(1)');
    expect(noMethods).toContain("Unknown method 'add' on a String.");
    expect(noMethods).not.toContain("Hint");
  });

  it("allows changing a temporary list, which affects nothing", async () => {
    expect(await output("[1, 2].add(3)\nprint(1)")).toBe("1\n");
  });

  it("checks list positions and what is being indexed", async () => {
    expect(await output("print([1][1.5])")).toContain(
      "A list position must be a whole number (Int), but this is a Decimal (1.5).",
    );
    expect(await output("print([5][2])")).toContain("There is no item 2: the list has 1 item.");
    expect(await output("print([][1])")).toContain("The list is empty.");
    expect(await output('print("abc"[1])')).toContain("Can only index a List, but this is a String.");
    expect(await output("var n = 1\nn[1] = 2")).toContain("Can only change an item of a List, but this is an Int.");
    expect(await output("var g = [[1, 2], [3]]\ng[1][2] = 9\nprint(g)")).toBe("[[1, 9], [3]]\n");
    expect(await output("let g = [[1]]\ng[1][1] = 9")).toContain("'g' was made with let");
  });

  it("explains assigning to a name that doesn't exist", async () => {
    expect(await output("count = 1")).toContain("To make a new variable, write: var count = …");
    expect(await output("var count = 0\nif true { cont = 1 }")).toContain("Did you mean 'count'?");
  });

  it("suggests similar names", async () => {
    expect(await output("prnt(1)")).toContain("Did you mean 'print'?");
    expect(await output("print(True)")).toContain("Did you mean 'true'?");
    expect(await output("let xs = [1]\nprint(xs.length())")).toContain("is a property, not a method");
    expect(await output("let p = print")).toContain("print is a function. Call it with parentheses");
    expect(await output("print(null)")).toContain("Tide has no null");
    expect(await output("print(qqqqqq)")).not.toContain("Hint");
  });
});
