// Built-in functions: print, input, int, decimal, round, json, fail, wait,
// fetch, and the first part of the standard library, for text (split, join,
// trim, upper, lower, replace, starts_with, ends_with), lists (sort, reverse,
// min, max, sum, contains, slice, find, map, filter) and chance (random, pick).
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
import { FileProblem, type Host, type NoAnswer } from "./host.js";
import { JsonProblem, parseJson } from "./json.js";
import { Decimal } from "./decimal/decimal.js";
import { NONE_HINT, applyBinary } from "./operators.js";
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
  valuesEqual,
  withArticle,
  isCallable,
  isNumber,
  bool,
  type Callable,
  type IntValue,
  type ListValue,
  type StringValue,
  type TypeValue,
  type Value,
  type MadeTypes,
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

const FILE_HINT = 'Paths start in the folder you run tide from. To handle this, use else: read_file(path) else { "" }';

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

/**
 * The record types an annotation can use from `made` (the program's own
 * types), plus Response. The program's own names come first, as with
 * built-in functions: `type Response { … }` replaces it.
 */
export function withResponse(made: MadeTypes): MadeTypes {
  return {
    find: (name) => made.find(name) ?? (name === RESPONSE.name ? RESPONSE : undefined),
    names: () => [...made.names(), RESPONSE.name],
  };
}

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

/** An example of each built-in that runs a function on each item. */
const EACH_EXAMPLES = {
  map: "map(numbers, n => n * 2)",
  filter: "filter(numbers, n => n > 2)",
  find: "find(numbers, n => n > 2)",
};

/** What map, filter and find need: a List, and a function to run on each item. */
function checkEach(name: keyof typeof EACH_EXAMPLES, args: (Value | undefined)[], call: BuiltinSite): void {
  const params = ["items", "fn"];
  const example = EACH_EXAMPLES[name];
  expectArgs(name, params, args, call, 2, example);
  need(name, params, args, 0, "list", call);
  needFunction(name, params, args, call, example);
}

/** Checks that the second value is a function. `need` can't: a built-in and a type can be called too. */
function needFunction(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  call: BuiltinSite,
  example: string,
): void {
  const fn = args[1] as Value;
  if (isCallable(fn)) return;
  throw new TideError(
    "E212",
    `${name} needs a Function for '${params[1]}', but this is ${showValue(fn)}.`,
    call.argSpans[1],
    `For example: ${example}`,
  );
}

/** What the function given to filter or find gives. No truthiness here either: it must be true or false. */
export function requireAnswer(name: string, answer: Value, call: BuiltinSite): boolean {
  if (answer.kind === "bool") return answer.value;
  throw new TideError(
    "E203",
    `The function given to ${name} must give true or false, but it gave ${showValue(answer)}.`,
    call.argSpans[1],
    `Give back a comparison, like: ${name}(numbers, n => n > 2)`,
  );
}

/** How the function given to map, filter, find or sort is named in errors. */
export function eachWho(name: string, fn: Callable): string {
  return fn.name === null ? `The function given to ${name}` : `'${fn.name}'`;
}

/** Runs the function given second on every item, in order, for map, filter and sort. */
async function eachItem(
  name: string,
  args: Value[],
  call: BuiltinCall,
  use: (item: Value, result: Value) => void,
): Promise<void> {
  const fn = args[1] as Callable;
  for (const item of itemsOf(args[0])) use(item, await call.callFunction(fn, [item], eachWho(name, fn)));
}

/** What the file built-ins need: a String for every value. */
function checkTexts(name: string, params: string[], args: (Value | undefined)[], call: BuiltinSite, example: string) {
  expectArgs(name, params, args, call, params.length, example);
  params.forEach((_, i) => need(name, params, args, i, "string", call, `For example: ${example}`));
}

/**
 * Does something with files, and turns what goes wrong into a Tide error. A
 * missing file is a failure for `else`: that happens to correct programs.
 *
 * SPEC-GAP: file-limit — a path the host doesn't allow is a plain error, so `else` can't hide it.
 */
