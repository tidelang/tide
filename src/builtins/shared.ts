// What every built-in shares: what one is, and checking the values it was
// given. The built-ins themselves are in src/builtins.ts and the files
// beside this one.

import { TideError, TideFailure, countRange, type Span } from "../errors.js";
import { FileProblem, type Host } from "../host.js";
import {
  TYPE_NAMES,
  isCallable,
  isNumber,
  repr,
  showValue,
  str,
  withArticle,
  type Callable,
  type ListValue,
  type SOME,
  type StringValue,
  type Value,
} from "../values.js";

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
export type BuiltinBody = Omit<Builtin, "name">;

// ---------------------------------------------------------------------------
// Checking what a built-in was given
// ---------------------------------------------------------------------------

/**
 * Checks that a built-in got its required values and no extra ones.
 * `least` is how many are required; the rest are optional.
 */
export function expectArgs(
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
export function need(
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
export const textOf = (value: Value) => (value as StringValue).value;
export const itemsOf = (value: Value) => (value as ListValue).items;

/** Why a call in a pipeline got one more value than its brackets show. */
export const PIPED_HINT = "then passes the value on its left in as the first value, so leave it out of the brackets.";

/** Text that holds a number the way Tide writes one: "42", " -4.50 ", "1_000". */
export const NUMBER_TEXT = /^\s*[+-]?\d+(_\d+)*(\.\d+(_\d+)*)?\s*$/;

/** The friendly hint when a built-in that works on text gets something else. */
export const TEXT_HINT = 'To put a value inside text, use interpolation: "{…}"';

/** Checks that every item is a number, for sum and average. */
export function requireNumbers(name: "sum" | "average", items: Value[], call: BuiltinSite): void {
  const wrong = items.findIndex((item) => !isNumber(item));
  if (wrong === -1) return;
  const item = items[wrong];
  // int stops at text like "3.50", so one price in the list means decimal.
  const convert = items.some((each) => each.kind === "string" && each.value.includes(".")) ? "decimal" : "int";
  throw new TideError(
    "E211",
    `${name} can only add numbers, but item ${wrong + 1} is ${showValue(item)}.`,
    call.argSpans[0],
    item.kind !== "string"
      ? undefined
      : // Text from split or input that holds a number is the likeliest mistake.
        NUMBER_TEXT.test(item.value)
        ? `These look like numbers written as text. Turn them into numbers first: ${name}(map(items, x => ${convert}(x)))`
        : 'To put text together, use join: join(items, "")',
  );
}

// ---------------------------------------------------------------------------
// Running a function on each item
// ---------------------------------------------------------------------------

/** An example of each built-in that runs a function on each item. */
export const EACH_EXAMPLES = {
  map: "map(numbers, n => n * 2)",
  filter: "filter(numbers, n => n > 2)",
  find: "find(numbers, n => n > 2)",
  any: "any(numbers, n => n > 2)",
  all: "all(numbers, n => n > 2)",
  group_by: "group_by(orders, order => order.city)",
};

/** What map, filter and the others need: a List, and a function to run on each item. */
export function checkEach(name: keyof typeof EACH_EXAMPLES, args: (Value | undefined)[], call: BuiltinSite): void {
  const params = ["items", "fn"];
  const example = EACH_EXAMPLES[name];
  expectArgs(name, params, args, call, 2, example);
  need(name, params, args, 0, "list", call);
  needFunction(name, params, args, call, example);
}

/** Checks that the second value is a function. `need` can't: a built-in and a type can be called too. */
export function needFunction(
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
export async function eachItem(
  name: string,
  args: Value[],
  call: BuiltinCall,
  use: (item: Value, result: Value) => void,
): Promise<void> {
  const fn = args[1] as Callable;
  for (const item of itemsOf(args[0])) use(item, await call.callFunction(fn, [item], eachWho(name, fn)));
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export const FILE_HINT =
  'Paths start in the folder you run tide from. To handle this, use else: read_file(path) else { "" }';

/** What the file built-ins need: a String for every value. */
export function checkTexts(
  name: string,
  params: string[],
  args: (Value | undefined)[],
  call: BuiltinSite,
  example: string,
) {
  expectArgs(name, params, args, call, params.length, example);
  params.forEach((_, i) => need(name, params, args, i, "string", call, `For example: ${example}`));
}

/**
 * Does something with files, and turns what goes wrong into a Tide error. A
 * missing file is a failure for `else`: that happens to correct programs.
 *
 * A path the host doesn't allow is a plain error, so `else` can't hide it.
 */
export async function useFiles<T>(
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
