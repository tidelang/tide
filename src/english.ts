// Puts Tide expressions into English, for `tide explain` (see explain.ts).
//
// Every kind of expression has a template, filled in from the syntax tree:
// `a * b` is "a times b", `items.length` is "the length of items". The same
// expression can be needed in three shapes, so there are three functions:
//
//   noun       a value       score > 90   →  whether score is more than 90
//   condition  a yes or no   score > 90   →  score is more than 90
//   action     a thing done  print(score) →  shows score on its own line
//
// It must never say something that isn't true. Where the tree alone can't
// tell (is `ages[n]` a list's item or a map's value?), the wording fits
// both, and where words could be read two ways, round brackets settle it:
// `(a + b) * c` is "(a plus b) times c".

import type * as ast from "./ast.js";
import { BUILTINS } from "./builtins.js";
import { repr, str, withArticle } from "./values.js";

/** A clause of a pipeline: what one step does, and the line it's on. */
export interface Step {
  clause: string;
  line: number;
}

/** What a built-in gives, from its values in words. Those not here, like print, only do something. */
const GIVES = new Map<string, (...values: string[]) => string>([
  ["input", (prompt) => (prompt ? `what the person types after seeing ${prompt}` : "a line the person types")],
  ["int", (value) => `${value}, turned into a whole number`],
  ["decimal", (value) => `${value}, turned into a decimal number`],
  ["json", (text) => `the data in ${text}, read as JSON`],
  ["fetch", (url) => `the web page at ${url}`],
  ["read_file", (path) => `the text in the file ${path}`],
  ["list_folder", (path) => `the names of what's in ${folder(path)}`],
  ["arguments", () => "the words written after the program's name"],
  [
    "split",
    (text, by) =>
      by === '""'
        ? `the characters in ${text}`
        : by
          ? `the pieces of ${text} between each ${by}`
          : `the words in ${text}`,
  ],
  ["join", (items, between) => `the text in ${items} joined together${between ? ` with ${between} in between` : ""}`],
  ["trim", (text) => `${text} without the spaces around it`],
  ["upper", (text) => `${text} in capital letters`],
  ["lower", (text) => `${text} in small letters`],
  ["capitalize", (text) => `${text} with its first letter as a capital`],
  ["round", (value, places) => `${value} rounded to ${toPlaces(places)}`],
  ["reverse", (items) => `${items} in reverse order`],
  ["replace", (text, old, fresh) => `${text} with every ${old} replaced by ${fresh}`],
  ["slice", (value, first, last) => `the part of ${value} ${fromTo(first, last)}`],
  ["csv", (text) => `the rows in ${text}, read as CSV`],
  ["to_csv", (rows) => `${rows} written as CSV`],
  ["to_json", (value) => `${value} written as JSON`],
  ["today", (zone) => `today's date${inZone(zone)}`],
  ["now", (zone) => `the date and time right now${inZone(zone)}`],
  ["in_zone", (datetime, zone) => `${datetime} on the clocks of ${zone}`],
  ["from_unix", (seconds, zone) => `the time ${amount(seconds, "second")} after 1970 began${inZone(zone)}`],
  ["date", (text) => `the date in ${text}`],
  ["datetime", (text, zone, pick) => `the date and time in ${text}${inZone(zone)}${unclear(pick)}`],
  ["add_days", (date, days) => `the date ${amount(days, "day")} after ${date}`],
  ["add_months", (date, months) => `the date ${amount(months, "month")} after ${date}`],
  ["add_hours", (datetime, hours) => `the time ${amount(hours, "hour")} after ${datetime}`],
  ["add_minutes", (datetime, minutes) => `the time ${amount(minutes, "minute")} after ${datetime}`],
  ["add_seconds", (datetime, seconds) => `the time ${amount(seconds, "second")} after ${datetime}`],
  ["days_between", (start, end) => `the number of days from ${start} to ${end}`],
  ["seconds_between", (start, end) => `the number of seconds from ${start} to ${end}`],
  ["unique", (items) => `${items} without repeats`],
  ["shuffle", (items) => `${items} in a random order`],
  ["position_of", (value, item) => `the position of ${item} in ${value}`],
  ["abs", (number) => `${number} without its minus sign, if it has one`],
  ["round_up", (number) => `${number} rounded up to a whole number`],
  ["round_down", (number) => `${number} rounded down to a whole number`],
  ["with_commas", (number) => `${number} written with commas`],
  ["average", (items) => `the average of ${items}`],
  ["power", (number, exponent) => `${number} to the power of ${exponent}`],
  ["sqrt", (number) => `the square root of ${number}`],
  ["align_left", (text, width) => `${text} with spaces after it, to fill ${amount(width, "character")}`],
  ["align_right", (text, width) => `${text} with spaces before it, to fill ${amount(width, "character")}`],
  ["repeat_text", (text, times) => `${text} repeated ${amount(times, "time")}`],
  ["min", (items) => `the smallest of ${items}`],
  ["max", (items) => `the largest of ${items}`],
  ["sum", (items) => `the sum of ${items}`],
  ["random", (numbers) => `a random number from ${numbers}`],
  ["pick", (items) => `a random item from ${items}`],
]);

