// Built-in functions: print, input, int, decimal, json, fail, wait, fetch,
// and the first part of the standard library, for text (split, join, trim,
// upper, lower), lists (sort, sum, map, filter) and chance (random, pick).
//
// Every built-in is an ordinary function taking the value it works on
// first: `upper(name)`, `split(text, ",")`, `map(items, x => x * 2)`. That
// order is what `then` pipelines rely on: `text then trim then split(" ")`
// means `split(trim(text), " ")`.
//
// Built-ins never change the value they're given. `sort(items)` makes a new,
// sorted List and leaves `items` alone, because Tide values behave like
// copies: no function, built-in or not, can reach into your variables.

import type { Span } from "./errors.js";
import { TideError, TideFailure, countRange } from "./errors.js";
import type { Host, NoAnswer } from "./host.js";
import { JsonProblem, parseJson } from "./json.js";
import { applyBinary } from "./operators.js";
import {
  NONE,
  TideDecimal,
  characters,
  compareText,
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
  isCallable,
  isNumber,
  bool,
  type Callable,
  type TypeValue,
  type Value,
} from "./values.js";
import { Environment } from "./environment.js";

/** What a built-in gets besides its values: where the call is, and a way to call Tide functions. */
export interface BuiltinCall {
  /** The whole call, for errors about the call as a whole. */
  span: Span;
  /** Where each value was written, by parameter position (the call's span for one that wasn't given). */
  argSpans: Span[];
  /** True when a `then` pipeline put the first value in. */
  piped: boolean;
  host: Host;
  /**
   * Runs a function (made in Tide, or another built-in) on some values,
   * for `map` and `filter`. `who` names it in errors: "The function given
   * to map takes 2 values…".
   */
  callFunction(fn: Callable, values: Value[], who: string): Promise<Value>;
  /**
   * Waits for something slow from the host (a timer, a web page) while
   * letting other tasks run (see src/tasks.ts). `input` doesn't use it:
   * while someone is typing, everything waits, so two tasks can never ask
   * questions at the same time.
   */
  waitFor<T>(promise: Promise<T>): Promise<T>;
}

/**
 * A built-in function. It's a value like a function made in Tide, so it
 * can be stored and passed: `map(words, upper)`. `params` names its
 * parameters, so each value can be given by name like in any function
 * (`split(text, by: ",")`). `run` gets the values in parameter order; one
 * that wasn't given is `undefined`, and each built-in checks its own values
 * so its messages can be specific.
 */
export interface Builtin {
  kind: "builtin";
  name: string;
  params: string[];
  run(args: (Value | undefined)[], call: BuiltinCall): Promise<Value>;
}

/** A built-in as written below; its name comes from its key in BUILTINS. */
type BuiltinBody = Omit<Builtin, "name">;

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
      "E208",
      `${name} takes ${countRange(least, params.length)}, but got ${args.length}.`,
      call.span,
      call.piped ? PIPED_HINT : `For example: ${example}`,
    );
  }
  // A value given only by name can leave an earlier one out: split(by: ",").
  const missing = params.findIndex((_, i) => i < least && args[i] === undefined);
  if (missing !== -1) {
    throw new TideError(
      "E208",
      `${name} is missing a value for '${params[missing]}'.`,
      call.span,
      `For example: ${example}`,
    );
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
    "E211",
    `${name} needs ${withArticle(TYPE_NAMES[kind])} for '${params[i]}', but this is ${showValue(value)}.`,
    call.argSpans[i],
    hint,
  );
}

/** The longest wait: a day. Longer is almost surely a mistake (and too long for timers). */
const MAX_WAIT_SECONDS = 86_400;

/** Shown when fetch gets no answer. */
const FETCH_HINT = "Check the address and the internet connection. To handle it, add else: fetch(url) else err { … }";

/** Where Tide made a value itself, rather than from a line of code. */
const BUILT_IN: Span = { line: 0, column: 0, length: 0 };

/**
 * What fetch gives: a record like one made with `type Response { status,
 * ok, text }`, so `page.status` and `page.text` read like any record.
 */
