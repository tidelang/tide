// Built-in functions: print, input, int, decimal, and the first part of the
// standard library, for text (split, join, trim, upper, lower) and lists
// (sort, sum, map, filter).
//
// Every built-in is an ordinary function taking the value it works on
// first: `upper(name)`, `split(text, ",")`, `map(items, x => x * 2)`. That
// order is what the spec's `then` pipelines (v0.3) will rely on:
// `text then trim then split(" ")` will mean `split(trim(text), " ")`.
//
// Built-ins never change the value they're given. `sort(items)` makes a new,
// sorted List and leaves `items` alone, because Tide values behave like
// copies: no function, built-in or not, can reach into your variables.

import type { Span } from "./errors.js";
import { TideError, countRange } from "./errors.js";
import type { Host } from "./host.js";
import { applyBinary } from "./operators.js";
import {
  NONE,
  TideDecimal,
  characters,
  copyValue,
  decimal,
  decimalFromText,
  display,
  int,
  list,
  repr,
  showValue,
  str,
  toDecimal,
  TYPE_NAMES,
  withArticle,
  type FunctionValue,
  type Value,
} from "./values.js";

/** What a built-in gets besides its values: where the call is, and a way to call Tide functions. */
export interface BuiltinCall {
  /** The whole call, for errors about the call as a whole. */
  span: Span;
  /** Where each value was written, by parameter position (the call's span for one that wasn't given). */
  argSpans: Span[];
  host: Host;
  /**
   * Runs a function made in Tide on some values, for `map` and `filter`.
   * `who` names it in errors: "The function given to map takes 2 values…".
   */
  callFunction(fn: FunctionValue, values: Value[], who: string): Promise<Value>;
}

/**
 * A built-in function. `params` names its parameters, so each value can be
 * given by name like in any function (`split(text, by: ",")`). `run` gets
 * the values in parameter order; one that wasn't given is `undefined`, and
 * each built-in checks its own values so its messages can be specific.
 */
export interface Builtin {
  kind: "builtin";
  params: string[];
  run(args: (Value | undefined)[], call: BuiltinCall): Promise<Value>;
}

// ---------------------------------------------------------------------------
// Checking what a built-in was given
// ---------------------------------------------------------------------------

/**
 * Checks that a built-in got its required values and no extra ones, and
 * returns them. `least` is how many are required; the rest are optional.
 */
function expectArgs(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  call: BuiltinCall,
  least: number,
  example: string,
): (Value | undefined)[] {
  const given = args.filter((arg) => arg !== undefined).length;
  if (args.length > params.length || (given === 0 && least > 0)) {
    throw new TideError(
      `${name} takes ${countRange(least, params.length)}, but got ${args.length}.`,
      call.span,
      `For example: ${example}`,
    );
  }
  // A value given only by name can leave an earlier one out: split(by: ",").
  const missing = params.findIndex((_, i) => i < least && args[i] === undefined);
  if (missing !== -1) {
    throw new TideError(`${name} is missing a value for '${params[missing]}'.`, call.span, `For example: ${example}`);
  }
  return args;
}

/** The value for parameter `i`, which must be of the kind `kind`; a friendly error otherwise. */
function need<K extends Value["kind"]>(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  i: number,
  kind: K,
  call: BuiltinCall,
  hint?: string,
): Extract<Value, { kind: K }> {
  const value = args[i] as Value;
  if (value.kind === kind) return value as Extract<Value, { kind: K }>;
  throw new TideError(
    `${name} needs ${withArticle(TYPE_NAMES[kind])} for '${params[i]}', but this is ${showValue(value)}.`,
    call.argSpans[i],
    hint,
  );
}

/** Text that holds a number the way Tide writes one: "42", " -4.50 ", "1_000". */
const NUMBER_TEXT = /^\s*[+-]?\d+(_\d+)*(\.\d+(_\d+)*)?\s*$/;

/** The friendly hint when a built-in that works on text gets something else. */
const TEXT_HINT = 'To put a value inside text, use interpolation: "{…}"';