/** What a built-in does, for one that's a statement or a `then` step. */
const DOES = new Map<string, (...values: string[]) => string>([
  // A long value goes at the end, or "on its own line" would seem to be part of it.
  ["print", (value) => (isShort(value) ? `shows ${value} on its own line` : `shows this on its own line: ${value}`)],
  [
    "wait",
    (seconds) =>
      seconds === "1"
        ? "waits 1 second"
        : /^[\d.]+$/.test(seconds)
          ? `waits ${seconds} seconds`
          : `waits for this many seconds: ${seconds}`,
  ],
  ["fail", (message) => `fails with the message ${message}, for an else to handle`],
  ["int", (value) => `turns ${value} into a whole number`],
  ["decimal", (value) => `turns ${value} into a decimal number`],
  ["json", (text) => `reads ${text} as JSON`],
  ["fetch", (url) => `gets the web page at ${url}`],
  ["read_file", (path) => `reads the text in the file ${path}`],
  ["append_file", (path, text) => `adds ${text} to the end of the file ${path}`],
  ["write_file", (path, text) => `writes ${text} to the file ${path}, replacing what was in it`],
  ["rename_file", (path, newPath) => `renames the file ${path} to ${newPath}`],
  ["delete_file", (path) => `deletes the file ${path} for good`],
  ["list_folder", (path) => `lists what's in ${folder(path)}`],
  ["split", (text, by) => `splits ${text} ${by === '""' ? "into characters" : by ? `at each ${by}` : "into words"}`],
  ["join", (items, between) => `joins ${itemsOf(items)} together${between ? ` with ${between} in between` : ""}`],
  ["trim", (text) => `removes the spaces around ${text}`],
  ["upper", (text) => `puts ${text} in capital letters`],
  ["lower", (text) => `puts ${text} in small letters`],
  ["capitalize", (text) => `gives ${text} a capital first letter`],
  ["round", (value, places) => `rounds ${value} to ${toPlaces(places)}`],
  ["reverse", (items) => `puts ${itemsOf(items)} in reverse order`],
  ["csv", (text) => `reads the rows in ${text} as CSV`],
  ["to_csv", (rows) => `writes ${rows} as CSV`],
  ["to_json", (value) => `writes ${value} as JSON`],
  ["date", (text) => `reads the date in ${text}`],
  ["datetime", (text, zone, pick) => `reads the date and time in ${text}${inZone(zone)}${unclear(pick)}`],
  ["in_zone", (datetime, zone) => `finds what the clocks of ${zone} show at ${datetime}`],
  ["from_unix", (seconds, zone) => `finds the time ${amount(seconds, "second")} after 1970 began${inZone(zone)}`],
  ["add_days", (date, days) => `finds the date ${amount(days, "day")} after ${date}`],
  ["add_months", (date, months) => `finds the date ${amount(months, "month")} after ${date}`],
  ["add_hours", (datetime, hours) => `finds the time ${amount(hours, "hour")} after ${datetime}`],
  ["add_minutes", (datetime, minutes) => `finds the time ${amount(minutes, "minute")} after ${datetime}`],
  ["add_seconds", (datetime, seconds) => `finds the time ${amount(seconds, "second")} after ${datetime}`],
  ["days_between", (start, end) => `counts the days from ${start} to ${end}`],
  ["seconds_between", (start, end) => `counts the seconds from ${start} to ${end}`],
  ["unique", (items) => `drops the repeats from ${itemsOf(items)}`],
  ["shuffle", (items) => `puts ${itemsOf(items)} in a random order`],
  ["position_of", (value, item) => `finds the position of ${item} in ${value}`],
  ["abs", (number) => `drops the minus sign from ${number}, if it has one`],
  ["round_up", (number) => `rounds ${number} up to a whole number`],
  ["round_down", (number) => `rounds ${number} down to a whole number`],
  ["with_commas", (number) => `writes ${number} with commas`],
  ["average", (items) => `finds the average of ${itemsOf(items)}`],
  ["power", (number, exponent) => `raises ${number} to the power of ${exponent}`],
  ["sqrt", (number) => `finds the square root of ${number}`],
  ["align_left", (text, width) => `puts spaces after ${text}, to fill ${amount(width, "character")}`],
  ["align_right", (text, width) => `puts spaces before ${text}, to fill ${amount(width, "character")}`],
  ["repeat_text", (text, times) => `repeats ${text} ${amount(times, "time")}`],
  ["min", (items) => `finds the smallest of ${itemsOf(items)}`],
  ["max", (items) => `finds the largest of ${itemsOf(items)}`],
  ["replace", (text, old, fresh) => `replaces every ${old} in ${text} with ${fresh}`],
  ["slice", (value, first, last) => `takes the part of ${value} ${fromTo(first, last)}`],
  ["starts_with", (text, start) => `checks whether ${text} starts with ${start}`],
  ["ends_with", (text, end) => `checks whether ${text} ends with ${end}`],
  ["contains", (value, item) => `checks whether ${value} contains ${item}`],
  ["sum", (items) => `adds ${itemsOf(items)} together`],
  ["random", (numbers) => `picks a random number from ${numbers}`],
  ["pick", (items) => `picks a random item from ${items}`],
]);

