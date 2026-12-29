// Behavior tests for the parser and interpreter that don't fit neatly in an
// example file: the REPL's needs, input(), and edge cases.
import { describe, expect, it } from "vitest";
import { Interpreter, formatTestResults, repr, run, runTests } from "../src/index.js";
import { MAX_CALL_DEPTH, tooBigError } from "../src/interpreter.js";
import { parseSource } from "../src/parser.js";
import { MemoryHost, NEVER_REACHED, runToText } from "./run.js";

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
    expect(await output(`print(true or 1) ${NEVER_REACHED}`)).toBe("true\n");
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
    expect(await output("use math")).toContain("use can't get 'math' by its name yet");
  });

  it("makes a range used as a value into a List", async () => {
    expect(await output("print(1 to 3)")).toBe("[1, 2, 3]\n");
    expect(await output("print(1 until 3)")).toBe("[1, 2]\n");
    expect(await output("print(3 to 1)")).toBe("[]\n");
    expect(await output("print(-2 to 0)")).toBe("[-2, -1, 0]\n");
    expect(await output("print((1 to 3) == [1, 2, 3])")).toBe("true\n");
    expect(await output("var r = 1 to 2\nr.add(9)\nprint(r)")).toBe("[1, 2, 9]\n");
    expect(await output("let r = 1.5 to 3")).toContain(
      "A range needs whole numbers (Int), but this is a Decimal (1.5)",
    );
  });

  it("refuses to make a List from a range of more than a million numbers", async () => {
    expect(await output("print((1 to 1_000_000).length)")).toBe("1000000\n");
    expect(await output("print((0 until 1_000_000).length)")).toBe("1000000\n");
    const tooBig = await output("let r = 1 to 1_000_001");
    expect(tooBig).toContain("This range has 1,000,001 numbers, too many to make into a List (the most is 1,000,000).");
    expect(tooBig).toContain("use it in a for loop");
    expect(await output("var n = 0\nfor i in 1 to 1_000_001 { n = i }\nprint(n)")).toBe("1000001\n");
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
      "A for loop can go through a List, a Map or a range, but this is a String",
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
    expect(unknown).toContain("read .length");
    expect(await output('print("abc".colour)')).toContain("String values have: length, is_empty.");
    expect(await output("print([1].ad)")).toContain("Did you mean 'add'?");
  });

  it("gives the first and last items of a list, or none when it's empty", async () => {
    expect(await output("let xs = [1, 2, 3]\nprint(xs.first)\nprint(xs.last)")).toBe("1\n3\n");
    expect(await output("print([7].first == [7].last)")).toBe("true\n");
    expect(await output("print([].first)\nprint([].last ?? 0)")).toBe("none\n0\n");
    expect(await output('print("abc".first)')).toContain("Unknown property 'first' on a String.");
    expect(await output("print([1].first())")).toContain("'first' is a property, not a method.");
    // A record's own field called first is still its field.
    expect(await output('type Name { first, last }\nprint(Name("Ana", "Lee").last)')).toBe("Lee\n");
  });

  it("changes what's inside the first or last item in place, but only in a var", async () => {
    const change = "g.first.add(9)\ng.last[1] = 7\nprint(g)";
    expect(await output(`var g = [[1], [2]]\n${change}`)).toBe("[[1, 9], [7]]\n");
    expect(await output(`let g = [[1], [2]]\n${change}`)).toContain("'g' was made with let");
    expect(await output("var g = [[1]]\nvar row = g.first\nrow.add(2)\nprint(g)")).toBe("[[1]]\n");
    expect(await output("type T { n }\nvar ts = [T(1)]\nts.last.n = 5\nprint(ts)")).toBe("[T(n: 5)]\n");
    expect(await output("var g = [1]\ng.first = 2")).toContain("Hint: Change an item by its position: items[1] = …");
    expect(await output("var g = [1]\ng.last = 2")).toContain("Hint: Change an item by its position: items[-1] = …");
    expect(await output("var g = [1]\ng.size = 2")).not.toContain("by its position");
    expect(await output("var g = 1\ng.first = 2")).not.toContain("by its position");
  });

  it("checks calls and methods", async () => {
    const notFunction = await output("let x = 1\nx(2)");
    expect(notFunction).toContain("'x' is an Int, not a function.");
    expect(notFunction).not.toContain("Hint");
    const unknown = await output("zzz()");
    expect(unknown).toContain("Unknown function 'zzz'.");
    expect(unknown).toContain("define a function, like greet(name) { … }, above the line that calls it.");
    expect(await output("(1)(2)")).toContain("An Int can't be called like a function.");
    expect(await output("var xs = [1]\nxs.add()")).toContain("add takes exactly one value, but got 0.");
    expect(await output("var xs = [1]\nxs.ad(2)")).toContain("Did you mean 'add'?");
    expect(await output("var xs = [1]\nxs.zebra()")).toContain("List methods: add, insert_at, remove_at.");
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
    expect(await output('print("abc"[1])')).toContain("Can only index a List or a Map, but this is a String.");
    expect(await output("var n = 1\nn[1] = 2")).toContain(
      "Can only change an item of a List or a Map, but this is an Int.",
    );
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
    expect(await output("print(null)")).toContain("Tide has no null");
    expect(await output("print(qqqqqq)")).not.toContain("Hint");
  });
});

