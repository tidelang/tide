// Programs in more than one file: finding the files (src/files.ts), what
// the names in them mean, and errors that say which file they're about.
//
// Each program here is written as one text: what's after a line like
// `# shapes.tide` is that file (see splitFiles). What the real files allow
// is in tests/files.test.ts.
import { describe, expect, it } from "vitest";
import { MemoryFiles } from "../hosts/memory-files.js";
import { Interpreter, TideError, check, readProgram, run } from "../src/index.js";
import { MemoryHost, runToText, splitFiles } from "./run.js";

const SHAPES = `
# shapes.tide
type Circle { radius: Int }
let items = [1]
var calls = 0
area(c: Circle) {
  calls = calls + 1
  3 * c.radius * c.radius
}
_double(n) = n * 2
twice(n) = _double(n)
`;

/** Runs a program in several files, or gives its error as text. Files that aren't there are those of SHAPES. */
async function output(text: string, tests = false): Promise<string> {
  const { source, files } = splitFiles(/^# /m.test(text) ? text : `use "./shapes.tide"\n${text}${SHAPES}`);
  return runToText(source, "app.tide", [], tests, true, files);
}

/** The error a program stops with, which `tide check` must find too, in the same place. */
async function mistake(text: string): Promise<TideError> {
  const { source, files } = splitFiles(/^# /m.test(text) ? text : `use "./shapes.tide"\n${text}${SHAPES}`);
  const result = await run(source, { host: new MemoryHost([], {}, files), fileName: "app.tide" });
  if (result.ok) throw new Error(`No mistake in: ${text}`);
  const [first] = await findings(text);
  expect(first, text).toMatchObject({ code: result.error.code, message: result.error.message });
  expect(first.span).toEqual(result.error.span);
  return result.error;
}

/** Everything the checker finds, or what stops it from starting. */
async function findings(text: string): Promise<TideError[]> {
  const { source, files } = splitFiles(/^# /m.test(text) ? text : `use "./shapes.tide"\n${text}${SHAPES}`);
  try {
    return check(await readProgram(source, { files, fileName: "app.tide" }), { tests: true }).map((f) => f.error);
  } catch (error) {
    return [error as TideError];
  }
}

const lines = (...all: string[]) => all.join("\n") + "\n";

describe("using what's in another file", () => {
  it("gives its functions, values and types by the file's name", async () => {
    expect(await output("print(shapes.area(shapes.Circle(2)))\nprint(shapes.items)")).toBe("12\n[1]\n");
    expect(await output("print([shapes.Circle(1)] then map(shapes.area))")).toBe("[3]\n");
    expect(await output("print(shapes.Circle(2) then shapes.area)\nprint(5 then shapes.twice())")).toBe("12\n10\n");
    expect(await output("let t = start shapes.twice(2)\nprint(t.result)")).toBe("4\n");
    expect(await output("let c: List[shapes.Circle?] = [shapes.Circle(2), none]\nprint(c.length)")).toBe("2\n");
    expect(await output('print(match shapes.Circle(2) {\n  shapes.Circle(r) => "r {r}"\n})')).toBe("r 2\n");
  });

  it("runs a file once, where it's first used, however many use it", async () => {
    const program = lines(
      'print("app")',
      'use "./a.tide"',
      'use "./b.tide"',
      "a.add()",
      "b.add()",
      "print(b.count())",
      "# a.tide",
      'use "./shared.tide"',
      'print("a")',
      "add() = shared.add()",
      "# b.tide",
      'use "./../shared.tide"',
      'print("b")',
      "add() = shared.add()",
      "count() = shared.total",
      "# shared.tide",
      'print("shared")',
      "var total = 0",
      "add() { total = total + 1 }",
    );
    expect(await output(program.replace("./../shared", "./shared"))).toBe("app\nshared\na\nb\n2\n");
  });

  it("sees a var as it is now, and gives copies of what it holds", async () => {
    expect(await output("print(shapes.calls)\nshapes.area(shapes.Circle(1))\nprint(shapes.calls)")).toBe("0\n1\n");
    expect(await output("var mine = shapes.items\nmine.add(2)\nprint(mine)\nprint(shapes.items)")).toBe(
      "[1, 2]\n[1]\n",
    );
  });

  it("starts each path from the folder of the file it's in", async () => {
    const files = new MemoryFiles({
      "lib/a.tide": 'use "../b.tide"\nuse "./deep/c.tide"\nlet x = b.x + c.x',
      "b.tide": "let x = 1",
      "lib/deep/c.tide": "let x = 10",
    });
    expect(await runToText('use "./lib/a.tide"\nprint(a.x)', "app.tide", [], false, true, files)).toBe("11\n");
  });

  it("keeps each file's names to itself", async () => {
    // Neither file sees the other's `x`, and a parameter can hide the file's name.
    expect(await output('use "./a.tide"\nlet x = 1\nf(a) = a.x\nprint(a.x())\n# a.tide\nlet y = 2\nx() = y\n')).toBe(
      "2\n",
    );
    const { message, span } = await mistake('let x = 1\nuse "./a.tide"\n# a.tide\nprint(x)\n');
    expect(message).toBe("Unknown name 'x'.");
    expect(span.file?.path).toBe("a.tide");
    expect(await output("f(shapes) = shapes.radius\nprint(f(shapes.Circle(4)))")).toBe("4\n");
  });

  it("ends only that file at a return", async () => {
    const program = 'use "./a.tide"\nprint(a.x)\n# a.tide\nlet x = 1\nif x == 1 { return }\nprint("never")\n';
    expect(await output(program)).toBe("1\n");
  });

  it("runs only the program's own tests", async () => {
    const program =
      'use "./a.tide"\ntest "mine" { assert a.x == 1 }\n# a.tide\nlet x = 1\ntest "its" { assert false }\n';
    expect(await output(program, true)).toBe('✅ "mine"\n\nThe test passes.\n');
  });

  it("works in the REPL, and reads the file again each time", async () => {
    const files = new MemoryFiles({ "a.tide": "let x = 1" });
    const host = new MemoryHost([], {}, files);
    const interpreter = new Interpreter(host, { allowRedeclare: true });
    const play = async (source: string) => {
      const result = await run(source, { host, interpreter });
      return result.ok ? "" : result.error;
    };
    await play('use "./a.tide"');
    await play("print(a.x)");
    Object.assign(host, { files: new MemoryFiles({ "a.tide": "let x = 2" }) });
    await play('use "./a.tide"');
    await play("print(a.x)");
    expect(host.output).toEqual(["1", "2"]);
    // More lines can't finish another file, so the REPL mustn't wait for them.
    Object.assign(host, { files: new MemoryFiles({ "a.tide": "f() {" }) });
    expect(await play('use "./a.tide"')).toMatchObject({ code: "E101", incomplete: false });
  });
});

describe("mistakes with another file's names", () => {
  it("a name it doesn't have", async () => {
    expect(await mistake("print(shapes.aera(2))")).toMatchObject({
      code: "E201",
      message: "Unknown name 'shapes.aera'.",
      hint: "Did you mean 'shapes.area'?",
    });
    expect((await mistake("print(shapes.zebra)")).hint).toBe(
      "Names in shapes: shapes.Circle, shapes.items, shapes.calls, shapes.area, shapes.twice",
    );
    const many = 'use "./a.tide"\nprint(a.zebra)\n# a.tide\nlet [N] = 0\n';
    const seven = ["b", "c", "d", "e", "f", "g", "h"].map((name) => `let ${name}1 = 0`).join("\n");
    expect((await mistake(many.replace("let [N] = 0", seven))).hint).toBe(
      "Names in a: a.b1, a.c1, a.d1, a.e1, a.f1, a.g1, …",
    );
    expect((await mistake('use "./a.tide"\na.x\n# a.tide\nprint(1)\n')).hint).toBe("a doesn't make any names to use.");
  });

  it("a private name, or a file that it uses itself", async () => {
    expect(await mistake("shapes._double(2)")).toMatchObject({
      code: "E235",
      message: "'_double' is private to shapes, because its name starts with _.",
    });
    expect((await mistake('use "./a.tide"\nprint(a.b)\n# a.tide\nuse "./b.tide"\n# b.tide\nlet x = 1\n')).hint).toBe(
      "a uses that file itself. To use it here too, add a use for it at the top of this one.",
    );
  });

  it("a name without the file's name in front", async () => {
    for (const [code, full] of [
      ["print(area(2))", "shapes.area"],
      ["print(items)", "shapes.items"],
      ["let c: Circle = 1", "shapes.Circle"],
      ["print(match 1 {\n  Circle(r) => r\n  _ => 0\n})", "shapes.Circle"],
    ]) {
      expect((await mistake(code)).hint, code).toBe(`It's in another file, so write its name in front: ${full}`);
    }
    expect((await mistake("print(_double(1))")).hint).not.toContain("another file");
  });

  it("a type it doesn't have, or that isn't one", async () => {
    expect((await mistake("let c: shapes.Circel = 1")).hint).toBe("Did you mean 'shapes.Circle'?");
    const hint = "Check that other is a file this one uses, and that it makes the type.";
    expect(await mistake("let c: other.Zebra = 1")).toMatchObject({ message: "Unknown type 'other.Zebra'.", hint });
    expect((await mistake("let c: shapes.area = 1")).message).toBe("Unknown type 'shapes.area'.");
  });

  it("a type that ends in a dot", async () => {
    expect((await mistake("f(c: shapes.) = c")).message).toBe("Unknown type 'shapes'.");
  });

  it("the file's name alone", async () => {
    for (const code of ["print(shapes)", "shapes(1)", "print([1] then map(shapes))", "let s = shapes"]) {
      expect(await mistake(code), code).toMatchObject({
        code: "E211",
        message: "'shapes' is a file this program uses, not a value.",
      });
      // In a function, it's found only when that runs.
      const inside = await output(`go() {\n  ${code}\n}\ngo()`);
      expect(inside, code).toContain("on line 3");
      expect(inside, code).toContain("'shapes' is a file this program uses, not a value.");
    }
  });

  it("changing it from outside", async () => {
    for (const code of ["shapes.calls = 1", "shapes.items.add(2)", "shapes.items[1] = 2", "shapes = 1"]) {
      expect(await mistake(code), code).toMatchObject({
        code: "E204",
        message: "'shapes' is another file, so it can't be changed from here.",
      });
    }
  });

  it("two things with one name", async () => {
    for (const code of ["let shapes = 1", 'use "./shapes.tide"']) {
      expect(await mistake(code), code).toMatchObject({
        code: "E215",
        hint: "It's a file this program uses. Give one of them a different name.",
      });
    }
    // Both are a Circle, so the message alone wouldn't help.
    expect(await mistake("type Circle { radius }\nshapes.area(Circle(1))")).toMatchObject({
      code: "E210",
      hint: "Two types are named Circle, and this value was made by the other one.",
    });
  });
});

describe("finding the files", () => {
  it("needs a whole path, to a file whose name can be used in code", async () => {
    const { parseSource } = await import("../src/index.js");
    for (const [source, message, hint] of [
      ["use", "Expected the path of a file, in quotes.", 'use "./helpers.tide"'],
      ['use "./{1}.tide"', "The path after use can't have {…} in it.", "before the program runs"],
      ['use "./shapes"', "use needs a Tide program, with a name that ends in .tide.", 'use "./shapes.tide"'],
      ['use "./shapes.txt"', "use needs a Tide program, with a name that ends in .tide.", 'use "./helpers.tide"'],
      ['use "shapes.tide"', "The path after use has to start with ./ or ../", "the folder this file is in"],
      ['use "/a/shapes.tide"', "The path after use has to start with ./ or ../", "the folder this file is in"],
      ['use "./my shapes.tide"', "'my shapes' can't be a name in Tide", "like: my_shapes.tide"],
      ['use "./2d.tide"', "'2d' can't be a name in Tide", "like: my_2d.tide"],
      ['use "./test.tide"', "'test' is a keyword", "like: my_test.tide"],
      ['use "./a.tide" as b', "This file goes by its own name, a.", "Write: a."],
      ['if true { use "./a.tide" }', "use goes on a line of its own, outside any block.", "At the top of the file"],
      ['let a = use "./a.tide"', "use goes on a line of its own, outside any block.", "At the top of the file"],
    ]) {
      const error = (() => {
        try {
          return void parseSource(source);
        } catch (error) {
          return error as TideError;
        }
      })();
      expect(error, source).toMatchObject({ code: "E127" });
      expect(error!.message, source).toContain(message);
      expect(error!.hint, source).toContain(hint);
    }
  });

  it("finds them all before the program starts", async () => {
    const text = await output('print("started")\nuse "./gone.tide"\n# other.tide\nlet x = 1\n');
    expect(text).toContain("Error E228 on line 2, column 5 in app.tide");
    expect(text).toContain("Can't use \"./gone.tide\": there's nothing there with that name.");
    expect(text).toContain("Tide looks for it from the folder this file is in.");
    expect(text).not.toContain("started");
    expect(await runToText('use "./a.tide"', "app.tide")).toContain("Here, a program is only one file.");
  });

  it("stops at files that use each other", async () => {
    const circle = 'use "./a.tide"\n# a.tide\nuse "./b.tide"\n# b.tide\nuse "./c.tide"\n# c.tide\nuse "./b.tide"\n';
    const error = await mistake(circle);
    expect(error).toMatchObject({
      code: "E128",
      message: "These files use each other in a circle: b.tide → c.tide → b.tide.",
    });
    expect(error.span.file?.path).toBe("c.tide");
  });

  it("passes on a bug in the host as one", async () => {
    const files = new MemoryFiles();
    files.program = () => Promise.reject(new Error("a bug"));
    await expect(run('use "./a.tide"', { host: new MemoryHost([], {}, files) })).rejects.toThrow("a bug");
    files.program = async () => ({ id: "a", path: "a.tide", text: null as unknown as string });
    await expect(run('use "./a.tide"', { host: new MemoryHost([], {}, files) })).rejects.toThrow(TypeError);
  });
});

describe("errors in another file", () => {
  it("show its line and its name, for a mistake in how it's written too", async () => {
    expect(await output('use "./a.tide"\n# a.tide\nlet x = 1\nprint(x y)\n')).toContain(
      "Error E109 on line 2, column 9 in a.tide\nExpected a comma or ) after this argument.\n\n  2 | print(x y)",
    );
    expect(await output('use "./a.tide"\n# a.tide\nprint(1 + "a")\n')).toContain(
      'Error E202 on line 1, column 9 in a.tide\nCan\'t add an Int and a String.\n\n  1 | print(1 + "a")',
    );
  });

  it("say which file each call was in, when it isn't the one with the error", async () => {
    const program = 'use "./a.tide"\ngo() = a.outer(1)\ngo()\n# a.tide\ninner(x) = x + "a"\nouter(x) = inner(x)\n';
    expect(await output(program)).toContain(
      "'inner' was called from line 2.\n'outer' was called from line 2 of app.tide.\n'go' was called from line 3 of app.tide.\n",
    );
    const { source, files } = splitFiles(program);
    const nameless = await run(source, { host: new MemoryHost([], {}, files) });
    expect(nameless).toMatchObject({ message: expect.stringContaining("'go' was called from line 3 of your code.") });
    // An error in the program itself, for a function that another file called.
    const back = 'use "./a.tide"\nbad(x) = x + "a"\na.each(bad)\n# a.tide\neach(f) = f(1)\n';
    expect(await output(back)).toContain("'f' was called from line 1 of a.tide.\n'each' was called from line 3.\n");
  });
});

describe("the checker, across files", () => {
  const messages = async (text: string) =>
    (await findings(text)).map(({ message, span }) => `${span.file?.path ?? "app.tide"}:${span.line} ${message}`);

  it("finds mistakes in every file, in the order they run", async () => {
    const program = lines(
      'use "./b.tide"',
      "print(nope)",
      "print(b.f())",
      "# a.tide",
      "",
      "",
      "f() = nope",
      "# b.tide",
      'use "./a.tide"',
      "f() = nope + a.f()",
      "g() = a.gone",
    );
    expect(await messages(program)).toEqual([
      "a.tide:3 Unknown name 'nope'.",
      "b.tide:2 Unknown name 'nope'.",
      "b.tide:3 Unknown name 'a.gone'.",
      "app.tide:2 Unknown name 'nope'.",
    ]);
  });

  it("follows values from one file to another", async () => {
    expect(await messages('print(shapes.twice(1) + "a")')).toEqual(["app.tide:2 Can't add an Int and a String."]);
    expect(await messages('shapes.area("x")')).toEqual([
      "app.tide:2 'c' should be a Circle, but this is a String (\"x\").",
    ]);
    expect(await messages("shapes.Circle(1).radios")).toHaveLength(1);
  });

  it("warns about a changed copy nobody keeps in another file", async () => {
    const program = 'use "./a.tide"\n# a.tide\ntype P { x }\nlet p = P(1)\np with { x: 2 }\n';
    const { source, files } = splitFiles(program);
    const [finding] = check(await readProgram(source, { files }));
    expect(finding).toMatchObject({ kind: "warning", error: { code: "E301" } });
  });

  it("says nothing about a file it wasn't given", async () => {
    const { parseSource } = await import("../src/index.js");
    const program = parseSource(
      'use "./a.tide"\nlet p: a.P = a.p\nprint(a.f(1) + a.x)\nmatch p { a.P(x) => print(x) }\nvar q = p with { y: 1 }\nq.y.add(2)',
    );
    expect(check(program)).toEqual([]);
  });

  it("isn't sure of a name that's made twice", async () => {
    // In go, `shapes` is the file or the list, depending on when it's called.
    const program = 'go() {\n  let x = shapes.length\n  shapes = 1\n  var shapes = [1]\n}\nuse "./shapes.tide"';
    expect(await findings(program + SHAPES)).not.toHaveLength(0);
    expect(await messages("go() {\n  f() = shapes.zebra\n  let shapes = [1]\n  f\n}")).toEqual([]);
  });
});
