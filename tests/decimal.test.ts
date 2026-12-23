// Tide's own decimals (src/decimal/), which every sum with a point relies on.
//
// The first half checks answers worked out by hand. The second half does
// thousands of random sums with decimal.js too, a well-known package that's
// installed only for these tests, and expects the same answers.
import { readFile, readdir } from "node:fs/promises";
import { Decimal as Reference } from "decimal.js";
import { describe, expect, it } from "vitest";
import { Decimal, MOST_PLACES, PRECISION } from "../src/decimal/decimal.js";
import { countDigits, countEndingZeros, divideDown, dropDigits } from "../src/decimal/digits.js";
import { runToText } from "./run.js";

const d = (text: string) => Decimal.fromText(text);
const NINES = "9".repeat(PRECISION);

it("stands on its own, using nothing outside its folder", async () => {
  const folder = new URL("../src/decimal/", import.meta.url);
  for (const file of await readdir(folder)) {
    const source = await readFile(new URL(file, folder), "utf8");
    for (const [, from] of source.matchAll(/\bfrom\s+"([^"]+)"/g)) expect(from, file).toMatch(/^\.\/[^/]+$/);
  }
});

describe("digits", () => {
  it("counts digits and the zeros at the end", () => {
    expect([0n, 7n, 450n, -450n].map(countDigits)).toEqual([1, 1, 3, 3]);
    expect([0n, 7n, 4500n, -4500n, 1001n].map(countEndingZeros)).toEqual([0, 0, 2, 2, 0]);
  });

  it("drops digits, rounding to the nearest and halves to the even neighbour", () => {
    for (const [value, rounded] of [
      [1234n, 12n],
      [1278n, 13n],
      [1250n, 12n],
      [1350n, 14n],
      [1251n, 13n],
      [1349n, 13n],
      [50n, 0n],
      [51n, 1n],
      [9999n, 100n],
    ]) {
      expect(dropDigits(value, 2), `${value}`).toBe(rounded);
      expect(dropDigits(-value, 2), `-${value}`).toBe(-rounded);
    }
  });

  it("can round halves away from zero instead", () => {
    for (const [value, rounded] of [
      [1249n, 12n],
      [1250n, 13n],
      [1350n, 14n],
      [50n, 1n],
    ]) {
      expect(dropDigits(value, 2, "away"), `${value}`).toBe(rounded);
      expect(dropDigits(-value, 2, "away"), `-${value}`).toBe(-rounded);
    }
  });

  it("divides rounding down, whatever the signs", () => {
    expect([divideDown(7n, 2n), divideDown(-7n, 2n), divideDown(7n, -2n), divideDown(-7n, -2n)]).toEqual([
      3n,
      -4n,
      -4n,
      3n,
    ]);
    expect([divideDown(6n, 2n), divideDown(-6n, 2n), divideDown(0n, -2n)]).toEqual([3n, -3n, 0n]);
  });
});

