// The type checker (src/checker.ts): what it finds before a program runs,
// and, just as important, when it stays quiet because it can't be sure.
//
// Its messages come from src/rules.ts, which the interpreter's tests cover,
// so these tests are about *finding*. For false alarms there's a much bigger
// test: runToText (tests/run.ts) checks every program the tests run.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BUILTINS } from "../src/builtins.js";
import { Interpreter, check, parseSource, readProgram, run, type Finding } from "../src/index.js";
import { typeName } from "../src/values.js";
import { MemoryFiles } from "../hosts/memory-files.js";
import { NodeFiles } from "../hosts/node-files.js";
import { EXAMPLES_DIR, MemoryHost, listExamples } from "./run.js";

const findings = (source: string, tests = false) => check(parseSource(source), { tests });
const shown = ({ error }: Finding) => `${error.span.line}: ${error.message}`;

/** Each mistake as "line: message". */
const found = (source: string, tests = false) =>
  findings(source, tests)
    .filter(({ kind }) => kind !== "warning")
    .map(shown);

/** Each warning, as "line: " and what would go wrong with none. */
const warned = (source: string) =>
  findings(source)
    .filter(({ kind }) => kind === "warning")
    .map((finding) => shown(finding).replace("A value here might be none, and that would stop the program: ", ""));

/** The lines with a mistake that keeps the program from starting. */
const stops = (source: string) =>
  findings(source)
    .filter(({ kind }) => kind === "stops")
    .map(({ error }) => error.span.line);

/** The message of a program's one mistake. */
const mistake = (source: string) => {
  const all = found(source);
  expect(all, source).toHaveLength(1);
  return all[0].replace(/^\d+: /, "");
};

const quiet = (source: string) => expect(findings(source).map(shown), source).toEqual([]);

describe("names", () => {
  it("finds a name nothing makes, wherever it is", () => {
    for (const source of [
      "print(nope)",
      'print("Hi, {nope}")',
      "[1, nope]",
      "let m = [1: nope]",
      "f() = nope",
      "let f = () => { nope }",
      "f(a = nope) = a",
      "type T { a = nope }",
      "type T { m() = nope }",
      "if true { } else { nope }",
      "while true { nope }",
      "match 1 { nope => 1 }",
      "match 1 { 1 => nope }",
      'int("1") else { nope }',
      "together for x in [1] { nope }",
      "nope then trim",
      "nope[1]",
      "nope.length",
      "start nope.go()",
      "nope.add(1)",
      "nope[1] = 2",
      "return nope",
      "none ?? nope",
      "nope to 3",
      "print(value: nope)",
    ]) {
      expect(mistake(source)).toBe("Unknown name 'nope'.");
    }
    expect(mistake("nope()")).toBe("Unknown function 'nope'.");
    expect(mistake("nope = 1")).toBe("Unknown name 'nope'.");
  });

  it("gives the same misspelled name once, but other mistakes each time", () => {
    expect(found("f() {\n  print(totl)\n  print(totl)\n}")).toEqual(["2: Unknown name 'totl'."]);
    // Where it stops the program matters more than where it's first used.
    expect(found("f() {\n  print(totl)\n}\nprint(totl)\nprint(totl)")).toEqual(["4: Unknown name 'totl'."]);
    expect(found('1 + "a"\n2 + "b"')).toHaveLength(2);
  });

  it("knows a name exists from the line that makes it to the end of its block", () => {
    expect(found("print(x)\nlet x = 1")).toEqual(["1: Unknown name 'x'."]);
    expect(found("if true { let x = 1 }\nprint(x)")).toEqual(["2: Unknown name 'x'."]);
    expect(mistake("f()\nf() = 1")).toBe("Unknown function 'f'.");
    expect(mistake("let x = 1\nlet x = 2")).toBe("'x' already exists in this block.");
    expect(mistake("f(a) {\n  let a = 1\n}")).toBe("'a' already exists in this block.");
    quiet("let x = 1\nif true { let x = 2 }");
  });

  it("lets a function use names made after it", () => {
    quiet(
      "is_even(n) = if n == 0 { true } else { is_odd(n - 1) }\nis_odd(n) = if n == 0 { false } else { is_even(n - 1) }",
    );
    quiet("show() = print(total)\nlet total = 5\nshow()");
    quiet("f() {\n  g() = x\n  let x = 1\n  g()\n}");
  });

  it("finds changes to what can't change", () => {
    expect(mistake("let x = 1\nx = 2")).toContain("made with let");
    expect(mistake("f(a) { a = 1 }")).toContain("is a parameter");
    expect(mistake("for i in 1 to 3 { i = 1 }")).toContain("is a loop variable");
    expect(mistake("f() = 1\nf = 2")).toContain("is a function");
    expect(mistake("let xs = [1]\nxs[1] = 2")).toContain("made with let");
    expect(mistake("let xs = [1]\nxs.add(2)")).toContain("made with let");
    expect(mistake('let m = [:]\nm.remove("a")')).toContain("made with let");
    expect(mistake("type T {\n  x\n  m() { self.x = 1 }\n}")).toContain("self can't change");
    quiet('let m = [:]\nm.has("a")');
    quiet("var xs = [[1]]\nxs[1][1] = 2\nxs.add(1)");
    quiet("f() = [1]\nf().add(2)");
  });
});