/** Built-ins that ask a yes-or-no question about two values: "a contains b". */
const QUESTIONS = new Map<string, string>([
  ["contains", "contains"],
  ["starts_with", "starts with"],
  ["ends_with", "ends with"],
]);

/** Built-ins that ask the same yes-or-no question about every item, with a function: "a has an item where …". */
const EACH_QUESTIONS = new Map<string, string>([
  ["any", "has an item where"],
  ["all", "has only items where"],
]);

/** Steps that leave several things behind, so the next step works on "those". */
const GIVES_SEVERAL = new Set(["split", "sort", "reverse", "map", "filter", "csv", "unique", "shuffle"]);

/** Built-ins whose only use is what they do, not what they give. */
const ONLY_DOES = new Set(["print", "wait", "fail", "write_file", "append_file", "rename_file", "delete_file"]);

const ARITHMETIC = new Map<string, string>([
  ["+", "plus"],
  ["-", "minus"],
  ["*", "times"],
  ["/", "divided by"],
]);

const COMPARISONS = new Map<string, string>([
  ["==", "is"],
  ["!=", "is not"],
  ["<", "is less than"],
  ["<=", "is at most"],
  [">", "is more than"],
  [">=", "is at least"],
]);

export class English {
  /**
   * Sentences to add after the one being written, for things that don't fit
   * inside it: what the {…} in a string are, or the steps of a pipeline.
   */
  private notes: string[] = [];
  /** What to call an arrow's parameter: in `map(i => i.price)`, i is "each item". */
  private readonly called = new Map<string, string>();
  /** Names the program makes itself, which hide a built-in with the same name. */
  private readonly made = new Set<string>();
  /** Names that always hold a list or a map: those made once, from something that's clearly one. */
  private readonly kinds = new Map<string, "List" | "Map">();
  private readonly types = new Map<string, ast.TypeStmt>();
  private readonly methods = new Set<string>();
  /** The files it uses, by the names they go by. */
  private readonly files = new Set<string>();

  constructor(
    private readonly sourceLines: string[],
    program: ast.Program,
  ) {
    for (const node of everyNode(program)) {
      if (node.kind === "Type") {
        this.types.set(node.name, node);
        for (const method of node.methods) this.methods.add(method.name);
      } else if (node.kind === "Function" || node.kind === "Arrow") {
        if (node.kind === "Function") this.note(node.name);
        for (const param of node.params) this.note(param.name);
      } else if (node.kind === "For") {
        this.note(node.item);
        if (node.position) this.note(node.position);
      } else if (node.kind === "Else" && node.name) this.note(node.name);
      else if (node.kind === "Use") this.files.add(node.name);
      else if (node.kind === "NewName") this.note(node.name);
      else if (node.kind === "Let") this.note(node.name, node.value);
      else if (node.kind === "Assign" && node.target.kind === "Name") this.note(node.target.name);
    }
  }

  /** Notes that the program makes this name. Made or changed a second time, it could hold anything. */
  private note(name: string, value?: ast.Expr): void {
    const kind = value && !this.made.has(name) ? this.kindOf(value) : null;
    if (kind) this.kinds.set(name, kind);
    else this.kinds.delete(name);
    this.made.add(name);
  }

  /** Whether a value is a list or a map, when the code shows it; null when only running it would tell. */
  kindOf(e: ast.Expr): "List" | "Map" | null {
    if (e.kind === "List" || e.kind === "Map") return e.kind;
    if (e.kind === "Name") return this.kinds.get(e.name) ?? null;
    const last = e.kind === "Pipe" ? e.step : e;
    const name = this.builtin(last.kind === "Call" ? last.callee : last);
    return name !== null && GIVES_SEVERAL.has(name) ? "List" : null;
  }

  /** The notes collected since the last time this was called. */
  takeNotes(): string[] {
    const notes = this.notes;
    this.notes = [];
    return notes;
  }

  // -------------------------------------------------------------------------
  // Values
  // -------------------------------------------------------------------------

  noun(e: ast.Expr): string {
    switch (e.kind) {
      case "Int":
        return String(e.value);
      case "Decimal":
        return e.text;
      case "Bool":
        return String(e.value);
      case "None":
        return "none";
      case "String":
        return this.string(e);
      case "Name":
        return this.called.get(e.name) ?? (e.name === "self" ? "this value" : e.name);
      case "List":
        if (e.items.length === 0) return "an empty list";
        if (!isShortList(e.items)) return `a list of ${e.items.length} ${e.items.length === 1 ? "item" : "items"}`;
        return `a list of ${this.nouns(e.items)}`;
      case "Map":
        if (e.entries.length === 0) return "an empty map";
        if (!isShortList(e.entries.flatMap(({ key, value }) => [key, value])))
          return `a map with ${e.entries.length} ${e.entries.length === 1 ? "key" : "keys"}`;
        return `a map where ${joinWords(e.entries.map(({ key, value }) => this.entry(key, value)))}`;
      case "Unary":
        return e.op === "-" ? `${this.isNumber(e.operand) ? "-" : "minus "}${this.part(e.operand)}` : this.whether(e);
      case "Binary":
        return this.binary(e);
      case "Range":
        return `the numbers from ${this.range(e)}`;
      case "Index":
        return this.index(e);
      case "Member":
        return this.member(e);
      case "Call":
        return this.call(e);
      case "Pipe":
        return this.workedOutInSteps(e);
      case "Start":
        return `a task that ${this.calls(e.call)} in the background`;
      case "Together":
        return "a list with what each round gives";
      case "If":
        return this.either(e);
      case "Match":
        return `what the first case that fits ${this.noun(e.value)} gives`;
      case "Arrow":
        return this.arrow(e);
      case "With":
        return `a copy of ${this.part(e.target)} with ${joinWords(
          e.changes.map((change) => `${change.name} changed to ${this.part(change.value)}`),
        )}`;
      case "Else":
        return this.noun(e.value);
    }
  }