async function useFiles<T>(
  name: string,
  paths: Value[],
  call: BuiltinCall,
  work: (files: Host["files"], ...paths: string[]) => Promise<T>,
): Promise<T> {
  const places = paths.map(textOf);
  const home = places.findIndex((path) => /^~(\/|$)/.test(path));
  if (home >= 0) {
    // A folder really named "~" would be made, and deleting *that* in a terminal goes badly wrong.
    throw new TideError(
      "E211",
      `${name} can't use ~ for your home folder.`,
      call.argSpans[home],
      "Only the terminal knows what ~ means. Write the path in full, or start from the folder you run tide in.",
    );
  }
  try {
    return await call.waitFor(work(call.host.files, ...places));
  } catch (error) {
    if (!(error instanceof FileProblem)) throw error;
    const shown = places.map((path) => repr(str(path))).join(" and ");
    const message = `${name} couldn't use ${shown}: ${error.message}.`;
    if (error.outside) throw new TideError("E229", message, call.span, error.hint);
    throw new TideFailure("E228", message, call.span, FILE_HINT);
  }
}

/** A built-in that asks something about text: starts_with, ends_with. */
function textQuestion(name: string, param: string, ask: (text: string, part: string) => boolean): BuiltinBody {
  const params = ["text", param];
  return {
    kind: "builtin",
    params,
    gives: ["bool"],
    check(args, call) {
      expectArgs(name, params, args, call, 2, `${name}(text, "sea")`);
      for (const i of [0, 1]) need(name, params, args, i, "string", call, TEXT_HINT);
    },
    async run([text, part]) {
      return bool(ask(textOf(text), textOf(part)));
    },
  };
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

    // round gives the nearest whole number, or the nearest with some decimal
    // places: round(2.6) is 3 and round(2.345, 2) is 2.35.
    //
    // Exactly halfway goes away from zero, as taught at school: round(2.5) is
    // 3 and round(-2.5) is -3. (Sums that need more than 34 digits round
    // halves to even; nobody sees those happen.) Without `places` it gives an
    // Int. With it, a Decimal that shows exactly that many: round(3, 2) is
    // 3.00, so a column of prices lines up.
    round: {
      kind: "builtin",
      params: ["number", "places"],
      gives: ["int", "decimal"],
      check(args, call) {
        const example = "round(3.14159, 2)";
        expectArgs("round", this.params, args, call, 1, example);
        const value = args[0] as Value;
        if (!isNumber(value)) {
          throw new TideError(
            "E211",
            `round needs a number, but this is ${showValue(value)}.`,
            call.argSpans[0],
            value.kind === "string"
              ? 'Turn text into a number first: round(decimal("4.56"), 1)'
              : value.kind === "none"
                ? NONE_HINT
                : `For example: ${example}`,
          );
        }
        if (args[1]) need("round", this.params, args, 1, "int", call, `For example: ${example}`);
      },
      async run([value, places], call) {
        const number = value as NumberValue;
        if (places === undefined) return number.kind === "int" ? number : int(number.value.roundedTo(0).toInt());
        const count = (places as IntValue).value;
        if (count < 0n) {
          throw new TideError(
            "E211",
            `round can't keep ${count} decimal places.`,
            call.argSpans[1],
            "Use 0 or more. To round to tens, divide first: round(n / 10) * 10",
          );
        }
        // How many digits to keep is a count, not a Tide value, so a
        // JavaScript number is right here.
        return decimal(toDecimal(number).roundedTo(Number(count)), Number(count));
      },
    },

    // json reads the text web APIs answer with: json(page.text). Like int
    // and decimal, it's named for what the text holds, and text that isn't
    // JSON is an expected failure, since it usually comes from outside.
    //
    // json(text) gives a Map for {…}, a List for […], none for null, an Int
    // for a whole number and an exact Decimal for any other. Writing JSON
    // comes later.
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
    // random(1 to 6) reads aloud and says whether the end is included;
    // pick(items) chooses from any List.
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
    // It also lets examples show tasks overlapping without the network.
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
    // fetch gives a Response record with status, ok (status 200 to 299) and
    // text. Any answer counts, even 404 (check .ok); only no answer at all is
    // a failure for else err. json(page.text) reads a JSON answer.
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

    // Files. The host decides which ones a program can use (in a terminal,
    // the ones in the folder `tide` was run from), and says why when
    // something can't be done.
    //
    // SPEC-GAP: file-text — text is UTF-8, and read_file gives every line ending as \n.
    // Windows ends lines with two characters, \r\n. Without this, the \r
    // would stay on the end of each piece of split(text, "\n"), unseen.
    read_file: {
      kind: "builtin",
      params: ["path"],
      gives: ["string"],
      check(args, call) {
        checkTexts("read_file", this.params, args, call, 'read_file("notes.txt")');
      },
      async run([path], call) {
        const text = await useFiles("read_file", [path], call, (files, at) => files.read(at));
        return str(text.replaceAll("\r\n", "\n"));
      },
    },

    // SPEC-GAP: file-writes — write_file replaces a file and makes missing folders; rename_file never replaces one.
    write_file: {
      kind: "builtin",
      params: ["path", "text"],
      gives: ["none"],
      check(args, call) {
        checkTexts("write_file", this.params, args, call, 'write_file("notes.txt", "Buy milk")');
      },
      async run([path, text], call) {
        await useFiles("write_file", [path], call, (files, at) => files.write(at, textOf(text)));
        return NONE;
      },
    },

    rename_file: {
      kind: "builtin",
      params: ["path", "new_path"],
      gives: ["none"],
      check(args, call) {
        checkTexts("rename_file", this.params, args, call, 'rename_file("draft.txt", "final.txt")');
      },
      async run([path, newPath], call) {
        await useFiles("rename_file", [path, newPath], call, (files, from, to) => files.rename(from, to));
        return NONE;
      },
    },

    // SPEC-GAP: folder-names — list_folder gives names in order, and a folder's name ends with "/".
    list_folder: {
      kind: "builtin",
      params: ["path"],
      gives: ["list"],
      check(args, call) {
        const example = 'list_folder("photos")';
        expectArgs("list_folder", this.params, args, call, 0, example);
        if (args[0]) need("list_folder", this.params, args, 0, "string", call, `For example: ${example}`);
      },
      async run([path = str(".")], call) {
        const names = await useFiles("list_folder", [path], call, (files, at) => files.list(at));
        // Computers list a folder in different orders; a program should do the same everywhere.
        return list(names.sort().map(str));
      },
    },

    // SPEC-GAP: arguments — what's after the program's name, as a list of Strings.
    arguments: {
      kind: "builtin",
      params: [],
      gives: ["list"],
      check(args, call) {
        expectArgs("arguments", this.params, args, call, 0, "arguments()");
      },
      async run(_args, call) {
        return list(call.host.args.map(str));
      },
    },

    // fail lets a program's own functions fail the way int("abc") does:
    // the caller can handle it with `else err`, or the program stops.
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

    // SPEC-GAP: replace-all — every match is replaced, and an empty `old` is an error.
    // replace changes every place `old` appears. `old` is plain text, never a
    // pattern, and so is `new`: the function keeps JavaScript from reading a
    // `$&` in it as something special.
    replace: {
      kind: "builtin",
      params: ["text", "old", "new"],
      gives: ["string"],
      check(args, call) {
        expectArgs("replace", this.params, args, call, 3, 'replace("sea glass", "sea", "tide")');
        for (const i of [0, 1, 2]) need("replace", this.params, args, i, "string", call, TEXT_HINT);
      },
      async run([text, old, fresh], call) {
        if (textOf(old) === "") {
          throw new TideError("E211", "replace needs some text to look for, but 'old' is empty.", call.argSpans[1]);
        }
        return str(textOf(text).replaceAll(textOf(old), () => textOf(fresh)));
      },
    },

    // Like contains and ==, these two care about capitals.
    starts_with: textQuestion("starts_with", "start", (text, start) => text.startsWith(start)),
    ends_with: textQuestion("ends_with", "end", (text, end) => text.endsWith(end)),

    // SPEC-GAP: slice — includes both ends, and gives what there is when asked for more.
    // slice takes the positions it goes from and to, both included and both
    // counted as items[…] counts them: from 1, or from -1 at the end. Asking
    // for more than there is gives what there is, so "the first 10" works on
    // a list of 3.
    slice: {
      kind: "builtin",
      params: ["value", "first", "last"],
      gives: ["list", "string"],
      check(args, call) {
        const example = "slice(items, 2, 4)";
        expectArgs("slice", this.params, args, call, 2, example);
        const value = args[0] as Value;
        if (value.kind !== "list" && value.kind !== "string") {
          throw new TideError(
            "E211",
            `slice takes part of a List or a String, but this is ${showValue(value)}.`,
            call.argSpans[0],
            value.kind === "none" ? NONE_HINT : undefined,
          );
        }
        for (const i of [1, 2]) {
          const position = args[i];
          if (!position) continue;
          need("slice", this.params, args, i, "int", call, `For example: ${example}`);
          if ((position as IntValue).value === 0n) {
            throw new TideError(
              "E205",
              "There is no position 0.",
              call.argSpans[i],
              "Positions start at 1 in Tide: slice(items, 1, 3) is the first 3, and slice(items, -3) the last 3.",
            );
          }
        }
      },
      async run([value, first, last]) {
        const part = <T>(all: T[]): T[] => {
          const length = BigInt(all.length);
          /** A position counted from the start, whichever end it was given from. */
          const fromStart = (position: Value) => {
            const n = (position as IntValue).value;
            return n > 0n ? n : length + 1n + n;
          };
          const inside = (n: bigint) => Number(n < 0n ? 0n : n > length ? length : n);
          const end = last === undefined ? length : fromStart(last);
          return all.slice(inside(fromStart(first) - 1n), inside(end));
        };
        if (value.kind === "string") return str(part(characters(value.value)).join(""));
        return list(part(itemsOf(value)).map(copyValue));
      },
    },

    // sort gives a new List, smallest first, in the same order as `<`: text
    // ignores case ("adam" before "Zoe"). The items must be all numbers or
    // all Strings. Equal items keep their order.
    //
    // `by` is a function that gives what to sort each item by, and
    // `largest_first: true` turns the order around. Equal items keep their
    // order either way, which `sort(items) then reverse` wouldn't do.
    sort: {
      kind: "builtin",
      params: ["items", "by", "largest_first"],
      gives: ["list"],
      check(args, call) {
        expectArgs("sort", this.params, args, call, 1, "sort([3, 1, 2])");
        need("sort", this.params, args, 0, "list", call);
        if (args[1]) needFunction("sort", this.params, args, call, "sort(items, by: item => item.price)");
        else requireOrder("sort", itemsOf(args[0] as Value), call);
        if (args[2]) {
          need("sort", this.params, args, 2, "bool", call, "For example: sort(scores, largest_first: true)");
        }
      },
      async run(args, call) {
        // Work out what to sort by just once for each item, before sorting.
        const rows: { item: Value; key: Value }[] = [];
        if (args[1]) {
          await eachItem("sort", args, call, (item, key) => {
            requireSortKey(key, call);
            rows.push({ item, key });
          });
          const keys = rows.map(({ key }) => key);
          requireOneKind("sort", keys, call.argSpans[1], "The function must give all numbers or all Strings.");
        } else {
          for (const item of itemsOf(args[0])) rows.push({ item, key: item });
        }
        const direction = args[2]?.kind === "bool" && args[2].value ? -1 : 1;
        // JavaScript's sort is stable: equal items stay in the order they were.
        rows.sort((a, b) => direction * inOrder(a.key, b.key));
        return list(rows.map(({ item }) => copyValue(item)));
      },
    },

    reverse: {
      kind: "builtin",
      params: ["items"],
      gives: ["list"],
      check(args, call) {
        expectArgs("reverse", this.params, args, call, 1, "reverse([1, 2, 3])");
        const backwards = 'To turn text around, split it into characters: join(reverse(split(text, "")))';
        need("reverse", this.params, args, 0, "list", call, args[0]?.kind === "string" ? backwards : undefined);
      },
      async run(args) {
        return list(itemsOf(args[0]).map(copyValue).reverse());
      },
    },

    // An empty list has no smallest or largest item, so they give none, as
    // .first and .last do: max(scores) ?? 0.
    min: extremeBuiltin("min", 1),
    max: extremeBuiltin("max", -1),

    // contains works on a List and on text, which everyday scripts need just
    // as often: contains(line, "error"). It compares as == does, so capitals
    // count, though < and sort ignore them.
    contains: {
      kind: "builtin",
      params: ["value", "item"],
      gives: ["bool"],
      check(args, call) {
        expectArgs("contains", this.params, args, call, 2, "contains([1, 2, 3], 2)");
        const value = args[0] as Value;
        if (value.kind === "list") return;
        if (value.kind === "string") {
          need("contains", this.params, args, 1, "string", call, TEXT_HINT);
          return;
        }
        throw new TideError(
          "E211",
          `contains looks inside a List or a String, but this is ${showValue(value)}.`,
          call.argSpans[0],
          value.kind === "map"
            ? 'To ask whether a Map has a key, use has: ages.has("Sam")'
            : value.kind === "none"
              ? NONE_HINT
              : undefined,
        );
      },
      async run([value, item]) {
        if (value.kind === "string") return bool(value.value.includes(textOf(item)));
        return bool(itemsOf(value).some((other) => valuesEqual(other, item)));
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
          if (requireAnswer("filter", keep, call)) kept.push(copyValue(item));
        });
        return list(kept);
      },
    },

    // SPEC-GAP: find-none — nothing that fits gives none.
    // find stops at the first item that fits, and gives none if there isn't
    // one: a missing value, like a missing map key, rather than a mistake.
    find: {
      kind: "builtin",
      params: ["items", "fn"],
      gives: "any",
      check(args, call) {
        checkEach("find", args, call);
      },
      async run(args, call) {
        const fn = args[1] as Callable;
        for (const item of itemsOf(args[0])) {
          const answer = await call.callFunction(fn, [item], eachWho("find", fn));
          if (requireAnswer("find", answer, call)) return copyValue(item);
        }
        return NONE;
      },
    },
  } satisfies Record<string, BuiltinBody>).map(([name, body]): [string, Builtin] => [name, { ...body, name }]),
);