describe("functions and closures", () => {
  it("gives back the last line, or none when there's nothing to give", async () => {
    expect(await output("f() {\n  let x = 1\n}\nprint(f())")).toBe("none\n");
    expect(await output("f() { }\nprint(f())")).toBe("none\n");
    expect(await output("f() {\n  return\n  1\n}\nprint(f())")).toBe("none\n");
  });

  it("leaves a loop with break, and a round with continue, in every kind of loop", async () => {
    for (const loop of ["for n in 1 to 9", "for n in [1, 2, 3, 4]", 'for k, n in ["a": 1, "b": 2, "c": 3, "d": 4]']) {
      const source = `${loop} {\n  if n == 1 { continue }\n  if n == 3 { break }\n  print(n)\n}\nprint("end")`;
      expect(await output(source), loop).toBe("2\nend\n");
    }
    const counted = (loop: string) =>
      `var n = 0\n${loop} {\n  n = n + 1\n  if n == 1 { continue }\n  if n == 3 { break }\n  print(n)\n}\nprint("end {n}")`;
    expect(await output(counted("repeat 9"))).toBe("2\nend 3\n");
    expect(await output(counted("while n < 9"))).toBe("2\nend 3\n");
  });

  it("break and continue belong to the innermost loop, and pass through blocks and else", async () => {
    expect(await output("for a in 1 to 2 {\n  while true { break }\n  print(a)\n}")).toBe("1\n2\n");
    const skip = 'for t in ["1", "x", "3"] {\n  let n = int(t) else { continue }\n  print(n)\n}';
    expect(await output(skip)).toBe("1\n3\n");
    // else catches failures only, so a break inside what it guards still leaves the loop.
    const inside = "for n in 1 to 3 {\n  let x = (if n == 2 { break } else { n }) else { 0 }\n  print(x)\n}";
    expect(await output(inside)).toBe("1\n");
    // The condition of a loop inside another belongs to the outer one.
    const condition = "for n in 1 to 3 {\n  while (if n == 2 { break } else { false }) { }\n  print(n)\n}";
    expect(await output(condition)).toBe("1\n");
  });

  it("inserts and takes out items at a position", async () => {
    const after = (change: string) => output(`var xs = [1, 2, 3]\nxs.${change}\nprint(xs)`);
    expect(await after("insert_at(1, 9)")).toBe("[9, 1, 2, 3]\n");
    expect(await after("insert_at(4, 9)")).toBe("[1, 2, 3, 9]\n");
    expect(await after("insert_at(-1, 9)")).toBe("[1, 2, 3, 9]\n");
    expect(await after("insert_at(-4, 9)")).toBe("[9, 1, 2, 3]\n");
    expect(await after("insert_at(item: 9, position: 2)")).toBe("[1, 9, 2, 3]\n");
    expect(await after("remove_at(1)")).toBe("[2, 3]\n");
    expect(await after("remove_at(-1)")).toBe("[1, 2]\n");
    expect(await after("remove_at(position: 2)")).toBe("[1, 3]\n");
    expect(
      await output("var g = [[1], [2]]\nvar row = [5]\ng.insert_at(1, row)\nrow.add(6)\ng[2].remove_at(1)\nprint(g)"),
    ).toBe("[[5], [], [2]]\n");
    expect(await output("var xs = []\nxs.insert_at(1, 1)\nprint(xs)")).toBe("[1]\n");
  });

  it("explains positions and values that insert_at and remove_at can't use", async () => {
    const after = (change: string, list = "[1, 2, 3]") => output(`var xs = ${list}\nxs.${change}`);
    expect(await after("insert_at(5, 9)")).toContain("Can't insert at position 5: the list has 3 items.");
    expect(await after("insert_at(5, 9)")).toContain("Hint: Use a position from 1 to 4.");
    expect(await after("insert_at(-3, 9)", "[1]")).toContain("Can't insert at position -3: the list has 1 item.");
    expect(await after("insert_at(2, 9)", "[]")).toContain("Hint: The list is empty, so use position 1.");
    expect(await after("insert_at(0, 9)")).toContain("There is no item 0.");
    expect(await after("remove_at(4)")).toContain("There is no item 4: the list has 3 items.");
    expect(await after('remove_at("a")')).toContain("A list position must be a whole number (Int)");
    expect(await after("insert_at(1)")).toContain("insert_at takes 2 values, but got 1.");
    expect(await after("insert_at(item: 1)")).toContain("insert_at is missing a value for 'position'.");
    expect(await after("insert_at(1, 2, 3)")).toContain("Hint: For example: items.insert_at(1, 4)");
    expect(await output("let xs = [1]\nxs.remove_at(1)")).toContain("'xs' was made with let");
    expect(await output('var xs: List[Int] = [1]\nxs.insert_at(1, "a")')).toContain("Each item in this List[Int]");
  });

  it("returns early from inside loops, and only from the innermost function", async () => {
    const source = [
      "first_big(items) {",
      "  for x in items {",
      "    if x > 10 { return x }",
      "  }",
      "  none",
      "}",
      "print(first_big([3, 30, 300]))",
      "print(first_big([1]))",
      "outer() {",
      "  let inner = () => { return 1 }",
      "  inner() + 1",
      "}",
      "print(outer())",
    ].join("\n");
    expect(await output(source)).toBe("30\nnone\n2\n");
  });

  it("ends the program at a return outside any function", async () => {
    // From inside a loop and an if, with or without a value: nothing after it runs.
    const source = ["for n in 1 to 5 {", "  if n == 3 { return n }", "  print(n)", "}", 'print("never")'].join("\n");
    expect(await output(source)).toBe("1\n2\n");
    expect(await output('print("a")\nreturn\nprint("b")')).toBe("a\n");
    // Ending early isn't an error: the run still succeeds.
    const result = await run("return 5", { host: new MemoryHost() });
    expect(result.ok && repr(result.value)).toBe("none");
  });

  it("lets functions call each other once both exist", async () => {
    const source = [
      "is_even(n) = if n == 0 { true } else { is_odd(n - 1) }",
      "is_odd(n) = if n == 0 { false } else { is_even(n - 1) }",
      "print(is_even(10))",
    ].join("\n");
    expect(await output(source)).toBe("true\n");
  });

  it("allows recursion exactly up to the limit", async () => {
    const deep = "deep(n) = if n == 1 { 1 } else { 1 + deep(n - 1) }\n";
    expect(await output(deep + `print(deep(${MAX_CALL_DEPTH}))`)).toBe(`${MAX_CALL_DEPTH}\n`);
    expect(await output(deep + `print(deep(${MAX_CALL_DEPTH + 1}))`)).toContain(
      "Too many function calls inside each other (more than 10,000).",
    );
  });

  it("stops runaway recursion even with no arguments to work out", async () => {
    expect(await output("f() = f()\nf()")).toContain("Too many function calls");
  });

  it("forgets the call depth after an error, so the REPL keeps working", async () => {
    const host = new MemoryHost();
    const interpreter = new Interpreter(host);
    await run("forever(n) = forever(n + 1)\nshort(n) = if n == 0 { 0 } else { short(n - 1) }", { host, interpreter });
    expect((await run("forever(1)", { host, interpreter })).ok).toBe(false);
    const result = await run(`short(${MAX_CALL_DEPTH - 1})`, { host, interpreter });
    expect(result.ok && repr(result.value)).toBe("0");
  });

  it("checks how many values a call passes", async () => {
    expect(await output("f() = 1\nf(1)")).toContain("'f' takes no values, but got 1.");
    expect(await output("f(a) = a\nf()")).toContain("'f' takes 1 value, but got 0.");
    const hint = await output("add(a, b) = a + b\nlet sum = add\nsum(1)");
    expect(hint).toContain("'sum' takes 2 values, but got 1.");
    expect(hint).toContain("Hint: It needs: add(a, b)");
    expect(await output("add(a, b) = a + b\nlet fs = [add]\nfs[1](1)")).toContain("'add' takes 2 values");
    const arrow = await output("(x => x)(1, 2)");
    expect(arrow).toContain("This function takes 1 value, but got 2.");
    expect(arrow).toContain("Hint: It needs: (x)");
  });

  it("calls whatever an expression gives, if it's a function", async () => {
    expect(await output("make() = x => x + 1\nprint(make()(1))")).toBe("2\n");
    expect(await output("print([n => n * 3][1](2))")).toBe("6\n");
  });

  it("lets a program's own names hide built-ins", async () => {
    expect(await output('input(question) = "pretend"\nprint(input("Name? "))')).toBe("pretend\n");
    expect(await output("let print = 5\nprint(1)")).toContain(
      "This 'print' hides the built-in print. Give it a different name.",
    );
  });

  it("suggests functions the program made", async () => {
    expect(await output("greet(n) = n\ngret(1)")).toContain("Did you mean 'greet'?");
  });

  it("lets functions change outer vars, and see later changes", async () => {
    const source = [
      "var level = 1",
      "show() = level",
      "level_up() { level = level + 1 }",
      "level_up()",
      "print(show())",
      "level = 10",
      "print(show())",
    ].join("\n");
    expect(await output(source)).toBe("2\n10\n");
  });

  it("shares a closure's variables between copies of the same function", async () => {
    const source = [
      "make_counter() {",
      "  var count = 0",
      "  () => {",
      "    count = count + 1",
      "    count",
      "  }",
      "}",
      "let a = make_counter()",
      "let b = a",
      "a()",
      "print(b())",
    ].join("\n");
    expect(await output(source)).toBe("2\n");
  });

  it("copies arguments and results, so nothing is shared by accident", async () => {
    // Without copying the result, `get().add(…)` would reach into `items`.
    const results = ["var items = [1]", "get() = items", "back() { return items }", "get().add(2)", "back().add(3)"];
    expect(await output([...results, "print(items)"].join("\n"))).toBe("[1]\n");
    const args = ["grow(xs) {", "  var mine = xs", "  mine.add(0)", "  mine", "}", "var first = [1]", "grow(first)"];
    expect(await output([...args, "print(first)"].join("\n"))).toBe("[1]\n");
  });

  it("explains what can't change, by how it was made", async () => {
    expect(await output("f(n) { n = 2 }\nf(1)")).toContain("'n' is a parameter, so it can't change.");
    const loop = await output("for x in [1] { x = 2 }");
    expect(loop).toContain("'x' is a loop variable, so it can't change.");
    expect(loop).toContain("var my_x = x");
    const fn = await output("f() = 1\nf = 2");
    expect(fn).toContain("'f' is a function, so it can't change.");
    expect(fn).toContain("Give the new value its own name.");
  });

  it("explains a name made twice, by how it was made first", async () => {
    expect(await output("var x = 1\nvar x = 2")).toContain("To change it, leave out var: x = …");
    expect(await output("f(n) { var n = n }\nf(1)")).toContain("It's a parameter.");
    expect(await output("for i in 1 to 2 { let i = 0 }")).toContain("It's the loop variable.");
    expect(await output("f() = 1\nf() = 2")).toContain("It's a function. Give one of them a different name.");
    expect(await output("let f = 1\nf() = 2")).toContain("'f' already exists in this block.");
  });

  it("lets the REPL redefine a function", async () => {
    const host = new MemoryHost();
    const interpreter = new Interpreter(host, { allowRedeclare: true });
    await run("f() = 1", { host, interpreter });
    await run("f() = 2", { host, interpreter });
    const result = await run("f()", { host, interpreter });
    expect(result.ok && repr(result.value)).toBe("2");
  });

  it("hints at calling a function used as a condition", async () => {
    expect(await output("ready() = true\nwhile ready { }")).toContain("call it with brackets: ready()");
    expect(await output("if [() => true][1] { }")).toContain("call it with brackets: f()");
  });
});

describe("named arguments and default values", () => {
  const resize = 'resize(img, width = 800, keep = true) = "{img} {width} {keep}"\n';

  it("fills parameters in order, then by name, then from defaults", async () => {
    expect(await output(resize + 'print(resize("a"))')).toBe("a 800 true\n");
    expect(await output(resize + 'print(resize("a", 5))')).toBe("a 5 true\n");
    expect(await output(resize + 'print(resize("a", keep: false))')).toBe("a 800 false\n");
    expect(await output(resize + 'print(resize(keep: false, img: "b", width: 1))')).toBe("b 1 false\n");
  });

  it("works out a default on every call, after the parameters before it", async () => {
    expect(await output("area(w, h = w) = w * h\nprint(area(3))\nprint(area(3, 2))")).toBe("9\n6\n");
    // A fresh default each call: changing one call's list never reaches the next.
    const fresh = "grow(items = []) {\n  var mine = items\n  mine.add(1)\n  mine\n}\nprint(grow())\nprint(grow())";
    expect(await output(fresh)).toBe("[1]\n[1]\n");
    // Defaults only run when they're needed.
    const noisy = 'loud() {\n  print("ran")\n  1\n}\nf(a = loud()) = a\nprint(f(2))';
    expect(await output(noisy)).toBe("2\n");
  });

  it("works with arrows and with functions stored in variables", async () => {
    expect(await output("let f = (a, b = 10) => a + b\nprint(f(1))\nprint(f(b: 2, a: 1))")).toBe("11\n3\n");
  });

  it("explains values that don't match the parameters", async () => {
    const unknown = await output(resize + 'resize("a", widht: 1)');
    expect(unknown).toContain("'resize' has no parameter named 'widht'.");
    expect(unknown).toContain("Did you mean 'width'?");
    expect(await output("f(a) = a\nf(zzz: 1)")).toContain("Hint: Its parameters: (a)");
    expect(await output("f(a) = a\nf(1, a: 2)")).toContain("'a' is given twice: once in order and once by name.");
    const missing = await output(resize + "resize(width: 1)");
    expect(missing).toContain("'resize' is missing a value for 'img'.");
    expect(missing).toContain("Hint: It needs: resize(img, width = …, keep = …)");
  });

  it("says how many values a function with defaults takes", async () => {
    expect(await output(resize + "resize()")).toContain("'resize' takes 1 to 3 values, but got 0.");
    expect(await output("f(a, b = 1) = a\nf(1, 2, 3)")).toContain("'f' takes 1 or 2 values, but got 3.");
    expect(await output("f(a = 1) = a\nf(1, 2)")).toContain("'f' takes up to 1 value, but got 2.");
  });

  it("lets built-ins and methods take values by name", async () => {
    expect(await output("print(value: 5)")).toBe("5\n");
    expect(await output('print(int(value: "7"))')).toBe("7\n");
    const host = new MemoryHost(["Ana"]);
    await run('print(input(prompt: "Name? "))', { host });
    expect(host.prompts).toEqual(["Name? "]);
    expect(await output("var items = []\nitems.add(item: 2)\nprint(items)")).toBe("[2]\n");
    const wrong = await output("print(text: 1)");
    expect(wrong).toContain("print has no parameter named 'text'.");
    expect(wrong).toContain("Hint: Its parameters: (value)");
    expect(await output('print("a", value: 1)')).toContain("'value' is given twice");
  });
});

