// Tide's runtime values.
//
// Each value is a small tagged object, `{ kind: "int", value: 7n }`, rather
// than a raw JavaScript value. That keeps JavaScript's quirks out: a Tide
// Int is always a BigInt (never a float), a Decimal is always exact, and
// `none` can never be confused with `undefined`.

import type { Block, Param, TypeAnnotation, TypeName } from "./ast.js";
import type { Builtin } from "./builtins.js";
import { DAY_SECONDS, clockText, dayOf, dayText, offsetText } from "./dates.js";
import { Decimal, PRECISION } from "./decimal/decimal.js";
import { Environment } from "./environment.js";

export type Value =
  | IntValue
  | DecimalValue
  | StringValue
  | BoolValue
  | ListValue
  | MapValue
  | RecordValue
  | TypeValue
  | DateValue
  | DateTimeValue
  | ErrorValue
  | TaskValue
  | NoneValue
  | FunctionValue
  | Builtin;

export interface IntValue {
  kind: "int";
  value: bigint;
}
/**
 * A Decimal remembers how many decimal places it was written or worked out
 * with, so `4.50 + 4.50` prints `9.00`, as money should. The number
 * itself has just one form (9.00 and 9 are the same number), so the places
 * are stored beside it. `places` is a digit count used for display, not a
 * Tide value, so a plain JavaScript number is fine for it.
 */
export interface DecimalValue {
  kind: "decimal";
  value: Decimal;
  places: number;
}
export interface StringValue {
  kind: "string";
  value: string;
}
export interface BoolValue {
  kind: "bool";
  value: boolean;
}
export interface ListValue {
  kind: "list";
  items: Value[];
  holds?: Holds;
}

/**
 * What a list or map in a typed place may hold: `var ages: List[Int]` stays
 * a list of Ints, so `.add` and `[…] =` check what they put in it. It
 * belongs to the variable or field, not the value, so a copy stored in a
 * place without a type may hold anything.
 */
export interface Holds {
  type: TypeAnnotation;
  /** Finds a type made with `type`, from where the annotation is written. */
  made: MadeTypes;
}

/** How a type annotation finds a record's type by name: one made with `type`, or the built-in Response. */
export interface MadeTypes {
  find(name: string): Value | undefined;
  /** Every type that can be seen from there, for suggestions. */
  names(): string[];
}
/** A day, kept as its number (see src/dates.ts), so comparing two dates or moving one is whole-number arithmetic. */
export interface DateValue {
  kind: "date";
  day: bigint;
}
/**
 * A moment, and the time zone whose clocks show it. The moment is what's
 * compared and counted; the offset is what the clocks add to it, kept so
 * that showing one never has to ask the host (see src/zones.ts).
 */
export interface DateTimeValue {
  kind: "datetime";
  /** Seconds since the start of the year 1, in UTC. */
  moment: bigint;
  /** How many seconds the zone's clocks are ahead of UTC at that moment. */
  offset: bigint;
  zone: Zone;
}

export interface Zone {
  /** Like "Asia/Tokyo". */
  name: string;
  /** True when the program chose it. Then it's shown; the computer's own zone goes without saying. */
  named: boolean;
}
export interface NoneValue {
  kind: "none";
}

/**
 * A map, `["Sam": 30, "Ana": 28]`: values looked up by key. The keys are
 * Strings or Ints. A JavaScript Map can't compare two Tide values by
 * value, so each entry is stored under a text form of its key
 * (`mapKeyId`), and keeps the key itself for printing and looping. A
 * JavaScript Map also remembers the order entries were added, so a Tide
 * map prints and loops in that order.
 */
export interface MapValue {
  kind: "map";
  entries: Map<string, { key: Value; value: Value }>;
  holds?: Holds;
}

/**
 * Work started with `start fetch(url)`: it runs while the program carries
 * on, and `task.result` gives its value, waiting if it isn't finished. The
 * state is shared by every copy of the task, since they all stand for the
 * same piece of work (copying a task doesn't start the work again).
 */
export interface TaskValue {
  kind: "task";
  state: TaskState;
}

export interface TaskState {
  done: boolean;
  /** What the work gave; meaningful once `done` and not `failed`. */
  value: Value;
  failed: boolean;
  /** What stopped the work, when `failed`: a TideError, or a bug in Tide. */
  error: unknown;
  /** True once something has looked at the result, so a failure isn't lost silently. */
  read: boolean;
  /** Settles when the work is done. */
  settled: Promise<void>;
}

