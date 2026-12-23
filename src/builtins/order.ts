// Putting values in order, for sort, min and max.

import { TideError, type Span } from "../errors.js";
import { NONE_HINT } from "../operators.js";
import {
  TYPE_NAMES,
  compareDates,
  compareText,
  isDate,
  isNumber,
  showValue,
  toDecimal,
  type Value,
} from "../values.js";
import type { BuiltinSite } from "./shared.js";

export type NumberValue = Extract<Value, { kind: "int" | "decimal" }>;

/** Below 0 if `a` comes first, 0 if they're equal, above 0 if `b` does: the same order as `<`. Both are of one kind (see requireOneKind). */
export function inOrder(a: Value, b: Value): number {
  if (a.kind === "string" && b.kind === "string") return compareText(a.value, b.value);
  if (isDate(a) && isDate(b)) return compareDates(a, b);
  return toDecimal(a as NumberValue).compare(toDecimal(b as NumberValue));
}

export const hasOrder = (value: Value) => isNumber(value) || value.kind === "string" || isDate(value);

/**
 * Checks that a list's items can be put in order. Looking at every item
 * first means a mistake is found the same way whatever order they're in.
 */
export function requireOrder(name: string, items: Value[], call: BuiltinSite): void {
  const wrong = items.findIndex((item) => !hasOrder(item));
  if (wrong !== -1) {
    const item = items[wrong];
    const [works, instead] =
      name === "sort"
        ? [
            "put numbers, Strings or dates in order",
            "To choose what to sort by, use by: sort(items, by: item => item.price)",
          ]
        : ["compare numbers, Strings or dates", `Give it what to compare: ${name}(map(items, item => item.price))`];
    throw new TideError(
      "E211",
      `${name} can only ${works}, but item ${wrong + 1} is ${showValue(item)}.`,
      call.argSpans[0],
      item.kind === "record" || item.kind === "map" ? instead : item.kind === "none" ? NONE_HINT : undefined,
    );
  }
  const use = name === "sort" ? "sort" : "compare";
  requireOneKind(
    name,
    items,
    call.argSpans[0],
    `A list to ${use} needs items that are all one kind, like all numbers.`,
  );
}

/** What a value can be put in order with: any number with any other, and the rest only with their own kind. */
const orderKind = (value: Value) => (isNumber(value) ? "numbers" : `${TYPE_NAMES[value.kind]}s`);

/** Checks that values are all numbers, all Strings or all dates, since there's no order between those. */
export function requireOneKind(name: string, values: Value[], span: Span, hint: string): void {
  // Numbers come first in the message, so it reads the same whatever order they're in.
  const kinds = [...new Set(values.map(orderKind))].sort((a, b) => +(b === "numbers") - +(a === "numbers"));
  if (kinds.length < 2) return;
  throw new TideError("E202", `${name} can't put ${kinds[0]} and ${kinds[1]} in order together.`, span, hint);
}

/** What the function given to sort gives for an item: something that has an order. */
export function requireSortKey(key: Value, call: BuiltinSite): void {
  if (hasOrder(key)) return;
  throw new TideError(
    "E211",
    `The function given to sort must give a number, a String or a date, but it gave ${showValue(key)}.`,
    call.argSpans[1],
    key.kind === "none" ? NONE_HINT : "Give back what to sort by, like: sort(items, by: item => item.price)",
  );
}
