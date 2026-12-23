// CSV, writing JSON, and group_by: the readers and writers directly
// (src/csv.ts, src/json.ts), and the built-ins (src/builtins/data.ts).
import { describe, expect, it, vi } from "vitest";
import * as csv from "../src/csv.js";
import { parseJson, writeJson } from "../src/json.js";
import { run } from "../src/index.js";
import { repr, type Value } from "../src/values.js";
import { MemoryHost, runToText } from "./run.js";

const output = (source: string) => runToText(source, "test.tide");
const read = (text: string, by = ",") => repr(csv.parseCsv(text, by));

function problem(text: string): string {
  try {
    csv.parseCsv(text, ",");
  } catch (error) {
    expect(error).toBeInstanceOf(csv.CsvProblem);
    return (error as Error).message;
  }
  throw new Error(`expected a problem in: ${text}`);
}

describe("reading CSV", () => {
  it("gives a map for each row, with every cell as text", () => {
    expect(read("name,age\nSam,007\nAna,28\n")).toBe('[["name": "Sam", "age": "007"], ["name": "Ana", "age": "28"]]');
    expect(read("name,age")).toBe("[]");
    expect(read("a;b\n1,5;2", ";")).toBe('[["a": "1,5", "b": "2"]]');
    expect(read("a\tb\n1\t2", "\t")).toBe('[["a": "1", "b": "2"]]');
  });

  it("reads quoted cells", () => {
    expect(read('a,b\n"Doe, Jane","say ""hi"""')).toBe('[["a": "Doe, Jane", "b": "say \\"hi\\""]]');
    expect(read('a,b\n"two\nlines",""')).toBe('[["a": "two\\nlines", "b": ""]]');
    expect(read('a\n5" pipe')).toBe('[["a": "5\\" pipe"]]');
  });

  it("keeps empty cells, and skips blank lines", () => {
    expect(read("a,b\n,\n1,\n,2")).toBe('[["a": "", "b": ""], ["a": "1", "b": ""], ["a": "", "b": "2"]]');
    expect(read("a,b\n1,")).toBe('[["a": "1", "b": ""]]');
    expect(read('\na\n\n1\n""\n\n')).toBe('[["a": "1"], ["a": ""]]');
  });

  it("reads files from Excel: Windows line endings, and an invisible mark at the start", () => {
    expect(read('\uFEFFa,b\r\n1,"2"\r\n\r\n3,4\r\n')).toBe('[["a": "1", "b": "2"], ["a": "3", "b": "4"]]');
  });

  it("keeps column names apart from JavaScript's own", () => {
    expect(read("__proto__,constructor\n1,2")).toBe('[["__proto__": "1", "constructor": "2"]]');
  });

  it("says what's wrong, and on which line", () => {
    expect(problem("")).toBe("there's nothing in it");
    expect(problem("\n\n")).toBe("there's nothing in it");
    expect(problem("a,b\n1,2\n\n3")).toBe("line 4 has 1 cell, but the first row has 2");
    expect(problem("a\n1,2")).toBe("line 2 has 2 cells, but the first row has 1");
    // A new line inside quotes counts, so the number matches a text editor's.
    expect(problem('a,b\n"x\ny",1\n3')).toBe("line 4 has 1 cell, but the first row has 2");
    expect(problem('a\n"b')).toBe("the double quote on line 2 is never closed");
    expect(problem('a\n"b\nc""')).toBe("the double quote on line 2 is never closed");
    expect(problem('a\n"b"c')).toBe("there's more text after the closing quote on line 2");
    expect(problem("a,b,a")).toBe('two columns are called "a"');
    expect(problem("a,,")).toBe("two columns have no name");
  });

  it("is an expected failure for else, and a bug in Tide isn't", async () => {
    expect(await output('print(csv("") else err { err.message })')).toBe(
      "csv can't read this text: there's nothing in it.\n",
    );
    const spy = vi.spyOn(csv, "parseCsv").mockImplementation(() => {
      throw new Error("a bug in Tide");
    });
    await expect(run('csv("a")', { host: new MemoryHost() })).rejects.toThrow("a bug in Tide");
    spy.mockRestore();
  });
});