const RESPONSE: TypeValue = {
  kind: "type",
  name: "Response",
  fields: ["status", "ok", "text"].map((name) => ({ name, type: null, default: null, span: BUILT_IN })),
  methods: new Map(),
  closure: new Environment(null),
};

/** How to handle running out of input, shown when nothing does. */
const INPUT_END_HINT = 'To handle it, add else: input("> ") else err { … }';

/** Why a call in a pipeline got one more value than its brackets show. */
export const PIPED_HINT = "then passes the value on its left in as the first value, so leave it out of the brackets.";

/** Text that holds a number the way Tide writes one: "42", " -4.50 ", "1_000". */
const NUMBER_TEXT = /^\s*[+-]?\d+(_\d+)*(\.\d+(_\d+)*)?\s*$/;

/** The friendly hint when a built-in that works on text gets something else. */
const TEXT_HINT = 'To put a value inside text, use interpolation: "{…}"';

// ---------------------------------------------------------------------------
// The built-ins
// ---------------------------------------------------------------------------

/** A built-in that takes one String and gives back a new one: trim, upper, lower. */
function textBuiltin(name: string, change: (text: string) => string): BuiltinBody {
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
  const fn = args[1] as Value;
  if (!isCallable(fn)) {
    throw new TideError(
      "E212",
      `${name} needs a Function for 'fn', but this is ${showValue(fn)}.`,
      call.argSpans[1],
      `For example: ${example}`,
    );
  }
  const who = fn.name === null ? `The function given to ${name}` : `'${fn.name}'`;
  for (const item of items) use(item, await call.callFunction(fn, [item], who));
}

/** The List given to random or pick, which must have something in it to choose. */
function itemsToPick(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  call: BuiltinCall,
  example: string,
): Value[] {
  expectArgs(name, params, args, call, 1, example);
  const { items } = need(name, params, args, 0, "list", call, `For example: ${example}`);
  if (items.length > 0) return items;
  throw new TideError(
    "E211",
    `${name} can't choose from an empty List.`,
    call.argSpans[0],
    "A range that counts down, like 6 to 1, is empty too.",
  );
}