  /** What a match case fits: "5", "from 1 to 9" or "a Circle, naming its radius r". */
  pattern(pattern: ast.Pattern, oneOfMany: boolean): string {
    if (pattern.kind !== "TakeApart") return this.fitted(pattern as ast.Expr);
    const { is, names } = this.takenApart(pattern, "its");
    const whose = is.length > 0 ? ` whose ${joinWords(is)}` : "";
    const naming = names.length > 0 ? `naming ${joinWords(names)}` : "";
    const kind = withArticle(pattern.type.name) + whose;
    if (naming === "") return kind;
    return oneOfMany ? `${kind} (${naming})` : `${kind}, ${naming}`;
  }

  /** A value to compare with, or a range to be in. */
  private fitted(e: ast.Expr): string {
    return e.kind === "Range" ? `from ${this.range(e)}` : this.nouns([e]);
  }

  /**
   * What `Line(Point(0, y), end)` asks and names, however deep: "start's x
   * is 0" and "its start's y y". `owner` is whose field it is.
   */
  private takenApart(pattern: ast.TakeApartPattern, owner: string): { is: string[]; names: string[] } {
    const is: string[] = [];
    const names: string[] = [];
    const fields = this.types.get(pattern.type.name)?.fields;
    const parts = [
      // A type from another file, or a built-in one: only running tells what its fields are called.
      ...pattern.inOrder.map((part, i) => ({ name: fields?.[i]?.name ?? `${nth(i + 1)} field`, part })),
      ...pattern.named.map(({ name, pattern: part }) => ({ name, part })),
    ];
    for (const { name, part } of parts) {
      const field = `${owner} ${name}`;
      const asked = field.replace(/^its /, "");
      if (part.kind === "NewName") names.push(`${field} ${part.name}`);
      else if (part.kind === "TakeApart") {
        const inside = this.takenApart(part, `${field}'s`);
        is.push(`${asked} is ${withArticle(part.type.name)}`, ...inside.is);
        names.push(...inside.names);
      } else if (part.kind !== "Wildcard") is.push(`${asked} is ${this.fitted(part)}`);
    }
    return { is, names };
  }

  /** Several values: "a, b and c". */
  nouns(items: ast.Expr[]): string {
    return items.length === 1 ? this.noun(items[0]) : joinWords(items.map((item) => this.part(item)));
  }

  /** One key and value of a map: `"Sam" is 30`. */
  entry(key: ast.Expr, value: ast.Expr): string {
    return `${this.part(key)} is ${this.part(value)}`;
  }

  /** A value inside a bigger phrase, in round brackets if it could be misread without them. */
  private part(e: ast.Expr): string {
    const words = this.noun(e);
    const compound =
      e.kind === "Binary" ||
      e.kind === "If" ||
      e.kind === "Arrow" ||
      e.kind === "With" ||
      (e.kind === "Unary" && e.op === "not") ||
      (e.kind === "Call" && e.args.length + e.named.length > 0 && this.builtin(e.callee) === null);
    return compound ? `(${words})` : words;
  }

  /** The text as written, with a note about what goes in each {…}. */
  private string(e: ast.StringLiteral): string {
    const holes = e.parts.filter((part) => typeof part !== "string");
    const written = this.sourceLines[e.span.line - 1].slice(e.span.column - 1);
    const severalLines = written.startsWith('"""');
    if (holes.length === 0) return severalLines ? "text that takes several lines" : repr(str(e.parts.join("")));
    const values = holes.map((hole) => (hole.kind === "Name" ? `the value of ${this.noun(hole)}` : this.noun(hole)));
    this.notes.push(
      holes.length === 1
        ? `The {…} is replaced with ${values[0]}.`
        : `Each {…} is replaced, in order, with ${joinWords(values)}.`,
    );
    return severalLines ? "text that takes several lines" : written.slice(0, e.span.length);
  }

  private binary(e: ast.BinaryExpr): string {
    if (COMPARISONS.has(e.op) || e.op === "and" || e.op === "or") return this.whether(e);
    // a + b + c needs no brackets, since adding goes left to right anyway.
    const chain = e.left.kind === "Binary" && e.left.op === e.op && (e.op === "+" || e.op === "*");
    const left = chain ? this.noun(e.left) : this.part(e.left);
    const right = this.part(e.right);
    if (e.op === "??") return `${left}, or ${right} if that's none`;
    if (e.op === "%") return `the remainder of ${left} divided by ${right}`;
    if (e.op === "//") return `${left} divided by ${right}, rounded down`;
    return `${left} ${ARITHMETIC.get(e.op)} ${right}`;
  }