describe("Decimal", () => {
  it("reads and writes numbers", () => {
    for (const [text, shown] of [
      ["4.50", "4.5"],
      ["-4.50", "-4.5"],
      ["+4.5", "4.5"],
      ["0.07", "0.07"],
      ["-0.07", "-0.07"],
      ["007", "7"],
      ["1200", "1200"],
      ["1.5e-7", "0.00000015"],
      ["1.5E+3", "1500"],
      ["12e1", "120"],
      ["0.00", "0"],
      ["-0.0", "0"],
      ["0e50", "0"],
      [`${NINES}${NINES}.25`, `${NINES}${NINES}.25`], // reading never rounds
    ]) {
      expect(d(text).toText(), text).toBe(shown);
    }
    expect(Decimal.fromInt(-1200n).toText()).toBe("-1200");
  });

  it("adds zeros to show the places asked for", () => {
    expect(d("9").toText(2)).toBe("9.00");
    expect(d("-1200").toText(1)).toBe("-1200.0");
    expect(d("4.5").toText(3)).toBe("4.500");
    expect(d("0").toText(2)).toBe("0.00");
    expect(d("0.125").toText(1)).toBe("0.125"); // never fewer than it needs
  });

  it("gives equal numbers one form", () => {
    expect(d("4.50")).toEqual(d("4.5"));
    expect(d("1200")).toEqual(d("12e2"));
    expect(d("1.5").minus(d("1.5"))).toEqual(d("0"));
  });

  it("knows its sign, its size and its places", () => {
    expect([d("-2"), d("0"), d("0.1")].map((n) => n.sign)).toEqual([-1, 0, 1]);
    expect([d("450"), d("4.5"), d("0.045"), d("0")].map((n) => n.magnitude)).toEqual([2, 0, -2, 0]);
    expect([d("4.50"), d("1200"), d("0.045")].map((n) => n.places)).toEqual([1, 0, 3]);
  });

  it("adds, subtracts and multiplies exactly", () => {
    expect(d("0.1").plus(d("0.2"))).toEqual(d("0.3"));
    expect(d("4.5").plus(d("0.07"))).toEqual(d("4.57"));
    expect(d("1").minus(d("0.9"))).toEqual(d("0.1"));
    expect(d("0").minus(d("0.9"))).toEqual(d("-0.9"));
    expect(d("0.9").plus(d("0"))).toEqual(d("0.9"));
    expect(d("1.1").times(d("-1.1"))).toEqual(d("-1.21"));
    expect(d("-1.5").negate()).toEqual(d("1.5"));
  });

  it("rounds results to 34 digits", () => {
    expect(d(NINES).plus(d("1")).toText()).toBe("1" + "0".repeat(PRECISION));
    expect(d(`${NINES}4`).plus(d("0")).toText()).toBe(`${NINES}0`);
    expect(
      d("0")
        .plus(d(`${NINES}4`))
        .toText(),
    ).toBe(`${NINES}0`);
    expect(d("1").dividedBy(d("3")).toText()).toBe("0." + "3".repeat(PRECISION));
    expect(d("2").dividedBy(d("3")).toText()).toBe("0." + "6".repeat(PRECISION - 1) + "7");
    expect(d("-2").dividedBy(d("3")).toText()).toBe("-0." + "6".repeat(PRECISION - 1) + "7");
    expect(d("7").dividedBy(d("2"))).toEqual(d("3.5"));
    expect(d("0").dividedBy(d("-3"))).toEqual(d("0"));
  });

  it("sees what's far below the last digit when it decides how to round", () => {
    // Exactly halfway rounds to the even digit; a hair more or less doesn't.
    const halfway = d("1" + "0".repeat(33) + "5"); // 35 digits, ending in 5
    const [down, up] = ["1" + "0".repeat(34), "1" + "0".repeat(32) + "10"];
    expect(halfway.plus(d("0")).toText()).toBe(down);
    expect(halfway.plus(d("1e-900")).toText()).toBe(up);
    expect(halfway.minus(d("1e-900")).toText()).toBe(down);
    expect(d("1e-900").minus(halfway).toText()).toBe(`-${down}`);
    // The same for a division that goes on long after a 5.
    expect(d("1e40").plus(d("-1e-5")).toText()).toBe("1" + "0".repeat(40));
  });

  it("divides rounding down, exactly, however big the answer is", () => {
    expect(d("7.5").dividedDown(d("2"))).toBe(3n);
    expect(d("-7.5").dividedDown(d("2"))).toBe(-4n);
    expect(d("7.5").remainder(d("2"))).toEqual(d("1.5"));
    expect(d("-7.5").remainder(d("2"))).toEqual(d("0.5"));
    expect(d("7.5").remainder(d("-2"))).toEqual(d("-0.5"));
    const big = `1${"0".repeat(37)}1`;
    expect(d(`${big}.5`).dividedDown(d("1"))).toBe(BigInt(big));
    expect(d(`${big}.5`).remainder(d("1"))).toEqual(d("0.5"));
  });

  it("compares", () => {
    const inOrder = ["-1e50", "-2.5", "-2.4", "-0.1", "0", "1e-50", "0.1", "2.4", "2.45", "2.5", "10", "1e50"].map(d);
    inOrder.forEach((a, i) =>
      inOrder.forEach((b, j) => expect(Math.sign(a.compare(b)), `${a.toText()} ${b.toText()}`).toBe(Math.sign(i - j))),
    );
    expect(d("2.50").compare(d("2.5"))).toBe(0);
  });

  it("turns into whole numbers and JavaScript numbers", () => {
    expect([d("4.9"), d("-4.9"), d("1200"), d("0.5")].map((n) => n.toInt())).toEqual([4n, -4n, 1200n, 0n]);
    expect([d("4.9"), d("-1200"), d("0")].map((n) => n.toNumber())).toEqual([4.9, -1200, 0]);
  });

  it("stops at a size nobody needs, before it fills the memory", () => {
    const huge = d(`1e${MOST_PLACES}`);
    const tiny = d(`1e-${MOST_PLACES}`);
    expect(huge.plus(d("1"))).toEqual(huge);
    expect(() => huge.times(d("10"))).toThrow(RangeError);
    expect(tiny.times(d("1"))).toEqual(tiny);
    expect(tiny.dividedBy(d("10"))).toEqual(d("0")); // too small to tell from nothing
  });
});

