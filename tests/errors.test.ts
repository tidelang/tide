// The error formatter and "Did you mean …?" suggestions.
import { describe, expect, it } from "vitest";
import { TideError, closestName, didYouMean, editDistance, formatError } from "../src/errors.js";
import { run } from "../src/index.js";
import { MemoryHost } from "./run.js";

describe("formatError", () => {
  const source = "let a = 1\nprint(totl)\n";

  it("shows the place, the source line, a caret and the hint", () => {
    const error = new TideError(
      "E201",
      "Unknown name 'totl'.",
      { line: 2, column: 7, length: 4 },
      "Did you mean 'total'?",
    );
    expect(formatError(error, source, "x.tide")).toBe(
      [
        "Error E201 on line 2, column 7 in x.tide",
        "Unknown name 'totl'.",
        "",
        "  2 | print(totl)",
        "    |       ^^^^",
        "",
        "Hint: Did you mean 'total'?",
        "More: tide explain E201",
      ].join("\n"),
    );
  });

  it("leaves out the file name and hint when there are none", () => {
    const error = new TideError("E201", "Oops.", { line: 1, column: 1, length: 3 });
    expect(formatError(error, source)).toBe(
      "Error E201 on line 1, column 1\nOops.\n\n  1 | let a = 1\n    | ^^^\nMore: tide explain E201",
    );
  });

  it("keeps tabs so the caret lines up under tab-indented code", () => {
    const error = new TideError("E201", "Here.", { line: 1, column: 3, length: 1 });
    expect(formatError(error, "\t\tx")).toContain("  1 | \t\tx\n    | \t\t^");
  });

  it("never underlines past the end of the line, and always shows at least one ^", () => {
    const long = new TideError("E201", "Long.", { line: 1, column: 5, length: 1000 });
    expect(formatError(long, "let abc = 1")).toContain("    |     ^^^^^^^\n".trimEnd());
    const empty = new TideError("E201", "Empty.", { line: 1, column: 1, length: 0 });
    expect(formatError(empty, "")).toContain("    | ^");
  });

  it("copes with a line number past the end of the source", () => {
    const error = new TideError("E201", "Ended.", { line: 9, column: 1, length: 1 });
    expect(formatError(error, "x")).toBe("Error E201 on line 9, column 1\nEnded.\nMore: tide explain E201");
  });

  it("puts line numbers of different widths in a matching gutter", () => {
    const source = Array.from({ length: 12 }, (_, i) => `line${i + 1}`).join("\n");
    const error = new TideError("E201", "Ten.", { line: 10, column: 1, length: 6 });
    expect(formatError(error, source)).toContain("  10 | line10\n     | ^^^^^^");
  });
});

describe("suggestions", () => {
  it("measures edit distance", () => {
    expect(editDistance("lenght", "length")).toBe(1); // a swap of neighbours counts once
    expect(editDistance("rnu", "run")).toBe(1);
    expect(editDistance("abc", "ca")).toBe(3); // not neighbours: no shortcut
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("same", "same")).toBe(0);
    expect(editDistance("kitten", "sitting")).toBe(3);
  });

  it("suggests the closest name, allowing more mistakes in longer names", () => {
    expect(closestName("prnt", ["print", "input"])).toBe("print");
    expect(closestName("ab", ["ac", "xyz"])).toBe("ac"); // short: 1 mistake allowed
    expect(closestName("ab", ["xy"])).toBeUndefined();
    expect(closestName("countr", ["counter"])).toBe("counter"); // medium: 2 allowed
    expect(closestName("totalamnt", ["total_amount"])).toBe("total_amount"); // long: 3 allowed
    expect(closestName("totalamnt", ["something"])).toBeUndefined();
  });

  it("prefers a difference only in capital letters, and never suggests the name itself", () => {
    expect(closestName("True", ["tree", "true"])).toBe("true");
    expect(closestName("x", ["x", "y"])).toBe("y");
    expect(closestName("x", ["x"])).toBeUndefined();
  });

  it("phrases the hint", () => {
    expect(didYouMean("lenght", ["length"])).toBe("Did you mean 'length'?");
    expect(didYouMean("zzz", ["length"])).toBeUndefined();
  });
});

describe("run()", () => {
  it("returns Tide errors as friendly messages", async () => {
    const result = await run("print(nope)", { host: new MemoryHost(), fileName: "a.tide" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain("Error E201 on line 1, column 7 in a.tide");
  });

  it("lets bugs in Tide itself (non-Tide errors) propagate", async () => {
    const host = new MemoryHost();
    host.print = () => {
      throw new Error("host broke");
    };
    await expect(run('print("hi")', { host })).rejects.toThrow("host broke");
  });
});
