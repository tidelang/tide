// Habits from other languages, and how to say the same thing in Tide.
//
// Someone who has written Python or JavaScript will type `len(items)`,
// `"sea".upper()` or `elif` sooner or later (and so will an AI agent, which
// has read far more of those than of Tide). Those stay errors: this file
// only makes the hint under the error show Tide's way.
//
// Everything here is about words, so nothing is found by looking at
// values. Maps, not objects, so a name like `constructor` finds nothing.

import type * as ast from "./ast.js";
import { BUILTINS } from "./builtins.js";
import type { Value } from "./values.js";

const LENGTH = "To count the items in a list, or the characters in text, read .length: items.length";
const TO_TEXT = 'To turn a value into text, put it in a string: "{value}"';
const USE = 'Built-ins are always there. To use code from another file, write its path: use "./helpers.tide"';
const ADD = "To put an item at the end of a list made with var, use add: items.add(4)";

/** Functions other languages have, by name. */
const FUNCTIONS = new Map([
  ...each(["len", "length", "size", "count", "strlen"], LENGTH),
  ...each(["str", "string", "String", "toString", "to_string"], TO_TEXT),
  ...each(["append", "push"], ADD),
  ...each(["println", "printf", "puts", "echo", "log"], 'To show something, use print: print("Hello!")'),
  ...each(["float", "Number", "parseFloat", "number"], 'To turn text into a number, use decimal("4.5") or int("42")'),
  ...each(["parseInt", "integer"], 'To turn text into a whole number, use int: int("42")'),
  ...each(["range"], "To count, write a range: for i in 1 to 10 { … }"),
  ...each(["enumerate"], "To get each item's position too, name it in the loop: for item, n in items { … }"),
  ...each(["forEach", "foreach", "each"], "To do something with each item, use a loop: for item in items { … }"),
  ...each(["floor"], instead("round_down(number)")),
  ...each(["ceil"], instead("round_up(number)")),
  ...each(["pow"], instead("power(2, 8)")),
  ...each(["mean", "avg"], instead("average(numbers)")),
  ...each(["some"], instead("any(items, x => x > 5)")),
  ...each(["every"], instead("all(items, x => x > 5)")),
  ...each(["set", "Set", "uniq", "distinct"], instead("unique(items)")),
  ...each(["groupby", "groupBy", "Counter"], instead("group_by(items, item => item.city)")),
  ...each(["index", "indexOf", "index_of", "findIndex"], instead("position_of(items, item)")),
  ...each(["ljust", "padEnd", "pad_end", "pad_right"], instead("align_left(text, 12)")),
  ...each(["rjust", "padStart", "pad_start", "pad_left"], instead("align_right(text, 12)")),
  ...each(["zip"], "To go through two lists together, name the position: for item, n in items { … others[n] … }"),
  ...each(["dumps", "stringify"], instead("to_json(value)")),
  ...each(["loads", "parse"], instead("json(text)")),
  ...each(["DictReader", "read_csv"], instead("csv(read_file(path))")),
  ...each(["DictWriter", "write_csv"], instead("write_file(path, to_csv(rows))")),
  ...each(["strptime", "fromisoformat", "parse_date"], instead('date("2026-12-23")')),
  ...each(["strftime", "format_date"], 'Put the parts in a string: "{day.day} {day.month_name} {day.year}"'),
  ...each(["timedelta"], "To move a date, use add_days(date, 7) or add_months(date, 1)"),
  ...each(["astimezone", "to_timezone", "withTimeZone", "tz_convert"], instead('in_zone(time, "Asia/Tokyo")')),
  ...each(
    ["timestamp", "getTime"],
    "For the seconds since 1970, use .unix: now().unix. To go back, use from_unix(seconds)",
  ),
  ...each(["fromtimestamp", "from_timestamp"], instead("from_unix(seconds)")),
  ...each(["require", "import"], USE),
  ...each(["exists", "file_exists", "existsSync"], 'Read it, and handle a missing file: read_file(path) else { "" }'),
  ...each(["appendFile", "appendFileSync"], instead('append_file("log.txt", text)')),
  ...each(["reduce", "fold"], "To add items up, use sum(items). For anything else, use a loop with a var."),
  ...each(["exit", "quit"], "To end the program, use return outside any function."),
  ...each(["sleep"], "To pause, use wait, with a number of seconds: wait(2)"),
  ...each(["error", "panic"], 'To stop with a message, use fail: fail("The cart is empty.")'),
  ...each(["open", "readFile", "readFileSync", "readlines"], instead('read_file("notes.txt")')),
  ...each(["writeFile", "writeFileSync"], instead('write_file("notes.txt", text)')),
  ...each(["unlink", "unlinkSync", "rmSync", "deleteFile", "remove_file"], instead('delete_file("notes.txt")')),
  ...each(["listdir", "readdir", "readdirSync"], instead("list_folder()")),
  ...each(["args", "argv"], instead("arguments()")),
  ...each(["sorted"], instead("sort(items)")),
  ...each(["reversed"], instead("reverse(items)")),
  ...each(["substring", "substr"], instead("slice(text, 1, 3)")),
  ...each(["uppercase", "to_upper", "toUpperCase"], instead("upper(text)")),
  ...each(["lowercase", "to_lower", "toLowerCase"], instead("lower(text)")),
  ...each(["ucfirst", "upperFirst", "capitalise"], instead("capitalize(text)")),
  ...each(
    ["title", "title_case", "titlecase", "toTitleCase"],
    'To capitalize every word: split(text) then map(capitalize) then join(" ")',
  ),
  ...each(["strip"], instead("trim(text)")),
  ...each(["includes"], instead("contains(items, item)")),
  ...each(["startswith", "startsWith"], instead("starts_with(text, beginning)")),
  ...each(["endswith", "endsWith"], instead("ends_with(text, ending)")),
  ...each(["replaceAll", "replace_all"], instead("replace(text, old, new)")),
  ...each(["toFixed"], instead("round(number, 2)")),
]);