it("uses a method as a step of a pipeline", async () => {
  expect(await output('var xs = [1]\n2 then xs.add()\nprint(xs)\nlet m = ["a": 1]\nprint("a" then m.has())')).toBe(
    "[1, 2]\ntrue\n",
  );
  const wrong = await output("let m = [:]\n1.5 then m.has()");
  expect(wrong).toContain("A map key must be a String or an Int");
  expect(wrong).toContain("  2 | 1.5 then m.has()\n    | ^^^");
});

describe("type annotations", () => {
  it("checks what's in a list or map with item types", async () => {
    expect(await output('let xs: List[Int] = [1, "2"]')).toContain(
      "'xs' should be a List[Int], but item 2 is a String (\"2\").",
    );
    expect(await output("let xs: List[List[Int]] = [[1], [2, true]]")).toContain(
      "'xs' should be a List[List[Int]], but item 2 of item 2 is a Bool (true).",
    );
    expect(await output("let m: Map[String, Int] = [1: 1]")).toContain("but a key is an Int (1).");
    expect(await output('let m: Map[String, Int] = ["a": "b"]')).toContain(
      '\'m\' should be a Map[String, Int], but the value for "a" is a String ("b").',
    );
    const missing = await output("let xs: List[Int]? = [none]");
    expect(missing).toContain("'xs' should be a List[Int] or none, but item 1 is none.");
    expect(missing).toContain("Hint: If it may be missing, add ? to its type: Int?");
    expect(await output("let xs: List[Int] = 5")).toContain("'xs' should be a List[Int], but this is an Int (5).");
    expect(await output("f(xs: List[Int], m: Map[String, Int?]) = 1\nf()")).toContain(
      "It needs: f(xs: List[Int], m: Map[String, Int?])",
    );
    expect(await output("let xs: List[Decimal?]? = [1, 2.5, none]\nlet ys: List[Int]? = none\nprint(xs)")).toBe(
      "[1, 2.5, none]\n",
    );
  });

  it("finds a misspelled item type, even for an empty list", async () => {
    expect(await output("type Item { name }\nlet xs: List[Itme] = []")).toContain("Unknown type 'Itme'.");
    expect(await output("let xs: List[List[Itme]] = []")).toContain("Unknown type 'Itme'.");
    expect(await output("type Item { name }\nlet xs: List[Item] = [Item(1)]\nprint(xs.length)")).toBe("1\n");
  });

  it("checks everything put in a list or map that says what it holds", async () => {
    const list = "var xs: List[Int] = [1]\n";
    expect(await output(`${list}xs.add("a")`)).toContain("Each item in this List[Int] should be an Int");
    expect(await output(`${list}xs[1] = "a"`)).toContain("Each item in this List[Int] should be an Int");
    expect(await output(`${list}xs.add(2)\nxs[1] = 5\nprint(xs)`)).toBe("[5, 2]\n");
    const map = 'var m: Map[String, Int] = ["a": 1]\n';
    expect(await output(`${map}m["b"] = "c"`)).toContain("Each value in this Map[String, Int] should be an Int");
    expect(await output(`${map}m[2] = 2`)).toContain("Each key in this Map[String, Int] should be a String");
    expect(await output(`${map}m["b"] = 2\nprint(m)`)).toBe('["a": 1, "b": 2]\n');
    // Lists inside them, whether they were there from the start or put in later.
    const grid = "var g: List[List[Int]] = [[1]]\ng.add([2])\n";
    expect(await output(`${grid}g[1].add("a")`)).toContain("Each item in this List[Int]");
    expect(await output(`${grid}g[2].add("a")`)).toContain("Each item in this List[Int]");
    expect(await output('var m: Map[String, List[Int]] = ["a": [1]]\nm["a"].add("b")')).toContain("Each item in this");
    // After the var is changed as a whole, too.
    expect(await output(`${list}xs = [2]\nxs.add("a")`)).toContain("Each item in this List[Int]");
  });

  it("keeps a field's item type with its record, and a variable's with the variable", async () => {
    const type = "type Cart { items: List[Int] = [] }\nvar cart = Cart()\n";
    expect(await output(`${type}cart.items.add("a")`)).toContain("Each item in this List[Int]");
    expect(await output(`${type}var other = cart\nother.items.add("a")`)).toContain("Each item in this List[Int]");
    expect(await output(`${type}cart.items = [1]\ncart.items.add("a")`)).toContain("Each item in this List[Int]");
    expect(await output(`${type}var c = cart with { items: [1] }\nc.items.add("a")`)).toContain("Each item in this");
    // A copy in a var without a type may hold anything.
    expect(await output('let xs: List[Int] = [1]\nvar ys = xs\nys.add("a")\nprint(ys)')).toBe('[1, "a"]\n');
  });

  it("checks what a function gives back", async () => {
    const last = await output('f(): Int = "a"\nf()');
    expect(last).toContain("'f' should give an Int, but this is a String (\"a\").");
    expect(last).toContain('  1 | f(): Int = "a"\n    |            ^^^');
    expect(last).toContain("'f' was called from line 2.");
    const early = await output('f(): Int {\n  if true { return "a" }\n  1\n}\nf()');
    expect(early).toContain('  2 |   if true { return "a" }\n    |             ^^^^^^^^^^');
    expect(await output("f(): Int { }\nf()")).toContain("'f' should give an Int, but this is none.");
    expect(await output("f(): List[Int] = [1, true]\nf()")).toContain(
      "'f' should give a List[Int], but item 2 is a Bool",
    );
    expect(await output("type T {\n  x\n  m(): Int = self.x\n}\nT(true).m()")).toContain("'m' should give an Int");
    expect(await output("f(): Int? = none\ng(): List[Int] = [1]\nprint(f())\nprint(g())")).toBe("none\n[1]\n");
  });

  it("accepts values of the right type", async () => {
    const source = [
      "let a: Int = 1",
      "let b: Decimal = 1.5",
      'let c: String = "hi"',
      "let d: Bool = true",
      "let e: List = [1]",
      "let f: Function = x => x",
      "print([a, b, c, d, e, f(1)])",
    ].join("\n");
    expect(await output(source)).toBe('[1, 1.5, "hi", true, [1], 1]\n');
  });

  it("lets a Decimal annotation take an Int, which stays an Int", async () => {
    expect(await output("let price: Decimal = 5\nprint(price)")).toBe("5\n");
    expect(await output("half(n: Decimal) = n / 2\nprint(half(3))")).toBe("1.5\n");
  });

  it("stops at a value of the wrong type, pointing at the value", async () => {
    const wrong = await output('let n: Int = "5"');
    expect(wrong).toContain("'n' should be an Int, but this is a String (\"5\").");
    expect(wrong).toContain("Hint: To turn text into a whole number, use int: int(…)");
    expect(wrong).toContain('  1 | let n: Int = "5"\n    |              ^^^');
    expect(await output("let s: String = 5")).toContain('To put a value inside text, use interpolation: "{…}"');
    const noHint = await output("let b: Bool = 1");
    expect(noHint).toContain("'b' should be a Bool, but this is an Int (1).");
    expect(noHint).not.toContain("Hint:");
    expect(await output("let d: Decimal = none")).toContain("'d' should be a Decimal, but this is none.");
  });

  it("checks every change to a var with a type", async () => {
    expect(await output("var count: Int = 0\ncount = count + 1\nprint(count)")).toBe("1\n");
    expect(await output('var count: Int = 0\ncount = "many"')).toContain("'count' should be an Int");
    // Without a type, a var can hold anything, as before.
    expect(await output('var x = 0\nx = "many"\nprint(x)')).toBe("many\n");
  });

  it("checks parameters, including values given by name and defaults", async () => {
    const add = "add(a: Int, b: Int) = a + b\n";
    expect(await output(add + "print(add(2, 3))")).toBe("5\n");
    const positional = await output(add + 'add(1, "2")');
    expect(positional).toContain("'b' should be an Int, but this is a String (\"2\").");
    expect(positional).toContain('add(1, "2")\n    |        ^^^');
    const named = await output(add + "add(1, b: true)");
    expect(named).toContain("'b' should be an Int, but this is a Bool (true).");
    expect(named).toContain("add(1, b: true)\n    |           ^^^^");
    const fallback = await output('f(a: Int = "x") = a\nf()');
    expect(fallback).toContain("'a' should be an Int");
    expect(fallback).toContain('f(a: Int = "x") = a\n    |            ^^^');
    expect(await output("let f = (x: List) => x\nf(1)")).toContain("'x' should be a List, but this is an Int (1).");
    expect(await output("f(a: Int) = a\nf(1.5)")).toContain("Hint: It needs");
  });

  it("shows types in the hint about how to call a function", async () => {
    expect(await output("f(a: Int, b = 1) = a\nf()")).toContain("Hint: It needs: f(a: Int, b = …)");
  });
});

