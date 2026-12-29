// The rules of Tide: what each operation needs, and the friendly error when
// it gets something else. "An if condition must be true or false", "a list
// position must be a whole number", "only a var can change".
//
// Two stages ask these questions. The checker (src/checker.ts) asks them
// before the program runs, and the interpreter asks again while it runs,
// for everything only running can tell. Keeping each rule here, once, means
// the two can never disagree about what's a mistake or how to explain it.
//
// Nothing here runs any Tide code. Each function looks at values, and
// either gives an answer or throws a TideError.

import type * as ast from "./ast.js";
import { BUILTINS, PIPED_HINT } from "./builtins.js";
import { DAY_SECONDS, UNIX_START, clockText, dayOf, offsetText, monthName, partsOfDay, weekday } from "./dates.js";
import { Decimal } from "./decimal/decimal.js";
import { namesInFile, type BindingKind } from "./environment.js";
import { TideError, countRange, didYouMean, type Span } from "./errors.js";
import { functionHabit, methodHabit, nameHabit } from "./habits.js";
import { NONE_HINT } from "./operators.js";
import {
  BUILTIN_TYPES,
  NONE,
  bool,
  copyValue,
  isNumber,
  toDecimal,
  decimal,
  describeType,
  hasType,
  int,
  isCallable,
  list,
  mapKeyId,
  repr,
  showValue,
  str,
  stringLength,
  typeName,
  valuesEqual,
  withArticle,
  type Callable,
  date,
  shownBy,
  type DateTimeValue,
  type DateValue,
  type ErrorValue,
  type FunctionValue,
  type ListValue,
  type MadeTypes,
  type MapValue,
  type RecordValue,
  type TypeValue,
  type Value,
} from "./values.js";

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** Values like `true` aren't variables, but are worth suggesting for typos like `True`. */
const LITERAL_WORDS = ["true", "false", "none"];

/** Words from other languages that mean "nothing". Tide has only `none`. */
const NULL_WORDS = new Set(["null", "nil", "undefined", "None", "NULL", "Nothing"]);

/** For a name used without its file in front: `area`, when it's `shapes.area` that can be seen. */
function inAnotherFile(name: string, names: string[]): string | undefined {
  const full = names.find((other) => other.endsWith(`.${name}`));
  return full && `It's in another file, so write its name in front: ${full}`;
}

/** The error for a name nothing has made. `names` are the ones that can be seen from here. */
export function unknownName(expr: ast.NameExpr, names: string[]): TideError {
  let hint: string | undefined;
  if (NULL_WORDS.has(expr.name)) {
    hint = 'Tide has no null. Use none for "nothing here".';
  } else if (BUILTINS.has(expr.name)) {
    // `print = 5` with no variable named print: built-ins can't be changed.
    hint = `${expr.name} is a built-in function, so it can't change. To make a variable, give it its own name: var my_${expr.name} = …`;
  } else {
    hint =
      inAnotherFile(expr.name, names) ??
      didYouMean(expr.name, names) ??
      nameHabit(expr.name) ??
      didYouMean(expr.name, [...LITERAL_WORDS, ...BUILTINS.keys()]);
  }
  return new TideError("E201", `Unknown name '${expr.name}'.`, expr.span, hint);
}

/** `x = 1` with no x yet: almost always a missing `var`. */
export function unknownTarget(target: ast.NameExpr, names: string[]): TideError {
  return new TideError(
    "E201",
    `Unknown name '${target.name}'.`,
    target.span,
    didYouMean(target.name, names) ?? `To make a new variable, write: var ${target.name} = …`,
  );
}

export function unknownFunction(callee: ast.NameExpr, names: string[]): TideError {
  return new TideError(
    "E201",
    `Unknown function '${callee.name}'.`,
    callee.span,
    // The program's own names are the likeliest typo, then a word from
    // another language: `len` is far from `length`, but close to nothing.
    inAnotherFile(callee.name, names) ??
      didYouMean(callee.name, names) ??
      functionHabit(callee.name) ??
      didYouMean(callee.name, BUILTINS.keys()) ??
      "Tide reads from top to bottom: define a function, like greet(name) { … }, above the line that calls it.",
  );
}

/**
 * What `shapes.area` stands for: something the file `shapes` made at its top
 * level. `find` looks a name up in that file, and `names` are all of them.
 */
