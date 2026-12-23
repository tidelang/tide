// Exact decimal numbers, like 4.50. This folder is Tide's own: it needs
// nothing else in the project, and no packages.
//
// JavaScript's numbers are binary, and binary can't write 0.1 exactly, just
// as decimals can't write 1/3. That's why 0.1 + 0.2 is 0.30000000000000004
// in many languages. So a decimal here is two whole numbers instead: its
// digits, and a power of ten that says where the point goes.
//
//   4.5   is  45 × 10^-1     digits 45, exponent -1
//   0.07  is   7 × 10^-2     digits  7, exponent -2
//   1200  is  12 × 10^2      digits 12, exponent  2
//
// Whole numbers are easy to get exactly right, so sums on the digits are
// too. To add, line up the points first, as on paper:
//
//   4.5 + 0.07  →  450 and 7, both × 10^-2  →  457 × 10^-2  →  4.57
//
// Adding and multiplying are exact until a result needs more than 34
// digits; then it's rounded to 34. Division often never ends (1 / 3), so it
// stops there too.

import { countDigits, countEndingZeros, divideDown, dropDigits, powerOfTen, wholeRoot } from "./digits.js";

/** The most digits a result keeps. 34 is what banking standards use ("decimal128"). */
export const PRECISION = 34;

/**
 * The longest a result may get, in digits before or after the point. A
 * number that doubles in length again and again would otherwise fill the
 * memory as soon as it's printed. Python's decimals stop here too.
 */
export const MOST_PLACES = 999_999;

export class Decimal {
  /**
   * Private, so every Decimal is made by `make`, which gives each number
   * just one form: 4.50 is always 45 × 10^-1, never 450 × 10^-2.
   */
  private constructor(
    /** Every digit, as a whole number, with the sign. It never ends in 0 (except for zero itself). */
    readonly digits: bigint,
    /** The power of ten to multiply `digits` by. */
    readonly exponent: number,
  ) {}

  private static make(digits: bigint, exponent: number): Decimal {
    if (digits === 0n) return new Decimal(0n, 0);
    const zeros = countEndingZeros(digits);
    return zeros === 0 ? new Decimal(digits, exponent) : new Decimal(digits / powerOfTen(zeros), exponent + zeros);
  }

  /** Makes the result of a sum: rounded to 34 digits, and not too long to work with. */
  private static result(digits: bigint, exponent: number): Decimal {
    const extra = countDigits(digits) - PRECISION;
    const rounded =
      extra > 0 ? Decimal.make(dropDigits(digits, extra), exponent + extra) : Decimal.make(digits, exponent);
    // A RangeError is what JavaScript itself throws for a whole number that's
    // too big, so the interpreter gives both the same friendly message.
    if (rounded.magnitude > MOST_PLACES) throw new RangeError("Maximum Decimal size exceeded");
    // Too small to tell from nothing.
    return rounded.magnitude < -MOST_PLACES ? Decimal.make(0n, 0) : rounded;
  }

  static fromInt(value: bigint): Decimal {
    return Decimal.make(value, 0);
  }

  /** Reads `4.50`, `-3` or `1.5e-7`. Every digit counts: only results are rounded. The caller checks it's a number. */
  static fromText(text: string): Decimal {
    const [number, power = "0"] = text.toLowerCase().split("e");
    const [whole, fraction = ""] = number.split(".");
    // BigInt reads "-05", but not "+5".
    return Decimal.make(BigInt((whole + fraction).replace("+", "")), Number(power) - fraction.length);
  }

  // -------------------------------------------------------------------------
  // About a number
  // -------------------------------------------------------------------------

  /** -1, 0 or 1: below zero, zero or above it. */
  get sign(): number {
    return this.digits === 0n ? 0 : this.digits < 0n ? -1 : 1;
  }

  /** The power of ten of its first digit: 2 for 450, 0 for 4.5, -2 for 0.045. */
  get magnitude(): number {
    return countDigits(this.digits) - 1 + this.exponent;
  }

  /** How many decimal places it needs: 1 for 4.50 (it's 4.5), 0 for 1200. */
  get places(): number {
    return Math.max(0, -this.exponent);
  }

  // -------------------------------------------------------------------------
  // Arithmetic
  // -------------------------------------------------------------------------

  negate(): Decimal {
    return new Decimal(-this.digits, this.exponent);
  }

  plus(other: Decimal): Decimal {
    if (this.sign === 0) return Decimal.result(other.digits, other.exponent);
    if (other.sign === 0) return Decimal.result(this.digits, this.exponent);
    const [big, small] = this.magnitude >= other.magnitude ? [this, other] : [other, this];
    // Lining up 10^900000 with 1 would take 900,000 digits, only to round
    // them away. When the small number is that far below the last digit
    // that's kept, all that matters is whether it's a bit more or a bit
    // less, so any tiny number with the same sign gives the same answer.
    const lastKept = Math.min(big.exponent, big.magnitude - PRECISION) - 2;
    if (small.magnitude < lastKept) {
      return Decimal.result(big.digits * powerOfTen(big.exponent - lastKept) + BigInt(small.sign), lastKept);
    }
    const [a, b, exponent] = lineUp(this, other);
    return Decimal.result(a + b, exponent);
  }