describe("int()", () => {
  it("turns text into a whole number", async () => {
    expect(await output('print(int("42") + 1)')).toBe("43\n");
    expect(await output('print(int(" -7 "))')).toBe("-7\n");
    expect(await output('print(int("+3"))')).toBe("3\n");
    expect(await output('print(int("1_000"))')).toBe("1000\n");
    expect(await output('print(int("99999999999999999999999"))')).toBe("99999999999999999999999\n");
  });

  it("drops the decimals of a Decimal and keeps an Int", async () => {
    expect(await output("print(int(4.9))")).toBe("4\n");
    expect(await output("print(int(-4.9))")).toBe("-4\n");
    expect(await output("print(int(-0.5))")).toBe("0\n");
    expect(await output("print(int(7))")).toBe("7\n");
  });

  it("explains text and values it can't turn into a whole number", async () => {
    const decimalText = await output('int("4.5")');
    expect(decimalText).toContain('int can\'t turn "4.5" into a whole number.');
    expect(decimalText).toContain("Whole numbers have no decimal point.");
    for (const text of ['"abc"', '""', '"1,000"', '"1__0"', '"4."']) {
      expect(await output(`int(${text})`), text).toContain(
        'Only digits can be turned into a whole number, like int("42").',
      );
    }
    const bool = await output("int(true)");
    expect(bool).toContain("int can't turn a Bool (true) into a whole number.");
    expect(bool).toContain('It takes text like "42" or a number like 4.5.');
    expect(await output("int()")).toContain("int takes 1 value, but got 0.");
    expect(await output("int(1, 2)")).toContain("int takes 1 value, but got 2.");
  });
});

describe("names JavaScript objects have built in", () => {
  // Tide looks names up in Maps, never in plain objects, which would also
  // answer to `constructor`, `toString` and `__proto__` (an Internal error
  // or a strange value instead of a friendly message).
  it("treats them like any other unknown name", async () => {
    expect(await output("toString()")).toContain("Unknown function 'toString'.");
    expect(await output("constructor(1)")).toContain("Unknown function 'constructor'.");
    expect(await output("print(hasOwnProperty)")).toContain("Unknown name 'hasOwnProperty'.");
    expect(await output("print([1].constructor)")).toContain("Unknown property 'constructor' on a List.");
    expect(await output('print("a".__proto__)')).toContain("Unknown property '__proto__' on a String.");
    expect(await output("[1].toString()")).toContain("Unknown method 'toString' on a List.");
    expect(await output("let x: Constructor = 1")).toContain("Unknown type 'Constructor'.");
  });

  it("lets a program use them as its own names", async () => {
    expect(await output("constructor(x) = x * 2\nprint(constructor(4))")).toBe("8\n");
    expect(await output("let toString = 1\nprint(toString)")).toBe("1\n");
  });
});

describe("programs that ask for more than the computer can give", () => {
  it("reports JavaScript running out of stack as a friendly error at the statement", async () => {
    // Really overflowing the stack (a list nested about 10,000 deep, say)
    // takes seconds, so a host whose print overflows stands in for it.
    class OverflowingHost extends MemoryHost {
      print(): void {
        throw new RangeError("Maximum call stack size exceeded");
      }
    }
    const result = await run('let a = 1\nif true {\n  print("deep")\n}', { host: new OverflowingHost() });
    expect(result.ok).toBe(false);
    const message = result.ok ? "" : result.message;
    expect(message).toContain("Error E219 on line 3, column 3");
    expect(message).toContain("This goes too deep for Tide to follow.");
    expect(message).toContain("like a list inside a list inside a list");
  });

  it("turns JavaScript's size limits into friendly errors, and passes other RangeErrors on", () => {
    const span = { line: 2, column: 1, length: 5 };
    const number = tooBigError(new RangeError("Maximum BigInt size exceeded"), span);
    expect(number).toMatchObject({ message: "This number is too big for Tide to work with.", span });
    const text = tooBigError(new RangeError("Invalid string length"), span);
    expect(text).toMatchObject({ message: "This text is too long for Tide to work with.", span });
    const other = new RangeError("Something else");
    expect(tooBigError(other, span)).toBe(other);
  });
});

describe("then pipelines", () => {
  it("passes the value on the left in as the first value of each step", async () => {
    expect(await output('print("  Sea Glass  " then trim then lower then split(" "))')).toBe('["sea", "glass"]\n');
    expect(await output("print([3, 1, 2] then sort then map(x => x * 10) then sum)")).toBe("60\n");
    // A step can be a function made in Tide, an arrow, or any expression giving a function.
    expect(await output("double(n) = n * 2\nadd(a, b) = a + b\nprint(4 then double then add(1))")).toBe("9\n");
    expect(await output("print(5 then x => x * 2)")).toBe("10\n");
    expect(await output("let steps = [x => x + 1]\nprint(1 then steps[1])")).toBe("2\n");
    // Named values still go by name; the piped value fills the first place.
    expect(await output('print("a-b" then split(by: "-"))')).toBe('["a", "b"]\n');
  });

  it("reads top to bottom over several lines", async () => {
    const source = ['let lengths = "one two three"', "  then split", "  then map(w => w.length)", "print(lengths)"];
    expect(await output(source.join("\n"))).toBe("[3, 3, 5]\n");
  });

  it("takes everything on its left as the value", async () => {
    expect(await output('print("a" + "b" then upper)')).toBe("AB\n");
  });

  it("explains a step that isn't a function, or a count that includes the piped value", async () => {
    expect(await output("print(5 then 3)")).toContain("then needs a function after it, but this is an Int (3).");
    const count = await output('print("a,b" then split(",", "x"))');
    expect(count).toContain("split takes 1 or 2 values, but got 3.");
    expect(count).toContain("then passes the value on its left in as the first value");
    const own = await output("add(a, b) = a + b\nprint(1 then add(2, 3))");
    expect(own).toContain("'add' takes 2 values, but got 3.");
    expect(own).toContain("then passes the value on its left in as the first value");
    // A step that isn't written as a name is still named by its function.
    expect(await output("add(a, b) = a + b\nlet steps = [add]\nprint(1 then steps[1])")).toContain(
      "'add' takes 2 values, but got 1.",
    );
    // Without a pipeline, the hint shows how to call the function instead.
    expect(await output("add(a, b) = a + b\nadd(1, 2, 3)")).toContain("It needs: add(a, b)");
  });
});

describe("match", () => {
  const grade = ["grade(score) = match score {", '  90 to 100 => "A"', '  80 until 90 => "B"', '  _ => "C"', "}"];

  it("gives the value of the first case that fits", async () => {
    const source = [
      ...grade,
      "print(grade(100))",
      "print(grade(80))",
      "print(grade(89.5))",
      "print(grade(90))",
      "print(grade(5))",
    ];
    expect(await output(source.join("\n"))).toBe("A\nB\nB\nA\nC\n");
  });

  it("compares other patterns with ==, so different types never fit", async () => {
    const source = [
      "check(x) = match x {",
      '  "1" => "text"',
      '  1 to 3 => "small number"',
      '  [1, 2] => "list"',
      '  none => "nothing"',
      '  _ => "other"',
      "}",
      'for v in ["1", 2, 2.5, [1, 2], none, "z"] { print(check(v)) }',
    ];
    expect(await output(source.join("\n"))).toBe("text\nsmall number\nsmall number\nlist\nnothing\nother\n");
  });

  it("runs only the case that fits, and only works out the patterns it needs", async () => {
    const source = [
      'loud(x) {\n  print("checked {x}")\n  x\n}',
      "match 2 {",
      '  loud(1), loud(2) => print("two")',
      '  loud(3) => print("three")',
      "}",
    ];
    expect(await output(source.join("\n"))).toBe("checked 1\nchecked 2\ntwo\n");
  });

  it("stops with an error when no case fits", async () => {
    const text = await output('match "x" {\n  "y" => 1\n}');
    expect(text).toContain('No case in this match fits a String ("x").');
    expect(text).toContain("Hint: Add a last case with _ to catch everything else: _ => …");
    expect(await output("match 1 {\n  1.5 to 2 => 0\n}")).toContain("A range needs whole numbers (Int)");
  });
});