  /** "1 to 10", or "1 up to but not including 10". */
  range(e: ast.RangeExpr): string {
    return `${this.part(e.start)} ${e.inclusive ? "to" : "up to but not including"} ${this.part(e.end)}`;
  }

  private index({ target, index }: ast.IndexExpr): string {
    const from = this.part(target);
    if (this.kindOf(target) === "List") {
      if (index.kind === "Int") return `${index.value === 1n ? "the first item" : `item ${index.value}`} in ${from}`;
      if (index.kind === "Unary" && index.operand.kind === "Int" && index.operand.value === 1n)
        return `the last item in ${from}`;
    }
    // `ages[name]` could be a map or a list; "the value at" is right for both.
    return `the value ${index.kind === "String" ? "for" : "at"} ${this.part(index)} in ${from}`;
  }

  private member(e: ast.MemberExpr): string {
    if (this.isInFile(e)) return `${e.name} from ${(e.target as ast.NameExpr).name}`;
    if (e.name === "is_empty") return this.whether(e);
    // "Sam's age", but "the keys of ages", since "ages's keys" is hard to read.
    // "the first of cart" fits a list, and a record with a field called first.
    if (e.target.kind === "Name" && !["length", "first", "last"].includes(e.name) && !e.target.name.endsWith("s"))
      return `${possessive(this.noun(e.target))} ${e.name}`;
    return `the ${e.name} of ${this.part(e.target)}`;
  }

  /** Whether this is something from another file, like `shapes.area`, not a part of a value. */
  private isInFile({ target }: ast.MemberExpr): boolean {
    return target.kind === "Name" && this.files.has(target.name) && !this.made.has(target.name);
  }

  /** `if` used as a value. */
  private either(e: ast.IfExpr): string {
    const first = onlyExpression(e.then);
    const second = e.otherwise && onlyExpression(e.otherwise);
    // A chain of else ifs, or one over several lines, is too much for a
    // sentence, and its lines have their own explanations.
    const short = second && second.kind !== "If" && second.span.line === e.span.line;
    if (first && short) return `${this.part(first)} if ${this.condition(e.condition)}, or ${this.part(second)} if not`;
    return `a value that depends on whether ${this.condition(e.condition)}`;
  }

  private arrow(e: ast.ArrowExpr): string {
    const takes = e.params.length > 0 ? ` that takes ${joinWords(e.params.map((param) => param.name))} and` : " that";
    const body = onlyExpression(e.body);
    if (!body) return `a quick function${takes} runs the code inside { }`;
    return `a quick function${takes} ${this.action(body) ?? `gives ${this.noun(body)}`}`;
  }

  private isNumber(e: ast.Expr): boolean {
    return e.kind === "Int" || e.kind === "Decimal";
  }

  // -------------------------------------------------------------------------
  // Yes or no
  // -------------------------------------------------------------------------

  private whether(e: ast.Expr): string {
    return `whether ${this.condition(e)}`;
  }

  /** `score >= 90 and not done` → "score is at least 90 and done is not true". */
  condition(e: ast.Expr): string {
    if (e.kind === "Binary") {
      const comparison = COMPARISONS.get(e.op);
      if (comparison) return `${this.side(e.left)} ${comparison} ${this.side(e.right)}`;
      if (e.op === "and" || e.op === "or") {
        // "a and b or c" could be read two ways, so a mix gets brackets.
        const join = (side: ast.Expr) => {
          const mixed = side.kind === "Binary" && side.op !== e.op && (side.op === "and" || side.op === "or");
          return mixed ? `(${this.condition(side)})` : this.condition(side);
        };
        return `${join(e.left)} ${e.op} ${join(e.right)}`;
      }
    }
    if (e.kind === "Unary" && e.op === "not") {
      if (e.operand.kind === "Member" && e.operand.name === "is_empty")
        return `${this.part(e.operand.target)} is not empty`;
      if (e.operand.kind === "Binary" || e.operand.kind === "Unary" || this.asks(e.operand))
        return `it's not true that (${this.condition(e.operand)})`;
      return `${this.side(e.operand)} is not true`;
    }
    if (e.kind === "Member" && e.name === "is_empty") return `${this.part(e.target)} is empty`;
    if (e.kind === "Call" && this.asks(e)) {
      if (e.callee.kind === "Member") return `${this.part(e.callee.target)} has ${this.nouns(e.args)}`;
      const name = this.builtin(e.callee)!;
      const [value, item] = this.inOrder(name, e) as ast.Expr[];
      const each = EACH_QUESTIONS.get(name);
      if (each) return `${this.part(value)} ${each} ${this.fits(item)}`;
      return `${this.part(value)} ${QUESTIONS.get(name)} ${this.part(item)}`;
    }
    return `${this.side(e)} is true`;
  }

  /** Whether this is a call that asks a yes-or-no question: `ages.has("Sam")` or `contains(items, 2)`. */
  private asks(e: ast.Expr): boolean {
    if (e.kind !== "Call") return false;
    const name = this.builtin(e.callee);
    if (name && (QUESTIONS.has(name) || EACH_QUESTIONS.has(name))) return this.inOrder(name, e).every(Boolean);
    return this.builtInMethod(e) === "has";
  }