/** Names other languages have, used as a value: `console.log(…)`, `this.x`. */
const NAMES = new Map([
  ["JSON", "Tide reads JSON with json(text), and writes it with to_json(value)"],
  ["Math", "Tide's number functions stand alone, like round(2.5), abs(-5) and max(items)"],
  ["Date", 'For today\'s date, use today(). To read one from text, use date("2026-12-23")'],
  ["console", 'To show something, use print: print("Hello!")'],
  ["this", "In a type's method, the value itself is called self: self.price"],
  ["pass", "A block that does nothing can be left empty: { }"],
]);

/** Methods other languages give their lists and maps, where Tide has another way that isn't a function. */
const METHODS: Partial<Record<Value["kind"], Map<string, string>>> = {
  list: new Map([
    ...each(["append", "push"], "To put an item at the end, use add: items.add(4)"),
    ...each(["insert"], "To put an item at a position, use insert_at: items.insert_at(1, 4)"),
    ...each(["pop"], "Read the last item with items.last, and take it out with items.remove_at(-1)"),
    ...each(
      ["remove", "delete", "splice"],
      "Take an item out by its position, items.remove_at(2), or keep the others: filter(items, x => x != 4)",
    ),
  ]),
  map: new Map([
    ...each(["get"], 'Read a key with square brackets: ages["Sam"]'),
    ...each(["set", "put", "add"], 'Add or change a key with square brackets: ages["Sam"] = 31'),
    ...each(["contains", "includes", "containsKey", "has_key"], 'To ask about a key, use has: ages.has("Sam")'),
    ...each(["items", "entries"], "To go through keys and values, use a loop: for name, age in ages { … }"),
    ...each(["delete", "pop"], 'To take a key out, use remove: ages.remove("Sam")'),
  ]),
};

/** The first words of statements in other languages. */
const STATEMENTS = new Map([
  ...each(["const"], "To name a value that never changes, use let: let max = 10"),
  ...each(
    ["def", "function", "func", "fun", "fn"],
    "A function starts with its name, with no word in front: greet(name) { … }",
  ),
  ...each(["class", "struct"], "To make your own kind of value, use type: type Point { x, y }"),
  ...each(["elif", "elsif", "elseif"], "Write else if, on the same line as the }: } else if ready { … }"),
  ...each(["switch"], 'To choose between cases, use match: match day { "Sat" => "weekend" … }'),
  ...each(["foreach"], "Tide's loop is: for item in items { … }"),
  ...each(["do"], "To loop until something happens: while true { … if done { break } }"),
  ...each(["try"], "Handle a failure where it happens: int(text) else err { … }"),
  ...each(["throw", "raise"], 'To fail with a message, use fail: fail("The cart is empty.")'),
  ...each(["await", "async"], "Waiting just happens in Tide, so leave this word out."),
  ...each(["new"], "Leave out new: a type is called like a function, as in Point(1, 2)"),
  ...each(["import", "from", "include"], USE),
  ...each(["export", "public"], "Leave this out: other files can use every name, except those that start with _"),
  ...each(["del"], 'To take something out, use items.remove_at(2) or ages.remove("Sam")'),
  ...each(["print", "echo", "puts"], 'print needs brackets: print("Hello!")'),
]);

function each(words: string[], hint: string): [string, string][] {
  return words.map((word) => [word, hint]);
}

function instead(call: string): string {
  return `In Tide, that's ${call}`;
}

/** `len(items)`: a function Tide doesn't have, or has by another name. */
export function functionHabit(name: string): string | undefined {
  return FUNCTIONS.get(name);
}

/** `console.log("Hi")`: a name Tide doesn't have. */
export function nameHabit(name: string): string | undefined {
  return NAMES.get(name);
}

/** `const max = 10`: `word` is the one just before the code that made no sense. */
export function statementHabit(word: string): string | undefined {
  return STATEMENTS.get(word);
}

/** What a value is called in hints when the code has no name for it. */
const CALLED: Partial<Record<Value["kind"], string>> = {
  list: "items",
  string: "text",
  map: "ages",
  date: "day",
  datetime: "time",
};

/** What built-ins call their first value, for each kind of value they work on. */
const FIRST_PARAMS: Partial<Record<Value["kind"], string[]>> = {
  list: ["items", "numbers", "value", "rows"],
  map: ["value"],
  date: ["date"],
  datetime: ["datetime", "date"],
  string: ["text", "value"],
  int: ["number"],
  decimal: ["number"],
};

/**
 * `"sea".upper()` or `items.size`: a method or property that Tide has as a
 * function, or by another name. `count` is how many values it was given.
 */
export function methodHabit(kind: Value["kind"], { target, name }: ast.MemberExpr, count: number): string | undefined {
  const other = METHODS[kind]?.get(name);
  if (other) return other;
  const params = BUILTINS.get(name)?.params ?? [];
  if (!FIRST_PARAMS[kind]?.includes(params[0])) return FUNCTIONS.get(name);
  const it = target.kind === "Name" ? target.name : (CALLED[kind] ?? "number");
  return `${name} is a function in Tide: ${name}(${[it, ...params.slice(1, count + 1)].join(", ")})`;
}