describe("match cases that take a record apart", () => {
  const types = "type Circle { radius }\ntype Rect { width, height }\n";

  it("fits a record of that type, and names its fields in order or by name", async () => {
    const area = "area(s) = match s {\n  Circle(r) => r * r\n  Rect(height: h, width: w) => w - h\n  _ => none\n}\n";
    const source = `${types}${area}for s in [Circle(3), Rect(5, 2), 7, none, "Circle", Circle] { print(area(s)) }`;
    expect(await output(source)).toBe("9\n3\nnone\nnone\nnone\nnone\n");
  });

  it("checks fields against values, ranges, _ and records inside", async () => {
    const source = `${types}f(s) = match s {
  Circle(0), Circle(-1) => "dot"
  Circle(1 to 5) => "small"
  Circle(Rect(_, 2)) => "holds a low one"
  Circle(Circle(Circle(deep))) => "deep {deep}"
  Circle() => "circle"
  Rect(none) => "no width"
  Rect(a, b) => "{a} by {b}"
}
let all = [Circle(0), Circle(-1), Circle(2.5), Circle(Rect(1, 2)), Circle(Rect(1, 3)), Circle(Circle(Circle("x"))), Rect(none, 1), Rect(1, none)]
for s in all { print(f(s)) }`;
    expect(await output(source)).toBe("dot\ndot\nsmall\nholds a low one\ncircle\ndeep x\nno width\n1 by none\n");
  });

  it("names a field even when a variable has that name already", async () => {
    const source = `${types}let limit = 1\nmatch Circle(5) { Circle(limit) => print(limit) }\nprint(limit)`;
    expect(await output(source)).toBe("5\n1\n");
  });

  it("gives copies that can't change", async () => {
    const start = `${types}var c = Circle([1])\n`;
    const kept = "match c {\n  Circle(items) => {\n    c.radius.add(2)\n    print(items)\n  }\n}";
    expect(await output(start + kept)).toBe("[1]\n");
    const changed = await output(`${start}match c { Circle(items) => { items.add(2) } }`);
    expect(changed).toContain("Error E204");
    expect(changed).toContain("'items' is a name made by a case, so it can't change.");
    expect(changed).toContain("var my_items = items");
    const again = await output(`${start}match c { Circle(items) => { let items = 2 } }`);
    expect(again).toContain("Error E215");
    expect(again).toContain("The case names it.");
  });

  it("starts afresh for each part of a case, so half a fit names nothing", async () => {
    const source = `${types}match Rect(1, 2) { Rect(n, 9), Rect(9, n), Rect(_, n) => print(n) }`;
    expect(await output(source)).toBe("2\n");
  });

  it("tells types with the same fields apart, and takes apart a Response", async () => {
    const source = `${types}type Disc { radius }\nprint(match Disc(1) {\n  Circle(r) => "circle"\n  Disc(r) => "disc"\n})`;
    expect(await output(source)).toBe("disc\n");
    const page = 'match 5 {\n  Response(status: 200) => print("page")\n  _ => print("no page")\n}';
    expect(await output(page)).toBe("no page\n");
  });

  it("explains a case that doesn't fit its type", async () => {
    const error = async (pattern: string, type = types) =>
      output(`${type}match Circle(1) {\n  ${pattern} => 1\n  _ => 2\n}`);
    expect(await error("Circle(a, b)")).toContain("Error E208 on line 4, column 3");
    expect(await error("Circle(a, b)")).toContain("Circle has 1 field, but this case has 2.");
    expect(await error("Rect(a, b, c)")).toContain("Rect has 2 fields, but this case has 3.");
    expect(await error("Rect(a, b, c)")).toContain("Its fields: width, height.");
    const empty = await error("Empty(a)", "type Circle { radius }\ntype Empty { }\n");
    expect(empty).toContain("Empty has no fields, but this case has 1.");
    expect(empty).toContain("To check for any Empty, write Empty()");
    expect(await error("Circle(radios: r)")).toContain("Did you mean 'radius'?");
    expect(await error("Circle(a, radius: b)")).toContain("Error E209");
    expect(await error("Circel(a)")).toContain("Unknown type 'Circel'.");
    expect(await error("Circel(a)")).toContain("Did you mean 'Circle'?");
    expect(await error("Circle")).toContain("To check for any Circle, add brackets: Circle() => …");
  });

  it("still compares with a type when that's what the value is", async () => {
    expect(
      await output(`${types}let t = Rect\nmatch t {\n  Circle => print("c")\n  Rect => print("r")\n  _ => none\n}`),
    ).toBe("r\n");
  });
});

describe("maps", () => {
  it("looks values up by key, giving none for a missing key", async () => {
    const source = ['let ages = ["Sam": 30, "Ana": 28]', 'print(ages["Ana"])', 'print(ages["Kim"])', "print(ages[1])"];
    expect(await output(source.join("\n"))).toBe("28\nnone\nnone\n");
    // Int keys and String keys stay apart, even when they look alike.
    expect(await output('let m = [1: "one", "1": "text"]\nprint(m[1])\nprint(m["1"])')).toBe("one\ntext\n");
  });

  it("adds, changes and removes entries in a var map, keeping their order", async () => {
    const source = [
      'var ages = ["Sam": 30, "Ana": 28]',
      'ages["Kim"] = 41',
      'ages["Sam"] = 31',
      'ages.remove("Ana")',
      'ages.remove("Nobody")',
      "print(ages)",
    ];
    expect(await output(source.join("\n"))).toBe('["Sam": 31, "Kim": 41]\n');
    expect(await output('let ages = ["Sam": 30]\nages["Kim"] = 41')).toContain("'ages' was made with let");
    expect(await output('let ages = ["Sam": 30]\nages.remove("Sam")')).toContain("'ages' was made with let");
  });

  it("answers questions about itself", async () => {
    const source = [
      'let ages = ["Sam": 30, "Ana": 28]',
      "print(ages.length)",
      "print(ages.is_empty)",
      "print([:].is_empty)",
      "print([:])",
      "print(ages.keys)",
      "print(ages.values)",
      'print(ages.has("Sam"))',
      'print(ages.has(key: "Kim"))',
    ];
    expect(await output(source.join("\n"))).toBe('2\nfalse\ntrue\n[:]\n["Sam", "Ana"]\n[30, 28]\ntrue\nfalse\n');
  });

  it("loops over keys, or keys and values", async () => {
    const source = [
      'let ages = ["Sam": 30, "Ana": 28]',
      'for name, age in ages { print("{name}: {age}") }',
      "for name in ages { print(name) }",
    ];
    expect(await output(source.join("\n"))).toBe("Sam: 30\nAna: 28\nSam\nAna\n");
  });

  it("behaves like a copy and compares by value", async () => {
    const source = [
      'var a = ["x": [1]]',
      "var b = a",
      'b["x"].add(2)',
      'b["y"] = [3]',
      "print(a)",
      "print(b)",
      'print(["a": 1, "b": 2] == ["b": 2, "a": 1])',
      'print(["a": 1] == ["a": 2])',
      'print(["a": 1] == ["b": 1])',
      'print(["a": 1] == ["a": 1, "b": 2])',
      'print(["a": 1] == [1])',
    ];
    expect(await output(source.join("\n"))).toBe(
      '["x": [1]]\n["x": [1, 2], "y": [3]]\ntrue\nfalse\nfalse\nfalse\nfalse\n',
    );
    // The lists from .keys and .values are copies too.
    expect(await output('var m = ["a": [1]]\nvar v = m.values\nv[1].add(2)\nprint(m)')).toBe('["a": [1]]\n');
  });

  it("explains keys that can't be used", async () => {
    expect(await output("let m = [[1]: 2]")).toContain("A map key must be a String or an Int, but this is a List.");
    expect(await output('let m = ["a": 1]\nprint(m[1.5])')).toContain(
      "A map key must be a String or an Int, but this is a Decimal (1.5).",
    );
    expect(await output('var m = ["a": 1]\nm[true] = 2')).toContain("A map key must be a String or an Int");
    expect(await output('let m = ["a": 1]\nm.has(none)')).toContain("A map key must be a String or an Int");
    expect(await output('let m = ["a": 1, "b": 2, "a": 3]')).toContain('"a" is in this map twice.');
    expect(await output('let m = ["a": 1]\nm.has()')).toContain("has takes exactly one value, but got 0.");
    expect(await output('let m = ["a": 1]\nm.shuffle()')).toContain("Map methods: has, remove.");
    expect(await output('let m = ["a": 1]\nprint(m.size)')).toContain("read .length");
    expect(await output('let m = ["a": 1]\nprint(m.colour)')).toContain(
      "Map values have: length, is_empty, keys, values.",
    );
  });
});

describe("missing values: ?? and optional types", () => {
  it("gives a fallback for none, and works out the fallback only when needed", async () => {
    expect(await output('let ages = ["Sam": 30]\nprint(ages["Kim"] ?? 0)\nprint(ages["Sam"] ?? 0)')).toBe("0\n30\n");
    expect(await output('loud() {\n  print("worked out")\n  1\n}\nprint(5 ?? loud())')).toBe("5\n");
    expect(await output("print(none ?? none ?? 3)")).toBe("3\n");
    // false and 0 are values, not missing ones.
    expect(await output("print(false ?? true)\nprint(0 ?? 1)")).toBe("false\n0\n");
  });

  it("lets an optional type hold none, and explains none where a value is needed", async () => {
    const source = [
      "var nick: String? = none",
      'nick = "Sammy"',
      "nick = none",
      'greet(title: String? = none) = title ?? "friend"',
      "print(greet())",
      "print(nick)",
    ];
    expect(await output(source.join("\n"))).toBe("friend\nnone\n");
    const plain = await output("var nick: String = none");
    expect(plain).toContain("'nick' should be a String, but this is none.");
    expect(plain).toContain("Hint: If it may be missing, add ? to its type: String?");
    expect(await output('var n: Int? = 1\nn = "a"')).toContain("'n' should be an Int or none, but this is a String");
    expect(await output('let m: Map = ["a": 1]\nprint(m)')).toBe('["a": 1]\n');
    expect(await output("let m: Map = [1]")).toContain("'m' should be a Map, but this is a List.");
    expect(await output("f(x: Int?) = x\nf()")).toContain("It needs: f(x: Int?)");
  });

  it("points at ?? when none turns up where a value is needed", async () => {
    const add = await output('let ages = ["Sam": 30]\nprint(ages["Kim"] + 1)');
    expect(add).toContain("Can't add none and an Int.");
    expect(add).toContain("Hint: none means there's no value here. To use a fallback when a value is missing, use ??");
    expect(await output("print(none < 1)")).toContain("use ??");
    expect(await output("print(none.length)")).toContain("use ??");
    expect(await output("print(none[1])")).toContain("use ??");
  });
});

