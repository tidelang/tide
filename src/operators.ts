// What the operators do: + - * / // % and the comparisons.
//
// This is where Tide's number rules live:
//   - Int op Int stays an Int (BigInt, so it never overflows), except `/`.
//   - `/` always divides exactly and gives a Decimal: 7 / 2 is 3.5.
//   - `//` always gives a whole number (Int): 7 // 2 is 3.
//   - Decimals are exact: 0.1 + 0.2 is exactly 0.3, and they keep their
//     decimal places: 4.50 + 4.50 is 9.00 (see "Decimal places" below).
// and where "no implicit conversions" is enforced: `"5" + 1` is an error.

import type { BinaryOp } from "./ast.js";
import { TideError, type Span } from "./errors.js";
import {
  bool,
  compareDates,
  compareText,
  decimal,
  describeType,
  int,
  isDate,
  isNumber,
  list,
  placesOf,
  str,
  toDecimal,
  copyValue,
  valuesEqual,
  type Value,
} from "./values.js";

const VERBS: Record<string, string> = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
  "//": "divide",
  "%": "take the remainder of",
};

/**
 * The operators handled here. `and`, `or` and `??` are left out on purpose: they
 * short-circuit (the right side may never run), so the interpreter handles
 * them itself. Leaving them out of the type means TypeScript guarantees they
 * never arrive here.
 */
export type ValueOp = Exclude<BinaryOp, "and" | "or" | "??">;
type ArithmeticOp = Exclude<ValueOp, "==" | "!=" | "<" | "<=" | ">" | ">=">;

/** Runs an arithmetic or comparison operator on two values that are already worked out. */
export function applyBinary(op: ValueOp, left: Value, right: Value, span: Span): Value {
  switch (op) {
    case "==":
      return bool(valuesEqual(left, right));
    case "!=":
      // `!=` is the one logic symbol Tide keeps: `not a == b` reads poorly.
      return bool(!valuesEqual(left, right));
    case "<":
    case "<=":
    case ">":
    case ">=":
      return compare(op, left, right, span);
    default:
      return arithmetic(op, left, right, span);
  }
}

function arithmetic(op: ArithmeticOp, left: Value, right: Value, span: Span): Value {
  // `+` also joins two Strings or two Lists. Mixing types is still an error.
  if (op === "+" && left.kind === "string" && right.kind === "string") {
    return str(left.value + right.value);
  }
  if (op === "+" && left.kind === "list" && right.kind === "list") {
    return list([...left.items, ...right.items].map(copyValue));
  }

  if (!isNumber(left) || !isNumber(right)) {
    const mentionsText = left.kind === "string" || right.kind === "string";
    throw new TideError(
      "E202",
      `Can't ${VERBS[op]} ${describeType(left)} and ${describeType(right)}.`,
      span,
      noneHint(left, right) ??
        (isDate(left) || isDate(right) ? DATE_HINT : undefined) ??
        (mentionsText
          ? 'Tide never converts types for you. To put a value inside text, use interpolation: "Total: {total}"'
          : undefined),
    );
  }

  if ((op === "/" || op === "//" || op === "%") && isZero(right)) {
    throw new TideError("E207", "Can't divide by zero.", span, "Check that the number on the right isn't 0 first.");
  }

  // Both Ints: stay in exact whole numbers (except for `/`).
  if (left.kind === "int" && right.kind === "int") {
    const a = left.value;
    const b = right.value;
    switch (op) {
      case "+":
        return int(a + b);
      case "-":
        return int(a - b);
      case "*":
        return int(a * b);
      case "/":
        return decimal(toDecimal(left).dividedBy(toDecimal(right)), 0);
      case "//":
        return int(floorDiv(a, b));
      case "%":
        return int(floorMod(a, b));
    }
  }

  // An Int and a Decimal can be mixed (`2 * 1.5` is 3.0) and give a
  // Decimal. This isn't the hidden conversion the spec forbids (text ↔
  // numbers): both are numbers, and the tour multiplies a price by a qty.
  //
  // Decimal places: the result shows as many places as the inputs make
  // natural, the way you'd work it out on paper (and as Python's decimal
  // module does). An Int counts as 0 places.
  //   + - %  the larger of the two:     4.50 + 1 is 5.50
  //   *      the two added together:    1.5 * 1.25 is 1.875, 4.50 * 2 is 9.00
  //   /      the left's minus the right's: 9.00 / 2 is 4.50
  // `decimal()` adds any places the number itself needs: 7 / 2 needs 1 (3.5),
  // and 1 / 3 never ends, so it already has all 34 digits.
  const a = toDecimal(left);
  const b = toDecimal(right);
  const pa = placesOf(left);
  const pb = placesOf(right);
  switch (op) {
    case "+":
      return decimal(a.plus(b), Math.max(pa, pb));
    case "-":
      return decimal(a.minus(b), Math.max(pa, pb));
    case "*":
      return decimal(a.times(b), pa + pb);
    case "/":
      return decimal(a.dividedBy(b), pa - pb);
    // `//` rounds down (toward minus infinity), as in Python, so -7 // 2 is
    // -4, and always gives a whole-number Int, even from Decimals.
    case "//":
      return int(a.dividedDown(b));
    case "%":
      return decimal(a.remainder(b), Math.max(pa, pb));
  }
}

function compare(op: "<" | "<=" | ">" | ">=", left: Value, right: Value, span: Span): Value {
  let order: number;
  if (isNumber(left) && isNumber(right)) {
    order = toDecimal(left).compare(toDecimal(right));
  } else if (left.kind === "string" && right.kind === "string") {
    // Strings compare ignoring case ("adam" < "Zoe"), the same order sort uses.
    order = compareText(left.value, right.value);
  } else if (isDate(left) && left.kind === right.kind) {
    order = compareDates(left, right as typeof left);
  } else {
    throw new TideError(
      "E202",
      `Can't compare ${describeType(left)} and ${describeType(right)} with ${op}.`,
      span,
      noneHint(left, right) ??
        (isDate(left) || isDate(right)
          ? 'Both sides need to be Dates, or both DateTimes. Text becomes one with date("2026-12-23"), and a DateTime with .date'
          : "Both sides need to be numbers, or both need to be Strings."),
    );
  }
  switch (op) {
    case "<":
      return bool(order < 0);
    case "<=":
      return bool(order <= 0);
    case ">":
      return bool(order > 0);
    case ">=":
      return bool(order >= 0);
  }
}

/**
 * none usually arrives from a lookup that found nothing, like a missing
 * map key, so the hint points at `??`, the way to give a fallback.
 */
export const NONE_HINT =
  "none means there's no value here. To use a fallback when a value is missing, use ??, like: count ?? 0";

/** Whether `date + 7` means days or months isn't clear from the code, so functions say which. */
const DATE_HINT =
  "To move a date, use add_days(date, 7). To count the days from one to another, use days_between(today(), date)";

function noneHint(left: Value, right: Value): string | undefined {
  return left.kind === "none" || right.kind === "none" ? NONE_HINT : undefined;
}

function isZero(value: Value): boolean {
  return (value.kind === "int" && value.value === 0n) || (value.kind === "decimal" && value.value.sign === 0);
}

// `%` is the remainder. Like `//` it rounds down, so the result has the
// sign of the right side: -7 % 3 is 2, and (a // b) * b + a % b is always a.

/** Whole-number division that rounds down. BigInt `/` rounds toward zero, so fix negatives. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

function floorMod(a: bigint, b: bigint): bigint {
  const r = a % b;
  return r !== 0n && r < 0n !== b < 0n ? r + b : r;
}