/**
 * An expected failure caught by `else err`: `err` holds one of these. It
 * shows as its message, so `print("Oops: {err}")` reads naturally.
 */
export interface ErrorValue {
  kind: "error";
  message: string;
}

/**
 * A type made with `type Item { name, price, qty = 1 }`. It's a value too:
 * calling it makes a record, `Item(name: "Coffee", price: 4.50)`. Its
 * fields work like a function's parameters (defaults and types included),
 * and it remembers the scope it was made in, for defaults and methods.
 */
export interface TypeValue {
  kind: "type";
  name: string;
  fields: Param[];
  methods: Map<string, FunctionValue>;
  closure: Environment;
}

/**
 * A value made from a type: `Item(name: "Coffee", price: 4.50, qty: 1)`.
 * Its fields are kept in the order the type lists them, for printing.
 */
export interface RecordValue {
  kind: "record";
  type: TypeValue;
  fields: Map<string, Value>;
}

/**
 * A function is a value like any other: it can be stored, passed and
 * returned. It remembers the scope it was made in (`closure`), so its body
 * can use the variables around its definition, even after the block that
 * made them has finished. Named functions and arrows are the same kind of
 * value; arrows just have no name.
 */
export interface FunctionValue {
  kind: "function";
  name: string | null;
  params: Param[];
  returns: TypeAnnotation | null;
  body: Block;
  closure: Environment;
}

/**
 * Anything that can be called: a function made in Tide, or a built-in like
 * `upper`. Both are values, so `map(words, upper)` works like
 * `map(words, w => upper(w))`.
 */
export type Callable = FunctionValue | Builtin | TypeValue;

/** Anything that can be called. A type counts: calling it makes a record. */
export function isCallable(value: Value): value is Callable {
  return value.kind === "function" || value.kind === "builtin" || value.kind === "type";
}

export const NONE: NoneValue = { kind: "none" };
export const TRUE: BoolValue = { kind: "bool", value: true };
export const FALSE: BoolValue = { kind: "bool", value: false };

export const int = (value: bigint): IntValue => ({ kind: "int", value });
/**
 * Makes a Decimal that shows at least `places` decimal places. It never
 * shows fewer places than the number needs (7 / 2 needs 1, for 3.5), and
 * never pads with zeros beyond the 34 digits Decimals are exact to, which
 * would claim precision the number doesn't have.
 */
export function decimal(value: Decimal, places: number): DecimalValue {
  // A number shown with p places has magnitude + 1 + p digits.
  const mostPlaces = PRECISION - 1 - value.magnitude;
  return { kind: "decimal", value, places: Math.max(value.places, Math.min(places, mostPlaces)) };
}

/** A Decimal written in code, like `4.50`: its places are the digits after the point. */
export function decimalFromText(text: string): DecimalValue {
  return decimal(Decimal.fromText(text), text.length - text.indexOf(".") - 1);
}
export const str = (value: string): StringValue => ({ kind: "string", value });
export const date = (day: bigint): DateValue => ({ kind: "date", day });
export const datetime = (moment: bigint, offset: bigint, zone: Zone): DateTimeValue => ({
  kind: "datetime",
  moment,
  offset,
  zone,
});
/** What the clocks show, as seconds since the start of the year 1. */
export const shownBy = ({ moment, offset }: DateTimeValue): bigint => moment + offset;
export const bool = (value: boolean): BoolValue => (value ? TRUE : FALSE);
export const list = (items: Value[]): ListValue => ({ kind: "list", items });

/** An environment for values the checker makes, whose code is never run. */
export const NOWHERE = new Environment(null);

/**
 * Stand-ins for values the checker (src/checker.ts) knows the kind of, but
 * not the value: "some Int". They're real values that every rule accepts
 * (1 is a fine position, count and number to divide by), so the checker can
 * try the interpreter's own rules on them. Messages show only their kind.
 */
export const SOME = {
  int: int(1n),
  decimal: decimalFromText("1.5"),
  string: str("text"),
  bool: { kind: "bool", value: true },
  date: date(1n),
  datetime: datetime(0n, 0n, { name: "UTC", named: false }),
  list: list([]),
  map: { kind: "map", entries: new Map() },
  record: {
    kind: "record",
    type: { kind: "type", name: "Record", fields: [], methods: new Map(), closure: NOWHERE },
    fields: new Map(),
  },
  function: {
    kind: "function",
    name: null,
    params: [],
    returns: null,
    body: { statements: [], span: { line: 0, column: 0, length: 0 } },
    closure: NOWHERE,
  },
  error: { kind: "error", message: "" },
  task: {
    kind: "task",
    state: { done: true, value: NONE, failed: false, error: null, read: true, settled: Promise.resolve() },
  },
  none: NONE,
} as const satisfies Partial<Record<Value["kind"], Value>>;