// ---------------------------------------------------------------------------
// The built-ins
// ---------------------------------------------------------------------------

/** A built-in that takes one String and gives back a new one: trim, upper, lower. */
function textBuiltin(name: string, change: (text: string) => string): Builtin {
  const params = ["text"];
  return {
    kind: "builtin",
    params,
    async run(args, call) {
      expectArgs(name, params, args, call, 1, `${name}("  Sea Glass  ")`);
      return str(change(need(name, params, args, 0, "string", call, TEXT_HINT).value));
    },
  };
}

/** Runs `fn` on every item, in order, for map and filter. */
async function eachItem(
  name: string,
  args: (Value | undefined)[],
  call: BuiltinCall,
  use: (item: Value, result: Value) => void,
): Promise<void> {
  const params = ["items", "fn"];
  const example = name === "map" ? "map(numbers, n => n * 2)" : "filter(numbers, n => n > 2)";
  expectArgs(name, params, args, call, 2, example);
  const items = need(name, params, args, 0, "list", call).items;
  const fn = need(name, params, args, 1, "function", call, `For example: ${example}`);
  const who = fn.name === null ? `The function given to ${name}` : `'${fn.name}'`;
  for (const item of items) use(item, await call.callFunction(fn, [item], who));
}

/**
 * Built-in functions. More arrive with the standard library.
 *
 * Kept in a Map, not looked up in the object itself: a plain object also
 * answers to names like `constructor` and `toString` (inherited from
 * JavaScript's Object), and a Tide program can use any name.
 */