describe("values", () => {
  it("finds operators given the wrong kinds", () => {
    expect(mistake('"5" + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('let total = 5\nprint("Total: " + total)')).toBe("Can't add a String and an Int.");
    expect(mistake("true < 1")).toBe("Can't compare a Bool and an Int with <.");
    expect(mistake("f(x) = [x] - 1")).toBe("Can't subtract a List and an Int.");
    expect(mistake('-"a"')).toBe("Can't make a String negative.");
    expect(mistake("let zero = 0\n1 / zero")).toBe("Can't divide by zero.");
    expect(mistake("none + 1")).toBe("Can't add none and an Int.");
    expect(mistake("f(a, b) = a / b + true")).toBe("Can't add a Decimal and a Bool.");
    quiet("f(a, b) = -a + b * 2 - (a ?? b)");
    quiet('1 == "1"\n[1] != none');
  });

  it("finds conditions that aren't true or false", () => {
    for (const source of ["if 1 { }", "while 1 { }", "not 1", "1 and true", "false or 1", "assert 1"]) {
      expect(mistake(source)).toContain("must be true or false, but this is an Int (1).");
    }
    expect(mistake("if [1].length { }")).toContain("but this is an Int.");
    expect(mistake("f() = true\nif f { }")).toContain("but this is a Function.");
    quiet("f(x) { if x and not x.ready { } }");
  });

  it("finds loops over what can't be looped over", () => {
    expect(mistake("for x in 5 { }")).toContain("A for loop can go through a List, a Map or a range");
    expect(mistake('for i in 1 to "3" { }')).toContain("A range needs whole numbers");
    expect(mistake("repeat 1.5 { }")).toContain("repeat needs a whole number");
    expect(mistake("repeat -1 { }")).toContain("repeat needs a whole number that isn't negative");
    quiet("f(xs, n) {\n  for x in xs { }\n  repeat n { }\n  1 to n\n}");
  });

  it("knows what loop variables hold when it can", () => {
    expect(mistake('for i in 1 to 3 { i + "a" }')).toBe("Can't add an Int and a String.");
    expect(mistake('for x, n in ["a"] { x + "a"\nn + "a" }')).toBe("Can't add an Int and a String.");
    expect(mistake('for k, v in ["a": 1] { v + 1\nk + true }')).toBe("Can't add a String and a Bool.");
    quiet('f(xs) { for a, b in xs { a + "x"\nb + "x" } }');
  });

  it("finds wrong positions and keys", () => {
    expect(mistake("[1][0]")).toBe("There is no item 0.");
    expect(mistake('[1]["a"]')).toContain("A list position must be a whole number");
    expect(mistake("var m = [:]\nm[1.5] = 1")).toContain("A map key must be a String or an Int");
    expect(mistake("[1.5: 1]")).toContain("A map key must be a String or an Int");
    expect(mistake("[:].has(true)")).toContain("A map key must be a String or an Int");
    expect(mistake("5[1]")).toContain("Can only index a List or a Map, but this is an Int.");
    expect(mistake("var n = 5\nn[1] = 2")).toContain("Can only change an item of a List or a Map");
    quiet('f(x) = x[0]\ng(x) = x["a"]\nlet xs = [1, 2]\nxs[xs.length]');
  });

  it("finds properties, fields and methods that don't exist", () => {
    const item = 'type Item {\n  name\n  shout() = upper(self.name)\n}\nvar tea = Item("Tea")\n';
    expect(mistake('"a".size')).toContain("Unknown property 'size' on a String.");
    expect(mistake('"a".length()')).toContain("'length' is a property, not a method.");
    expect(mistake("[1].push(2)")).toContain("Unknown method 'push' on a List.");
    expect(mistake("var xs = []\nxs.add()")).toContain("add takes exactly one value, but got 0.");
    expect(mistake(`${item}tea.nmae`)).toBe("Item has no field 'nmae'.");
    expect(mistake(`${item}tea.shout`)).toBe("'shout' is a method, so it needs brackets.");
    expect(mistake(`${item}tea.name()`.replace("name\n", "name: String\n"))).toBe("'name' is a field, not a method.");
    expect(mistake(`${item}tea.sing()`)).toBe("Item has no method 'sing'.");
    expect(mistake(`${item}tea.shout(1)`)).toBe("'shout' takes no values, but got 1.");
    expect(mistake(`${item}tea.nmae = 1`)).toBe("Item has no field 'nmae'.");
    expect(mistake(`${item}tea with { nmae: 1 }`)).toBe("Item has no field 'nmae'.");
    expect(mistake("5 with { x: 1 }")).toContain("with makes a changed copy of a record");
    expect(mistake("var n = 5\nn.x = 1")).toContain("Only the fields of a record can be changed");
    expect(mistake('let page = fetch("https://a.test")\npage.txt')).toBe("Response has no field 'txt'.");
    quiet(`${item}tea.name()\ntea.name = 5\n(tea with { name: 1 }).shout()`); // a field can hold a function
    quiet('f(x) {\n  x.name\n  x.go(1)\n  x with { a: 1 }\n}\nvar y = json("")\ny.name = 1');
  });
});

describe("calls", () => {
  it("counts the values and checks their names", () => {
    expect(mistake("add(a, b) = a + b\nadd(1)")).toBe("'add' takes 2 values, but got 1.");
    expect(mistake("add(a, b) = a + b\n1 then add(2, 3)")).toBe("'add' takes 2 values, but got 3.");
    expect(mistake("add(a, b) = a + b\n1 then add")).toBe("'add' takes 2 values, but got 1.");
    expect(mistake("add(a, b) = a + b\nadd(a: 1)")).toBe("'add' is missing a value for 'b'.");
    expect(mistake("add(a, b) = a + b\nadd(1, 2, c: 3)")).toBe("'add' has no parameter named 'c'.");
    expect(mistake("(x => x)()")).toBe("This function takes 1 value, but got 0.");
    expect(mistake("type T { x }\nT()")).toBe("'T' takes 1 value, but got 0.");
    expect(mistake("add(a, b) = a + b\nlet t = start add(1)")).toBe("'add' takes 2 values, but got 1.");
    quiet("f(a, b = a) = b\nf(1)\nf(b: 1, a: 2)");
  });

  it("finds calls to what isn't a function", () => {
    expect(mistake("let sum = 0\nsum([1])")).toBe("'sum' is an Int, not a function.");
    expect(mistake('"a"()')).toBe("A String can't be called like a function.");
    expect(mistake("1 then 2")).toContain("then needs a function after it");
    quiet("f(g) = g(1)\nf(x => x)()\n[1] then f");
  });

  it("checks what built-ins are given", () => {
    expect(mistake("upper(5)")).toBe("upper needs a String for 'text', but this is an Int (5).");
    expect(mistake("print(1, 2)")).toBe("print takes exactly one value, but got 2.");
    expect(mistake('split("a", by: 1)')).toBe("split needs a String for 'by', but this is an Int (1).");
    expect(mistake('split(by: ",")')).toBe("split is missing a value for 'text'.");
    expect(mistake("map([1], 5)")).toContain("map needs a Function for 'fn'");
    expect(mistake("[1] then upper")).toBe("upper needs a String for 'text', but this is a List.");
    expect(mistake('int("5") + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake('upper("a") + 1')).toBe("Can't add a String and an Int.");
    quiet("f(a, b) {\n  split(a, b)\n  map(a, b)\n  sum(a) + 1\n  json(a) + 1\n  pick(a).name\n}");
  });

  it("checks values against annotations", () => {
    expect(mistake('let n: Int = "5"')).toBe("'n' should be an Int, but this is a String (\"5\").");
    expect(mistake('var n: Int = 5\nn = "6"')).toBe("'n' should be an Int, but this is a String (\"6\").");
    expect(mistake('f(n: Int) = n\nf("5")')).toBe("'n' should be an Int, but this is a String (\"5\").");
    expect(mistake('f(n: Int = "5") = n')).toBe("'n' should be an Int, but this is a String (\"5\").");
    expect(mistake("f(n: Int) = n\nf(n: none)")).toBe("'n' should be an Int, but this is none.");
    expect(mistake('f(n: Int) = n + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake('f(n: Decimal) = n + "a"')).toBe("Can't add a Decimal and a String.");
    expect(mistake('type T { x: Int }\nvar t = T(1)\nt.x = "a"')).toContain("'x' should be an Int");
    expect(mistake('type T { x: Int }\nT(1) with { x: "a" }')).toContain("'x' should be an Int");
    expect(mistake('type T { x: Int }\nT(1).x + "a"')).toBe("Can't add an Int and a String.");
    quiet("let a: Decimal = 5\nlet b: Int? = none\nvar c: Int? = 5\nc = none\nf(x) { let d: Int = x\nd + 1 }");
  });

  it("knows the types a program makes", () => {
    const types = "type Cat { name }\ntype Dog { name }\n";
    expect(mistake(`${types}let c: Cat = Dog("Rex")`)).toBe("'c' should be a Cat, but this is a Dog.");
    expect(mistake(`${types}f(c: Cat) = c.nmae`)).toBe("Cat has no field 'nmae'.");
    expect(mistake(`${types}f(x) {\n  let c: Cat = x\n  c.nmae\n}`)).toBe("Cat has no field 'nmae'.");
    expect(mistake("let c: Cta = 1")).toBe("Unknown type 'Cta'.");
    expect(mistake("f(c: Cta) = c")).toBe("Unknown type 'Cta'.");
    quiet(`${types}let c: Cat = Cat("Tom")\nf(c: Bird?) = c\nf(none)`);
    quiet("f(b: Bird) = b.name\ntype Bird { name }");
  });
});

describe("staying quiet when it can't be sure", () => {
  it("something that could be right isn't a mistake", () => {
    quiet('f(ready) {\n  let x = if ready { 1 } else { "one" }\n  x + 1\n  x + "a"\n  upper(x)\n}');
    quiet('let x = match 1 {\n  1 => 5\n  _ => "five"\n}\nx + 1');
    expect(mistake('f(ready) {\n  let x = if ready { 1 } else { "one" }\n  x and true\n}')).toContain("'and'");
  });

  it("a var can hold different kinds of value over time", () => {
    quiet("var x = none\nfor n in [1, 2] { if x == none or n > x { x = n } }\nprint(x + 1)");
    quiet('var x = 1\nx = "a"\nx + "b"');
    quiet("var zero = 0\nzero = 5\n1 / zero");
    quiet('var x = 1\nchange() { x = "a" }\nchange()\nupper(x)');
    expect(mistake('var total = 0\nfor n in 1 to 3 { total = total + n }\ntotal + "!"')).toBe(
      "Can't add an Int and a String.",
    );
    // A type is still the same type the next round.
    quiet("type T { x }\nvar t: T = T(1)\nvar n = 1\nn = none\nt = T(2)");
    // Each var here depends on the one after it, so it takes a few rounds.
    expect(found("var a = none\nvar b = none\nvar c = none\na = b\nb = c\nc = 1\na + 1")).toEqual([]);
  });

  it("a name made again after a function could be either one inside it", () => {
    quiet("f() {\n  if true {\n    g() = x + 1\n    let y = 1\n  }\n}\nlet x = 1");
    const either = (use: string) => `let x = "a"\nif true {\n  g() = ${use}\n  g()\n  let x = 1\n  g()\n}`;
    quiet(either("upper(x)"));
    quiet(either("x - 1"));
    expect(mistake(either("x and true"))).toContain("must be true or false");
    // The built-in sum until the line that hides it.
    quiet("g() = sum([1])\ng()\nlet sum = 5");
    // Which Cat depends on when it's called.
    quiet("type Cat { a }\nif true {\n  f(c: Cat) = c.a\n  f(Cat(1))\n  type Cat { b }\n}");
    // Either var could be the one that changes.
    quiet('var x = 1\nif true {\n  g() { x = "a" }\n  g()\n  var x = 2\n  g()\n  upper(x)\n}\nupper(x)');
  });

  it("nothing after a line that never gives a value is a mistake", () => {
    quiet('check(n) = if n < 0 { fail("No.") } else { n }\nupper(fail("x"))\nfail("x") + 1\n-fail("x")');
    quiet("f(x) {\n  let n = int(x) else { return }\n  n + 1\n}");
  });

  it("one mistake doesn't cause more", () => {
    expect(found('let x = "5" + 1\nx + 1\nupper(x)\nlet y = nope\ny.length')).toEqual([
      "1: Can't add a String and an Int.",
      "4: Unknown name 'nope'.",
    ]);
  });
});

describe("what lists and maps hold", () => {
  it("knows the items of a list", () => {
    expect(mistake('let xs = ["a", "b"]\nxs[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('for x in ["a"] { x + 1 }')).toBe("Can't add a String and an Int.");
    expect(mistake("(1 to 3)[1].length")).toContain("no properties");
    expect(mistake('(["a"] + ["b"])[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('let grid = [["a"], ["b"]]\ngrid[1][1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('(together for i in 1 to 3 { "a" })[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('(start upper("a")).result + 1')).toBe("Can't add a String and an Int.");
    quiet('let xs = ["a", 1]\nxs[1] + "b"\nxs[2] + 1');
    quiet("let xs = []\nfor x in xs { x + 1 }");
    quiet("f(xs) {\n  for x in xs { x + 1 }\n  (xs + [1])[1].name\n}");
  });

  it("knows the keys and values of a map", () => {
    const map = 'let ages = ["Sam": 30]\n';
    expect(mistake(`${map}ages["Sam"] + "a"`)).toBe("Can't add an Int and a String.");
    expect(mistake(`${map}ages.keys[1] + 1`)).toBe("Can't add a String and an Int.");
    expect(mistake(`${map}ages.values[1] + "a"`)).toBe("Can't add an Int and a String.");
    expect(mistake(`${map}for name, age in ages { name + age }`)).toBe("Can't add a String and an Int.");
    expect(mistake(`${map}ages.length + "a"`)).toBe("Can't add an Int and a String.");
    expect(mistake('let m = [:]\nm["a"] + 1')).toBe("Can't add none and an Int.");
  });

  it("remembers everything put in a var", () => {
    expect(mistake('var xs = []\nxs.add("a")\nxs[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('var m = [:]\nfor k in ["a"] { m[k] = "b" }\nfor k in ["a"] { m[k] + 1 }')).toBe(
      "Can't add a String and an Int.",
    );
    quiet('var xs = [1]\nchange() { xs.add("a") }\nchange()\nxs[2] + "b"');
    quiet('var xs = [1]\nxs[1] = "a"\nxs[1] + "b"');
    quiet('var grid = [[1]]\ngrid[1].add("a")\ngrid[1][2] + "b"\ngrid[1][1] = 2.5\ngrid.add([true])');
    quiet('var m = ["a": [1]]\nm["a"].add("b")\nm["a"][2] + "c"');
    quiet('f(x) {\n  var y = x\n  y[1].add("a")\n  y[1][1] = 2\n  y[1][1] + 1\n}');
    quiet("var x = [1]\nx = [x]\nx = [x]\nx[1][1][1][1] + 1");
    quiet('type T { items }\nvar t = T([1])\nt.items.add("a")\nt.items[2] + "b"');
  });

  it("knows what built-ins do with lists", () => {
    expect(mistake('split("a b")[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('sort(["b", "a"])[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('pick(["a"]) + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('map([1], n => "{n}")[1] + 1')).toBe("Can't add a String and an Int.");
    expect(mistake("filter([1], n => n > 1)[1] + true")).toBe("Can't add an Int and a Bool.");
    expect(mistake('sum(["a", "b"])')).toBe('sum can only add numbers, but item 1 is a String ("a").');
    expect(mistake("join([1])")).toContain("join can only join Strings, but item 1 is an Int (1).");
    expect(mistake('sort([1, "a"])')).toContain("sort can't put numbers and Strings in order together.");
    quiet("f(xs) {\n  sum([1, xs])\n  sort(xs)[1] + 1\n  pick(xs) + 1\n}");
    // The list could be empty, and the sum of nothing is 0.
    quiet('var xs = []\nif xs.is_empty { xs.add("a") }\nsum(xs)');
  });

  it("checks the function given to map or filter", () => {
    expect(mistake("map([1], (a, b) => a)")).toBe("The function given to map takes 2 values, but got 1.");
    expect(mistake("map([1], upper)")).toBe("upper needs a String for 'text', but this is an Int (1).");
    expect(mistake("filter([1], n => n + 1)")).toContain("The function given to filter must give true or false");
    // What's written inside gets the list's items.
    const items = 'type Item { name }\nlet items = [Item("Tea")]\n';
    expect(mistake(`${items}map(items, i => i.nmae)`)).toBe("Item has no field 'nmae'.");
    expect(mistake(`${items}items then filter(fn: i => i.nmae == 1)`)).toBe("Item has no field 'nmae'.");
    quiet("map([1], (n: Int) => n + 1)");
    quiet('let f = n => n + 1\nmap([1], f)\nf(2.5)\nmap([["a"]], xs => map(xs, x => x + "b"))');
    // An empty list never calls it.
    quiet("map([], upper)\nmap([], (a, b) => a)\nvar xs = []\nxs.add(1)\nmap(xs, upper)");
    quiet("f(xs, g) {\n  map(xs, g)\n  filter(xs, g)\n}");
  });

  it("checks the function given to sort", () => {
    const items = 'type Item { name }\nlet items = [Item("Tea")]\n';
    expect(mistake(`${items}sort(items, by: i => i.nmae)`)).toBe("Item has no field 'nmae'.");
    expect(mistake(`${items}sort(items, by: i => i)`)).toContain("The function given to sort must give a number");
    expect(mistake(`${items}sort(items)`)).toContain("sort can only put numbers, Strings or dates in order");
    expect(mistake(`${items}sort(items, by: i => i.name)[1] + 1`)).toBe("Can't add an Item and an Int.");
    quiet("f(xs, g, down) = sort(xs, by: g, largest_first: down)");
    quiet("sort([], by: upper)");
  });

  it("knows the file built-ins", () => {
    expect(mistake('write_file(5, "a")')).toContain("write_file needs a String for 'path'");
    expect(mistake('read_file("a.txt") + 1')).toBe("Can't add a String and an Int.");
    expect(mistake("list_folder()[1] + 1")).toBe("Can't add a String and an Int.");
    expect(mistake("arguments()[1] + 1")).toBe("Can't add a String and an Int.");
    // Which files are there is something only a run can tell.
    quiet('read_file("nope.txt")\nrename_file("../a", "~/b")');
  });

  it("knows what find and slice give", () => {
    expect(mistake('slice([1], 1)[1] + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake('slice("abc", 1) + 1')).toBe("Can't add a String and an Int.");
    expect(mistake("slice([1], 0)")).toBe("There is no position 0.");
    expect(mistake("find([1], n => n + 1)")).toContain("The function given to find must give true or false");
    expect(mistake('find([1], n => n > 0) + "a"')).toBe("Can't add an Int and a String.");
    expect(warned("find([1], n => n > 0) + 1")).toHaveLength(1);
    quiet("let n = find([1], n => n > 0)\nif n != none { print(n + 1) }");
    quiet('f(x) {\n  let part = slice(x, 1, 2)\n  part[1] + 1\n  part + "a"\n}');
  });

  it("checks insert_at and remove_at", () => {
    expect(mistake('var xs = [1]\nxs.insert_at("a", 2)')).toContain("A list position must be a whole number");
    expect(mistake("var xs = [1]\nxs.remove_at(0)")).toBe("There is no item 0.");
    expect(mistake('var xs: List[Int] = []\nxs.insert_at(1, "a")')).toContain("Each item in this List[Int]");
    expect(mistake('var xs = []\nxs.insert_at(1, 2)\nxs[1] + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake("let xs = [1]\nxs.remove_at(1)")).toContain("made with let");
    quiet("f(at) {\n  var xs = [1]\n  xs.insert_at(at, 2)\n  xs.remove_at(at)\n}");
  });

  it("knows what reverse, min, max and round give", () => {
    expect(mistake('reverse([1])[1] + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake('max([1, 2]) + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake("let n: Int = round(2.5, 1)")).toContain("should be an Int");
    quiet("let n: Int = round(2.5)");
    quiet("f(xs) = min(xs) + 1\nvar ys = []\nys.add(1)\nmax(ys) + 1");
  });

  it("warns about none in contains only where it can't work", () => {
    const missing = 'let ages = ["Sam": "ten"]\n';
    quiet(`${missing}contains([1], ages["Kim"])`);
    quiet(`${missing}f(x) = contains(x, ages["Kim"])`);
    expect(warned(`${missing}contains("text", ages["Kim"])`)).toHaveLength(1);
  });

  it("checks item types", () => {
    expect(mistake('let xs: List[Int] = [1, "2"]')).toContain('but item 2 is a String ("2").');
    expect(mistake('var xs: List[Int] = []\nxs.add("a")')).toContain("Each item in this List[Int] should be an Int");
    expect(mistake('var xs: List[Int] = [1]\nxs[1] = "a"')).toContain("Each item in this List[Int]");
    expect(mistake('var m: Map[String, Int] = [:]\nm["a"] = "b"')).toContain("Each value in this Map[String, Int]");
    expect(mistake("var m: Map[String, Int] = [:]\nm[1] = 1")).toContain("Each key in this Map[String, Int]");
    expect(mistake('var g: List[List[Int]] = []\ng[1].add("a")')).toContain("Each item in this List[Int]");
    expect(mistake('type T { xs: List[Int] = [] }\nvar t = T()\nt.xs.add("a")')).toContain("Each item in this");
    expect(mistake('f(xs: List[Int]) = xs[1] + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake("f(m: Map[Int, String]) { for k, v in m { v + k } }")).toBe("Can't add a String and an Int.");
    expect(mistake("f(xs: List[Itme]) = xs")).toBe("Unknown type 'Itme'.");
    quiet("f(x) {\n  let xs: List[Int] = x\n  xs[1] + 1\n}\nvar ys: List = []\nys.add(1)\nys[1].name");
    quiet("type T { xs }\nf(t, u: T) {\n  var a = t\n  a.xs.add(1)\n  var b = u\n  b.xs.add(1)\n}");
    quiet("type Cat { a }\nif true {\n  f(c: List[Cat]) = c[1].a\n  type Cat { b }\n}");
  });
});

describe("break and continue", () => {
  it("put only the rest of the loop's body in doubt", () => {
    expect(stops("for n in [1, 2] {\n  if n == 1 { continue }\n  nope\n}\nnada")).toEqual([5]);
    expect(stops("for n in [1, 2] {\n  nope\n  break\n  nada\n}")).toEqual([2]);
    expect(stops("repeat 2 {\n  break\n}\nnope")).toEqual([4]);
    expect(stops("while 1 > 2 {\n  break\n}\nnope")).toEqual([4]);
    // A return in the loop may still have ended the program.
    expect(stops("for n in [1, 2] {\n  if n == 1 { return }\n  break\n}\nnope")).toEqual([]);
    // An inner loop's break says nothing about the outer one.
    expect(stops("for n in [1, 2] {\n  while n > 5 { break }\n  nope\n}")).toEqual([3]);
  });

  it("know that while true ends only with a break", () => {
    // What a function gives back: nothing after an endless loop, none after one that can end.
    expect(mistake("f() {\n  while true { break }\n}\nf() + 1")).toContain("Can't add none and an Int.");
    quiet("f() {\n  while true { return 1 }\n}\nf() + 1");
    quiet("f() {\n  while true {\n    while true { break }\n    return 1\n  }\n}\nf() + 1");
    expect(stops("while true { break }\nnope")).toEqual([]);
    expect(found("while true { break }\nnope")).toHaveLength(1);
  });

  it("give no value, so what's left is known", () => {
    const source = 'for t in ["1"] {\n  let n = int(t) else { continue }\n  n + "a"\n}';
    expect(mistake(source)).toBe("Can't add an Int and a String.");
    quiet(
      'let ages = ["Sam": 1]\nfor name in ["Kim"] {\n  let age = ages[name] ?? 0\n  if age == 0 { continue }\n  age + 1\n}',
    );
  });
});

describe("the first and last items of a list", () => {
  it("knows what they are, as it does for a position", () => {
    expect(mistake('let xs = ["a", "b"]\nxs.first + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('let xs = [1, "b"]\nxs.last + 1')).toBe("Can't add a String and an Int.");
    expect(mistake("f(xs: List[String]) = xs.first + 1")).toBe("Can't add a String and an Int.");
    expect(mistake("[].first + 1")).toBe("Can't add none and an Int.");
    expect(mistake("var n = 1\nn.first")).toBe("An Int has no properties.");
  });

  it("stays quiet about a list that might be empty or change", () => {
    quiet('let xs = [1, "b"]\nxs.first + 1');
    quiet('var xs = [1]\nxs.add("a")\nxs.last + "b"');
    quiet("var xs = []\nxs.add(1)\nxs.first + 1");
    quiet("f(xs) = xs.first + 1\nf([1])");
    quiet("f(xs: List[Int]) = xs.last * 2\nprint((f([1]) ?? 0) + 1)");
  });

  it("follows changes made through them", () => {
    quiet('var g = [[1]]\ng.first.add("a")\ng[1][2] + "b"');
    quiet('var g = [[1]]\ng.last[1] = "a"\ng[1][1] + "b"');
    quiet('type T { first }\nvar t = T([1])\nt.first.add("a")\nt.first.length + 1');
    expect(mistake('var g: List[List[Int]] = []\ng.first.add("a")')).toContain("Each item in this List[Int]");
    expect(mistake('type T { first: List[Int] }\nvar t = T([])\nt.first.add("a")')).toContain("in this List[Int]");
  });
});

describe("Response as a type", () => {
  const page = 'let page = fetch("https://a.test")\n';
  it("is what fetch gives", () => {
    quiet(`${page}let same: Response = page\nlet all: List[Response] = [page]\nlet maybe: Response? = none`);
    quiet("ok(p: Response): Bool = p.ok");
    expect(mistake("let p: Response = 5")).toContain("'p' should be a Response, but this is an Int (5).");
    expect(mistake("f(p: Response) = p.txt")).toBe("Response has no field 'txt'.");
    expect(mistake("f(p: Response) = p.status + p.text")).toBe("Can't add an Int and a String.");
    expect(mistake("type Item { name }\nf(p: Response): Item = p")).toContain(
      "should give an Item, but this is a Response",
    );
  });

  it("can be replaced by a type of the program's own", () => {
    quiet('type Response { answer }\nlet r: Response = Response("yes")\nr.answer');
    expect(mistake("type Response { answer }\nf(r: Response) = r.status")).toBe("Response has no field 'status'.");
  });
});

describe("what functions give back", () => {
  it("works it out from the code", () => {
    expect(mistake('shout(s) = upper(s) + "!"\nshout("a") + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('f(x) {\n  if x { return "a" }\n  "b"\n}\nf(true) + 1')).toBe("Can't add a String and an Int.");
    expect(mistake('type T {\n  x\n  m() = "a"\n}\nT(1).m() + 1')).toBe("Can't add a String and an Int.");
    expect(mistake("count(n) = if n == 0 { 0 } else { count(n - 1) }\ncount(3) + true")).toBe(
      "Can't add an Int and a Bool.",
    );
    expect(mistake('game() {\n  while true { return "won" }\n}\ngame() + 1')).toBe("Can't add a String and an Int.");
    quiet("same(x) = x\nsame(1) + 1\nsame(true).name");
    quiet("make() {\n  type T { x }\n  add(t: T) = t.x\n  () => add(T(1))\n}\nmake()() + 1");
    quiet("return 1");
  });

  it("checks a return type, and trusts it", () => {
    expect(mistake('f(): Int = "a"')).toBe("'f' should give an Int, but this is a String (\"a\").");
    expect(mistake('f(x): Int {\n  if x { return "a" }\n  1\n}')).toContain("'f' should give an Int");
    expect(mistake("f(): Int { }")).toBe("'f' should give an Int, but this is none.");
    expect(mistake('f(): Itme = json("")')).toBe("Unknown type 'Itme'.");
    expect(mistake('f(x): Int = x\nf(1) + "a"')).toBe("Can't add an Int and a String.");
    expect(mistake('f(x): List[Int] = x\nf(1)[1] + "a"')).toBe("Can't add an Int and a String.");
    quiet('f(x): Int = x\ng(): Int? = none\nh(): Int = fail("no")\nf(1) + 1');
  });

  it("settles for less with a very long chain of functions", () => {
    const chain = (n: number) =>
      Array.from({ length: n }, (_, i) => `f${i}() = f${i + 1}()`).join("\n") + `\nf${n}() = "a"\nvar x = 1\nx = f0()`;
    expect(mistake(`${chain(5)}\nf0() + 1`)).toBe("Can't add a String and an Int.");
    quiet(`${chain(30)}\nf0() + 1\nx + 1`);
  });
});

describe("what keeps a program from starting", () => {
  it("only a mistake on a line that's sure to run", () => {
    for (const source of [
      "print(nope)",
      "if nope { }",
      "while true { nope }",
      "repeat 2 { nope }",
      "for i in 1 to 3 { nope }",
      "for x in [1] { nope }",
      "match nope { _ => 1 }",
      "nope and true",
      "nope ?? 1",
    ]) {
      expect(stops(source), source).toEqual([1]);
    }
    for (const source of [
      "f() = nope",
      "let f = () => nope",
      "type T { x = nope }",
      "if true { nope }",
      "if true { } else { nope }",
      "while 1 == 1 { nope }",
      "repeat 0 { nope }",
      "let n = 2\nrepeat n { nope }",
      "for i in 3 to 1 { nope }",
      "for x in [] { nope }",
      "f() = true\nfor x in (if f() { [1] } else { [:] }) { nope }",
      "match 1 { _ => nope }",
      "true or nope",
      "1 ?? nope",
      "int(nope) else { 0 }",
      'int("1") else { nope }',
      "start wait(nope)",
      "together for x in [1] { nope }",
      "return\nnope",
      "if true { return }\nnope",
      "while true { return }\nnope",
    ]) {
      expect(found(source), source).toHaveLength(1);
      expect(stops(source), source).toEqual([]);
    }
  });

  it("lets a program run when its mistake may not matter", async () => {
    const host = new MemoryHost();
    const result = await run('help() = print(nope)\nprint("started")\nif false { help() }', { host });
    expect(result.ok).toBe(true);
    expect(host.output).toEqual(["started"]);
  });
});

describe("warnings about a changed copy nobody keeps", () => {
  const CART = `type Cart {
  items = []
  add(item) = self with { items: self.items + [item] }
  fill() {
    var copy = self
    copy.items.add("x")
    return copy
  }
  same() {
    print(self.items)
    self
  }
  maybe(ok) = if ok { self } else { self.fill() }
  either(ok) { if ok { return self } else { self } }
  pick(n) = match n {
    1 => self
    _ => self
  }
  size() = self.items.length
  sell(ok) = if ok { self.fill() } else { none }
  open() = Shop(cart: self)
}
type Shop {
  cart = Cart()
  on_add = () => none
  first() = self.cart
}
var cart = Cart()
let fixed = Cart()
`;
  const lines = CART.split("\n").length - 1;
  /** The warnings for code after CART, with lines counted from its start. */
  const lost = (code: string, tests = false) =>
    findings(CART + code, tests)
      .filter(({ error }) => error.code === "E301")
      .map(({ error, kind }) => {
        expect(kind).toBe("warning");
        return `${error.span.line - lines}: ${error.message} ${error.hint}`;
      });

  it("says what to write instead", () => {
    const start = "1: 'add' doesn't change";
    expect(lost('cart.add("tea")')).toEqual([
      `${start} cart: it gives back a new Cart, and nothing keeps it. To keep it, write: cart = cart.add(…)`,
    ]);
    expect(lost('fixed.add(item: "tea")')).toEqual([
      `${start} fixed: it gives back a new Cart, and nothing keeps it. To keep it, write: let changed = fixed.add(…)`,
    ]);
    expect(lost("cart.fill()\nprint(1)")).toEqual([
      "1: 'fill' doesn't change cart: it gives back a new Cart, and nothing keeps it. To keep it, write: cart = cart.fill()",
    ]);
    expect(lost("cart with { items: [1] }")).toEqual([
      "1: 'with' doesn't change cart: it gives back a new Cart, and nothing keeps it. To keep it, write: cart = cart with { … }",
    ]);
    expect(lost("Cart().fill()")).toEqual([
      "1: 'fill' gives back a new Cart, and nothing keeps it. Give the new one a name to keep it: let changed = …",
    ]);
    expect(lost('"tea" then cart.add()')).toHaveLength(1);
  });

  it("finds it wherever the value goes nowhere", () => {
    for (const code of [
      "repeat 2 { cart.fill() }",
      "while cart.items.is_empty { cart.fill() }",
      "while true { cart.fill() }",
      "for x in [1] { cart.fill() }",
      "if cart.size() == 0 { cart.fill() }",
      "if cart.size() == 0 { print(1) } else { cart.fill() }",
      "match 1 { 1 => cart.fill() }",
      "f() { cart.fill()\n 1 }",
      "cart.maybe(true)",
      "type T { cart = Cart()\n m() { var c = Cart()\n c.fill()\n c.size() } }",
    ]) {
      expect(lost(code), code).toHaveLength(1);
    }
    const inTest = 'test "a" { cart.fill() }';
    expect([lost(inTest).length, lost(inTest, true).length]).toEqual([0, 1]);
  });

  it("is quiet when the copy is used, or there's nothing to lose", () => {
    for (const code of [
      "cart = cart.fill()",
      "print(cart.fill().size())",
      "f() = cart.fill()",
      "f() { return cart.fill() }",
      "let bigger = if true { cart.fill() } else { cart }",
      "let all = together for x in [1] { cart.fill() }",
      "cart.same()",
      "cart.either(true)",
      "cart.pick(1)",
      "cart.size()",
      "cart.open()", // a Shop, which isn't a changed Cart
      "cart.sell(true)", // might be none, so it may be for something else
      "var some = Cart()\nsome = Shop()\nsome with { cart: 1 }", // a Cart or a Shop
      "var some = Cart()\nsome = Shop()\nsome.fill()", // the same, where only a Cart has fill
      "Shop().first()", // could be anything
      "Shop().on_add()",
      "f(c) { c.fill()\n 1 }", // c could be anything
      "f(c) { c with { items: [] }\n 1 }",
      "cart.items.add(1)",
    ]) {
      expect(lost(code), code).toEqual([]);
    }
  });
});

describe("warnings about none", () => {
  const ages = 'let ages = ["Sam": 30]\n';

  it("warns when a value might be none and that wouldn't work", () => {
    expect(warned(`${ages}ages["Kim"] + 1`)).toEqual(["2: Can't add none and an Int."]);
    expect(warned(`${ages}1 + ages["Kim"]`)).toEqual(["2: Can't add an Int and none."]);
    expect(warned(`${ages}let name = input("? ")\nages[name] + 1`)).toEqual(["3: Can't add none and an Int."]);
    expect(warned(`${ages}-ages["Kim"]`)).toEqual(["2: Can't make none negative."]);
    expect(warned(`${ages}int(ages["Kim"])`)[0]).toContain("can't turn none into a whole number");
    expect(warned(`${ages}let age: Int = ages["Kim"]`)[0]).toContain("'age' should be an Int, but this is none.");
    expect(warned("f(name: String?) = name.length")).toEqual(["1: None has no properties."]);
    expect(warned("f(x) { if x { 5 } }\nf(true) + 1")).toEqual(["2: Can't add none and an Int."]);
    expect(warned("type T { x: Int? }\nT(1).x + 1")).toEqual(["2: Can't add none and an Int."]);
    expect(warned('let n = int("x") else { none }\nn + 1')).toEqual(["2: Can't add none and an Int."]);
    expect(warned("f(xs: List[Int?]) { for x in xs { x + 1 } }")).toEqual(["1: Can't add none and an Int."]);
  });

  it("never keeps a program from starting", async () => {
    const host = new MemoryHost();
    await run('print("started")\nlet m = ["a": 1]\nm["b"] + 1', { host });
    expect(host.output).toEqual(["started"]);
  });

  it("stays quiet when none is fine, or has been handled", () => {
    quiet(`${ages}ages["Sam"] + 1`);
    quiet(`${ages}print(ages["Kim"])\nages["Kim"] == none`);
    quiet(`${ages}(ages["Kim"] ?? 0) + 1`);
    quiet(`${ages}let kim = ages["Kim"]\nif kim != none { kim + 1 }`);
    quiet(`${ages}if none != ages["Kim"] { ages["Kim"] + 1 }`);
    quiet(`${ages}if ages.has("Kim") { ages["Kim"] + 1 }`);
    quiet(`${ages}let name = input("? ")\nif ages.has(name) { ages[name] + 1 }`);
    quiet(`${ages}if ages.has(key: "Kim") { ages["Kim"] + 1 }\nprint("Kim" then ages.has())`);
    quiet(`${ages}let n = 1\nif ages["{n}!"] != none { ages["{n}!"] + 1 }`);
    quiet("let squares = [1: 1]\nif squares[2] != none { squares[2] + 1 }");
    quiet(`${ages}let kim = ages["Kim"]\nmatch kim {\n  none => 0\n  _ => kim + 1\n}`);
    quiet("type T { x: Int? }\nf(t: T) { if t.x != none { t.x + 1 } }");
    quiet("var best = none\nbest = 5\nbest + 1");
    quiet("var best = none\nfor n in [1, 2] { if best == none or n > best { best = n } }\nbest + 1");
    quiet('if upper("a") == none { }\nlet m = ["a": 1]\nif m[upper("a")] == none { }\nm["{upper("a")}"] == none');
  });

  it("trusts keys from loops, parameters and vars", () => {
    quiet(`${ages}for name in ages.keys { ages[name] + 1 }`);
    quiet(`${ages}age_of(name) = ages[name] + 1`);
    quiet("var m = [1: 1]\nvar i = 1\nwhile i < 2 {\n  m[i] + 1\n  i = i + 1\n}");
    quiet('var m = ["a": 1]\nm["b"] = 2\nlet key = "b"\nm[key] + 1');
    quiet('let m = json("")\nm["a"] + 1');
  });
});

describe("matches with a missing case", () => {
  /** What the match on the last line has no case for. */
  const missing = (source: string) => {
    const [warning, ...others] = warned(source);
    expect(others, source).toEqual([]);
    return /^\d+: This match has no case for (.*), and that would stop the program\.$/.exec(warning ?? "")?.[1];
  };

  it("names the values that are missing", () => {
    expect(missing("f(b: Bool) = match b { true => 1 }")).toBe("false");
    expect(missing("f(n: Bool?) = match n {\n  true => 1\n  false => 0\n}")).toBe("none");
    expect(missing('var screen = "menu"\nscreen = "play"\nmatch screen { "menu" => 1 }')).toBe('"play"');
    expect(missing("match random(1 to 6) { 1 to 4 => 1 }")).toBe("5 or 6");
    expect(missing("match random(1 to 6) { 1 until 4 => 1 }")).toBe("4, 5 or 6");
    expect(missing('match pick(["a", "b", "c", "d", "e"]) { "a" => 1 }')).toBe('"b", "c", "d" or more');
    expect(missing("for i in 1 until 3 { match i { 1 => 1 } }")).toBe("2");
    expect(missing("for n in [1.5, 2.5] { match n { 1 to 2 => 1 } }")).toBe("2.5");
  });

  it("asks for _ when it could be any value", () => {
    expect(missing('match input("? ") { "go" => 1 }')).toBe("other Strings");
    expect(missing('match input("? ") { 1 => 1 }')).toBe("Strings");
    expect(missing("f(n: Int?) = match n { 1 to 9 => 1 }")).toBe("other Ints or none");
    expect(missing('f(way) = match way { "up" => 1 }')).toBe("other Strings");
    expect(missing("f(n) = match n { 1 to 9 => 1 }")).toBe("other Ints");
    expect(missing("match -random(1 to 3) { 1 => 1 }")).toBe("other Ints");
    expect(missing("var n = 0\nn = n + 1\nmatch n { 0 => 1 }")).toBe("other Ints");
    expect(missing("match random(1 to 100) { 1 to 50 => 1 }")).toBe("other Ints");
    expect(missing("f(n: Int) { match random(1 to n) { 1 => 1 } }")).toBe("other Ints");
    expect(missing("type P { x }\nmatch P(1) { P(2) => 1 }")).toBe("other Ps");
    const many = Array.from({ length: 21 }, (_, i) => i).join(", ");
    expect(missing(`match pick([${many}]) { 0 => 1 }`)).toBe("other Ints");
  });

  it("stays quiet when every value has a case", () => {
    quiet("f(b) = match b {\n  true => 1\n  false => 0\n}");
    quiet("match 5 > 3 {\n  true => 1\n  false => 0\n}");
    quiet('match input("? ") {\n  "go" => 1\n  _ => 2\n}');
    quiet("match random(1 to 6) {\n  1 to 5 => 1\n  6 => 2\n}");
    quiet('var x = "a"\nx = "b"\nmatch x { "a", "b" => 1 }');
    quiet("var x = true\nmatch x { true => 1 }");
    quiet('let m = ["a": 1]\nmatch m["a"] { 1 => 1 }');
    quiet('match 5 { 5 => 1 }\nmatch fail("no") { 1 => 1 }');
    // Only running tells what these patterns are.
    quiet(
      'f(limit: Int, day: String) {\n  match random(1 to 6) { 1 to limit => 1 }\n  match pick(["a", "b"]) { day => 1 }\n}',
    );
  });

  it("knows when no case can fit", () => {
    expect(mistake('let x = "maybe"\nmatch x { "yes" => 1 }')).toBe('No case in this match fits a String ("maybe").');
    expect(stops('let x = "maybe"\nmatch x { "yes" => 1 }')).toEqual([2]);
    quiet("let x = 5\nf(n) = match x { n => 1 }");
  });

  it("knows which records have a case", () => {
    const types = "type A { x }\ntype B { x: Bool?, y = 1 }\n";
    const from = (value: string, cases: string) => missing(`${types}match ${value} { ${cases} }`);
    expect(from("A(1)", "A(5) => 1")).toBe("other As");
    expect(from("A(1)", "A(1 to 5) => 1")).toBe("other As");
    expect(from("pick([A(1), B(true)])", "A(n) => 1")).toBe("Bs");
    expect(from("A(A(1))", "A(A(2)) => 1")).toBe("other As");
    // Nothing is known of a parameter, so the cases show what it could be.
    expect(missing(`${types}f(s) { match s { A(5) => 1 } }`)).toBe("other As");
    expect(missing(`${types}f(s) { match s { A("x"), B(x: false, y: 5) => 1 } }`)).toBe("other As or other Bs");
    expect(missing(`${types}f(s, t: A) { match s { t => 1 } }`)).toBe("other Records");
    expect(missing(`${types}f(s: A, t: A) { match s { t => 1 } }`)).toBe("other As");

    quiet(`${types}f(s) = match s {\n  A(5) => 1\n  A(n) => n\n  B(x) => x\n}`);
    quiet(`${types}f(b: B) = match b {\n  B(true) => 1\n  B(false) => 2\n  B(none) => 3\n}`);
    quiet(`${types}f(a: A) = match a {\n  A(A()) => 1\n  A(B()) => 2\n}`);
    quiet(`${types}f(a: A, n) = match a { A(n.size) => 1 }`);
  });
});

describe("matches that take a record apart", () => {
  const types = "type A { n: Int }\ntype B { n: String, more: Int? }\n";

  it("know what the names could be", () => {
    expect(mistake(`${types}f(s) = match s { A(n) => upper(n) }`)).toContain("upper");
    expect(mistake(`${types}f(s) = match s { B(n) => n + 1 }`)).toBe("Can't add a String and an Int.");
    quiet(`${types}f(s) = match s { A(n), B(n) => n + 1 }`);
    expect(mistake(`${types}f(s) = match s { A(n), B(n) => n + true }`)).toContain("Can't add");
    expect(mistake("type A { x }\nmatch A(1) { A(x) => { x = 2 } }")).toContain("made by a case");
    expect(mistake("type A { x }\nmatch A(1) { A(x) => { let x = 2 } }")).toContain("already exists");
    expect(mistake("type A { x }\nmatch A(1) { A(x) => 1 }\nprint(x)")).toBe("Unknown name 'x'.");
  });

  it("warn about none, unless there's a case for it", () => {
    const start = `${types}f(b: B) = match b {\n`;
    expect(findings(`${start}  B(_, m) => m + 1\n}`).map(({ kind }) => kind)).toEqual(["warning"]);
    quiet(`${start}  B(_, none) => 0\n  B(_, m) => m + 1\n}`);
    quiet(`${types}type C { b: B }\nf(c: C) = match c {\n  C(B(_, none)) => 0\n  C(B(_, m)) => m + 1\n}`);
  });

  it("find cases that can't work", () => {
    expect(mistake(`${types}f(s) = match s { A(a, b) => 1 }`)).toBe("A has 1 field, but this case has 2.");
    expect(mistake(`${types}f(s) = match s { C(a) => a + "x" }`)).toBe("Unknown type 'C'.");
    expect(mistake(`${types}match A(1) { A => 1 }`)).toContain("This case is the type A itself");
    quiet(`${types}f(s) = match s {\n  A => 1\n  _ => 2\n}`);
  });

  it("are quiet when a type's name could mean two things", () => {
    quiet(`${types}f(s) {\n  g() = match s { A(n, m) => n }\n  type A { n, m }\n  g()\n}`);
  });
});

describe("where it fits in", () => {
  it("checks tests only when asked, since tide run skips them", () => {
    const source = 'let a = 1\ntest "t" {\n  assert a == nope\n}';
    expect(found(source)).toEqual([]);
    expect(found(source, true)).toEqual(["3: Unknown name 'nope'."]);
  });

  it("stops a program before it starts, unless told not to", async () => {
    const source = 'print("first")\nprint(nope)';
    const checked = new MemoryHost();
    const result = await run(source, { host: checked });
    expect(!result.ok && result.error.code).toBe("E201");
    expect(checked.output).toEqual([]);
    const unchecked = new MemoryHost();
    await run(source, { host: unchecked, check: false });
    expect(unchecked.output).toEqual(["first"]);
    // The checker can't see names made in an earlier run.
    const host = new MemoryHost();
    const interpreter = new Interpreter(host);
    await run("let x = 5", { host, interpreter });
    await run("print(x)", { host, interpreter });
    expect(host.output).toEqual(["5"]);
  });

  it("passes on a bug in Tide instead of hiding it", () => {
    const program = parseSource("1 + 1");
    Object.defineProperty(program.statements[0], "kind", {
      get() {
        throw new Error("a bug");
      },
    });
    expect(() => check(program)).toThrow("a bug");
    const upper = BUILTINS.get("upper")!;
    const broken = vi.spyOn(upper, "check").mockImplementation(() => {
      throw new Error("another bug");
    });
    expect(() => check(parseSource('upper("a")'))).toThrow("another bug");
    // Even one that shows only when it's tried with none.
    broken.mockImplementation((args) => {
      if (args[0]?.kind === "none") throw new Error("a third bug");
    });
    expect(() => check(parseSource('upper(["a": "b"]["c"])'))).toThrow("a third bug");
    broken.mockRestore();
  });

  it("follows what the data, date and helper built-ins hold", () => {
    expect(mistake('csv("a")[1]["a"] + 1')).toContain("Can't add a String and an Int.");
    expect(mistake('let g = group_by([1], x => "a")\nfor name, items in g { name + 1 }')).toContain(
      "a String and an Int",
    );
    expect(mistake('let g = group_by(["x"], x => 1)\nfor n, items in g { items[1] + 1 }')).toContain(
      "Can't add a String and an Int.",
    );
    expect(mistake("group_by([1.5], x => x)")).toContain("must give a String or an Int");
    expect(mistake("any([1], x => x)")).toContain("The function given to any must give true or false");
    expect(mistake("all([1], x => x)")).toContain("The function given to all must give true or false");
    expect(mistake('unique(["a"])[1] + 1')).toContain("Can't add a String and an Int.");
    expect(mistake("today().year + today()")).toContain("Can't add an Int and a Date.");
    expect(mistake("now().date + 1")).toContain("Can't add a Date and an Int.");
    expect(mistake("upper(average([1]))")).toContain("upper needs a String");
    expect(mistake("let d: Date = now()")).toContain("Date");
  });

  it("is right about what each built-in gives", async () => {
    const calls = new Map([
      ["print", ["print(1)"]],
      ["input", ['input("? ")']],
      ["int", ['int("5")', "int(5.5)"]],
      ["decimal", ['decimal("5")', "decimal(5)"]],
      ["json", ['json("[1]")']],
      ["random", ["random([1])", "random([1.5])"]],
      ["pick", ["pick([true])"]],
      ["wait", ["wait(1)"]],
      ["fetch", ['fetch("https://a.test")']],
      ["read_file", ['read_file("a.txt")']],
      ["write_file", ['write_file("b.txt", "b")']],
      ["append_file", ['append_file("b.txt", "b")']],
      ["rename_file", ['rename_file("a.txt", "c.txt")']],
      ["delete_file", ['delete_file("a.txt")']],
      ["list_folder", ["list_folder()", 'list_folder(".")']],
      ["arguments", ["arguments()"]],
      ["split", ['split("a b")', 'split("a", "")']],
      ["join", ['join(["a"])']],
      ["trim", ['trim("a")']],
      ["upper", ['upper("a")']],
      ["lower", ['lower("a")']],
      ["capitalize", ['capitalize("a")']],
      ["sort", ["sort([2, 1])"]],
      ["sum", ["sum([])", "sum([1.5])"]],
      ["reverse", ["reverse([1])"]],
      ["replace", ['replace("a", "a", "b")']],
      ["starts_with", ['starts_with("a", "a")']],
      ["ends_with", ['ends_with("a", "a")']],
      ["slice", ['slice("a", 1)', "slice([1], 1)"]],
      ["find", ["find([1], x => true)"]],
      ["min", ["min([1])"]],
      ["max", ["max([])"]],
      ["contains", ["contains([1], 1)"]],
      ["round", ["round(1.5)", "round(1.5, 1)"]],
      ["map", ["map([1], x => x)"]],
      ["filter", ["filter([1], x => true)"]],
      ["fail", []], // never gives anything
      ["csv", ['csv("a")']],
      ["to_csv", ["to_csv([])"]],
      ["to_json", ["to_json(1)"]],
      ["group_by", ["group_by([1], x => x)"]],
      ["today", ["today()"]],
      ["now", ["now()"]],
      ["date", ['date("2026-12-23")']],
      ["datetime", ['datetime("2026-12-23 14:30")']],
      ["add_days", ["add_days(today(), 1)", "add_days(now(), 1)"]],
      ["add_months", ["add_months(today(), 1)", "add_months(now(), 1)"]],
      ["add_hours", ["add_hours(now(), 1)"]],
      ["add_minutes", ["add_minutes(now(), 1)"]],
      ["add_seconds", ["add_seconds(now(), 1)"]],
      ["from_unix", ["from_unix(0)"]],
      ["in_zone", ['in_zone(now(), "UTC")']],
      ["days_between", ["days_between(today(), today())"]],
      ["seconds_between", ["seconds_between(now(), now())"]],
      ["unique", ["unique([1])"]],
      ["any", ["any([1], x => true)"]],
      ["all", ["all([1], x => true)"]],
      ["shuffle", ["shuffle([1])"]],
      ["position_of", ["position_of([1], 1)", "position_of([1], 2)", 'position_of("a", "a")']],
      ["abs", ["abs(-1)", "abs(-1.5)"]],
      ["round_up", ["round_up(1.5)", "round_up(1)"]],
      ["round_down", ["round_down(1.5)"]],
      ["with_commas", ["with_commas(1)"]],
      ["average", ["average([1])", "average([])"]],
      ["power", ["power(2, 2)", "power(1.5, 2)"]],
      ["sqrt", ["sqrt(4)"]],
      ["align_left", ['align_left("a", 2)']],
      ["align_right", ['align_right("a", 2)']],
      ["repeat_text", ['repeat_text("a", 2)']],
    ]);
    expect([...calls.keys()].sort()).toEqual([...BUILTINS.keys()].sort());
    for (const [name, sources] of calls) {
      const { gives } = BUILTINS.get(name)!;
      expect(gives.length > 0, name).toBe(sources.length > 0);
      for (const source of sources) {
        const pages = { "https://a.test": { status: 200, text: "hi" } };
        const host = new MemoryHost(["typed"], pages, new MemoryFiles({ "a.txt": "a" }));
        const result = await run(source, { host });
        if (!result.ok) throw result.error;
        if (gives !== "any") expect(gives, source).toContain(result.value.kind);
        if (result.value.kind !== "record") continue;
        // What fetch's record says its fields hold is what they hold.
        for (const { name: field, type } of result.value.type.fields) {
          expect(typeName(result.value.fields.get(field)!)).toBe(type!.name);
        }
      }
    }
  });

  it("finds nothing in the examples, and the right mistake first in the ones with errors", async () => {
    for (const example of await listExamples()) {
      const path = join(EXAMPLES_DIR, example);
      const source = await readFile(path, "utf8");
      let program;
      try {
        program = await readProgram(source, { files: new NodeFiles(EXAMPLES_DIR), fileName: path });
      } catch {
        continue; // a mistake in how it's written, which is found before this
      }
      const [first] = check(program, { tests: true });
      if (!example.startsWith("errors")) expect(first, example).toBeUndefined();
      else if (first) {
        const out = await readFile(join(EXAMPLES_DIR, example.replace(/\.tide$/, ".out")), "utf8");
        const { code, span } = first.error;
        expect(out).toContain(`Error ${code} on line ${span.line}, column ${span.column}`);
      }
    }
  });
});