/**
 * A none that's possible only because nothing is known, like for a
 * parameter without a type. The checker never warns about it.
 */
export const UNLIKELY_NONE: Value = { kind: "none" };

const STAND_INS = new WeakSet<Value>([...Object.values(SOME), UNLIKELY_NONE]);

export function isStandIn(value: Value): boolean {
  return STAND_INS.has(value);
}

/** Another stand-in of the same kind, so the checker can note something about just this one. */
export function anotherStandIn(kind: "int" | "decimal" | "string" | "bool"): Value {
  const value = { ...SOME[kind] };
  STAND_INS.add(value);
  return value;
}

/**
 * The text a map stores a key under, or null for a value that can't be a
 * key. The kind goes in front, so the key 1 and the key "1" stay apart.
 *
 * Keys are Strings or Ints (`squares[3]`). Decimals, lists and other values
 * can't be keys, which avoids deciding whether the key 2 and the key 2.0 are
 * the same.
 */
export function mapKeyId(key: Value): string | null {
  if (key.kind === "string") return "s" + key.value;
  if (key.kind === "int") return "i" + key.value.toString();
  return null;
}

/** The types built into Tide, for annotations like `: Int`. */
export const BUILTIN_TYPES: readonly TypeName[] = [
  "Int",
  "Decimal",
  "String",
  "Bool",
  "List",
  "Map",
  "Function",
  "Date",
  "DateTime",
  "Error",
  "Task",
];

/** The name users see in error messages for each kind of value. */
export const TYPE_NAMES: Record<Value["kind"], string> = {
  int: "Int",
  decimal: "Decimal",
  string: "String",
  bool: "Bool",
  list: "List",
  map: "Map",
  // A record's type name is its own type's name (see typeName).
  record: "Record",
  type: "Type",
  date: "Date",
  datetime: "DateTime",
  error: "Error",
  task: "Task",
  none: "none",
  function: "Function",
  // A built-in is a function too, as far as a program can tell.
  builtin: "Function",
};

/** The name users see in error messages: Int, Decimal, String, Bool, List, none. */
export function typeName(value: Value): string {
  return value.kind === "record" ? value.type.name : TYPE_NAMES[value.kind];
}

/** "an Int", "a String", "none": for sentences like "Can't add a String and an Int." */
export function describeType(value: Value): string {
  const name = typeName(value);
  return name === "none" ? "none" : withArticle(name);
}

/** "an Int (5)", "a String ("hi")", "none": a value described for error messages. */
export function showValue(value: Value): string {
  if (
    ["none", "list", "map", "record", "error", "task"].includes(value.kind) ||
    isCallable(value) ||
    isStandIn(value)
  ) {
    return describeType(value);
  }
  return `${describeType(value)} (${isDate(value) ? display(value) : repr(value)})`;
}

/** "an Int", "a Decimal": a type name with "a" or "an" in front. */
export function withArticle(name: string): string {
  return (/^[AEIOU]/.test(name) ? "an " : "a ") + name;
}

/**
 * Whether a value fits a type annotation like `: Int`. A Decimal
 * annotation also takes an Int, since the two already mix in arithmetic:
 * `price: Decimal` given 5 is fine, and 5 stays an Int.
 */
export function hasType(value: Value, type: TypeName): boolean {
  // A type made with `type` is checked by the interpreter, which can look its name up.
  switch (type) {
    case "Int":
      return value.kind === "int";
    case "Decimal":
      return isNumber(value);
    case "String":
      return value.kind === "string";
    case "Bool":
      return value.kind === "bool";
    case "List":
      return value.kind === "list";
    case "Map":
      return value.kind === "map";
    case "Function":
      return isCallable(value);
    case "Date":
      return value.kind === "date";
    case "DateTime":
      return value.kind === "datetime";
    case "Error":
      return value.kind === "error";
    case "Task":
      return value.kind === "task";
  }
}

// ---------------------------------------------------------------------------
// Turning values into text
// ---------------------------------------------------------------------------

/** How `print` and `{…}` interpolation show a value: strings appear as-is. */
export function display(value: Value): string {
  if (value.kind === "error") return value.message;
  if (value.kind === "date") return dayText(value.day);
  if (value.kind === "datetime") {
    const shown = shownBy(value);
    const zone = value.zone.named ? ` ${value.zone.name}` : "";
    return `${dayText(dayOf(shown))} ${clockText(shown % DAY_SECONDS)}${zone}`;
  }
  return value.kind === "string" ? value.value : repr(value);
}

