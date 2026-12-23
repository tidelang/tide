// Small built-ins that everyday scripts keep needing: lists (unique, any,
// all, shuffle, position_of), numbers (abs, round_up, round_down, average,
// power, sqrt, with_commas) and text for reports (align_left, align_right,
// repeat_text).

import { TideError } from "../errors.js";
import { NONE_HINT, applyBinary } from "../operators.js";
import {
  NONE,
  bool,
  characters,
  copyValue,
  decimal,
  int,
  isNumber,
  list,
  repr,
  showValue,
  str,
  stringLength,
  toDecimal,
  valuesEqual,
  type Callable,
  type IntValue,
  type StringValue,
  type Value,
} from "../values.js";
import type { NumberValue } from "./order.js";
import {
  TEXT_HINT,
  checkEach,
  eachWho,
  expectArgs,
  itemsOf,
  need,
  requireAnswer,
  requireNumbers,
  textOf,
  type BuiltinBody,
  type BuiltinSite,
} from "./shared.js";

/** any or all. Both stop as soon as they know: at the first `true` for any, and the first `false` for all. */
function questionBuiltin(name: "any" | "all", stopsAt: boolean): BuiltinBody {
  return {
    kind: "builtin",
    params: ["items", "fn"],
    gives: ["bool"],
    check(args, call) {
      checkEach(name, args, call);
    },
    async run(args, call) {
      const fn = args[1] as Callable;
      for (const item of itemsOf(args[0])) {
        const answer = await call.callFunction(fn, [item], eachWho(name, fn));
        if (requireAnswer(name, answer, call) === stopsAt) return bool(stopsAt);
      }
      return bool(!stopsAt);
    },
  };
}

/** Checks that the first value is a number. */
function needNumber(name: string, args: (Value | undefined)[], call: BuiltinSite): void {
  const value = args[0] as Value;
  if (isNumber(value)) return;
  throw new TideError(
    "E211",
    `${name} needs a number, but this is ${showValue(value)}.`,
    call.argSpans[0],
    value.kind === "string"
      ? `Turn text into a number first: ${name}(decimal(text))`
      : value.kind === "none"
        ? NONE_HINT
        : undefined,
  );
}

/** A built-in that takes one number and gives something back. */
function numberBuiltin(
  name: string,
  gives: BuiltinBody["gives"],
  example: string,
  work: (number: NumberValue, call: BuiltinSite) => Value,
): BuiltinBody {
  return {
    kind: "builtin",
    params: ["number"],
    gives,
    check(args, call) {
      expectArgs(name, this.params, args, call, 1, example);
      needNumber(name, args, call);
    },
    async run([number], call) {
      return work(number as NumberValue, call);
    },
  };
}

/** The most characters a line can be filled to, or times a text can be repeated: enough for any report. */
const MOST = 1_000_000n;

/** Checks a count of characters or times, once it's known. */
function requireCount(name: string, param: string, value: Value, call: BuiltinSite): number {
  const count = (value as IntValue).value;
  if (count >= 0n && count <= MOST) return Number(count);
  throw new TideError(
    "E211",
    `${name} needs a '${param}' from 0 to 1,000,000, but this is ${count}.`,
    call.argSpans[1],
  );
}

/** align_left or align_right: fills text with spaces to a width, so columns line up. Longer text stays whole. */
function alignBuiltin(name: string, put: (text: string, spaces: string) => string): BuiltinBody {
  return {
    kind: "builtin",
    params: ["text", "width"],
    gives: ["string"],
    check(args, call) {
      expectArgs(name, this.params, args, call, 2, `${name}(name, 12)`);
      need(name, this.params, args, 0, "string", call, `To line up a number, put it in a string: ${name}("{n}", 8)`);
      need(name, this.params, args, 1, "int", call, `For example: ${name}(name, 12)`);
    },
    async run([text, width], call) {
      const missing = requireCount(name, "width", width, call) - stringLength(textOf(text));
      return str(put(textOf(text), " ".repeat(Math.max(0, missing))));
    },
  };
}

/** The whole number at or below a number. */
const down = (number: Value, call: BuiltinSite) => applyBinary("//", number, int(1n), call.span) as IntValue;

/** The most times power multiplies. More than any real sum needs, and few enough to be quick. */
const MOST_POWER = 10_000n;