type NumberValue = Extract<Value, { kind: "int" | "decimal" }>;

/** min or max: `direction` is 1 for the smallest item and -1 for the largest. The first wins a tie. */
function extremeBuiltin(name: string, direction: 1 | -1): BuiltinBody {
  return {
    kind: "builtin",
    params: ["items"],
    gives: "any",
    check(args, call) {
      expectArgs(name, this.params, args, call, 1, `${name}([3, 1, 2])`);
      need(name, this.params, args, 0, "list", call, `Put the values in a list: ${name}([3, 1, 2])`);
      requireOrder(name, itemsOf(args[0] as Value), call);
    },
    async run(args) {
      const [first = NONE, ...others] = itemsOf(args[0]);
      return others.reduce((best, item) => (direction * inOrder(item, best) < 0 ? item : best), first);
    },
  };
}

// ---------------------------------------------------------------------------
// Putting values in order, for sort, min and max
// ---------------------------------------------------------------------------

/** Below 0 if `a` comes first, 0 if they're equal, above 0 if `b` does: the same order as `<`. Both are numbers, or both Strings. */
function inOrder(a: Value, b: Value): number {
  if (a.kind === "string" && b.kind === "string") return compareText(a.value, b.value);
  return toDecimal(a as NumberValue).compare(toDecimal(b as NumberValue));
}