export const BUILTINS = new Map<string, Builtin>(
  Object.entries({
    print: {
      kind: "builtin",
      params: ["value"],
      async run(args, call) {
        if (args.length !== 1 || args[0] === undefined) {
          throw new TideError(
            args.length === 0
              ? "print needs a value to show."
              : `print takes exactly one value, but got ${args.length}.`,
            call.span,
            args.length === 0
              ? 'For example: print("Hello!")'
              : 'Put several values in one string with interpolation: print("{a} and {b}")',
          );
        }
        call.host.print(display(args[0]));
        return NONE;
      },
    },

    // input is why the interpreter is async: the host may need to wait for
    // the person typing (or, in a browser, for a message from the page).
    input: {
      kind: "builtin",
      params: ["prompt"],
      async run(args, call) {
        if (args.length !== 1 || args[0]?.kind !== "string") {
          throw new TideError(
            "input takes one String: the question to ask.",
            call.span,
            'For example: input("Your name? ")',
          );
        }
        const answer = await call.host.input(args[0].value);
        if (answer === null) {
          // SPEC-GAP: input-at-end — reading past the end of the input is an
          // error for now; with errors-as-values (v0.2) it can be handled.
          throw new TideError("input() found no more input to read.", call.span);
        }
        return str(answer);
      },
    },

    // int turns text (usually from input) or a Decimal into a whole number.
    // It's the one explicit way across from text to numbers, since Tide
    // never converts on its own ("5" + 1 is an error).
    int: {
      kind: "builtin",
      params: ["value"],
      async run(args, call) {
        const value = expectArgs("int", this.params, args, call, 1, 'int("42") or int(4.5)')[0] as Value;
        if (value.kind === "int") return value;
        // A Decimal loses the part after the point: int(4.9) is 4 and
        // int(-4.9) is -4 (unlike //, which rounds down to -5).
        if (value.kind === "decimal") return int(BigInt(value.value.trunc().toFixed()));
        if (value.kind !== "string") {
          throw new TideError(
            `int can't turn ${showValue(value)} into a whole number.`,
            call.argSpans[0],
            'It takes text like "42" or a number like 4.5.',
          );
        }
        // Spaces around the digits are fine (people type them); underscores
        // work as they do in Tide code: "1_000".
        const text = value.value.trim();
        if (/^[+-]?\d+(_\d+)*$/.test(text)) return int(BigInt(text.replaceAll("_", "")));
        // SPEC-GAP: int-failure — text that isn't a whole number stops the
        // program for now; with errors-as-values (v0.2), `int(text) else err`
        // can handle it.
        throw new TideError(
          `int can't turn ${repr(value)} into a whole number.`,
          call.argSpans[0],
          /^[+-]?\d+\.\d+$/.test(text)
            ? "Whole numbers have no decimal point. To drop the decimals of a number, give int a Decimal: int(4.5)"
            : 'Only digits can be turned into a whole number, like int("42").',
        );
      },
    },

    // decimal is int's partner: text like "4.50" becomes the Decimal 4.50,
    // keeping the places as written, the way a price typed in should.
    //
    // SPEC-GAP: decimal-builtin — the spec has int() but no decimal(). This
    // one mirrors int: it takes text or a number, keeps the places written
    // in text, and text that isn't a number stops the program until
    // errors-as-values (v0.2) let `decimal(text) else err` handle it.
    decimal: {
      kind: "builtin",
      params: ["value"],
      async run(args, call) {
        const value = expectArgs("decimal", this.params, args, call, 1, 'decimal("4.50") or decimal(5)')[0] as Value;
        if (value.kind === "decimal") return value;
        if (value.kind === "int") return decimal(toDecimal(value), 0);
        if (value.kind !== "string") {
          throw new TideError(
            `decimal can't turn ${showValue(value)} into a Decimal.`,
            call.argSpans[0],
            'It takes text like "4.50" or a whole number like 5.',
          );
        }
        // The same spellings as numbers in Tide code, plus a sign.
        if (NUMBER_TEXT.test(value.value)) {
          const digits = value.value.trim().replaceAll("_", "");
          return digits.includes(".") ? decimalFromText(digits) : decimal(new TideDecimal(digits), 0);
        }
        throw new TideError(
          `decimal can't turn ${repr(value)} into a Decimal.`,
          call.argSpans[0],
          'Only numbers written with digits can be turned into a Decimal, like decimal("4.50").',
        );
      },
    },

    // SPEC-GAP: split-join-defaults — the spec names split and join but not
    // their details. split(text) with no `by` splits into words at any run of
    // spaces, tabs or new lines (as Python does), and split(text, "") splits
    // into characters as people see them, matching .length. join(items)
    // with no `between` puts nothing between the items.
    split: {
      kind: "builtin",
      params: ["text", "by"],
      async run(args, call) {
        expectArgs("split", this.params, args, call, 1, 'split("a,b,c", ",")');
        const text = need("split", this.params, args, 0, "string", call, TEXT_HINT).value;
        if (args[1] === undefined) {
          const words = text.trim();
          return list(words === "" ? [] : words.split(/\s+/).map(str));
        }
        const by = need("split", this.params, args, 1, "string", call, 'For example: split("a,b,c", ",")').value;
        return list((by === "" ? characters(text) : text.split(by)).map(str));
      },
    },

    join: {
      kind: "builtin",
      params: ["items", "between"],
      async run(args, call) {
        const example = 'join(["a", "b"], ", ")';
        expectArgs("join", this.params, args, call, 1, example);
        const items = need("join", this.params, args, 0, "list", call, `For example: ${example}`).items;
        const between =
          args[1] === undefined ? "" : need("join", this.params, args, 1, "string", call, TEXT_HINT).value;
        const texts = items.map((item, i) => {
          if (item.kind === "string") return item.value;
          throw new TideError(
            `join can only join Strings, but item ${i + 1} is ${showValue(item)}.`,
            call.argSpans[0],
            'Turn each item into text first: join(map(items, x => "{x}"), ", ")',
          );
        });
        return str(texts.join(between));
      },
    },

    // JavaScript's trim, toUpperCase and toLowerCase follow Unicode, so
    // "straße" in capitals is "STRASSE" and spaces of every kind are trimmed.
    trim: textBuiltin("trim", (text) => text.trim()),
    upper: textBuiltin("upper", (text) => text.toUpperCase()),
    lower: textBuiltin("lower", (text) => text.toLowerCase()),

    // SPEC-GAP: sort-order — the spec names sort but not its order. sort
    // gives a new List, smallest first, and puts text in the same order as
    // `<` does (Unicode order, so capitals come before lowercase). The items
    // must be all numbers or all Strings. Equal items keep their order.
    sort: {
      kind: "builtin",
      params: ["items"],
      async run(args, call) {
        expectArgs("sort", this.params, args, call, 1, "sort([3, 1, 2])");
        const items = need("sort", this.params, args, 0, "list", call).items;
        // Check every item before sorting, so a mistake is found the same
        // way whatever order the items are in.
        const kinds = new Set(items.map((item, i) => sortKind(item, i, call)));
        if (kinds.size > 1) {
          throw new TideError(
            "sort can't put numbers and Strings in order together.",
            call.argSpans[0],
            "A list to sort needs all numbers or all Strings.",
          );
        }
        // JavaScript's sort is stable: equal items stay in the order they were.
        const sorted = [...items].sort((a, b) => {
          if (a.kind === "string" && b.kind === "string") return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
          return toDecimal(a as NumberValue).comparedTo(toDecimal(b as NumberValue));
        });
        return list(sorted);
      },
    },

    // sum adds with `+`, so it follows the same rules: Ints give an Int,
    // and a Decimal keeps its places (sum([4.50, 2.25]) is 6.75). The sum of
    // no numbers is 0.
    sum: {
      kind: "builtin",
      params: ["items"],
      async run(args, call) {
        expectArgs("sum", this.params, args, call, 1, "sum([1, 2, 3])");
        const items = need("sum", this.params, args, 0, "list", call).items;
        let total: Value = int(0n);
        for (const [i, item] of items.entries()) {
          if (item.kind !== "int" && item.kind !== "decimal") {
            throw new TideError(
              `sum can only add numbers, but item ${i + 1} is ${showValue(item)}.`,
              call.argSpans[0],
              item.kind !== "string"
                ? undefined
                : // Text from split or input that holds a number is the likeliest mistake.
                  NUMBER_TEXT.test(item.value)
                  ? "These look like numbers written as text. Turn them into numbers first: sum(map(items, x => int(x)))"
                  : 'To put text together, use join: join(items, "")',
            );
          }
          total = applyBinary("+", total, item, call.span);
        }
        return total;
      },
    },

    // map and filter take a function and run it on each item. The function
    // gets a copy of each item, like any argument, so it can't change the list.
    map: {
      kind: "builtin",
      params: ["items", "fn"],
      async run(args, call) {
        const results: Value[] = [];
        await eachItem("map", args, call, (_, result) => results.push(result));
        return list(results);
      },
    },

    filter: {
      kind: "builtin",
      params: ["items", "fn"],
      async run(args, call) {
        const kept: Value[] = [];
        await eachItem("filter", args, call, (item, keep) => {
          // No truthiness here either: the function must answer true or false.
          if (keep.kind !== "bool") {
            throw new TideError(
              `The function given to filter must give true or false, but it gave ${showValue(keep)}.`,
              call.argSpans[1],
              "Give back a comparison, like: filter(numbers, n => n > 2)",
            );
          }
          if (keep.value) kept.push(copyValue(item));
        });
        return list(kept);
      },
    },
  } satisfies Record<string, Builtin>),
);

type NumberValue = Extract<Value, { kind: "int" | "decimal" }>;

/** Whether an item to sort is a number or text; anything else can't be sorted. */
function sortKind(item: Value, i: number, call: BuiltinCall): "number" | "string" {
  if (item.kind === "int" || item.kind === "decimal") return "number";
  if (item.kind === "string") return "string";
  throw new TideError(
    `sort can only put numbers or Strings in order, but item ${i + 1} is ${showValue(item)}.`,
    call.argSpans[0],
  );
}