describe("writing CSV", () => {
  it("writes maps and records, quoting only what needs it", async () => {
    expect(csv.writeCsv([["a,b", 'say "hi"', "two\nlines", " x", "plain"]], ",")).toBe(
      '"a,b","say ""hi""","two\nlines"," x",plain\n',
    );
    expect(csv.writeCsv([["a,b", "c;d"]], ";")).toBe('a,b;"c;d"\n');
    const source = `type Item { name, price }
print(to_csv([Item("Tea", 3.50), Item("Cake", none)]))
print(to_csv([[1: true, "due": date("2026-12-23")]], by: ";"))`;
    expect(await output(source)).toBe("name,price\nTea,3.50\nCake,\n\n1;due\ntrue;2026-12-23\n\n");
  });

  it("gives every row the same columns", async () => {
    expect(await output('print(to_csv([["a": 1], ["b": 2, "a": 3]]))')).toBe("a,b\n1,\n3,2\n\n");
    expect(await output('print(to_csv([]) == "")')).toBe("true\n");
  });

  it("reads back what it wrote", async () => {
    const rows = String.raw`[["a": "x,\"y\"\n", "": " "], ["a": "", "": "é👋🏽"]]`;
    expect(await output(`let rows = ${rows}\nprint(csv(to_csv(rows)) == rows)`)).toBe("true\n");
    expect(await output('let rows = [["a": ""], ["a": "1"]]\nprint(csv(to_csv(rows)) == rows)')).toBe("true\n");
  });

  it("explains what can't be a row or a cell", async () => {
    expect(await output("to_csv([[1, 2]])")).toContain(
      "to_csv needs each row to be a Map or a record, but row 1 is a List",
    );
    const list = await output('to_csv([["a": 1], ["a": [1]]])');
    expect(list).toContain("A cell can't hold a List: it's in row 2, under \"a\".");
    expect(list).toContain("join it");
    expect(await output('to_csv([[1: 2, "1": 3]])')).toContain("Row 1 has the same key as both a String and an Int");
    for (const by of ['""', '";;"', '"\\""', '"\\n"']) {
      expect(await output(`csv("a", by: ${by})`), by).toContain("'by' must be one character");
    }
    expect(await output('to_csv([["a": 1]], by: 5)')).toContain("to_csv needs a String for 'by'");
    expect(await output('csv("a", by: 5)')).toContain("csv needs a String for 'by'");
    expect(await output("csv(5)")).toContain('Hint: For example: csv(read_file("sales.csv"))');
  });
});

describe("writing JSON", () => {
  it("writes each kind of value", async () => {
    const source = `type Item { name, price }
print(to_json([Item("Tea \\"hot\\"", 3.50), none, true, -7, [1: "a"], [:], []]))
print(to_json([date("2026-12-23"), datetime("2026-12-23 14:30")]))`;
    expect(await output(source)).toBe(
      '[{"name": "Tea \\"hot\\"", "price": 3.50}, null, true, -7, {"1": "a"}, {}, []]\n["2026-12-23", "2026-12-23T14:30:00+02:00"]\n',
    );
  });

  it("keeps every digit, and is JSON that others can read", () => {
    const text = '{"id": 12345678901234567890, "n": [0.10, {"deep": []}], "é\\n": "\\\\"}';
    expect(writeJson(parseJson(text))).toBe(text);
    const pretty = writeJson(parseJson(text), "  ");
    expect(pretty.split("\n").slice(0, 5)).toEqual([
      "{",
      '  "id": 12345678901234567890,',
      '  "n": [',
      "    0.10,",
      "    {",
    ]);
    expect(JSON.parse(pretty)).toEqual(JSON.parse(text));
  });

  it("explains what JSON can't hold", async () => {
    expect(await output("to_json([print])")).toContain("JSON can't hold a Function.");
    expect(await output('to_json([1: 2, "1": 3])')).toContain("a Map with the same key as both a String and an Int");
    expect(await output("to_json(1, pretty: 2)")).toContain("to_json needs a Bool for 'pretty'");
  });

  it("lets a bug in Tide through", async () => {
    const broken = { kind: "list", items: null } as unknown as Value;
    const host = new MemoryHost();
    const { BUILTINS } = await import("../src/builtins.js");
    const site = { span: { line: 1, column: 1, length: 1 }, argSpans: [], piped: false };
    const call = { ...site, host, callFunction: vi.fn(), waitFor: vi.fn() };
    await expect(BUILTINS.get("to_json")!.run([broken], call)).rejects.toThrow(TypeError);
  });
});

describe("group_by", () => {
  it("puts items in groups, in the order they first appear", async () => {
    expect(await output('print(group_by(["tea", "cake", "jam"], w => w.length))')).toBe(
      '[3: ["tea", "jam"], 4: ["cake"]]\n',
    );
    expect(await output("print(group_by([], x => x))")).toBe("[:]\n");
  });

  it("copies the items, so changing a group leaves the list alone", async () => {
    const source =
      'let xs = [[1]]\nvar groups = group_by(xs, x => "all")\ngroups["all"][1].add(2)\nprint(xs)\nprint(groups)';
    expect(await output(source)).toBe('[[1]]\n["all": [[1, 2]]]\n');
  });

  it("needs a String or an Int to group by", async () => {
    const message = await output("group_by([1.5], x => x)");
    expect(message).toContain(
      "The function given to group_by must give a String or an Int, but it gave a Decimal (1.5).",
    );
    expect(message).toContain('put it in a string: x => "{x.date}"');
  });
});