export function fromFile<T extends { kind: BindingKind }>(
  { target, name, nameSpan }: ast.MemberExpr,
  find: (name: string) => T | undefined,
  names: string[],
): T {
  const file = (target as ast.NameExpr).name;
  const found = find(name);
  // The files it uses are its own business: they can be used from here too.
  if (!found || found.kind === "file") {
    const shared = namesInFile(file, names);
    throw new TideError(
      "E201",
      `Unknown name '${file}.${name}'.`,
      nameSpan,
      found
        ? `${file} uses that file itself. To use it here too, add a use for it at the top of this one.`
        : (didYouMean(`${file}.${name}`, shared) ??
            (shared.length > 0 ? `Names in ${file}: ${shortList(shared)}` : `${file} doesn't make any names to use.`)),
    );
  }
  if (name.startsWith("_")) {
    throw new TideError(
      "E235",
      `'${name}' is private to ${file}, because its name starts with _.`,
      nameSpan,
      "Use one of the file's other names, or take the _ off if it's for other files too.",
    );
  }
  return found;
}

/** The first few of some names: "a, b, c, …". */
function shortList(names: string[]): string {
  return names.slice(0, MOST_NAMES).join(", ") + (names.length > MOST_NAMES ? ", …" : "");
}

const MOST_NAMES = 6;

/** A used file's name with nothing after it: `print(shapes)` or `shapes(2)`. */
export function fileAlone({ name, span }: ast.NameExpr): TideError {
  return new TideError(
    "E211",
    `'${name}' is a file this program uses, not a value.`,
    span,
    `Say what you need from it, like: ${name}.something`,
  );
}

/** What to suggest when a name already exists in a block, by how it was made. */
const REDECLARE_HINTS: Record<BindingKind, (name: string) => string> = {
  let: (name) => `To change it, make it with var and then write ${name} = …`,
  var: (name) => `To change it, leave out var: ${name} = …`,
  parameter: (name) => `It's a parameter. Give the new one its own name, like: var my_${name} = ${name}`,
  "loop variable": (name) => `It's the loop variable. Give the new one its own name, like: var my_${name} = ${name}`,
  "case name": (name) => `The case names it. Give the new one its own name, like: var my_${name} = ${name}`,
  function: () => "It's a function. Give one of them a different name.",
  type: () => "It's a type. Give one of them a different name.",
  file: () => "It's a file this program uses. Give one of them a different name.",
};

/**
 * Making the same name twice in one block is an error (usually a typo or a
 * missing var); an inner block may reuse a name.
 */
export function alreadyExists(name: string, existing: BindingKind, span: Span): TideError {
  return new TideError("E215", `'${name}' already exists in this block.`, span, REDECLARE_HINTS[existing](name));
}

/** Only `var`s can change. The message says why this name can't. */
export function requireMutable(name: string, kind: BindingKind, span: Span): void {
  const copyHint = `To change a copy, make one with a new name: var my_${name} = ${name}`;
  switch (kind) {
    case "var":
      return;
    case "let":
      throw new TideError(
        "E204",
        `'${name}' was made with let, so it can't change.`,
        span,
        `If it needs to change, make it with var: var ${name} = …`,
      );
    case "parameter":
      if (name === "self") {
        // A method gets a copy of the record, so changing it would vanish.
        throw new TideError(
          "E204",
          "self can't change inside a method.",
          span,
          "To give back a changed copy, use with: self with { x: 5 }",
        );
      }
      // Parameters behave like let. They're copies, so changing one could
      // never change the caller's value; an error says so instead of
      // letting the change silently vanish.
      throw new TideError(
        "E204",
        `'${name}' is a parameter, so it can't change.`,
        span,
        `${copyHint}. To change the caller's value, return the new value instead.`,
      );
    case "loop variable":
      throw new TideError("E204", `'${name}' is a loop variable, so it can't change.`, span, copyHint);
    case "case name":
      throw new TideError("E204", `'${name}' is a name made by a case, so it can't change.`, span, copyHint);
    case "function":
      throw new TideError(
        "E204",
        `'${name}' is a function, so it can't change.`,
        span,
        "Give the new value its own name.",
      );
    case "type":
      throw new TideError("E204", `'${name}' is a type, so it can't change.`, span, "Give the new value its own name.");
    case "file":
      // Then whatever a file holds, all the code that changes it is in that file.
      throw new TideError(
        "E204",
        `'${name}' is another file, so it can't be changed from here.`,
        span,
        "Only the code in a file can change its vars. Add a function there that makes the change, and call it.",
      );
  }
}

/**
 * The variable a list, map or record lives in: `grid` for `grid[1][2]`. To
 * change something in place, that's the name that must be a `var`. Null for
 * a temporary value, like a call's result; changing it affects nothing.
 */