  minus(other: Decimal): Decimal {
    return this.plus(other.negate());
  }

  times(other: Decimal): Decimal {
    return Decimal.result(this.digits * other.digits, this.exponent + other.exponent);
  }

  /** `other` can't be zero: the caller has a friendlier error for that. */
  dividedBy(other: Decimal): Decimal {
    // Long division, on whole numbers: put enough zeros after the first
    // number that the answer has all 34 digits and at least one more, to
    // round by.
    const zeros = Math.max(0, PRECISION + 2 + countDigits(other.digits) - countDigits(this.digits));
    const top = this.digits * powerOfTen(zeros);
    const quotient = top / other.digits;
    // Digits left over mean the answer is a bit further from zero than
    // `quotient`. One more digit, 1, says so, in case it looks exactly halfway.
    const isExact = top % other.digits === 0n;
    const more = isExact ? 0n : BigInt(this.sign * other.sign);
    return Decimal.result(quotient * 10n + more, this.exponent - zeros - other.exponent - 1);
  }

  /** The number that gives this one when multiplied by itself. The caller checks it isn't below zero. */
  squareRoot(): Decimal {
    if (this.digits === 0n) return this;
    // √(d × 10^e) is √d × 10^(e/2), so first make the power of ten even, with
    // enough zeros on the digits that the root has all 34 and more to round by.
    const wanted = 2 * PRECISION + 4 - countDigits(this.digits);
    const zeros = Math.max(0, wanted) + Math.abs((this.exponent - Math.max(0, wanted)) % 2);
    const top = this.digits * powerOfTen(zeros);
    const root = wholeRoot(top);
    // As in dividedBy: one more digit says there was something left over.
    const more = root * root === top ? 0n : 1n;
    return Decimal.result(root * 10n + more, (this.exponent - zeros) / 2 - 1);
  }

  /** The whole number of times `other` fits, rounded down: 7.5 by 2 is 3, and -7.5 by 2 is -4. Never rounded to 34 digits. */
  dividedDown(other: Decimal): bigint {
    const [a, b] = lineUp(this, other);
    return divideDown(a, b);
  }

  /** What's left after `dividedDown`, with the sign of `other`: 7.5 by 2 leaves 1.5. */
  remainder(other: Decimal): Decimal {
    const [a, b, exponent] = lineUp(this, other);
    return Decimal.result(a - b * divideDown(a, b), exponent);
  }

  /** Rounded to at most `places` decimal places. Exactly halfway goes away from zero: 2.5 gives 3, and -2.5 gives -3. */
  roundedTo(places: number): Decimal {
    const extra = -this.exponent - places;
    if (extra <= 0) return this;
    // Not even a tenth of the last place that's kept. Working that out with
    // `dropDigits` could take a number with a million digits.
    if (extra > countDigits(this.digits)) return Decimal.make(0n, 0);
    return Decimal.make(dropDigits(this.digits, extra, "away"), -places);
  }

  // -------------------------------------------------------------------------
  // Comparing
  // -------------------------------------------------------------------------

  /** Below 0 if this is the smaller one, 0 if they're equal, above 0 if it's the bigger one. */
  compare(other: Decimal): number {
    if (this.sign !== other.sign) return this.sign - other.sign;
    // More digits before the point settles it, without lining them up.
    if (this.magnitude !== other.magnitude) return this.magnitude > other.magnitude ? this.sign : -this.sign;
    const [a, b] = lineUp(this, other);
    return a === b ? 0 : a > b ? 1 : -1;
  }

  // -------------------------------------------------------------------------
  // Turning it into something else
  // -------------------------------------------------------------------------

  /** The whole number, without what's after the point: 4.9 gives 4 and -4.9 gives -4. */
  toInt(): bigint {
    return this.exponent >= 0 ? this.digits * powerOfTen(this.exponent) : this.digits / powerOfTen(-this.exponent);
  }

  /** A JavaScript number, which may not be exact: only for things like a timer. */
  toNumber(): number {
    return Number(`${this.digits}e${this.exponent}`);
  }

  /** Written out in full, like 0.0000001 (never 1e-7), with zeros added to show at least `places` decimal places. */
  toText(places = 0): string {
    const sign = this.digits < 0n ? "-" : "";
    const digits = (this.digits < 0n ? -this.digits : this.digits).toString() + "0".repeat(Math.max(0, this.exponent));
    if (this.places === 0) return sign + digits + (places > 0 ? "." + "0".repeat(places) : "");
    const padded = digits.padStart(this.places + 1, "0"); // 7 × 10^-2 → "007" → 0.07
    const point = padded.length - this.places;
    return `${sign}${padded.slice(0, point)}.${padded.slice(point).padEnd(places, "0")}`;
  }
}

/** The digits of two numbers with their points lined up, and the exponent they now share: 4.5 and 0.07 → 450, 7 and -2. */
function lineUp(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const exponent = Math.min(a.exponent, b.exponent);
  return [a.digits * powerOfTen(a.exponent - exponent), b.digits * powerOfTen(b.exponent - exponent), exponent];
}