const hasOrder = (value: Value) => isNumber(value) || value.kind === "string";

/**
 * Checks that a list's items can be put in order. Looking at every item
 * first means a mistake is found the same way whatever order they're in.
 */
function requireOrder(name: string, items: Value[], call: BuiltinSite): void {
  const wrong = items.findIndex((item) => !hasOrder(item));
  if (wrong !== -1) {
    const item = items[wrong];
    const [works, instead] =
      name === "sort"
        ? ["put numbers or Strings in order", "To choose what to sort by, use by: sort(items, by: item => item.price)"]
        : ["compare numbers or Strings", `Give it what to compare: ${name}(map(items, item => item.price))`];
    throw new TideError(
      "E211",
      `${name} can only ${works}, but item ${wrong + 1} is ${showValue(item)}.`,
      call.argSpans[0],
      item.kind === "record" || item.kind === "map" ? instead : item.kind === "none" ? NONE_HINT : undefined,
    );
  }
  const use = name === "sort" ? "sort" : "compare";
  requireOneKind(name, items, call.argSpans[0], `A list to ${use} needs all numbers or all Strings.`);
}

/** Checks that values are all numbers or all Strings, since there's no order between the two. */
function requireOneKind(name: string, values: Value[], span: Span, hint: string): void {
  if (values.every(isNumber) || !values.some(isNumber)) return;
  throw new TideError("E202", `${name} can't put numbers and Strings in order together.`, span, hint);
}

/** What the function given to sort gives for an item: something that has an order. */
export function requireSortKey(key: Value, call: BuiltinSite): void {
  if (hasOrder(key)) return;
  throw new TideError(
    "E211",
    `The function given to sort must give a number or a String, but it gave ${showValue(key)}.`,
    call.argSpans[1],
    key.kind === "none" ? NONE_HINT : "Give back what to sort by, like: sort(items, by: item => item.price)",
  );
}