/**
 * How a value looks as Tide code. Strings get quotes, so `["a", "b"]` prints
 * as a list of two strings rather than the ambiguous `[a, b]`. The REPL uses
 * this to echo results.
 */
export function repr(value: Value): string {
  switch (value.kind) {
    case "int":
      return value.value.toString();
    case "decimal":
      return value.value.toText(value.places);
    case "string":
      return '"' + value.value.replace(/[\\"{\n\t]/g, (c) => ESCAPES[c]) + '"';
    case "bool":
      return value.value ? "true" : "false";
    case "list":
      return "[" + value.items.map(repr).join(", ") + "]";
    case "map":
      // An empty map is written [:], so it can't be mistaken for an empty list.
      if (value.entries.size === 0) return "[:]";
      return "[" + [...value.entries.values()].map(({ key, value }) => `${repr(key)}: ${repr(value)}`).join(", ") + "]";
    case "none":
      return "none";
    case "function":
      // A function shows its name and parameters, which is what a learner
      // needs to remember how to call it.
      return `<function${value.name === null ? "" : " " + value.name}(${value.params.map((p) => p.name).join(", ")})>`;
    case "builtin":
      return `<function ${value.name}(${value.params.join(", ")})>`;
    case "type":
      return `<type ${value.name}>`;
    case "date":
      return `date("${display(value)}")`;
    case "datetime": {
      const text = display(value);
      // A time that happens twice needs its offset to say which one it is.
      const offset = value.zone.named && !/^[+-]/.test(value.zone.name) ? offsetText(value.offset) : "";
      return `datetime("${text.slice(0, 19)}${offset}${text.slice(19)}")`;
    }
    case "error":
      return `<error: ${value.message}>`;
    case "task":
      return value.state.done ? "<task: done>" : "<task: running>";
    case "record":
      // Like the call that makes one: Item(name: "Coffee", price: 4.50, qty: 1).
      return `${value.type.name}(${[...value.fields].map(([name, field]) => `${name}: ${repr(field)}`).join(", ")})`;
  }
}

const ESCAPES: Record<string, string> = { "\\": "\\\\", '"': '\\"', "{": "\\{", "\n": "\\n", "\t": "\\t" };

// ---------------------------------------------------------------------------
// Equality and copying
// ---------------------------------------------------------------------------

/**
 * `==` compares by value, all the way down: `[1, 2] == [1, 2]` is true.
 *
 * An Int and a Decimal compare by numeric value
 * (`2 == 2.0` is true); values of other different types are simply not
 * equal (`"5" == 5` is false) rather than an error.
 */
export function valuesEqual(a: Value, b: Value): boolean {
  switch (a.kind) {
    case "int":
    case "decimal":
      if (!isNumber(b)) return false;
      if (a.kind === "int" && b.kind === "int") return a.value === b.value;
      return toDecimal(a).compare(toDecimal(b)) === 0;
    case "string":
      return b.kind === "string" && a.value === b.value;
    case "bool":
      return b.kind === "bool" && a.value === b.value;
    case "list":
      return (
        b.kind === "list" &&
        a.items.length === b.items.length &&
        a.items.every((item, i) => valuesEqual(item, b.items[i]))
      );
    case "map":
      // The same keys with equal values, in any order.
      return (
        b.kind === "map" &&
        a.entries.size === b.entries.size &&
        [...a.entries].every(([id, entry]) => {
          const other = b.entries.get(id);
          return other !== undefined && valuesEqual(entry.value, other.value);
        })
      );
    case "record":
      // The same type, with equal fields. Types match by name, so an Item
      // and a Product with the same fields are never equal.
      return (
        b.kind === "record" &&
        a.type === b.type &&
        [...a.fields].every(([name, field]) => valuesEqual(field, b.fields.get(name) as Value))
      );
    case "date":
      return b.kind === "date" && a.day === b.day;
    case "datetime":
      // The same moment, whatever each zone's clocks show, so exactly one of <, == and > is true.
      return b.kind === "datetime" && a.moment === b.moment;
    case "error":
      return b.kind === "error" && a.message === b.message;
    case "none":
      return b.kind === "none";
    case "function":
    case "builtin":
    case "type":
    case "task":
      // Two functions (or tasks) are equal only if they
      // are the very same function (`let f = add` then `f == add`). Comparing
      // what two functions *do* is impossible in general.
      return a === b;
  }
}

/**
 * Tide values behave like copies: after `var b = a`, changing `b` never
 * changes `a`. The interpreter calls this whenever a value is *stored*
 * (in a variable, a list item or a loop variable), so no two places ever
 * share one list.
 *
 * Only lists, maps and records can change in place, so only they need copying; numbers,
 * strings and bools are immutable and can be shared freely. So are
 * functions: copying one shares the variables it remembers, on purpose,
 * so `make_counter()`'s counter keeps counting wherever it's stored.
 *
 * Later: copy-on-write. Instead of copying here, a list would keep a count
 * of how many places share it, and only get copied the moment one of them
 * changes it. Most lists are never changed after being passed around, so
 * that makes copies nearly free. Because every store goes through this one
 * function (and every in-place change goes through `items.add` or
 * `items[i] = …` in the interpreter), that's a local change.
 */
export function copyValue(value: Value): Value {
  if (value.kind === "list") return list(value.items.map(copyValue));
  if (value.kind === "map") {
    const entries = new Map([...value.entries].map(([id, { key, value }]) => [id, { key, value: copyValue(value) }]));
    return { kind: "map", entries };
  }
  if (value.kind === "record") {
    // A field's type is part of its record's type, so the copy keeps it.
    const fields = new Map([...value.fields].map(([name, field]) => [name, sameHolds(copyValue(field), field)]));
    return { kind: "record", type: value.type, fields };
  }
  return value;
}

/** Marks a copy as holding what the original may hold. */
function sameHolds(copy: Value, original: Value): Value {
  const holds = original.kind === "list" || original.kind === "map" ? original.holds : undefined;
  return holds ? withHolds(copy, holds.type, holds.made) : copy;
}

/** Marks a list or map as holding only what `type` says, and those inside it too (`List[List[Int]]`). */
export function withHolds(value: Value, type: TypeAnnotation, made: MadeTypes): Value {
  const inside = type.of.at(-1);
  if (!inside || (value.kind !== "list" && value.kind !== "map")) return value;
  value.holds = { type, made };
  if (inside.of.length > 0) {
    const items = value.kind === "list" ? value.items : [...value.entries.values()].map((entry) => entry.value);
    for (const item of items) withHolds(item, inside, made);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

export function isNumber(value: Value): value is IntValue | DecimalValue {
  return value.kind === "int" || value.kind === "decimal";
}

export function isDate(value: Value): value is DateValue | DateTimeValue {
  return value.kind === "date" || value.kind === "datetime";
}

/**
 * The entries of a map under text names, for JSON and CSV, where every name
 * is text. Null if two would get the same name (the keys 1 and "1"), since
 * one of them would be lost.
 */
export function byTextName(map: MapValue): Map<string, Value> | null {
  const named = new Map([...map.entries.values()].map(({ key, value }) => [display(key), value]));
  return named.size === map.entries.size ? named : null;
}

export function toDecimal(value: IntValue | DecimalValue): Decimal {
  return value.kind === "int" ? Decimal.fromInt(value.value) : value.value;
}

/** How many decimal places a number shows: an Int has none. */
export function placesOf(value: IntValue | DecimalValue): number {
  return value.kind === "int" ? 0 : value.places;
}

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Counts characters the way people see them: "👋🏽".length is 1, even though
 * JavaScript stores it as 4 UTF-16 code units.
 */
export function stringLength(text: string): number {
  let count = 0;
  for (const _ of graphemes.segment(text)) count++;
  return count;
}

/**
 * The order of two Strings, for `<` and `sort`: by their letters ignoring
 * case, so "adam" comes before "Zoe", with case only breaking ties, so
 * "Apple" comes before "apple". Plain Unicode order would put every
 * capital before every small letter, a classic surprise for learners.
 * Letters are compared by their Unicode number after lowercasing, which
 * is the same on every computer (unlike a language's dictionary order),
 * though it puts accented letters after z.
 */
export function compareText(a: string, b: string): number {
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The order of two dates, for `<` and `sort`: the earlier one first. Both are Dates, or both DateTimes. */
export function compareDates(a: DateValue | DateTimeValue, b: DateValue | DateTimeValue): number {
  const count = (value: DateValue | DateTimeValue) => (value.kind === "date" ? value.day : value.moment);
  return Number(count(a) - count(b));
}

/** The characters of a text as people see them, so "👋🏽!" is two: "👋🏽" and "!". */
export function characters(text: string): string[] {
  return Array.from(graphemes.segment(text), (piece) => piece.segment);
}