describe("types and records", () => {
  const item = "type Item { name: String, price, qty: Int = 1 }";

  it("makes records by name or in order, with defaults", async () => {
    const source = [
      item,
      'print(Item(name: "Tea", price: 3))',
      'print(Item("Cake", 5, 2))',
      'print(Item(price: 1, name: "Bun").qty)',
    ];
    expect(await output(source.join("\n"))).toBe(
      'Item(name: "Tea", price: 3, qty: 1)\nItem(name: "Cake", price: 5, qty: 2)\n1\n',
    );
    // Defaults can use the fields before them, and are worked out each time.
    expect(await output("type Box { w, h = w }\nprint(Box(3))")).toBe("Box(w: 3, h: 3)\n");
    expect(await output("type Empty { }\nprint(Empty())")).toBe("Empty()\n");
  });

  it("checks what a record is given, like a call", async () => {
    expect(await output(`${item}\nItem(name: "Tea")`)).toContain("'Item' is missing a value for 'price'.");
    expect(await output(`${item}\nItem(name: "Tea")`)).toContain("It needs: Item(name: String, price, qty: Int = …)");
    expect(await output(`${item}\nItem("a", 1, 2, 3)`)).toContain("'Item' takes 2 or 3 values, but got 4.");
    expect(await output(`${item}\nItem(name: 5, price: 1)`)).toContain(
      "'name' should be a String, but this is an Int (5).",
    );
    expect(await output(`${item}\nItem(nme: "a", price: 1)`)).toContain("Did you mean 'name'?");
  });

  it("reads and changes fields, and treats a record as a copy", async () => {
    const source = [
      item,
      'var a = Item(name: "Tea", price: 3)',
      "var b = a",
      "b.qty = 4",
      'b.name = "Green tea"',
      "print(a)",
      "print(b)",
      "print(b.qty * b.price)",
    ];
    expect(await output(source.join("\n"))).toBe(
      'Item(name: "Tea", price: 3, qty: 1)\nItem(name: "Green tea", price: 3, qty: 4)\n12\n',
    );
    // Nested records change in place too, through their var.
    const nested = [
      "type Box { item }",
      `${item}`,
      'var box = Box(Item("Tea", 3))',
      "box.item.qty = 9",
      "print(box.item.qty)",
    ];
    expect(await output(nested.join("\n"))).toBe("9\n");
  });

  it("explains field mistakes", async () => {
    const make = `${item}\nvar tea = Item(name: "Tea", price: 3)`;
    expect(await output(`${make}\nprint(tea.nme)`)).toContain("Item has no field 'nme'.");
    expect(await output(`${make}\nprint(tea.nme)`)).toContain("Did you mean 'name'?");
    expect(await output(`${make}\nprint(tea.zzz)`)).toContain("Its fields: name, price, qty.");
    expect(await output("type Empty { }\nprint(Empty().x)")).toContain("Empty has no fields.");
    expect(await output(`${make}\ntea.qty = "two"`)).toContain("'qty' should be an Int, but this is a String");
    expect(await output(`${make}\ntea.zzz = 1`)).toContain("Item has no field 'zzz'.");
    expect(await output(`${item}\nlet tea = Item("Tea", 3)\ntea.qty = 2`)).toContain("'tea' was made with let");
    expect(await output("var xs = [1]\nxs.length = 3")).toContain(
      "Only the fields of a record can be changed with =, but this is a List.",
    );
  });

  it("runs methods with self, and calls functions kept in fields", async () => {
    const source = [
      "type Rect {",
      "  width, height",
      "  area() = self.width * self.height",
      "  scaled(by) = self with { width: self.width * by, height: self.height * by }",
      "  bigger_than(other) = self.area() > other.area()",
      "}",
      "let r = Rect(2, 3)",
      "print(r.area())",
      "print(r.scaled(2).area())",
      "print(r.bigger_than(Rect(1, 1)))",
      "print(r.scaled(by: 3))",
      "print(r then x => x.area())",
    ];
    expect(await output(source.join("\n"))).toBe("6\n24\ntrue\nRect(width: 6, height: 9)\n6\n");
    expect(
      await output('type Button { label, on_click }\nlet b = Button("Go", () => "clicked")\nprint(b.on_click())'),
    ).toBe("clicked\n");
  });

  it("explains method mistakes", async () => {
    const rect =
      "type Rect {\n  w, h\n  area() = self.w * self.h\n  grow() {\n    self.w = 9\n  }\n}\nlet r = Rect(2, 3)";
    expect(await output(`${rect}\nprint(r.area)`)).toContain("'area' is a method, so it needs brackets.");
    expect(await output(`${rect}\nprint(r.w())`)).toContain("'w' is a field, not a method.");
    expect(await output(`${rect}\nprint(r.aera())`)).toContain("Did you mean 'area'?");
    expect(await output(`${rect}\nprint(r.zzz())`)).toContain("Its methods: area, grow.");
    expect(await output("type P { x }\nP(1).zzz()")).toContain("P has no methods.");
    expect(await output(`${rect}\nr.area(1)`)).toContain("'area' takes no values, but got 1.");
    const grow = await output(`${rect}\nr.grow()`);
    expect(grow).toContain("self can't change inside a method.");
    expect(grow).toContain("self with { x: 5 }");
  });

  it("makes changed copies with with", async () => {
    const source = [
      item,
      'let tea = Item("Tea", 3)',
      "let two = tea with { qty: 2 }",
      "print(tea)",
      "print(two)",
      "print(tea == two)",
      'print(tea == Item("Tea", 3))',
    ];
    expect(await output(source.join("\n"))).toBe(
      'Item(name: "Tea", price: 3, qty: 1)\nItem(name: "Tea", price: 3, qty: 2)\nfalse\ntrue\n',
    );
    expect(await output(`${item}\nlet t = Item("Tea", 3) with { qty: "x" }`)).toContain("'qty' should be an Int");
    expect(await output(`${item}\nlet t = Item("Tea", 3) with { size: 2 }`)).toContain("Item has no field 'size'.");
    expect(await output("let t = [1] with { x: 2 }")).toContain(
      "with makes a changed copy of a record, but this is a List.",
    );
  });

  it("treats types as values that match by name", async () => {
    const source = [
      "type Item { name }",
      "type Product { name }",
      'print(Item("a") == Product("a"))',
      "print(Item)",
      "print(Item == Item)",
      'let i: Item = Item("a")',
      "let make = Item",
      'print(make("b"))',
      'print(map(["x", "y"], Item))',
    ];
    expect(await output(source.join("\n"))).toBe(
      'false\n<type Item>\ntrue\nItem(name: "b")\n[Item(name: "x"), Item(name: "y")]\n',
    );
    expect(await output('type Item { name }\ntype Product { name }\nlet p: Item = Product("a")')).toContain(
      "'p' should be an Item, but this is a Product.",
    );
    expect(await output("let x: Zebra = 1")).toContain("Unknown type 'Zebra'.");
    expect(await output("let x: Zebra = 1")).toContain("Make it with type, like: type Zebra { … }");
    expect(await output("let x: Strng = 1")).toContain("Did you mean 'String'?");
    expect(await output("type Item { name }\nlet x: Iteem = 1")).toContain("Did you mean 'Item'?");
    expect(await output("type Item { name }\nItem = 5")).toContain("'Item' is a type, so it can't change.");
    expect(await output("type Item { name }\ntype Item { x }")).toContain(
      "It's a type. Give one of them a different name.",
    );
  });
});