  /** One side of a comparison. Arithmetic and calls are clear as they are, but anything looser needs brackets. */
  private side(e: ast.Expr): string {
    const clear = e.kind === "Call" || (e.kind === "Binary" && (ARITHMETIC.has(e.op) || e.op === "%"));
    return clear ? this.noun(e) : this.part(e);
  }

  // -------------------------------------------------------------------------
  // Calls
  // -------------------------------------------------------------------------

  /** The name of the built-in this is, or null. */
  private builtin(callee: ast.Expr): string | null {
    return callee.kind === "Name" && BUILTINS.has(callee.name) && !this.made.has(callee.name) ? callee.name : null;
  }

  /** The name of the built-in method called, like `add`, unless one of the program's own types has a method by that name. */
  private builtInMethod(e: ast.CallExpr): string | null {
    const { callee } = e;
    const isMethod = callee.kind === "Member" && !this.methods.has(callee.name) && !this.isInFile(callee);
    return isMethod && e.args.length === 1 ? callee.name : null;
  }

  /** A built-in's values in the order of its parameters, however they were given. */
  private inOrder(name: string, e: ast.CallExpr): (ast.Expr | undefined)[] {
    return BUILTINS.get(name)!.params.map((param, i) => e.args[i] ?? e.named.find((n) => n.name === param)?.value);
  }

  /** `random(1 to 6)` gives "a random number from 1 to 6", with no "the numbers from". */
  private builtinValue(name: string, value: ast.Expr | undefined): string {
    if (value === undefined) return "";
    if (name === "random" && value.kind === "Range") return this.range(value);
    return ONLY_DOES.has(name) ? this.noun(value) : this.part(value);
  }

  private call(e: ast.CallExpr): string {
    const name = this.builtin(e.callee);
    if (name === "map" || name === "filter") return this.workedOutInSteps(e);
    if (name === "sort") {
      const [items, by, largest] = this.inOrder(name, e);
      return `${this.builtinValue(name, items)} in order${by ? ` of ${this.sortKey(by)}` : ""}, ${this.direction(largest)}`;
    }
    if (this.asks(e)) return this.whether(e);
    if (name === "find") {
      const [items, fn] = this.inOrder(name, e);
      if (items && fn) return `the first item in ${this.part(items)} where ${this.fits(fn)}`;
    }
    if (name === "group_by") {
      const [items, fn] = this.inOrder(name, e);
      if (items && fn) return `the items in ${this.part(items)} in groups, by ${this.sortKey(fn)}`;
    }
    const gives = name && GIVES.get(name);
    if (name && gives) return gives(...this.inOrder(name, e).map((value) => this.builtinValue(name, value)));
    if (e.callee.kind === "Name") {
      const type = this.types.get(e.callee.name);
      if (type) return this.newRecord(type, e);
    }
    return `the result of calling ${this.calling(e)}`;
  }

  private newRecord(type: ast.TypeStmt, e: ast.CallExpr): string {
    const values = [
      ...e.args.map((value, i) => ({ name: type.fields[i]?.name ?? "extra value", value })),
      ...e.named,
    ].map(({ name, value }) => `${this.part(value)} as its ${name}`);
    return `a new ${type.name}${values.length > 0 ? ` with ${joinWords(values)}` : ""}`;
  }

  /** "calls greet with "Sam"" */
  private calls(e: ast.CallExpr): string {
    return `calls ${this.calling(e)}`;
  }

  /** What's called, and with what: `total with cart`, `area on small`. `first` is a value `then` puts in front. */
  private calling(e: ast.CallExpr, first?: string): string {
    const { callee } = e;
    const isMethod = callee.kind === "Member" && !this.isInFile(callee);
    const what = isMethod ? `${callee.name} on ${this.part(callee.target)}` : this.part(callee);
    const values = [
      ...(first === undefined ? [] : [first]),
      ...e.args.map((arg) => this.part(arg)),
      ...e.named.map((arg) => `${this.part(arg.value)} as ${arg.name}`),
    ];
    return values.length > 0 ? `${what} with ${joinWords(values)}` : what;
  }

  /** What an expression does, if doing it is the point; null for one that only gives a value. */
  action(e: ast.Expr): string | null {
    if (e.kind === "Start") return `starts a task that ${this.calls(e.call)}, and carries on without waiting`;
    if (e.kind !== "Call") return null;
    const name = this.builtin(e.callee);
    if (name) {
      if (!ONLY_DOES.has(name)) return null;
      return DOES.get(name)!(...this.inOrder(name, e).map((value) => this.builtinValue(name, value)));
    }
    if (e.callee.kind === "Name" && this.types.has(e.callee.name)) return null;
    if (e.callee.kind === "Member" && !this.isInFile(e.callee)) {
      const target = this.part(e.callee.target);
      if (e.callee.name === "insert_at" && !this.methods.has("insert_at") && e.args.length === 2) {
        return `puts ${this.part(e.args[1])} into ${target} at position ${this.part(e.args[0])}`;
      }
      const method = this.builtInMethod(e);
      if (method === "has") return null;
      if (method === "add") return `adds ${this.nouns(e.args)} to the end of ${target}`;
      if (method === "remove_at") return `removes the item at position ${this.nouns(e.args)} from ${target}`;
      if (method === "remove") return `removes ${this.nouns(e.args)} from ${target}`;
    }
    return this.calls(e);
  }

