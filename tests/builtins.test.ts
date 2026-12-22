// The text and list built-ins and decimal() (src/builtins.ts): what each
// gives back, and the friendly error for each way it can be misused. The
// examples (examples/text.tide, examples/list_functions.tide) show them the
// way a learner would use them; these tests cover the edges.
// print, input and int are tested in tests/interpreter.test.ts.
import { describe, expect, it } from "vitest";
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
      "sort can only put numbers or Strings in order, but item 2 is a List.",
    );
    const mixed = await output('sort([1, "a"])');
    expect(mixed).toContain("sort can't put numbers and Strings in order together.");
    expect(mixed).toContain("Hint: A list to sort needs all numbers or all Strings.");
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