describe("errors as values: else err and fail", () => {
  it("handles an expected failure with the else block, whose last line is the value", async () => {
    const source = [
      'let n = int("abc") else err {',
      '  print("Oops: {err}")',
      "  0",
      "}",
      "print(n)",
      'print(int("7") else { 0 })',
    ];
    expect(await output(source.join("\n"))).toBe('Oops: int can\'t turn "abc" into a whole number.\n0\n7\n');
    expect(await output('print(decimal("x") else { 1.50 })')).toBe("1.50\n");
    expect(await output('print(input("? ") else err { err.message })')).toBe("input() found no more input to read.\n");
  });

  it("stops the program when nothing handles the failure", async () => {
    expect(await output('let n = int("abc")')).toContain('int can\'t turn "abc" into a whole number.');
    const end = await output('input("? ")');
    expect(end).toContain("input() found no more input to read.");
    expect(end).toContain('Hint: To handle it, add else: input("> ") else err { … }');
  });

  it("never catches a bug, only expected failures", async () => {
    expect(await output("let x = [1][5] else { 0 }")).toContain("There is no item 5");
    expect(await output("let x = int(true) else { 0 }")).toContain("int can't turn a Bool (true) into a whole number.");
    expect(await output("let x = (1 / 0) else { 0 }")).toContain("Can't divide by zero.");
  });

  it("catches failures from inside functions, and lets return leave through the block", async () => {
    const source = [
      "parse_age(text) {",
      "  let n = int(text)",
      '  if n < 0 { fail("An age can\'t be negative.") }',
      "  n",
      "}",
      'print(parse_age("12"))',
      'print(parse_age("-3") else err { "no: {err}" })',
      'print(parse_age("x") else err { "no: {err}" })',
      "safe(text) {",
      "  let n = int(text) else { return -1 }",
      "  n * 2",
      "}",
      'print(safe("4"))',
      'print(safe("four"))',
    ];
    expect(await output(source.join("\n"))).toBe(
      "12\nno: An age can't be negative.\nno: int can't turn \"x\" into a whole number.\n8\n-1\n",
    );
  });

  it("makes failures with fail, passing an error on keeps its message", async () => {
    expect(await output('fail("The cart is empty.")')).toContain("The cart is empty.");
    const passOn = 'check(t) = int(t) else err { fail(err) }\nprint(check("q") else err { err.message })';
    expect(await output(passOn)).toBe('int can\'t turn "q" into a whole number.\n');
    expect(await output("fail(5)")).toContain("fail needs a String for 'message', but this is an Int (5).");
    expect(await output("fail()")).toContain("fail takes 1 value, but got 0.");
  });

  it("keeps err as a value: shown as its message, compared by message, typed Error", async () => {
    const source = [
      'let a = int("x") else err { err }',
      'let b = int("x") else err { err }',
      "print(a)",
      "print([a])",
      "print(a == b)",
      'print(a == "x")',
      "let e: Error = a",
      "print(a.message.length > 0)",
    ];
    expect(await output(source.join("\n"))).toBe(
      'int can\'t turn "x" into a whole number.\n[<error: int can\'t turn "x" into a whole number.>]\ntrue\nfalse\ntrue\n',
    );
    expect(await output('let e = int("x") else err { err }\nprint(e + 1)')).toContain("Can't add an Error and an Int.");
    expect(await output('let e = int("x") else err { err }\nerr = 1')).toContain("Unknown name 'err'");
    expect(await output('int("x") else err {\n  err = 1\n}')).toContain("'err' was made with let");
  });
});

describe("test blocks and assert", () => {
  /** Runs a program's tests and gives back the report (or the program's error). */
  async function report(source: string): Promise<string> {
    const host = new MemoryHost();
    const result = await runTests(source, { host, fileName: "test.tide" });
    return [...host.output, result.ok ? result.report : result.message].join("\n");
  }

  it("skips tests when the program runs", async () => {
    expect(await output('print(1)\ntest "a" {\n  print("in a test")\n}\nprint(2)')).toBe("1\n2\n");
  });

  it("runs the program, then every test in order, with the program's names", async () => {
    const source = [
      "add(a, b) = a + b",
      'print("program")',
      'test "adds" {\n  print("first")\n  assert add(2, 3) == 5\n}',
      'test "subtracts" {\n  assert 5 - 3 == 2\n}',
    ].join("\n");
    expect(await report(source)).toBe('program\nfirst\n✅ "adds"\n✅ "subtracts"\n\nAll 2 tests pass.');
    expect(await report('test "one" {\n  assert true\n}')).toBe('✅ "one"\n\nThe test passes.');
  });

  it("finds tests after an early return, and lets return end a test", async () => {
    const source = ["let x = 1", "return", 'test "after return" {\n  if x == 1 { return }\n  assert false\n}'].join(
      "\n",
    );
    expect(await report(source)).toContain('✅ "after return"');
  });

  it("shows what a failing assert compared", async () => {
    const source = [
      "is_even(n) = n % 2 == 1",
      "let items = [1, 2]",
      'test "4 is even" {\n  assert is_even(4) == true\n}',
      'test "sizes" {\n  assert items.length == items[1] + 5\n}',
      'test "values" {\n  assert 1 == 2\n}',
      'test "pipes" {\n  assert (items then sum) != 3\n}',
      'test "words" {\n  assert "a" == "{items}"\n}',
      'test "plain" {\n  assert is_even(4)\n}',
    ].join("\n");
    const text = await report(source);
    expect(text).toContain(
      '❌ "4 is even"\n   Error E220 on line 4, column 3 in test.tide\n   assert is_even(4) == true, but is_even(4) gave false.\n\n     4 |   assert is_even(4) == true\n       |   ^^^^^^^^^^^^^^^^^^^^^^^^^\n',
    );
    expect(text).toContain("assert items.length == items[1] + 5, but items.length is 2 and items[1] + 5 is 6.");
    expect(text).toContain("assert 1 == 2, but it was false.");
    expect(text).toContain("assert (items then sum) != 3, but (items then sum) gave 3.");
    expect(text).toContain('assert "a" == "{items}", but "{items}" is "[1, 2]".');
    expect(text).toContain("assert is_even(4), but it was false.");
    expect(text).toMatch(/\n\n0 of 6 tests pass\.$/);
  });

  it("fails a test on any error, and keeps going", async () => {
    const source = ['test "bad" {\n  print([1][0])\n}', 'test "good" {\n  assert true\n}'].join("\n");
    const text = await report(source);
    expect(text).toContain('❌ "bad"\n   Error E205 on line 2');
    expect(text).toContain('✅ "good"\n\n1 of 2 tests pass.');
    expect(await report('test "only" {\n  assert false\n}')).toContain("0 of 1 test passes.");
  });

  it("doesn't repeat a value that's written out in the assert", async () => {
    const failing = async (check: string) =>
      /^assert .*$/m.exec(await output(`let n = 1\nlet items = [n]\nassert ${check}`))![0];
    expect(await failing('items == [2, -3.5, "a", [true, none]]')).toBe(
      'assert items == [2, -3.5, "a", [true, none]], but items is [1].',
    );
    expect(await failing("n == -1")).toBe("assert n == -1, but n is 1.");
    expect(await failing('["a": 1] == ["a": 2]')).toBe('assert ["a": 1] == ["a": 2], but it was false.');
    // These need working out, so what they are is worth saying.
    expect(await failing("items == [n + 1]")).toBe("assert items == [n + 1], but items is [1] and [n + 1] is [2].");
    expect(await failing('["a": n] == ["a": 2]')).toBe('assert ["a": n] == ["a": 2], but ["a": n] is ["a": 1].');
    expect(await failing('[n: 1] == ["a": 2]')).toBe('assert [n: 1] == ["a": 2], but [n: 1] is [1: 1].');
    expect(await failing("(not true) == true")).toBe("assert (not true) == true, but (not true) is false.");
    expect(await failing("n == -n")).toBe("assert n == -n, but n is 1 and -n is -1.");
  });

  it("explains an assert of something that isn't a Bool", async () => {
    const text = await output("assert 5");
    expect(text).toContain("What assert checks must be true or false, but this is an Int (5).");
    expect(await output("assert 1 == 1\nassert 2 < 1")).toContain("assert 2 < 1, but it was false.");
    expect(await output('assert 1 < "a"')).toContain("Can't compare");
  });

  it("reports a program error instead of running tests, and says when there are none", async () => {
    expect(await report('print(nope)\ntest "a" {\n  assert true\n}')).toContain("Unknown name 'nope'.");
    expect(await report("print(1)")).toBe(
      '1\nNo tests in test.tide. Add one like this:\n  test "adds numbers" { assert add(2, 3) == 5 }',
    );
    expect(formatTestResults([], "")).toContain("No tests in main.tide.");
  });

  it("says whether every test passed", async () => {
    const host = new MemoryHost();
    const passing = await runTests('test "a" {\n  assert true\n}', { host });
    const failing = await runTests('test "a" {\n  assert false\n}', { host });
    const none = await runTests("let x = 1", { host });
    expect([passing, failing, none].map((r) => r.ok && r.passed)).toEqual([true, false, false]);
  });

  it("passes on errors that aren't Tide's own", async () => {
    const interpreter = new Interpreter(new MemoryHost());
    const host = Object.assign(new MemoryHost(), {
      print: () => {
        throw new Error("broken host");
      },
    });
    const broken = new Interpreter(host);
    await broken.run(parseSource('test "a" {\n  print(1)\n}'));
    await expect(broken.runTests()).rejects.toThrow("broken host");
    expect(await interpreter.runTests()).toEqual([]);
  });
});

