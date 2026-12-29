// tide fmt: one official style, without ever changing what a program does.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TideError, format, tokenize } from "../src/index.js";
import { EXAMPLES_DIR, listExamples } from "./run.js";

/** Joins lines and adds the final new line that every tidy file has. */
const code = (...lines: string[]) => lines.map((line) => line + "\n").join("");

/** Everything the parser goes by: each token and where statements end. Comments are checked separately. */
const meaning = (source: string) =>
  tokenize(source)
    .filter((t) => t.kind !== "doc")
    .map((t) => `${t.kind} ${t.text}`);

describe("spaces", () => {
  for (const [messy, tidy] of [
    ["while true{if a{break}}", "while true { if a { break } }"],
    ["for x in a{\ncontinue\n}", "for x in a {\n  continue\n}"],
    [
      "total(items)=items   then map(i=>i.price*i.qty) then sum",
      "total(items) = items then map(i => i.price * i.qty) then sum",
    ],
    ["print ( cart [ 1 ] . name )", "print(cart[1].name)"],
    ["let a=[ 1,2 ,3 ]", "let a = [1, 2, 3]"],
    ['let m = ["Sam":30 , "Ana" : 28]', 'let m = ["Sam": 30, "Ana": 28]'],
    ["let m = [ : ]", "let m = [:]"],
    ["var n : Int ?=none", "var n: Int? = none"],
    ["f(a:Int,b=2)=a+b", "f(a: Int, b = 2) = a + b"],
    ["var xs :List [ Int ]?=[1]", "var xs: List[Int]? = [1]"],
    ["f(m:Map[ String,Int ]) :List[Int?]=[ ]", "f(m: Map[String, Int]): List[Int?] = []"],
    ["f() :Int{ 1 }", "f(): Int { 1 }"],
    ["for x in[1,2]{ print(x) }", "for x in [1, 2] { print(x) }"],
    ["if not(a or b){}", "if not (a or b) {}"],
    ["wait(){ }", "wait() {}"],
    ["let p=q with{x:5}", "let p = q with { x: 5 }"],
    ["print((1+2)*3)", "print((1 + 2) * 3)"],
    ["match s{ Circle( _,radius:r )=>r }", "match s { Circle(_, radius: r) => r }"],
    ["match s{ shapes . Circle( Point(x,0) )=>x }", "match s { shapes.Circle(Point(x, 0)) => x }"],
    ['use   "./shapes.tide"', 'use "./shapes.tide"'],
    ["f(c :shapes . Circle ?)=shapes . area( c )", "f(c: shapes.Circle?) = shapes.area(c)"],
  ]) {
    it(tidy, () => expect(format(messy)).toBe(tidy + "\n"));
  }

  it("tells a minus sign from subtracting", () => {
    expect(format("let a=-1")).toBe("let a = -1\n");
    expect(format("print(a- -b)")).toBe("print(a - -b)\n");
    expect(format("print(f(x)-1, a[1]-1, -2, 3-1)")).toBe("print(f(x) - 1, a[1] - 1, -2, 3 - 1)\n");
    expect(format("f(x) {\n  return - x\n}")).toBe("f(x) {\n  return -x\n}\n");
    // A new line ended the statement, so this isn't a - b.
    expect(format("a\n- b")).toBe("a\n-b\n");
    // Inside brackets it didn't, so this is.
    expect(format("(a\n-b)")).toBe("(a\n    - b)\n");
  });

  it("keeps numbers, strings and extra brackets as they were written", () => {
    const source = code("print((1_000) + 4.50)", 'print("{a+b}  \\{ {f( x )}")');
    expect(format(source)).toBe(source);
  });
});