export function rootName(expr: ast.Expr): ast.NameExpr | null {
  let root = expr;
  while (root.kind === "Index" || root.kind === "Member") root = root.target;
  return root.kind === "Name" ? root : null;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A type as it's written: `List[Int]?`. */
export function typeText(type: ast.TypeAnnotation): string {
  return type.name + (type.of.length > 0 ? `[${type.of.map(typeText).join(", ")}]` : "") + (type.optional ? "?" : "");
}

/** "a List[Int]", "an Int or none": a type described for messages. */
function describeAnnotation(type: ast.TypeAnnotation): string {
  return withArticle(typeText({ ...type, optional: false })) + (type.optional ? " or none" : "");
}

/** For something with a name: "'count' should be an Int". */
export function named(name: string, span: Span, hint?: string): Asked {
  return { span, who: `'${name}' should be`, hint };
}

/** For what a function gives back: "'add' should give an Int". */
export function givenBy(fn: FunctionValue, span: Span): Asked {
  return { span, who: `'${fn.name}' should give` };
}

/** What a type is asked of: where to point, and how to say who wants it. */
export interface Asked {
  span: Span;
  /** Finishes "… should be an Int", like "'count' should be". */
  who: string;
  /** Shown when there's no more specific hint. */
  hint?: string;
}

/** Checks a value against a type annotation like `: Int` or `: List[Int]`. */
export function requireType(value: Value, type: ast.TypeAnnotation, made: MadeTypes, asked: Asked): void {
  if (!(type.optional && value.kind === "none")) type.of.forEach((held) => requireKnown(held, made));
  const wrong = misfit(value, type, made);
  if (!wrong) return;
  let hint = asked.hint;
  if (wrong.value.kind === "none") {
    hint = `If it may be missing, add ? to its type: ${typeText(wrong.type)}?`;
  } else if (wrong.value.kind === "string" && wrong.type.name === "Int") {
    hint = `To turn text into a whole number, use int: int(…)`;
  } else if (wrong.type.name === "String") {
    hint = 'To put a value inside text, use interpolation: "{…}"';
  } else if (wrong.value.kind === "record" && wrong.value.type.name === wrong.type.name.split(".").at(-1)) {
    // Or it would say "should be a Circle, but this is a Circle" and leave it there.
    hint = `Two types are named ${wrong.value.type.name}, and this value was made by the other one.`;
  }
  throw new TideError(
    "E210",
    `${asked.who} ${describeAnnotation(type)}, but ${wrong.where} is ${showValue(wrong.value)}.`,
    asked.span,
    hint,
  );
}

/** What doesn't fit a type: the value itself ("this"), or something inside it ("item 2"). Null when all of it fits. */
function misfit(
  value: Value,
  type: ast.TypeAnnotation,
  made: MadeTypes,
): { where: string; value: Value; type: ast.TypeAnnotation } | null {
  if (type.optional && value.kind === "none") return null;
  const builtin = BUILTIN_TYPES.find((t) => t === type.name);
  if (!builtin) {
    // A type made with `type`: look it up now, since it may be defined
    // after the annotation was written. Types match by name: an Item fits
    // `: Item`, but a Product with the same fields doesn't.
    const found = made.find(type.name);
    if (found?.kind !== "type") throw unknownType(type, made);
    return value.kind === "record" && value.type === found ? null : { where: "this", value, type };
  }
  if (!hasType(value, builtin)) return { where: "this", value, type };
  if (type.of.length === 0) return null;

  const held: [string, Value, ast.TypeAnnotation][] = [];
  if (value.kind === "list") value.items.forEach((item, i) => held.push([`item ${i + 1}`, item, type.of[0]]));
  if (value.kind === "map") {
    for (const { key, value: of } of value.entries.values()) {
      held.push(["a key", key, type.of[0]], [`the value for ${repr(key)}`, of, type.of[1]]);
    }
  }
  for (const [where, inside, itsType] of held) {
    const wrong = misfit(inside, itsType, made);
    if (wrong) return { ...wrong, where: wrong.where === "this" ? where : `${wrong.where} of ${where}` };
  }
  return null;
}

/** An empty list has nothing to check, so a misspelled type inside `List[Itme]` is looked for on its own. */
function requireKnown(type: ast.TypeAnnotation, made: MadeTypes): void {
  if (!BUILTIN_TYPES.some((t) => t === type.name) && made.find(type.name)?.kind !== "type") {
    throw unknownType(type, made);
  }
  type.of.forEach((held) => requireKnown(held, made));
}

function unknownType(type: ast.TypeAnnotation, made: MadeTypes): TideError {
  return new TideError(
    "E221",
    `Unknown type '${type.name}'.`,
    type.span,
    inAnotherFile(type.name, made.names()) ??
      didYouMean(type.name, [...BUILTIN_TYPES, ...made.names()]) ??
      (type.name.includes(".")
        ? `Check that ${type.name.split(".")[0]} is a file this one uses, and that it makes the type.`
        : `Make it with type, like: type ${type.name} { … }, above the line that uses it.`),
  );
}

/** For something put in a list or map with a type, like "Each item in this List[Int] should be an Int". */
export function heldBy(container: ast.TypeAnnotation, what: "item" | "key" | "value", span: Span): Asked {
  return { span, who: `Each ${what} in this ${typeText({ ...container, optional: false })} should be` };
}

/** No truthiness: conditions must be real Bools. */
export function requireBool(value: Value, node: ast.Expr, what: string): boolean {
  if (value.kind === "bool") return value.value;
  throw new TideError(
    "E203",
    `${what} must be true or false, but this is ${showValue(value)}.`,
    node.span,
    isCallable(value)
      ? `To use the answer a function gives, call it with brackets: ${node.kind === "Name" ? node.name : "f"}()`
      : 'Tide doesn\'t treat 0, "" or [] as false. Compare instead, like count > 0 or items.is_empty.',
  );
}

/** How many times `repeat` goes round. */
export function requireRepeatCount(value: Value, node: ast.Expr): bigint {
  if (value.kind === "int" && value.value >= 0n) return value.value;
  throw new TideError(
    "E211",
    `repeat needs a whole number that isn't negative, but this is ${showValue(value)}.`,
    node.span,
    "For example: repeat 3 { … }",
  );
}

/** One end of a range: `1` or `10` in `1 to 10`. */
export function requireRangeEnd(value: Value, node: ast.Expr): bigint {
  if (value.kind === "int") return value.value;
  throw new TideError("E211", `A range needs whole numbers (Int), but this is ${showValue(value)}.`, node.span);
}

/** What a for loop goes through, when it isn't written as a range. */
export function requireLoopable(value: Value, node: ast.Expr): ListValue | MapValue {
  if (value.kind === "list" || value.kind === "map") return value;
  throw new TideError(
    "E211",
    `A for loop can go through a List, a Map or a range, but this is ${describeType(value)}.`,
    node.span,
    "For example: for x in [1, 2, 3] { … } or for i in 1 to 10 { … }",
  );
}

/** Whether a value fits a range in a match. Decimals too: 89.5 fits `80 until 90`. Like ==, a value of another type just doesn't fit. */
export function fitsRange(value: Value, from: bigint, to: bigint, inclusive: boolean): boolean {
  if (!isNumber(value)) return false;
  const n = toDecimal(value);
  const toEnd = n.compare(Decimal.fromInt(to));
  return n.compare(Decimal.fromInt(from)) >= 0 && (inclusive ? toEnd <= 0 : toEnd < 0);
}

/** The patterns inside one like `Item(n, qty: 1)`, as they're written: in order, then by name. */
export function partsOf({ inOrder, named }: ast.TakeApartPattern): ast.Pattern[] {
  return [...inOrder, ...named.map(({ pattern }) => pattern)];
}

/** One field that a case like `Circle(r)` looks at, and what it has to fit. */
export interface TakenField {
  field: ast.Param;
  pattern: ast.Pattern;
}

/**
 * The type a case like `Item(n, qty: 1)` takes apart, and the fields it looks
 * at, one for each of partsOf. They're matched up as when the record is made:
 * in order, then by name. Fields it leaves out can hold anything.
 */
export function takeApart(
  { type: written, inOrder, named: byName, span }: ast.TakeApartPattern,
  made: MadeTypes,
): { type: TypeValue; fields: TakenField[] } {
  const type = made.find(written.name);
  if (type?.kind !== "type") throw unknownType(written, made);
  if (inOrder.length > type.fields.length) {
    const has =
      type.fields.length === 0 ? "no fields" : type.fields.length === 1 ? "1 field" : `${type.fields.length} fields`;
    throw new TideError(
      "E208",
      `${type.name} has ${has}, but this case has ${inOrder.length}.`,
      span,
      type.fields.length === 0
        ? `To check for any ${type.name}, write ${written.name}()`
        : `Its fields: ${type.fields.map((field) => field.name).join(", ")}.`,
    );
  }
  const fields = inOrder.map((pattern, i): TakenField => ({ field: type.fields[i], pattern }));
  for (const { name, pattern, span } of byName) {
    const field = fieldOf(type, name, span);
    if (fields.some((other) => other.field === field)) {
      throw new TideError(
        "E209",
        `'${name}' is given twice: once in order and once by name.`,
        span,
        "Give each field once.",
      );
    }
    fields.push({ field, pattern });
  }
  return { type, fields };
}

/**
 * Whether a value equals the one in a case. `Circle => …` compares with the
 * type itself, which no record equals: it was meant to fit any Circle.
 */
export function equalsCase(value: Value, inCase: Value, span: Span): boolean {
  if (value.kind === "record" && inCase.kind === "type") {
    throw new TideError(
      "E211",
      `This case is the type ${inCase.name} itself, which is never equal to a record.`,
      span,
      `To check for any ${inCase.name}, add brackets: ${inCase.name}() => …`,
    );
  }
  return valuesEqual(value, inCase);
}

/** What a match says when no case fits. */
export function noCase(value: Value, span: Span): TideError {
  return new TideError("E216", `No case in this match fits ${showValue(value)}.`, span, NO_CASE_HINT);
}

export const NO_CASE_HINT = "Add a last case with _ to catch everything else: _ => …";

/** `-value` */
export function negate(value: Value, span: Span): Value {
  if (value.kind === "int") return int(-value.value);
  if (value.kind === "decimal") return decimal(value.value.negate(), value.places);
  throw new TideError("E202", `Can't make ${describeType(value)} negative.`, span);
}

// ---------------------------------------------------------------------------
// Lists and maps
// ---------------------------------------------------------------------------

export function requireList(value: Value, node: ast.Expr, action: string): ListValue {
  if (value.kind === "list") return value;
  throw new TideError(
    "E206",
    `Can only ${action} a List or a Map, but this is ${describeType(value)}.`,
    node.span,
    value.kind === "none"
      ? NONE_HINT
      : value.kind !== "string"
        ? undefined
        : action === "index"
          ? "To take characters from text, use slice: slice(text, 1, 1) is the first one."
          : "Text never changes. Make a new one, like: replace(text, old, new)",
  );
}

/** The text a map stores this key under, or an error for a value that can't be a key. */
export function mapKey(key: Value, span: Span): string {
  const id = mapKeyId(key);
  if (id !== null) return id;
  throw new TideError(
    "E206",
    `A map key must be a String or an Int, but this is ${showValue(key)}.`,
    span,
    'For example: ages["Sam"] or squares[3]',
  );
}

/** A position in a list, which counts from 1 (or from -1 at the end), so never 0. */
export function requirePosition(index: Value, node: { span: Span }): bigint {
  if (index.kind !== "int") {
    throw new TideError(
      "E206",
      `A list position must be a whole number (Int), but this is ${showValue(index)}.`,
      node.span,
      index.kind === "list" ? "To take several items, use slice: slice(items, 2, 4)" : undefined,
    );
  }
  if (index.value !== 0n) return index.value;
  throw new TideError(
    "E205",
    "There is no item 0.",
    node.span,
    "Lists start at 1 in Tide: items[1] is the first item and items[-1] is the last.",
  );
}

// ---------------------------------------------------------------------------
// Properties, fields and methods
// ---------------------------------------------------------------------------

// Maps, like BUILTINS, so names such as `constructor` are never found by accident.
const PROPERTIES: Partial<Record<Value["kind"], Map<string, (v: any) => Value>>> = {
  date: new Map<string, (v: DateValue) => Value>(dayProperties((v) => v.day)),
  datetime: new Map<string, (v: DateTimeValue) => Value>([
    ["date", (v) => date(dayOf(shownBy(v)))],
    ["time", (v) => str(clockText(shownBy(v) % DAY_SECONDS).slice(0, 5))],
    ...dayProperties<DateTimeValue>((v) => dayOf(shownBy(v))),
    ["hour", (v) => int((shownBy(v) % DAY_SECONDS) / 3600n)],
    ["minute", (v) => int((shownBy(v) / 60n) % 60n)],
    ["second", (v) => int(shownBy(v) % 60n)],
    ["zone", (v) => str(v.zone.name)],
    ["offset", (v) => str(offsetText(v.offset))],
    ["unix", (v) => int(v.moment - UNIX_START)],
  ]),
  error: new Map<string, (v: ErrorValue) => Value>([["message", (v: ErrorValue) => str(v.message)]]),
  map: new Map<string, (v: MapValue) => Value>([
    ["length", (v: MapValue) => int(BigInt(v.entries.size))],
    ["is_empty", (v: MapValue) => bool(v.entries.size === 0)],
    // Copies, so changing the list can't reach into the map.
    ["keys", (v: MapValue) => list([...v.entries.values()].map(({ key }) => key))],
    ["values", (v: MapValue) => list([...v.entries.values()].map(({ value }) => copyValue(value)))],
  ]),
  list: new Map<string, (v: ListValue) => Value>([
    ["length", (v: ListValue) => int(BigInt(v.items.length))],
    ["is_empty", (v: ListValue) => bool(v.items.length === 0)],
    // An empty list has no first item, which is a missing value (none), not
    // a mistake like items[1] past the end: `scores.first ?? 0`. The item
    // itself, not a copy, so `grid.first.add(4)` works like `grid[1].add(4)`.
    ["first", (v: ListValue) => v.items[0] ?? NONE],
    ["last", (v: ListValue) => v.items.at(-1) ?? NONE],
  ]),
  string: new Map<string, (v: { value: string }) => Value>([
    ["length", (v: { value: string }) => int(BigInt(stringLength(v.value)))],
    ["is_empty", (v: { value: string }) => bool(v.value.length === 0)],
  ]),
};

/** What a Date and a DateTime share, given how to find the day of one. */
function dayProperties<T>(dayFrom: (value: T) => bigint): [string, (value: T) => Value][] {
  return [
    ["year", (v) => int(partsOfDay(dayFrom(v)).year)],
    ["month", (v) => int(partsOfDay(dayFrom(v)).month)],
    ["day", (v) => int(partsOfDay(dayFrom(v)).day)],
    ["month_name", (v) => str(monthName(partsOfDay(dayFrom(v)).month))],
    ["weekday", (v) => str(weekday(dayFrom(v)))],
  ];
}

const METHODS: Partial<Record<Value["kind"], string[]>> = {
  list: ["add", "insert_at", "remove_at"],
  map: ["has", "remove"],
};

/** Facts about a value, read without parentheses: `items.length`. A record's fields are found with requireField. */
export function readProperty(expr: ast.MemberExpr, target: Value): Value {
  const properties = PROPERTIES[target.kind];
  const read = properties?.get(expr.name);
  if (read) return read(target);

  const known = [...(properties?.keys() ?? [])];
  if (known.length === 0) {
    throw new TideError(
      "E213",
      `${capitalize(describeType(target))} has no properties.`,
      expr.nameSpan,
      target.kind === "none" ? NONE_HINT : undefined,
    );
  }
  throw new TideError(
    "E213",
    `Unknown property '${expr.name}' on ${describeType(target)}.`,
    expr.nameSpan,
    methodHabit(target.kind, expr, 0) ??
      didYouMean(expr.name, [...known, ...(METHODS[target.kind] ?? [])]) ??
      `${typeName(target)} values have: ${known.join(", ")}.`,
  );
}

/** `items.first` or `items.last`. It's an item only if `items` is a list: a record can have a field called first. */
export function isFirstOrLast(expr: ast.MemberExpr): boolean {
  return expr.name === "first" || expr.name === "last";
}

/** The field `name` of a type, or a friendly error naming the fields it does have. */
export function fieldOf(type: TypeValue, name: string, span: Span): ast.Param {
  const field = type.fields.find((f) => f.name === name);
  if (field) return field;
  const fields = type.fields.map((f) => f.name);
  throw new TideError(
    "E213",
    `${type.name} has no field '${name}'.`,
    span,
    didYouMean(name, [...fields, ...type.methods.keys()]) ??
      (fields.length > 0 ? `Its fields: ${fields.join(", ")}.` : `${type.name} has no fields.`),
  );
}

/** The field that `item.price` reads. A method's name without brackets gets its own hint. */
export function requireField(type: TypeValue, expr: ast.MemberExpr): ast.Param {
  if (type.methods.has(expr.name)) {
    throw new TideError(
      "E214",
      `'${expr.name}' is a method, so it needs brackets.`,
      expr.nameSpan,
      `Call it: .${expr.name}()`,
    );
  }
  return fieldOf(type, expr.name, expr.nameSpan);
}

/** Only a record has fields to change: `point.x = 5`. */
export function requireRecordToChange(value: Value, target: ast.MemberExpr): RecordValue {
  if (value.kind === "record") return value;
  throw new TideError(
    "E211",
    `Only the fields of a record can be changed with =, but this is ${describeType(value)}.`,
    target.span,
    value.kind === "list" && isFirstOrLast(target)
      ? `Change an item by its position: items[${target.name === "first" ? "1" : "-1"}] = …`
      : undefined,
  );
}

/** `with` copies a record: `point with { x: 5 }`. */
export function requireRecordToCopy(value: Value, node: ast.Expr): RecordValue {
  if (value.kind === "record") return value;
  throw new TideError(
    "E211",
    `with makes a changed copy of a record, but this is ${describeType(value)}.`,
    node.span,
    "For example: point with { x: 5 }",
  );
}

/** `items.length()`: a property isn't called. */
export function requireNotProperty(target: Value, callee: ast.MemberExpr): void {
  if (!PROPERTIES[target.kind]?.has(callee.name)) return;
  throw new TideError(
    "E214",
    `'${callee.name}' is a property, not a method.`,
    callee.nameSpan,
    `Read it without parentheses: .${callee.name}`,
  );
}

/** The methods built into lists and maps, and the names of the values each takes. All of them are needed. */
const METHOD_PARAMS = new Map([
  ["add", { params: ["item"], example: "items.add(4)" }],
  ["insert_at", { params: ["position", "item"], example: "items.insert_at(1, 4)" }],
  ["remove_at", { params: ["position"], example: "items.remove_at(1)" }],
  ["has", { params: ["key"], example: 'ages.has("Sam")' }],
  ["remove", { params: ["key"], example: 'ages.remove("Sam")' }],
]);

/**
 * The values given to a method of a list or map, like `items.add(4)` or
 * `items.insert_at(1, 4)`, and where each was written. T is a value for the
 * interpreter, and what's known of one for the checker.
 */
export function methodArgs<T>(
  target: Value,
  callee: ast.MemberExpr,
  given: Given<T>,
  site: CallSite,
): { values: T[]; spans: Span[] } {
  const methods = METHODS[target.kind] ?? [];
  const method = METHOD_PARAMS.get(callee.name);
  if (!method || !methods.includes(callee.name)) {
    throw new TideError(
      "E213",
      `Unknown method '${callee.name}' on ${describeType(target)}.`,
      callee.nameSpan,
      methodHabit(target.kind, callee, given.values.length) ??
        didYouMean(callee.name, methods) ??
        (methods.length > 0 ? `${typeName(target)} methods: ${methods.join(", ")}.` : undefined),
    );
  }
  const { params, example } = method;
  const values = byPosition(params, given, callee.name);
  const hint = `For example: ${example}`;
  const missing = params.find((_, i) => values[i] === undefined);
  // `insert_at(item: 4)` has one value, but in the second place.
  if (missing && values.length === params.length) {
    throw new TideError("E208", `${callee.name} is missing a value for '${missing}'.`, site.span, hint);
  }
  if (values.length !== params.length) {
    const takes = params.length === 1 ? "exactly one value" : `${params.length} values`;
    throw new TideError("E208", `${callee.name} takes ${takes}, but got ${values.length}.`, site.span, hint);
  }
  return { values: values as T[], spans: builtinSpans(params, given, site) };
}

/** The error for calling something a record's type doesn't have as a method. */
export function notAMethod(type: TypeValue, callee: ast.MemberExpr): TideError {
  const fields = type.fields.map((f) => f.name);
  if (fields.includes(callee.name)) {
    return new TideError(
      "E214",
      `'${callee.name}' is a field, not a method.`,
      callee.nameSpan,
      `Read it without brackets: .${callee.name}`,
    );
  }
  const methods = [...type.methods.keys()];
  return new TideError(
    "E213",
    `${type.name} has no method '${callee.name}'.`,
    callee.nameSpan,
    didYouMean(callee.name, [...methods, ...fields]) ??
      (methods.length > 0 ? `Its methods: ${methods.join(", ")}.` : `${type.name} has no methods.`),
  );
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

/** What a call gives a function: values in order, then by name. */
export interface Given<T> {
  values: T[];
  named: { arg: ast.NamedArg; value: T }[];
}

/**
 * Where a call to a Tide function happens, for its error messages: the
 * call's span, where each value was written, and how to name the function
 * ("'greet'", or "The function given to map").
 */
export interface CallSite {
  span: Span;
  argSpans: Span[];
  who: string;
  /** True when a `then` pipeline put the first value in, so a count error can say so. */
  piped?: boolean;
}

/** How errors name a function: by the name it's called by, or its own, or neither. */
export function calledAs(fn: Callable, callee: ast.Expr): string {
  if (callee.kind === "Name") return `'${callee.name}'`;
  return fn.name === null ? "This function" : `'${fn.name}'`;
}

/** What's being called, `greet` in `greet("Sam")`, must be a function. */
export function requireCallable(value: Value, callee: ast.Expr): Callable {
  if (isCallable(value)) return value;
  if (callee.kind !== "Name") {
    throw new TideError("E212", `${capitalize(describeType(value))} can't be called like a function.`, callee.span);
  }
  throw new TideError(
    "E212",
    `'${callee.name}' is ${describeType(value)}, not a function.`,
    callee.span,
    BUILTINS.has(callee.name)
      ? `This '${callee.name}' hides the built-in ${callee.name}. Give it a different name.`
      : undefined,
  );
}

/** A `then` step that isn't written as a call must be a function: `text then trim`. */
export function requireStep(value: Value, step: ast.Expr): Callable {
  if (isCallable(value)) return value;
  throw new TideError(
    "E212",
    `then needs a function after it, but this is ${showValue(value)}.`,
    step.span,
    "For example: text then trim, or items then map(x => x * 2)",
  );
}

/** Where a value given by name goes, or a friendly error if it has nowhere to go. */
function namedPosition(params: string[], arg: ast.NamedArg, given: unknown[], who: string): number {
  const position = params.indexOf(arg.name);
  if (position === -1) {
    throw new TideError(
      "E209",
      `${who} has no parameter named '${arg.name}'.`,
      arg.span,
      didYouMean(arg.name, params) ?? `Its parameters: (${params.join(", ")})`,
    );
  }
  if (given[position] !== undefined) {
    throw new TideError(
      "E209",
      `'${arg.name}' is given twice: once in order and once by name.`,
      arg.span,
      "Give each value once.",
    );
  }
  return position;
}

/**
 * For built-ins and methods: puts each value given by name in its
 * parameter's place, so `split(text, by: ",")` is the same as
 * `split(text, ",")`. A place left empty is `undefined`. Counting and
 * checking the values is left to the built-in, which knows the
 * friendliest message.
 */
export function byPosition<T>(params: string[], given: Given<T>, who: string): (T | undefined)[] {
  const values: (T | undefined)[] = [...given.values];
  for (const { arg, value } of given.named) values[namedPosition(params, arg, values, who)] = value;
  return values;
}

/**
 * Where each value of a call to a built-in was written, by parameter: in
 * order, by name, or (for one left out) the call as a whole.
 */
export function builtinSpans<T>(params: string[], given: Given<T>, call: CallSite): Span[] {
  return params.map(
    (param, i) => call.argSpans[i] ?? given.named.find(({ arg }) => arg.name === param)?.arg.value.span ?? call.span,
  );
}

/**
 * Matches every value to its parameter: in order first, then by name. A
 * parameter left out must have a default, and its place is `undefined`.
 * Where each value came from is kept, so a type error can point at it.
 */
export function matchArgs<T>(
  params: ast.Param[],
  given: Given<T>,
  call: CallSite,
  needs: string,
): { values: (T | undefined)[]; spans: Span[] } {
  const required = params.filter((p) => p.default === null).length;
  const count = given.values.length;
  if (count > params.length || (count < required && given.named.length === 0)) {
    throw new TideError(
      "E208",
      `${call.who} takes ${countRange(required, params.length)}, but got ${count}.`,
      call.span,
      call.piped ? PIPED_HINT : needs,
    );
  }
  const values: (T | undefined)[] = [...given.values];
  const spans: Span[] = [...call.argSpans];
  const names = params.map((p) => p.name);
  for (const { arg, value } of given.named) {
    const position = namedPosition(names, arg, values, call.who);
    values[position] = value;
    spans[position] = arg.value.span;
  }
  const missing = params.find((p, i) => values[i] === undefined && p.default === null);
  if (missing) throw new TideError("E208", `${call.who} is missing a value for '${missing.name}'.`, call.span, needs);
  return { values, spans };
}

/** How a function is called (or a record made), for hints: `It needs: resize(img, width: Int = …)`. */
export function needs(name: string | null, params: ast.Param[]): string {
  const shown = params.map(
    (p) => p.name + (p.type ? `: ${typeText(p.type)}` : "") + (p.default === null ? "" : " = …"),
  );
  return `It needs: ${name ?? ""}(${shown.join(", ")})`;
}

function capitalize(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}