describe("tasks: start and together", () => {
  /** Runs a program on a fresh host, giving back what it printed (and any error) and how long the fake clock says it took. */
  async function timed(source: string) {
    const host = new MemoryHost();
    const result = await run(source, { host, fileName: "test.tide" });
    return { text: [...host.output, ...(result.ok ? [] : [result.message])].join("\n"), ms: host.now };
  }
  const slow = 'slow(name, s) {\n  wait(s)\n  print("{name} done")\n  name\n}';

  it("starts work in the background, and .result waits for it", async () => {
    const source = [
      slow,
      'let a = start slow("a", 2)',
      'let b = start slow("b", 1)',
      "print(a)",
      'print("{a.result} {b.result}")',
      "print(a)",
    ];
    expect(await timed(source.join("\n"))).toEqual({
      text: "<task: running>\nb done\na done\na b\n<task: done>",
      ms: 2000,
    });
  });

  it("works out the call's values at the start, and copies the result", async () => {
    const source = [
      "copy(xs) = xs",
      "var n = 1",
      "var items = [1]",
      "let t = start copy([n, items])",
      "n = 2",
      "items.add(5)",
      "var got = t.result",
      "got[2].add(9)",
      "print(got)",
      "print(t.result)",
    ];
    expect((await timed(source.join("\n"))).text).toBe("[1, [1, 9]]\n[1, [1]]");
  });

  it("starts methods, built-ins and functions kept in values", async () => {
    const source = [
      "type Rect {\n  w, h\n  area() = self.w * self.h\n}",
      "let r = Rect(2, 3)",
      "let fns = [x => x * 2]",
      "print((start r.area()).result)",
      'print((start upper("hi")).result)',
      "print((start fns[1](4)).result)",
      "let t: Task = start r.area()",
      "print(t == t)",
      "print(t == start r.area())",
    ];
    expect((await timed(source.join("\n"))).text).toBe("6\nHI\n8\ntrue\nfalse");
  });

  it("lets a started method change its var, like any method call", async () => {
    expect((await timed("var xs = [1]\nlet t = start xs.add(2)\nt.result\nprint(xs)")).text).toBe("[1, 2]");
  });

  it("hands a task's failure to else err when .result is read", async () => {
    const source = ['let t = start int("x")', 'print(t.result else err { "caught: {err}" })'];
    expect((await timed(source.join("\n"))).text).toBe('caught: int can\'t turn "x" into a whole number.');
    // A bug in a task stops the program when its result is read.
    expect((await timed("f() = [1][0]\nlet t = start f()\nprint(t.result)")).text).toContain("Lists start at 1");
  });

  it("waits for unfinished tasks at the end, and reports a failure nobody read", async () => {
    expect(await timed(`${slow}\nstart slow("late", 5)\nprint("end of program")`)).toEqual({
      text: "end of program\nlate done",
      ms: 5000,
    });
    // Tasks started by tasks are waited for too.
    const nested = `${slow}\nouter() {\n  start slow("inner", 1)\n  "outer"\n}\nstart outer()`;
    expect((await timed(nested)).text).toBe("inner done");
    const lost = await timed('let t = start int("x")\nprint("still running")');
    expect(lost.text).toContain("still running\nError E223 on line 1");
    expect(lost.text).toContain('int can\'t turn "x" into a whole number.');
  });

  it("runs together loops at once, keeping the loop's order", async () => {
    const source = [
      "let times = [3, 1, 2]",
      "let out = together for t, n in times {",
      "  wait(t)",
      '  print("{n} finished")',
      "  t * 10",
      "}",
      "print(out)",
    ];
    expect(await timed(source.join("\n"))).toEqual({
      text: "2 finished\n3 finished\n1 finished\n[30, 10, 20]",
      ms: 3000,
    });
    expect((await timed("print(together for i in 1 to 3 { i * i })")).text).toBe("[1, 4, 9]");
    expect((await timed('print(together for k, v in ["a": 1] { "{k}{v}" })')).text).toBe('["a1"]');
    expect((await timed("print(together for x in [] { x })")).text).toBe("[]");
  });

  it("passes on a together loop's first failure in order, and refuses return", async () => {
    const source = [
      'let out = together for t in ["1", "x", "y"] {\n  int(t)\n} else err { err.message }',
      "print(out)",
    ];
    expect((await timed(source.join("\n"))).text).toBe('int can\'t turn "x" into a whole number.');
    // The others finish first, even when the failure came before they did.
    const rest =
      'let r = together for n in [1, 2] {\n  if n == 1 { fail("one") }\n  wait(1)\n  print("two")\n} else err { err.message }\nprint(r)';
    expect((await timed(rest)).text).toBe("two\none");
    const back = await timed("f() {\n  together for x in [1] {\n    return x\n  }\n}\nf()");
    expect(back.text).toContain("return can't be used inside together.");
    expect(back.text).toContain("Error E222 on line 3, column 5");
    expect((await timed("together for x in 5 { x }")).text).toContain("A for loop can go through a List");
  });

  it("lets only one task run at a time, so counting is never lost", async () => {
    const source = [
      "var count = 0",
      "bump() {",
      "  repeat 50 {",
      "    count = count + 1",
      "  }",
      "}",
      "let tasks = [start bump(), start bump(), start bump()]",
      "for t in tasks {",
      "  t.result",
      "}",
      "print(count)",
    ];
    expect((await timed(source.join("\n"))).text).toBe("150");
  });

  it("asks one question at a time: input pauses everything", async () => {
    const host = new MemoryHost(["Ana", "Sam"]);
    const source =
      'ask(q) = input(q)\nlet a = start ask("1? ")\nlet b = start ask("2? ")\nprint("{a.result} {b.result}")';
    await run(source, { host });
    expect(host.prompts).toEqual(["1? ", "2? "]);
    expect(host.output).toEqual(["Ana Sam"]);
  });

  it("drops tasks left from a program that stopped with an error", async () => {
    const host = new MemoryHost();
    const interpreter = new Interpreter(host, { allowRedeclare: true });
    const first = await run('f() = print("ran")\nstart f()\nprint(nope)', { host, interpreter });
    expect(first.ok).toBe(false);
    await run('print("next")', { host, interpreter });
    expect(host.output).toEqual(["next"]);
  });

  it("fails a test whose task failed unread, and waits for a test's tasks", async () => {
    const host = new MemoryHost();
    const source = [
      'slow() {\n  wait(1)\n  print("slow done")\n}',
      'test "lost" {\n  start int("x")\n}',
      'test "waits" {\n  start slow()\n}',
      'test "returns" {\n  start slow()\n  return\n}',
    ].join("\n");
    const result = await runTests(source, { host });
    expect(result.ok && result.report).toContain('❌ "lost"');
    expect(result.ok && result.report).toContain('✅ "waits"\n✅ "returns"\n\n2 of 3 tests pass.');
    expect(host.output).toEqual(["slow done", "slow done"]);
  });

  it("passes on Tide's own bugs from a task, without hiding them", async () => {
    const host = Object.assign(new MemoryHost(), {
      wait: async () => {
        throw new Error("broken clock");
      },
    });
    await expect(run("let t = start wait(1)\nt.result", { host })).rejects.toThrow("broken clock");
  });
});

describe("the calls that led to an error", () => {
  /** The "was called from" lines of the error a program stops with. */
  async function calls(source: string): Promise<string[]> {
    const text = await runToText(source, "test.tide");
    expect(text).toContain("Error E");
    return text.split("\n").filter((line) => line.includes("called from") || line.startsWith("…"));
  }

  it("lists them, innermost first", async () => {
    expect(await calls("a() = 1 / 0\nb() {\n  a()\n}\nb()")).toEqual([
      "'a' was called from line 3.",
      "'b' was called from line 5.",
    ]);
  });

  it("adds nothing outside functions, or when the call itself is wrong", async () => {
    expect(await calls("1 / 0")).toEqual([]);
    expect(await calls("f(x) = x\nf()")).toEqual([]);
    expect(await calls('f(x: Int) = x\nf("a")')).toEqual([]);
    // …but the function around a wrong call still counts.
    expect(await calls("f(x) = x\ng() = f()\ng()")).toEqual(["'g' was called from line 3."]);
  });

  it("names methods, functions given to map, and functions without a name", async () => {
    expect(await calls("type T {\n  n\n  half() = self.n / 0\n}\nT(1).half()")).toEqual([
      "'half' was called from line 5.",
    ]);
    expect(await calls("[1] then map(x => x / 0)")).toEqual(["The function given to map was called from line 1."]);
    expect(await calls("(x => x / 0)(1)")).toEqual(["A function without a name was called from line 1."]);
  });

  it("counts a default as part of the function or type it belongs to", async () => {
    expect(await calls("f(x = 1 / 0) = x\nf()")).toEqual(["'f' was called from line 2."]);
    expect(await calls('f(x: Int = "a") = x\nf()')).toEqual(["'f' was called from line 2."]);
    expect(await calls("type T { n = 1 / 0 }\nT()")).toEqual(["'T' was called from line 2."]);
  });

  it("cuts a long list in the middle", async () => {
    // Two functions calling each other, so no two calls in a row are the same.
    const pingPong = (n: number) =>
      `ping(n) = if n == 0 { 1 / 0 } else { pong(n - 1) }\npong(n) = if n == 0 { 1 / 0 } else { ping(n - 1) }\nping(${n})`;
    expect(await calls(pingPong(9))).toHaveLength(10);
    const long = await calls(pingPong(2_000));
    expect(long).toHaveLength(10);
    expect(long[6]).toBe("… 1,992 more calls …");
    expect(long[9]).toBe("'ping' was called from line 3.");
  });

  it("keeps each reader of a failed task's calls apart", async () => {
    const source = (last: string) =>
      `work() = ${last}\nlet t = start work()\nread() = t.result\nlet first = read() else { 0 }\nread()`;
    expect(await calls(source('fail("no")'))).toEqual([
      "'work' was called from line 2.",
      "'read' was called from line 5.",
    ]);
    expect(await calls("work() = 1 / 0\nlet t = start work()\nread() = t.result\nread()")).toEqual([
      "'work' was called from line 2.",
      "'read' was called from line 4.",
    ]);
  });

  it("leaves a bug in Tide itself alone", async () => {
    const host = Object.assign(new MemoryHost(), {
      print: () => {
        throw new Error("a bug");
      },
    });
    await expect(run('f() = print("hi")\nf()', { host })).rejects.toThrow("a bug");
  });

  it("shows them under a failing test", async () => {
    const text = await runToText('a(n) = 1 / n\ntest "t" { a(0) }', "test.tide", [], true);
    expect(text).toContain("\n   'a' was called from line 2.\n");
  });
});