describe("lines", () => {
  it("indents blocks and lists by two spaces", () => {
    expect(format('if a {\nfor x in [\n1,\n2\n] {\n\t\tprint(x)\n}\n} else {\nprint("no")\n}')).toBe(
      code(
        "if a {",
        "  for x in [",
        "    1,",
        "    2",
        "  ] {",
        "    print(x)",
        "  }",
        "} else {",
        '  print("no")',
        "}",
      ),
    );
  });

  it("indents once for brackets opened on the same line", () => {
    expect(format("print(map([1], x => {\nx + 1\n}))\nsort([\n1\n])")).toBe(
      code("print(map([1], x => {", "  x + 1", "}))", "sort([", "  1", "])"),
    );
  });

  it("indents the rest of a statement once more", () => {
    expect(format("let a = b\nthen trim\n.length\nlet c =\n1 +\n2\nf(1,\n2)")).toBe(
      code("let a = b", "  then trim", "  .length", "let c =", "  1 +", "  2", "f(1,", "  2)"),
    );
  });

  it("lines a block up with its if, even when the condition takes several lines", () => {
    expect(format("if a and\nb with { x: 1 } == c {\nprint(1)\n}")).toBe(
      code("if a and", "  b with { x: 1 } == c {", "  print(1)", "}"),
    );
    expect(format("let n = a\nthen map(x => {\nif x {\n1\n}\n})")).toBe(
      code("let n = a", "  then map(x => {", "    if x {", "      1", "    }", "  })"),
    );
  });

  it("keeps one blank line between things and none at the edges", () => {
    expect(format("\n\nlet a = 1\n\n\n\nif a == 1 {\n\n  print(a)\n\n}\n\n\n")).toBe(
      code("let a = 1", "", "if a == 1 {", "  print(a)", "}"),
    );
  });

  it("leaves nothing in an empty file", () => {
    for (const source of ["", "  ", "\n\n"]) expect(format(source)).toBe("");
  });

  it("never changes the text in a string over several lines", () => {
    const text = '"""\n      Dear {name},\n\n        hi   \n      """';
    expect(format(`f() {\nprint(${text})   # letter\n}`)).toBe(`f() {\n  print(${text}) # letter\n}\n`);
  });

  it("keeps Windows line endings", () => {
    expect(format('if a {\r\nprint( 1 ) # one\r\n}\r\nlet t = """\r\n  hi\r\n  """')).toBe(
      'if a {\r\n  print(1) # one\r\n}\r\nlet t = """\r\n  hi\r\n  """\r\n',
    );
  });
});

describe("comments", () => {
  it("indents them with the code around them", () => {
    expect(
      format(
        "#!/usr/bin/env tide\n   # top\n\n\n## doc\nf() {\n# first\n\n\n1\n   # last\n\n}\nlet a = b\n# middle\nthen c\n# end",
      ),
    ).toBe(
      code(
        "#!/usr/bin/env tide",
        "# top",
        "",
        "## doc",
        "f() {",
        "  # first",
        "",
        "  1",
        "  # last",
        "}",
        "let a = b",
        "  # middle",
        "  then c",
        "# end",
      ),
    );
  });

  it("lines up the ones at the ends of neighbouring lines", () => {
    expect(format("a # 1\nlonger    ## 2\n\nb   # 3\nif c { # 4\nd # 5\n}")).toBe(
      code("a      # 1", "longer ## 2", "", "b      # 3", "if c { # 4", "  d # 5", "}"),
    );
  });

  it("handles a file with only comments, or a comment and no final new line", () => {
    expect(format("# hi")).toBe("# hi\n");
    expect(format("a   # hi")).toBe("a # hi\n");
  });
});

it("gives broken code its usual error", () => {
  expect(() => format("let = 5")).toThrow(TideError);
  expect(() => format("print(1")).toThrow("never closed");
});

describe("every example", async () => {
  // The spec's own tour, kept just as the spec has it.
  const asInTheSpec = join("tests", "tour.tide");
  // Some examples in errors/ can't be read at all, which is the point of them.
  const readable = async (example: string) => {
    const source = (await readFile(join(EXAMPLES_DIR, example), "utf8")).replaceAll("\r\n", "\n");
    try {
      return { source, tidy: format(source) };
    } catch {
      return null;
    }
  };

  for (const example of await listExamples()) {
    it(`${example} means the same when tidied, and stays tidy`, async () => {
      const result = await readable(example);
      if (result === null) return expect(example).toMatch(/^errors/);
      const { source, tidy } = result;
      expect(meaning(tidy)).toEqual(meaning(source));
      expect(tidy.match(/#.*/g)).toEqual(source.match(/#.*/g));
      expect(format(tidy)).toBe(tidy);
      if (!example.startsWith("errors") && join(example) !== asInTheSpec) {
        expect(source, `run: tide fmt examples/${example}`).toBe(tidy);
      }
      // However badly it's spaced, it comes out the same.
      const messy = source.replace(/^ +/gm, "").replace(/\n\n/g, "\n\n\n\n");
      if (!source.includes('"""')) expect(format(messy)).toBe(tidy);
    });
  }
});