  // -------------------------------------------------------------------------
  // Pipelines
  // -------------------------------------------------------------------------

  /** Whether an expression is best told as steps: a `then` pipeline, or map or filter on their own. */
  hasSteps(e: ast.Expr): e is ast.PipeExpr | ast.CallExpr {
    if (e.kind === "Pipe") return true;
    const name = e.kind === "Call" ? this.builtin(e.callee) : null;
    return (name === "map" || name === "filter") && this.inOrder(name, e as ast.CallExpr).every(Boolean);
  }

  /** For steps in the middle of a sentence: "a result worked out in steps", and a note with the steps. */
  private workedOutInSteps(e: ast.PipeExpr | ast.CallExpr): string {
    if (!this.hasSteps(e)) return `the result of calling ${this.calling(e as ast.CallExpr)}`;
    this.notes.push(`First it ${joinSteps(this.steps(e))}.`);
    return "a result worked out in steps";
  }

  /**
   * What each step of a pipeline does. With `known`, a name the reader has
   * just been told about, the first step says what it's working on by
   * itself, so "takes items, then" is left out.
   */
  steps(e: ast.PipeExpr | ast.CallExpr, known?: string): Step[] {
    const calls: { step: ast.Expr; line: number }[] = [];
    let source: ast.Expr = e;
    while (this.hasSteps(source)) {
      if (source.kind === "Pipe") {
        calls.unshift({ step: source.step, line: source.step.span.line });
        source = source.value;
      } else {
        // map(items, f) is the same as items then map(f).
        const [items, fn] = this.inOrder((source.callee as ast.NameExpr).name, source) as ast.Expr[];
        calls.unshift({ step: { ...source, args: [fn], named: [] }, line: source.span.line });
        source = items;
      }
    }
    const steps: Step[] = [];
    let object = this.noun(source);
    if (!(source.kind === "Name" && source.name === known)) {
      steps.push({ clause: `takes ${object}`, line: source.span.line });
      object = "it";
    }
    for (const { step, line } of calls) {
      steps.push({ clause: this.step(step, object), line });
      const name = this.builtin(step.kind === "Call" ? step.callee : step);
      object = name && GIVES_SEVERAL.has(name) ? "those" : "that";
    }
    return steps;
  }

  /** One `then` step, working on `object`: "sorts those, smallest first". */
  private step(step: ast.Expr, object: string): string {
    const call: ast.CallExpr =
      step.kind === "Call" ? step : { kind: "Call", callee: step, args: [], named: [], span: step.span };
    const name = this.builtin(call.callee);
    if (name) {
      // The value from the step before goes in front of the ones written here.
      const values = this.inOrder(name, { ...call, args: [step, ...call.args] }).slice(1);
      if (name === "map" && values[0]) return this.mapStep(values[0]);
      if (name === "filter" && values[0]) return this.filterStep(values[0]);
      if (name === "sort") {
        const [by, largest] = values;
        return `sorts ${itemsOf(object)}${by ? ` by ${this.sortKey(by)}` : ""}, ${this.direction(largest)}`;
      }
      if (name === "find" && values[0]) return `finds the first item in ${object} where ${this.fits(values[0])}`;
      if (name === "group_by" && values[0]) return `groups ${itemsOf(object)} by ${this.sortKey(values[0])}`;
      const each = EACH_QUESTIONS.get(name);
      if (each && values[0])
        return `checks whether ${object} ${object === "those" ? each.replace("has", "have") : each} ${this.fits(values[0])}`;
      const does = DOES.get(name);
      if (does) return does(object, ...values.map((value) => this.builtinValue(name, value)));
    }
    if (step.kind === "Arrow") {
      const body = onlyExpression(step.body);
      if (!body || step.params.length !== 1) return `runs a quick function on ${object}`;
      return this.calledAs(step, object, () => this.action(body) ?? `works out ${this.noun(body)}`);
    }
    return `calls ${this.calling(call, object)}`;
  }

  /** What `map` does to each item. */
  private mapStep(fn: ast.Expr): string {
    const body = fn.kind === "Arrow" && fn.params.length === 1 ? onlyExpression(fn.body) : null;
    if (fn.kind !== "Arrow") return `uses ${this.part(fn)} on each item`;
    if (!body) return "runs a quick function on each item";
    const param = fn.params[0].name;
    const each = (e: ast.Expr) => this.calledAs(fn, "each item", () => this.part(e));

    // `i => i.price * i.qty`: "multiplies each item's price by its qty".
    if (body.kind === "Binary" && this.startsWith(body.left, param) && body.right.kind !== "Binary") {
      const left = each(body.left);
      const right = this.calledAs(fn, "it", () => this.part(body.right)).replace(/^it$/, "itself");
      if (body.op === "*") return `multiplies ${left} by ${right}`;
      if (body.op === "/") return `divides ${left} by ${right}`;
      if (body.op === "+") return `adds ${right} to ${left}`;
      if (body.op === "-") return `subtracts ${right} from ${left}`;
    }
    if (this.startsWith(body, param)) return `gets ${each(body)}`;
    return this.calledAs(fn, "the item", () => this.action(body) ?? `turns each item into ${this.noun(body)}`);
  }

