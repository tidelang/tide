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
import { Decimal } from "./decimal/decimal.js";
import { applyBinary } from "./operators.js";
import {
  NONE,
  NOWHERE,
  type SOME,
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
  type ListValue,
  type StringValue,
  type TypeValue,
  type Value,
} from "./values.js";

/** Where a call to a built-in is, for its errors. */
export interface BuiltinSite {
  /** The whole call, for errors about the call as a whole. */
  span: Span;
  /** Where each value was written, by parameter position (the call's span for one that wasn't given). */
  argSpans: Span[];
  /** True when a `then` pipeline put the first value in. */
  piped: boolean;
}

/** What a built-in gets besides its values when it runs: the outside world, and a way to call Tide functions. */
export interface BuiltinCall extends BuiltinSite {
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
 * (`split(text, by: ",")`). `check` and `run` get the values in parameter
 * order; one that wasn't given is `undefined`, and each built-in checks its
 * own values so its messages can be specific.
 */
export interface Builtin {
  kind: "builtin";
  name: string;
  params: string[];
  /**
   * Checks how many values were given and what kind each is, without
   * running anything, so the checker can ask before the program runs.
   */
  check(args: (Value | undefined)[], call: BuiltinSite): void;
  /** Runs it. The values have passed `check`; an optional one that wasn't given is undefined. */
  run(args: Value[], call: BuiltinCall): Promise<Value>;
  /** The kinds of value it can give, for the checker. "any" when only running tells; none at all when it always fails. */
  gives: "any" | readonly (keyof typeof SOME)[];
}

/** A built-in as written below; its name comes from its key in BUILTINS. */
type BuiltinBody = Omit<Builtin, "name">;

// ---------------------------------------------------------------------------
// Checking what a built-in was given
// ---------------------------------------------------------------------------

/**
 * Checks that a built-in got its required values and no extra ones.
 * `least` is how many are required; the rest are optional.
 */
function expectArgs(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  call: BuiltinSite,
  least: number,
  example: string,
): void {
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
}

/** Checks that parameter `i` was given a value of the kind `kind`. */
function need(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  i: number,
  kind: Value["kind"],
  call: BuiltinSite,
  hint?: string,
): void {
  const value = args[i] as Value;
  if (value.kind === kind) return;
  throw new TideError(
    "E211",
    `${name} needs ${withArticle(TYPE_NAMES[kind])} for '${params[i]}', but this is ${showValue(value)}.`,
    call.argSpans[i],
    hint,
  );
}

// What a value is once `check` has let it through, for `run` to use.
const textOf = (value: Value) => (value as StringValue).value;
const itemsOf = (value: Value) => (value as ListValue).items;

/** The longest wait: a day. Longer is almost surely a mistake (and too long for timers). */
const MAX_WAIT_SECONDS = 86_400;

/** Shown when fetch gets no answer. */
const FETCH_HINT = "Check the address and the internet connection. To handle it, add else: fetch(url) else err { … }";

const FETCH_EXAMPLE = 'For example: fetch("https://tidelang.github.io/tide/data/hello.txt")';

/** Where Tide made a value itself, rather than from a line of code. */
const BUILT_IN: Span = { line: 0, column: 0, length: 0 };

/**
 * What fetch gives: a record like one made with `type Response { status,
 * ok, text }`, so `page.status` and `page.text` read like any record.
 */
export const RESPONSE: TypeValue = {
  kind: "type",
  name: "Response",
  fields: Object.entries({ status: "Int", ok: "Bool", text: "String" }).map(([name, type]) => ({
    name,
    type: { name: type, of: [], optional: false, span: BUILT_IN },
    default: null,
    span: BUILT_IN,
  })),
  methods: new Map(),
  closure: NOWHERE,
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
    gives: ["string"],
    check(args, call) {
      expectArgs(name, params, args, call, 1, `${name}("  Sea Glass  ")`);
      need(name, params, args, 0, "string", call, TEXT_HINT);
    },
    async run([text]) {
      return str(change(textOf(text)));
    },
  };
}