describe("in a program", () => {
  it("says so when a number gets too big", async () => {
    const printed = await runToText("var x = 1.5\nrepeat 60 { x = x * x }\nprint(x)", "a.tide");
    expect(printed).toContain("Error E219 on line 2, column 13");
    expect(printed).toContain("This number is too big for Tide to work with.");
    expect(printed).toContain("Hint: A Decimal can have up to 999,999 digits before the point.");
  });

  it("gives exact whole-number division and remainders for long numbers", async () => {
    const n = `1${"0".repeat(37)}1`;
    expect(await runToText(`print(${n}.5 // 1)\nprint(${n}.5 % 1)`, "a.tide")).toBe(`${n}\n0.5\n`);
  });
});

describe("the same answers as decimal.js", () => {
  const Rounded = Reference.clone({ precision: PRECISION, rounding: Reference.ROUND_HALF_EVEN });
  // With this many digits, nothing in these tests needs rounding.
  const Exact = Reference.clone({ precision: 1000 });

  // The same "random" numbers every time, so a failure can be repeated (a
  // linear congruential generator, like the fake dice in tests/run.ts).
  let seed = 20261222;
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const digits = (count: number) => Array.from({ length: count }, () => random(10)).join("");

  /** A number of a kind that's likely to go wrong: short, long, all nines, halfway, tiny, huge or zero. */
  function number(): string {
    const sign = random(2) ? "-" : "";
    switch (random(9)) {
      case 0:
        return `${sign}${random(100)}`;
      case 1:
        return `${sign}${random(1000)}.${digits(2)}`;
      case 2:
        return `${sign}0.${"0".repeat(random(40))}${digits(3)}`;
      case 3:
        return `${sign}${"9".repeat(1 + random(40))}.${"9".repeat(1 + random(10))}`;
      case 4:
        return `${sign}${1 + random(9)}${digits(33)}5`;
      case 5:
        return `${sign}${1 + random(9)}${digits(33)}5${"0".repeat(random(20))}${random(2)}`;
      case 6:
        return `${sign}${1 + random(9)}.${digits(random(60) + 1)}`;
      case 7:
        return `${sign}${1 + random(99)}e${random(160) - 80}`;
      default:
        return random(3) ? `${sign}${1 + random(9)}${"0".repeat(random(45))}` : "0";
    }
  }
  const pairs = Array.from({ length: 20_000 }, () => [number(), number()]);

  /** Checks one operation on every pair. (One `expect` for each would take far longer than the sums.) */
  function same(work: (a: string, b: string) => [ours: string, theirs: string], skipZero = false): void {
    const wrong: string[] = [];
    for (const [a, b] of pairs) {
      if (skipZero && d(b).sign === 0) continue;
      const [ours, theirs] = work(a, b);
      if (ours !== theirs) wrong.push(`${a} and ${b}: ${ours}, not ${theirs}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  }
  const text = (n: Reference) => n.toFixed();

  it("reading and writing", () => {
    same((a, b) => [d(a).toText(), text(new Exact(a))]);
    same((a) => [d(a).toText(100), new Exact(a).toFixed(Math.max(100, new Exact(a).decimalPlaces()))]);
    same((a) => [`${d(a).places} ${d(a).magnitude}`, `${new Exact(a).decimalPlaces()} ${new Exact(a).e}`]);
  });

  it("+", () => same((a, b) => [d(a).plus(d(b)).toText(), text(new Rounded(a).plus(b))]));
  it("-", () => same((a, b) => [d(a).minus(d(b)).toText(), text(new Rounded(a).minus(b))]));
  it("*", () => same((a, b) => [d(a).times(d(b)).toText(), text(new Rounded(a).times(b))]));
  it("/", () => same((a, b) => [d(a).dividedBy(d(b)).toText(), text(new Rounded(a).div(b))], true));

  it("square roots", () => {
    same((a) => {
      const size = a.replace("-", "");
      return [d(size).squareRoot().toText(), text(new Rounded(size).sqrt())];
    });
  });

  it("// and %, worked out with enough digits to be exact", () => {
    // Both at once, because decimal.js takes a while to divide this exactly.
    same((a, b) => {
      const x = new Exact(a);
      const whole = x.div(b).floor();
      const left = new Rounded(x.minus(whole.times(b))).plus(0);
      return [`${d(a).dividedDown(d(b))} and ${d(a).remainder(d(b)).toText()}`, `${text(whole)} and ${text(left)}`];
    }, true);
  });

  it("rounding to some decimal places, halves away from zero", () => {
    for (const places of [0, 2, 10]) {
      same((a) => [
        d(a).roundedTo(places).toText(),
        text(new Exact(a).toDecimalPlaces(places, Exact.ROUND_HALF_UP).plus(0)),
      ]);
    }
  });

  it("comparing, and dropping what's after the point", () => {
    same((a, b) => [`${Math.sign(d(a).compare(d(b)))}`, `${new Exact(a).comparedTo(b)}`]);
    same((a) => [`${d(a).toInt()}`, text(new Exact(a).trunc())]);
  });
});