/** One item, chosen by chance, each as likely as the others. */
function anyOf(items: Value[], call: BuiltinCall): Value {
  return copyValue(items[Math.floor(call.host.random() * items.length)]);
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
            "E208",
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
            "E208",
            "input takes one String: the question to ask.",
            call.span,
            'For example: input("Your name? ")',
          );
        }
        const answer = await call.host.input(args[0].value);
        if (answer === null) {
          // Reading past the end of the input (a file piped in has ended)
          // is an expected failure: `input("> ") else err { … }` handles it.
          throw new TideFailure("E224", "input() found no more input to read.", call.span, INPUT_END_HINT);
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
            "E211",
            `int can't turn ${showValue(value)} into a whole number.`,
            call.argSpans[0],
            'It takes text like "42" or a number like 4.5.',
          );
        }
        // Spaces around the digits are fine (people type them); underscores
        // work as they do in Tide code: "1_000".
        const text = value.value.trim();
        if (/^[+-]?\d+(_\d+)*$/.test(text)) return int(BigInt(text.replaceAll("_", "")));
        // Text that isn't a whole number is an expected failure (it's
        // usually something a person typed): `int(text) else err { … }`
        // handles it. A value of the wrong type above is a bug instead.
        throw new TideFailure(
          "E223",
          `int can't turn ${repr(value)} into a whole number.`,
          call.argSpans[0],
          /^[+-]?\d+\.\d+$/.test(text)
            ? "Whole numbers have no decimal point. To drop the decimals of a number, give int a Decimal: int(4.5)"
            : 'Only digits can be turned into a whole number, like int("42").',
        );
      },
    },

    // decimal is int's partner: text like "4.50" becomes the Decimal 4.50,
    // keeping the places as written, the way a price typed in should. Text
    // that isn't a number is an expected failure, like int's.
    decimal: {
      kind: "builtin",
      params: ["value"],
      async run(args, call) {
        const value = expectArgs("decimal", this.params, args, call, 1, 'decimal("4.50") or decimal(5)')[0] as Value;
        if (value.kind === "decimal") return value;
        if (value.kind === "int") return decimal(toDecimal(value), 0);
        if (value.kind !== "string") {
          throw new TideError(
            "E211",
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
        throw new TideFailure(
          "E223",
          `decimal can't turn ${repr(value)} into a Decimal.`,
          call.argSpans[0],
          'Only numbers written with digits can be turned into a Decimal, like decimal("4.50").',
        );
      },
    },

    // json reads the text web APIs answer with: json(page.text). Like int
    // and decimal, it's named for what the text holds, and text that isn't
    // JSON is an expected failure, since it usually comes from outside.
    //
    // SPEC-GAP: json-values — the spec lists JSON in the standard library
    // without details. json(text) gives a Map for {…}, a List for […], none
    // for null, an Int for a whole number and an exact Decimal for any
    // other. Writing JSON comes later.
    json: {
      kind: "builtin",
      params: ["text"],
      async run(args, call) {
        const example = "For example: json(page.text)";
        expectArgs("json", this.params, args, call, 1, "json(page.text)");
        const text = need("json", this.params, args, 0, "string", call, example).value;
        try {
          return parseJson(text);
        } catch (error) {
          if (!(error instanceof JsonProblem)) throw error;
          throw new TideFailure(
            "E227",
            `json can't read this text: ${error.message}.`,
            call.argSpans[0],
            // A wrong address often answers with a page meant for people.
            text.trimStart().startsWith("<")
              ? "This looks like a web page, not JSON. Check the address it came from."
              : "To handle it, add else: json(text) else err { … }",
          );
        }
      },
    },

    // random and pick choose by chance: random for numbers, pick for the
    // items of any List. A range is a List here, so random needs no rules
    // of its own about where it ends: 1 to 6 includes 6, 1 until 6 doesn't.
    //
    // SPEC-GAP: random-builtins — the spec asks for random numbers without
    // naming a function. random(1 to 6) reads aloud and says whether the
    // end is included; pick(items) chooses from any List.
    random: {
      kind: "builtin",
      params: ["numbers"],
      async run(args, call) {
        const items = itemsToPick("random", this.params, args, call, "random(1 to 6)");
        const other = items.find((item) => !isNumber(item));
        if (other) {
          throw new TideError(
            "E211",
            `random chooses a number, but this List has ${showValue(other)} in it.`,
            call.argSpans[0],
            "To choose from any List, use pick: pick(items)",
          );
        }
        return anyOf(items, call);
      },
    },

    pick: {
      kind: "builtin",
      params: ["items"],
      async run(args, call) {
        return anyOf(itemsToPick("pick", this.params, args, call, 'pick(["red", "green", "blue"])'), call);
      },
    },

    // wait pauses for some seconds. On its own it just slows a program
    // down; with `start` and `together`, other tasks run while one waits.
    //
    // SPEC-GAP: wait-builtin — the spec's async examples wait on fetch and
    // name no way to pause. wait(seconds) is the simplest, and lets
    // examples show tasks overlapping without the network.
    wait: {
      kind: "builtin",
      params: ["seconds"],
      async run(args, call) {
        const example = "For example: wait(0.5) waits half a second.";
        const value = expectArgs("wait", this.params, args, call, 1, example)[0] as Value;
        if (value.kind !== "int" && value.kind !== "decimal") {
          throw new TideError(
            "E211",
            `wait needs a number of seconds, but this is ${showValue(value)}.`,
            call.argSpans[0],
            example,
          );
        }
        const seconds = toDecimal(value);
        if (seconds.isNegative() || seconds.greaterThan(MAX_WAIT_SECONDS)) {
          throw new TideError(
            "E211",
            `wait can wait from 0 to ${MAX_WAIT_SECONDS.toLocaleString("en-US")} seconds (a day), but this is ${repr(value)}.`,
            call.argSpans[0],
          );
        }
        // Milliseconds for the host's timer: a count of time, not a Tide
        // value, so a JavaScript number is right here.
        await call.waitFor(call.host.wait(seconds.times(1000).toNumber()));
        return NONE;
      },
    },

    // fetch gets a web page. The program waits for it like for anything
    // else (no async or await to write), and other tasks run meanwhile.
    //
    // SPEC-GAP: fetch-results — the spec shows `page.status` but not the
    // rest. fetch gives a Response record with status, ok (status 200 to
    // 299) and text. Any answer counts, even 404 (check .ok); only no answer
    // at all is a failure for else err. json(page.text) reads a JSON answer.
    fetch: {
      kind: "builtin",
      params: ["url"],
      async run(args, call) {
        const example = 'For example: fetch("https://tidelang.github.io/tide/data/hello.txt")';
        expectArgs("fetch", this.params, args, call, 1, example);
        const url = need("fetch", this.params, args, 0, "string", call, example).value;
        if (!/^https?:\/\//.test(url)) {
          throw new TideError(
            "E211",
            `fetch needs a web address starting with https:// or http://, but this is ${repr(str(url))}.`,
            call.argSpans[0],
            example,
          );
        }
        let page;
        try {
          page = await call.waitFor(call.host.fetch(url));
        } catch (error) {
          const noAnswer = error as NoAnswer;
          throw new TideFailure(
            "E225",
            `fetch couldn't reach ${url}: ${noAnswer.message}.`,
            call.span,
            noAnswer.hint ?? FETCH_HINT,
          );
        }
        const status = BigInt(page.status);
        const fields = new Map<string, Value>([
          ["status", int(status)],
          ["ok", bool(status >= 200n && status <= 299n)],
          ["text", str(page.text)],
        ]);
        return { kind: "record", type: RESPONSE, fields };
      },
    },

    // fail lets a program's own functions fail the way int("abc") does:
    // the caller can handle it with `else err`, or the program stops.
    //
    // SPEC-GAP: fail-builtin — the spec has errors as values but doesn't
    // say how a program makes one. fail(message) is the simplest way.
    fail: {
      kind: "builtin",
      params: ["message"],
      async run(args, call) {
        const example = 'fail("The cart is empty.")';
        const value = expectArgs("fail", this.params, args, call, 1, example)[0] as Value;
        // Passing an error on (`else err { fail(err) }`) keeps its message.
        if (value.kind === "error") throw new TideFailure("E226", value.message, call.span);
        throw new TideFailure(
          "E226",
          need("fail", this.params, args, 0, "string", call, `For example: ${example}`).value,
          call.span,
        );
      },
    },

    // split(text) with no `by` splits into words at any run of spaces, tabs
    // or new lines (as Python does), and split(text, "") splits into
    // characters as people see them, matching .length. join(items) with no
    // `between` puts nothing between the items.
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
            "E211",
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

    // sort gives a new List, smallest first, in the same order as `<`: text
    // ignores case ("adam" before "Zoe"). The items must be all numbers or
    // all Strings. Equal items keep their order.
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
            "E202",
            "sort can't put numbers and Strings in order together.",
            call.argSpans[0],
            "A list to sort needs all numbers or all Strings.",
          );
        }
        // JavaScript's sort is stable: equal items stay in the order they were.
        const sorted = [...items].sort((a, b) => {
          if (a.kind === "string" && b.kind === "string") return compareText(a.value, b.value);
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
              "E211",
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
              "E203",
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
  } satisfies Record<string, BuiltinBody>).map(([name, body]): [string, Builtin] => [name, { ...body, name }]),
);

type NumberValue = Extract<Value, { kind: "int" | "decimal" }>;

/** Whether an item to sort is a number or text; anything else can't be sorted. */
function sortKind(item: Value, i: number, call: BuiltinCall): "number" | "string" {
  if (item.kind === "int" || item.kind === "decimal") return "number";
  if (item.kind === "string") return "string";
  throw new TideError(
    "E211",
    `sort can only put numbers or Strings in order, but item ${i + 1} is ${showValue(item)}.`,
    call.argSpans[0],
  );
}