/** What map and filter need: a List, and a function to run on each item. */
function checkEach(name: string, args: (Value | undefined)[], call: BuiltinSite): void {
  const params = ["items", "fn"];
  const example = name === "map" ? "map(numbers, n => n * 2)" : "filter(numbers, n => n > 2)";
  expectArgs(name, params, args, call, 2, example);
  need(name, params, args, 0, "list", call);
  const fn = args[1] as Value;
  if (isCallable(fn)) return;
  throw new TideError(
    "E212",
    `${name} needs a Function for 'fn', but this is ${showValue(fn)}.`,
    call.argSpans[1],
    `For example: ${example}`,
  );
}

/** What the function given to filter gives. No truthiness here either: it must be true or false. */
export function requireAnswer(keep: Value, call: BuiltinSite): void {
  if (keep.kind === "bool") return;
  throw new TideError(
    "E203",
    `The function given to filter must give true or false, but it gave ${showValue(keep)}.`,
    call.argSpans[1],
    "Give back a comparison, like: filter(numbers, n => n > 2)",
  );
}

/** How the function given to map or filter is named in errors. */
export function eachWho(name: string, fn: Callable): string {
  return fn.name === null ? `The function given to ${name}` : `'${fn.name}'`;
}

/** Runs `fn` on every item, in order, for map and filter. */
async function eachItem(
  name: string,
  args: Value[],
  call: BuiltinCall,
  use: (item: Value, result: Value) => void,
): Promise<void> {
  const fn = args[1] as Callable;
  for (const item of itemsOf(args[0])) use(item, await call.callFunction(fn, [item], eachWho(name, fn)));
}

