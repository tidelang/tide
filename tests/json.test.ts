// Reading JSON (src/json.ts), directly and through the json built-in.
import { describe, expect, it, vi } from "vitest";
import * as reader from "../src/json.js";
import { run } from "../src/index.js";
import { repr } from "../src/values.js";
import { MemoryHost, runToText } from "./run.js";

const read = (text: string): string => repr(reader.parseJson(text));

function problem(text: string): string {
  try {
    reader.parseJson(text);
  } catch (error) {
    expect(error).toBeInstanceOf(reader.JsonProblem);
    return (error as Error).message;
  }
  throw new Error(`expected a problem in: ${text}`);
}

describe("reading JSON", () => {
  it("turns each kind of JSON into a Tide value", () => {
    expect(read(' {"a": [1, true, false, null], "b": {}} ')).toBe('["a": [1, true, false, none], "b": [:]]');
    expect(read("[]")).toBe("[]");
    expect(read("[ ]")).toBe("[]");
    expect(read("\t\r\n[\n1 ,\n2 ]\n")).toBe("[1, 2]");
    expect(read('"just text"')).toBe('"just text"');
  });

  it("keeps numbers exact", () => {
    expect(read("12345678901234567890")).toBe("12345678901234567890");
    expect(read("[-0.10, 4.50, -7, 0]")).toBe("[-0.10, 4.50, -7, 0]");
    expect(read("[1e3, 2.5E-3, 1.5e+1]")).toBe("[1000, 0.0025, 15]");
    expect(reader.parseJson("1").kind).toBe("int");
    expect(reader.parseJson("1.0").kind).toBe("decimal");
    expect(reader.parseJson("1e3").kind).toBe("decimal");
  });

  it("reads escapes in text", () => {
    expect(reader.parseJson(String.raw`"a\"b\\ \n \u00e9 \/"`)).toEqual({ kind: "string", value: 'a"b\\ \n é /' });
  });

  it("keeps keys apart from JavaScript's own names, and the last of two equal keys", () => {
    expect(read('{"__proto__": 1, "constructor": 2}')).toBe('["__proto__": 1, "constructor": 2]');
    expect(read('{"a": 1, "a": 2}')).toBe('["a": 2]');
  });

  it("says what's wrong and where", () => {
    expect(problem("")).toBe("there's nothing in it");
    expect(problem(" \n ")).toBe("there's nothing in it");
    expect(problem("[1, 2,]")).toBe("expected a value at line 1, column 7, but found ]");
    expect(problem("[1 2]")).toBe("expected a comma or ] at line 1, column 4, but found 2");
    expect(problem('{\n  "a": 1\n  "b": 2}')).toBe('expected a comma or } at line 3, column 3, but found "');
    expect(problem("{a: 1}")).toBe("expected a key in double quotes at line 1, column 2, but found a");
    expect(problem('{"a" 1}')).toBe("expected a : after the key at line 1, column 6, but found 1");
    expect(problem("[1, 2")).toBe("it ends where a comma or ] should be");
    expect(problem("1 2")).toBe("expected nothing more at line 1, column 3, but found 2");
    expect(problem("01")).toBe("expected nothing more at line 1, column 2, but found 1");
    expect(problem("['a']")).toBe("expected a value at line 1, column 2, but found '");
    expect(problem("👋")).toBe("expected a value at line 1, column 1, but found 👋");
  });

  it("explains text in quotes it can't read", () => {
    const message = (place: string) =>
      `the text in quotes at ${place} is never closed, or has a character JSON doesn't allow`;
    expect(problem('["abc')).toBe(message("line 1, column 2"));
    expect(problem('"abc\\')).toBe(message("line 1, column 1"));
    expect(problem('"a\nb"')).toBe(message("line 1, column 1"));
    expect(problem('"\\x"')).toBe(message("line 1, column 1"));
  });

  it("limits what text from outside can ask for", () => {
    expect(read("[".repeat(200) + "]".repeat(200))).toHaveLength(400);
    expect(problem("[".repeat(100_000))).toBe("it has more than 200 lists or maps inside each other");
    // Lists side by side aren't inside each other.
    expect(read(`[${Array(300).fill("[]").join(",")}]`)).toContain("[], []");
    expect(problem("[1e99999999]")).toBe("the number at line 1, column 2 is too long to write out");
    expect(problem("1e-99999999")).toContain("too long to write out");
    expect(read("1e1000")).toHaveLength(1001);
  });
});

describe("the json built-in", () => {
  it("gives values that work like any others", async () => {
    const page = { status: 200, text: '{"items": [{"price": 4.50}, {"price": 2.25}]}' };
    const host = new MemoryHost([], { "https://a.test/": page });
    await run(
      'var data = json(fetch("https://a.test/").text)\nprint(data["items"] then map(i => i["price"]) then sum)\ndata["x"] = 1\nprint(data["x"])',
      { host },
    );
    expect(host.output).toEqual(["6.75", "1"]);
  });

  it("fails, for else err, when the text isn't JSON", async () => {
    const text = await runToText('json("nope")', "test.tide");
    expect(text).toContain("json can't read this text: expected a value at line 1, column 1, but found n.");
    expect(text).toContain("Hint: To handle it, add else: json(text) else err { … }");
    expect(await runToText('json(" <p>")', "test.tide")).toContain("Hint: This looks like a web page, not JSON.");
    expect(await runToText('print(json("") else { "none" })', "test.tide")).toBe("none\n");
  });

  it("explains being given the page instead of its text", async () => {
    const source = 'json(fetch("https://tidelang.github.io/tide/data/hello.txt"))';
    const text = await runToText(source, "test.tide");
    expect(text).toContain("json needs a String for 'text', but this is a Response.");
    expect(text).toContain("Hint: For example: json(page.text)");
    expect(await runToText("json()", "test.tide")).toContain("json takes 1 value, but got 0.");
  });

  it("doesn't disguise a bug in Tide as bad JSON", async () => {
    // Only the JSON reader looks at a character this way, so only it breaks.
    const broken = vi.spyOn(String.prototype, "codePointAt").mockImplementation(() => {
      throw new TypeError("a bug");
    });
    try {
      await expect(run('json("x") else { 0 }', { host: new MemoryHost() })).rejects.toThrow("a bug");
      expect(broken).toHaveBeenCalledOnce();
    } finally {
      broken.mockRestore();
    }
  });
});