  private filterStep(fn: ast.Expr): string {
    return `keeps each item only if ${this.fits(fn)}`;
  }

  /** What makes an item fit, for filter and find: "its price is more than 5". */
  private fits(fn: ast.Expr): string {
    const body = fn.kind === "Arrow" && fn.params.length === 1 ? onlyExpression(fn.body) : null;
    if (body) return this.calledAs(fn as ast.ArrowExpr, "it", () => this.condition(body));
    return `${fn.kind === "Arrow" ? "a quick function" : this.part(fn)} gives true for it`;
  }

  /** What sort's `by` goes by: "each item's price". */
  private sortKey(fn: ast.Expr): string {
    const body = fn.kind === "Arrow" && fn.params.length === 1 ? onlyExpression(fn.body) : null;
    if (body) return this.calledAs(fn as ast.ArrowExpr, "each item", () => this.part(body));
    return `what ${fn.kind === "Arrow" ? "a quick function" : this.part(fn)} gives for each item`;
  }

  /** Which end sort starts from, given its `largest_first`. */
  private direction(largest: ast.Expr | undefined): string {
    if (!largest || (largest.kind === "Bool" && !largest.value)) return "smallest first";
    if (largest.kind === "Bool") return "largest first";
    return `largest first if ${this.condition(largest)}, or smallest first if not`;
  }

  /** Whether an expression is the parameter itself, or something read from it: `i`, `i.price`, `d["high"]`. */
  private startsWith(e: ast.Expr, param: string): boolean {
    if (e.kind === "Member") return e.name !== "is_empty" && this.startsWith(e.target, param);
    if (e.kind === "Index") return this.startsWith(e.target, param);
    return e.kind === "Name" && e.name === param;
  }

  /** Runs `words` with an arrow's one parameter called something else. */
  private calledAs(arrow: ast.ArrowExpr, name: string, words: () => string): string {
    const param = arrow.params[0].name;
    const before = this.called.get(param);
    this.called.set(param, name);
    const result = words();
    if (before === undefined) this.called.delete(param);
    else this.called.set(param, before);
    return result;
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Whether some words can go in the middle of a sentence: one name or number, or a text in quotes. */
function isShort(words: string): boolean {
  return words.startsWith('"') ? words.endsWith('"') : !words.includes(" ");
}

/** Whether a list is short and simple enough to write out in full. */
function isShortList(items: ast.Expr[]): boolean {
  const simple = (e: ast.Expr): boolean =>
    e.kind === "Name" ||
    e.kind === "Int" ||
    e.kind === "Decimal" ||
    e.kind === "Bool" ||
    e.kind === "None" ||
    (e.kind === "String" && e.parts.every((part) => typeof part === "string")) ||
    (e.kind === "Unary" && simple(e.operand));
  return items.length <= 6 && items.every(simple);
}

/** Every statement and expression in the tree, outermost first. */
export function* everyNode(node: unknown): Generator<ast.Stmt | ast.Expr | ast.Pattern> {
  if (typeof node !== "object" || node === null) return;
  if ("kind" in node) yield node as ast.Stmt | ast.Expr | ast.Pattern;
  for (const child of Object.values(node)) yield* everyNode(child);
}

/** The expression a body holds, if that's all it holds. */
export function onlyExpression(block: ast.Block): ast.Expr | null {
  const [first, ...rest] = block.statements;
  return first?.kind === "ExprStmt" && rest.length === 0 ? first.expr : null;
}

/** "first", "second", "third", then "4th" and on. */
function nth(position: number): string {
  return ["first", "second", "third"][position - 1] ?? `${position}th`;
}

/** "a", "a and b", "a, b and c" */
export function joinWords(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Steps as one sentence, each on its own line. */
export function joinSteps(steps: Step[]): string {
  return steps.map((step) => step.clause).join(",\nthen ");
}

function possessive(name: string): string {
  if (name === "it") return "its";
  return name === "this value" ? "its own" : `${name}'s`;
}

/** How far round goes: "2 decimal places", or "the nearest whole number". */
function toPlaces(places: string): string {
  if (places === "" || places === "0") return "the nearest whole number";
  return `${places} decimal ${places === "1" ? "place" : "places"}`;
}

/** " in "Asia/Tokyo"", for a time zone that was given. */
function inZone(zone: string | undefined): string {
  return zone ? ` in ${zone}` : "";
}

/** What was chosen for a time the clocks skip or show twice. */
function unclear(pick: string | undefined): string {
  return pick ? ` (using ${pick} if the clocks skip that time or show it twice)` : "";
}

/** "1 day", "7 days", or "n days". */
function amount(count: string, unit: string): string {
  return `${count} ${unit}${count === "1" ? "" : "s"}`;
}

/** The folder list_folder looks in: its own unless told otherwise. */
function folder(path: string | undefined): string {
  return path ? `the folder ${path}` : "the folder the program is run from";
}

/** Which part slice takes: "from position 2 to position 4". */
function fromTo(first: string, last: string): string {
  return `from position ${first} to ${last === "" || last === "-1" ? "the end" : `position ${last}`}`;
}

/** "adds its items together" reads better than "adds it together". */
function itemsOf(object: string): string {
  return object === "it" || object === "that" ? "its items" : object;
}