/** The items random or pick chooses from: there must be at least one. */
function itemsToPick(name: string, [value]: Value[], call: BuiltinCall): Value[] {
  const items = itemsOf(value);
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
      gives: ["none"],
      check(args, call) {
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
      },
      async run([value], call) {
        call.host.print(display(value));
        return NONE;
      },
    },

    // input is why the interpreter is async: the host may need to wait for
    // the person typing (or, in a browser, for a message from the page).
    input: {
      kind: "builtin",
      params: ["prompt"],
      gives: ["string"],
      check(args, call) {
        if (args.length !== 1 || args[0]?.kind !== "string") {
          throw new TideError(
            "E208",
            "input takes one String: the question to ask.",
            call.span,
            'For example: input("Your name? ")',
          );
        }
      },
      async run([prompt], call) {
        const answer = await call.host.input(textOf(prompt));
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
      gives: ["int"],
      check(args, call) {
        expectArgs("int", this.params, args, call, 1, 'int("42") or int(4.5)');
        const value = args[0] as Value;
        if (!isNumber(value) && value.kind !== "string") {
          throw new TideError(
            "E211",
            `int can't turn ${showValue(value)} into a whole number.`,
            call.argSpans[0],
            'It takes text like "42" or a number like 4.5.',
          );
        }
      },
      async run([value], call) {
        if (value.kind === "int") return value;
        // A Decimal loses the part after the point: int(4.9) is 4 and
        // int(-4.9) is -4 (unlike //, which rounds down to -5).
        if (value.kind === "decimal") return int(value.value.toInt());
        // Spaces around the digits are fine (people type them); underscores
        // work as they do in Tide code: "1_000".
        const text = textOf(value).trim();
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
      gives: ["decimal"],
      check(args, call) {
        expectArgs("decimal", this.params, args, call, 1, 'decimal("4.50") or decimal(5)');
        const value = args[0] as Value;
        if (!isNumber(value) && value.kind !== "string") {
          throw new TideError(
            "E211",
            `decimal can't turn ${showValue(value)} into a Decimal.`,
            call.argSpans[0],
            'It takes text like "4.50" or a whole number like 5.',
          );
        }
      },
      async run([value], call) {
        if (value.kind === "decimal") return value;
        if (value.kind === "int") return decimal(toDecimal(value), 0);
        // The same spellings as numbers in Tide code, plus a sign.
        if (NUMBER_TEXT.test(textOf(value))) {
          const digits = textOf(value).trim().replaceAll("_", "");
          return digits.includes(".") ? decimalFromText(digits) : decimal(Decimal.fromText(digits), 0);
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
      gives: "any",
      check(args, call) {
        const example = "For example: json(page.text)";
        expectArgs("json", this.params, args, call, 1, "json(page.text)");
        need("json", this.params, args, 0, "string", call, example);
      },
      async run(args, call) {
        const text = textOf(args[0]);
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
      gives: ["int", "decimal"],
      check(args, call) {
        expectArgs("random", this.params, args, call, 1, "random(1 to 6)");
        need("random", this.params, args, 0, "list", call, "For example: random(1 to 6)");
      },
      async run(args, call) {
        const items = itemsToPick("random", args, call);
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
      gives: "any",
      check(args, call) {
        const example = 'pick(["red", "green", "blue"])';
        expectArgs("pick", this.params, args, call, 1, example);
        need("pick", this.params, args, 0, "list", call, `For example: ${example}`);
      },
      async run(args, call) {
        return anyOf(itemsToPick("pick", args, call), call);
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
      gives: ["none"],
      check(args, call) {
        const example = "For example: wait(0.5) waits half a second.";
        expectArgs("wait", this.params, args, call, 1, example);
        const value = args[0] as Value;
        if (value.kind !== "int" && value.kind !== "decimal") {
          throw new TideError(
            "E211",
            `wait needs a number of seconds, but this is ${showValue(value)}.`,
            call.argSpans[0],
            example,
          );
        }
      },
      async run([value], call) {
        const seconds = toDecimal(value as NumberValue);
        if (seconds.sign < 0 || seconds.compare(Decimal.fromInt(BigInt(MAX_WAIT_SECONDS))) > 0) {
          throw new TideError(
            "E211",
            `wait can wait from 0 to ${MAX_WAIT_SECONDS.toLocaleString("en-US")} seconds (a day), but this is ${repr(value)}.`,
            call.argSpans[0],
          );
        }
        // Milliseconds for the host's timer: a count of time, not a Tide
        // value, so a JavaScript number is right here.
        await call.waitFor(call.host.wait(seconds.times(Decimal.fromInt(1000n)).toNumber()));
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
      gives: ["record"],
      check(args, call) {
        expectArgs("fetch", this.params, args, call, 1, FETCH_EXAMPLE);
        need("fetch", this.params, args, 0, "string", call, FETCH_EXAMPLE);
      },
      async run(args, call) {
        const url = textOf(args[0]);
        if (!/^https?:\/\//.test(url)) {
          throw new TideError(
            "E211",
            `fetch needs a web address starting with https:// or http://, but this is ${repr(str(url))}.`,
            call.argSpans[0],
            FETCH_EXAMPLE,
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
      gives: [],
      check(args, call) {
        const example = 'fail("The cart is empty.")';
        expectArgs("fail", this.params, args, call, 1, example);
        if (args[0]?.kind !== "error") {
          need("fail", this.params, args, 0, "string", call, `For example: ${example}`);
        }
      },
      async run([value], call) {
        // Passing an error on (`else err { fail(err) }`) keeps its message.
        throw new TideFailure("E226", value.kind === "error" ? value.message : textOf(value), call.span);
      },
    },

    // split(text) with no `by` splits into words at any run of spaces, tabs
    // or new lines (as Python does), and split(text, "") splits into
    // characters as people see them, matching .length. join(items) with no
    // `between` puts nothing between the items.
    split: {
      kind: "builtin",
      params: ["text", "by"],
      gives: ["list"],
      check(args, call) {
        expectArgs("split", this.params, args, call, 1, 'split("a,b,c", ",")');
        need("split", this.params, args, 0, "string", call, TEXT_HINT);
        if (args[1]) need("split", this.params, args, 1, "string", call, 'For example: split("a,b,c", ",")');
      },
      async run(args) {
        const text = textOf(args[0]);
        if (args[1] === undefined) {
          const words = text.trim();
          return list(words === "" ? [] : words.split(/\s+/).map(str));
        }
        const by = textOf(args[1]);
        return list((by === "" ? characters(text) : text.split(by)).map(str));
      },
    },

    join: {
      kind: "builtin",
      params: ["items", "between"],
      gives: ["string"],
      check(args, call) {
        const example = 'join(["a", "b"], ", ")';
        expectArgs("join", this.params, args, call, 1, example);
        need("join", this.params, args, 0, "list", call, `For example: ${example}`);
        if (args[1]) need("join", this.params, args, 1, "string", call, TEXT_HINT);
        for (const [i, item] of itemsOf(args[0] as Value).entries()) {
          if (item.kind === "string") continue;
          throw new TideError(
            "E211",
            `join can only join Strings, but item ${i + 1} is ${showValue(item)}.`,
            call.argSpans[0],
            'Turn each item into text first: join(map(items, x => "{x}"), ", ")',
          );
        }
      },
      async run(args) {
        return str(
          itemsOf(args[0])
            .map(textOf)
            .join(args[1] === undefined ? "" : textOf(args[1])),
        );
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
      gives: ["list"],
      check(args, call) {
        expectArgs("sort", this.params, args, call, 1, "sort([3, 1, 2])");
        need("sort", this.params, args, 0, "list", call);
        const items = itemsOf(args[0] as Value);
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
      },
      async run(args) {
        // JavaScript's sort is stable: equal items stay in the order they were.
        const sorted = [...itemsOf(args[0])].sort((a, b) => {
          if (a.kind === "string" && b.kind === "string") return compareText(a.value, b.value);
          return toDecimal(a as NumberValue).compare(toDecimal(b as NumberValue));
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
      gives: ["int", "decimal"],
      check(args, call) {
        expectArgs("sum", this.params, args, call, 1, "sum([1, 2, 3])");
        need("sum", this.params, args, 0, "list", call);
        for (const [i, item] of itemsOf(args[0] as Value).entries()) {
          if (isNumber(item)) continue;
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
      },
      async run(args, call) {
        return itemsOf(args[0]).reduce((total, item) => applyBinary("+", total, item, call.span), int(0n));
      },
    },

    // map and filter take a function and run it on each item. The function
    // gets a copy of each item, like any argument, so it can't change the list.
    map: {
      kind: "builtin",
      params: ["items", "fn"],
      gives: ["list"],
      check(args, call) {
        checkEach("map", args, call);
      },
      async run(args, call) {
        const results: Value[] = [];
        await eachItem("map", args, call, (_, result) => results.push(result));
        return list(results);
      },
    },

    filter: {
      kind: "builtin",
      params: ["items", "fn"],
      gives: ["list"],
      check(args, call) {
        checkEach("filter", args, call);
      },
      async run(args, call) {
        const kept: Value[] = [];
        await eachItem("filter", args, call, (item, keep) => {
          requireAnswer(keep, call);
          if (keep.kind === "bool" && keep.value) kept.push(copyValue(item));
        });
        return list(kept);
      },
    },
  } satisfies Record<string, BuiltinBody>).map(([name, body]): [string, Builtin] => [name, { ...body, name }]),
);

type NumberValue = Extract<Value, { kind: "int" | "decimal" }>;

/** Whether an item to sort is a number or text; anything else can't be sorted. */
function sortKind(item: Value, i: number, call: BuiltinSite): "number" | "string" {
  if (item.kind === "int" || item.kind === "decimal") return "number";
  if (item.kind === "string") return "string";
  throw new TideError(
    "E211",
    `sort can only put numbers or Strings in order, but item ${i + 1} is ${showValue(item)}.`,
    call.argSpans[0],
  );
}
