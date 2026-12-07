// What the operators do: + - * / // % and the comparisons.
//
// This is where Tide's number rules live:
//   - Int op Int stays an Int (BigInt, so it never overflows), except `/`.
//   - `/` always divides exactly and gives a Decimal: 7 / 2 is 3.5.
//   - `//` always gives a whole number (Int): 7 // 2 is 3.
//   - Decimals are exact: 0.1 + 0.2 is exactly 0.3.
// and where "no implicit conversions" is enforced: `"5" + 1` is an error.

import type { BinaryOp } from "./ast.js";
import { TideError, type Span } from "./errors.js";
import {
  bool,
  decimal,
  describeType,
  int,
  isNumber,
  list,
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
 * The operators handled here. `and` / `or` are left out on purpose: they
 * short-circuit (the right side may never run), so the interpreter handles
 * them itself. Leaving them out of the type means TypeScript guarantees they
 * never arrive here.
 */
export type ValueOp = Exclude<BinaryOp, "and" | "or">;
type ArithmeticOp = Exclude<ValueOp, "==" | "!=" | "<" | "<=" | ">" | ">=">;

/** Runs an arithmetic or comparison operator on two values that are already worked out. */
export function applyBinary(op: ValueOp, left: Value, right: Value, span: Span): Value {
  switch (op) {
    case "==":
      return bool(valuesEqual(left, right));
    case "!=":
      // SPEC-GAP: not-equals — `!=` isn't in the spec, but `not a == b` reads
      // poorly and every other language has it, so Tide accepts it.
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
  // SPEC-GAP: joining-with-plus — the spec prefers interpolation, but `+`
  // also joins two Strings or two Lists. Mixing types is still an error.
  if (op === "+" && left.kind === "string" && right.kind === "string") {
    return str(left.value + right.value);
  }
  if (op === "+" && left.kind === "list" && right.kind === "list") {
    return list([...left.items, ...right.items].map(copyValue));
  }

  if (!isNumber(left) || !isNumber(right)) {
    const mentionsText = left.kind === "string" || right.kind === "string";
    throw new TideError(
      `Can't ${VERBS[op]} ${describeType(left)} and ${describeType(right)}.`,
      span,
      mentionsText
        ? 'Tide never converts types for you. To put a value inside text, use interpolation: "Total: {total}"'
        : undefined,
    );
  }

  if ((op === "/" || op === "//" || op === "%") && isZero(right)) {
    throw new TideError("Can't divide by zero.", span, "Check that the number on the right isn't 0 first.");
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
        return decimal(toDecimal(left).div(toDecimal(right)));
      case "//":
        return int(floorDiv(a, b));
      case "%":
        return int(floorMod(a, b));
    }
  }

  // SPEC-GAP: int-decimal-mixing — an Int and a Decimal can be mixed in
  // arithmetic (`2 * 1.5` is 3.0); the result is a Decimal. This isn't the
  // kind of hidden conversion the spec forbids (text ↔ numbers), and the
  // spec's own tour multiplies a Decimal price by an Int quantity.
  const a = toDecimal(left);
  const b = toDecimal(right);
  switch (op) {
    case "+":
      return decimal(a.plus(b));
    case "-":
      return decimal(a.minus(b));
    case "*":
      return decimal(a.times(b));
    case "/":
      return decimal(a.div(b));
    // SPEC-GAP: floor-division — `//` rounds down (toward minus infinity), as
    // in Python, so -7 // 2 is -4. With Decimals it still gives an Int.
    case "//":
      return int(BigInt(a.div(b).floor().toFixed()));
    case "%":
      return decimal(a.minus(b.times(a.div(b).floor())));
  }
}

function compare(op: "<" | "<=" | ">" | ">=", left: Value, right: Value, span: Span): Value {
  let order: number;
  if (isNumber(left) && isNumber(right)) {
    order = toDecimal(left).comparedTo(toDecimal(right));
  } else if (left.kind === "string" && right.kind === "string") {
    // SPEC-GAP: string-ordering — Strings can be compared with < and >,
    // character by character (Unicode code order).
    order = left.value < right.value ? -1 : left.value > right.value ? 1 : 0;
  } else {
    throw new TideError(
      `Can't compare ${describeType(left)} and ${describeType(right)} with ${op}.`,
      span,
      "Both sides need to be numbers, or both need to be Strings.",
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

function isZero(value: Value): boolean {
  return (value.kind === "int" && value.value === 0n) || (value.kind === "decimal" && value.value.isZero());
}

// SPEC-GAP: remainder-operator — `%` (remainder) isn't in the spec, but the
// v0.1 done-line is "FizzBuzz runs", which needs it. Like `//` it rounds
// down, so the result has the sign of the right side: -7 % 3 is 2.

/** Whole-number division that rounds down. BigInt `/` rounds toward zero, so fix negatives. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

function floorMod(a: bigint, b: bigint): bigint {
  const r = a % b;
  return r !== 0n && r < 0n !== b < 0n ? r + b : r;
}