export const HELPER_BUILTINS = {
  unique: {
    kind: "builtin",
    params: ["items"],
    gives: ["list"],
    check(args, call) {
      expectArgs("unique", this.params, args, call, 1, "unique([1, 2, 1])");
      need("unique", this.params, args, 0, "list", call);
    },
    async run([items]) {
      // Text is by far the commonest, and a Set finds it at once. Anything
      // else is compared with == against what's been kept.
      const texts = new Set<string>();
      const others: Value[] = [];
      const kept = itemsOf(items).filter((item) => {
        if (item.kind === "string") return !texts.has(item.value) && texts.add(item.value);
        return !others.some((other) => valuesEqual(other, item)) && others.push(item);
      });
      return list(kept.map(copyValue));
    },
  },

  // For an empty list, any gives false and all gives true.
  any: questionBuiltin("any", true),
  all: questionBuiltin("all", false),

  shuffle: {
    kind: "builtin",
    params: ["items"],
    gives: ["list"],
    check(args, call) {
      expectArgs("shuffle", this.params, args, call, 1, "shuffle([1, 2, 3])");
      need("shuffle", this.params, args, 0, "list", call);
    },
    async run([items], call) {
      const mixed = itemsOf(items).map(copyValue);
      // Going from the end, swap each item with one at or before it. That
      // way every order is as likely as any other ("Fisher–Yates").
      for (let i = mixed.length - 1; i > 0; i--) {
        const j = Math.floor(call.host.random() * (i + 1));
        [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
      }
      return list(mixed);
    },
  },

  // The position of the first match in a List or a String, or none.
  position_of: {
    kind: "builtin",
    params: ["value", "item"],
    gives: ["int", "none"],
    check(args, call) {
      expectArgs("position_of", this.params, args, call, 2, 'position_of(items, "tea")');
      const value = args[0] as Value;
      if (value.kind === "string") return need("position_of", this.params, args, 1, "string", call, TEXT_HINT);
      need("position_of", this.params, args, 0, "list", call);
    },
    async run([value, item]) {
      if (value.kind !== "string") {
        const index = itemsOf(value).findIndex((other) => valuesEqual(other, item));
        return index < 0 ? NONE : int(BigInt(index + 1));
      }
      // Count characters as people see them, as slice does.
      const index = value.value.indexOf((item as StringValue).value);
      return index < 0 ? NONE : int(BigInt(characters(value.value.slice(0, index)).length + 1));
    },
  },

  abs: numberBuiltin("abs", ["int", "decimal"], "abs(-5)", (number, call) =>
    toDecimal(number).sign < 0 ? applyBinary("-", int(0n), number, call.span) : number,
  ),
  round_down: numberBuiltin("round_down", ["int"], "round_down(2.9)", down),
  round_up: numberBuiltin("round_up", ["int"], "round_up(2.1)", (number, call) => {
    const below = down(number, call);
    return valuesEqual(below, number) ? below : int(below.value + 1n);
  }),

  // A comma between every three digits, whatever the computer's language.
  with_commas: numberBuiltin("with_commas", ["string"], "with_commas(1234567)", (number) => {
    const [whole, ...rest] = repr(number).split(".");
    return str([whole.replace(/\B(?=(\d{3})+$)/g, ","), ...rest].join("."));
  }),

  average: {
    kind: "builtin",
    params: ["items"],
    gives: ["decimal", "none"],
    check(args, call) {
      expectArgs("average", this.params, args, call, 1, "average([1, 2, 3])");
      need("average", this.params, args, 0, "list", call);
      requireNumbers("average", itemsOf(args[0] as Value), call);
    },
    async run([items], call) {
      const numbers = itemsOf(items);
      if (numbers.length === 0) return NONE;
      const total = numbers.reduce((sum, item) => applyBinary("+", sum, item, call.span));
      return applyBinary("/", total, int(BigInt(numbers.length)), call.span);
    },
  },

  // The exponent is a whole number from 0 to 10,000.
  power: {
    kind: "builtin",
    params: ["number", "exponent"],
    gives: ["int", "decimal"],
    check(args, call) {
      expectArgs("power", this.params, args, call, 2, "power(2, 8)");
      needNumber("power", args, call);
      need("power", this.params, args, 1, "int", call, "For example: power(2, 8)");
    },
    async run([number, exponent], call) {
      let left = (exponent as IntValue).value;
      if (left < 0n || left > MOST_POWER) {
        throw new TideError(
          "E211",
          `power needs an 'exponent' from 0 to 10,000, but this is ${left}.`,
          call.argSpans[1],
          left < 0n ? "For a negative power, divide: 1 / power(2, 3)" : undefined,
        );
      }
      // Doubling the exponent each time is far quicker than multiplying one
      // by one: number^10 is number^8 times number^2.
      let result: Value = int(1n);
      for (let square: Value = number; left > 0n; left /= 2n) {
        if (left % 2n === 1n) result = applyBinary("*", result, square, call.span);
        if (left > 1n) square = applyBinary("*", square, square, call.span);
      }
      return result;
    },
  },

  sqrt: numberBuiltin("sqrt", ["decimal"], "sqrt(16)", (number, call) => {
    const value = toDecimal(number);
    if (value.sign >= 0) return decimal(value.squareRoot(), 0);
    throw new TideError(
      "E211",
      `A number below zero has no square root, but this is ${repr(number)}.`,
      call.argSpans[0],
    );
  }),

  align_left: alignBuiltin("align_left", (text, spaces) => text + spaces),
  align_right: alignBuiltin("align_right", (text, spaces) => spaces + text),

  repeat_text: {
    kind: "builtin",
    params: ["text", "times"],
    gives: ["string"],
    check(args, call) {
      const example = 'repeat_text("-", 20)';
      expectArgs("repeat_text", this.params, args, call, 2, example);
      need("repeat_text", this.params, args, 0, "string", call, TEXT_HINT);
      need("repeat_text", this.params, args, 1, "int", call, `For example: ${example}`);
    },
    async run([text, times], call) {
      return str(textOf(text).repeat(requireCount("repeat_text", "times", times, call)));
    },
  },
} satisfies Record<string, BuiltinBody>;
