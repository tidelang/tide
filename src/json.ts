// JSON, the text format most web APIs answer with: reading it for
// `json(text)`, and writing it for `to_json(value)` (at the end).
//
// Why not JavaScript's own JSON.parse? It turns every number into a
// JavaScript number, so 0.1 would stop being exact and a long id like
// 12345678901234567890 would quietly change its last digits. Reading the
// text here keeps every digit. JSON's grammar is tiny, so this is also a
// parser in miniature: the same recursive descent as src/parser.ts, with
// one method per kind of thing.

import { offsetText } from "./dates.js";
import { Decimal } from "./decimal/decimal.js";
import { MAX_NESTING } from "./lexer.js";
import {
  FALSE,
  NONE,
  TRUE,
  byTextName,
  decimal,
  decimalFromText,
  int,
  list,
  display,
  mapKeyId,
  repr,
  showValue,
  str,
  type MapValue,
  type Value,
} from "./values.js";

/** Text that isn't JSON. The message says what's wrong and where, said so it fits in a sentence. */
export class JsonProblem extends Error {}

/** JSON's numbers: no plus sign, no leading zeros, digits on both sides of the point. */
const NUMBER = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;

/**
 * The most digits before or after the point that an exponent may ask for.
 * Without a limit, ten characters like 1e99999999 would fill the memory
 * when printed. Ordinary JSON numbers stop near e308.
 */
const MAX_EXPONENT = 1_000;

/** The three words JSON knows. Its null is Tide's none. */
const WORDS: [string, Value][] = [
  ["true", TRUE],
  ["false", FALSE],
  ["null", NONE],
];

/** Turns JSON text into Tide values, or throws a JsonProblem. */
export function parseJson(text: string): Value {
  return new JsonReader(text).read();
}

class JsonReader {
  private position = 0;
  private depth = 0;

  constructor(private readonly text: string) {}

  read(): Value {
    this.skipSpace();
    if (this.position === this.text.length) throw new JsonProblem("there's nothing in it");
    const value = this.value();
    this.skipSpace();
    if (this.position < this.text.length) throw this.expected("nothing more");
    return value;
  }

  private value(): Value {
    const next = this.text[this.position];
    if (next === '"') return str(this.string());
    if (next === "[") return this.nested(() => this.array());
    if (next === "{") return this.nested(() => this.object());
    for (const [word, value] of WORDS) if (this.skip(word)) return value;
    return this.number();
  }

  /** `[1, 2]` becomes a List. */
  private array(): Value {
    const items: Value[] = [];
    this.separated("]", () => items.push(this.value()));
    return list(items);
  }

  /** `{"a": 1}` becomes a Map. When a key comes twice the last one wins, as in most languages. */
  private object(): Value {
    const entries: MapValue["entries"] = new Map();
    this.separated("}", () => {
      if (this.text[this.position] !== '"') throw this.expected("a key in double quotes");
      const key = str(this.string());
      this.skipSpace();
      if (!this.skip(":")) throw this.expected("a : after the key");
      this.skipSpace();
      entries.set(mapKeyId(key) as string, { key, value: this.value() });
    });
    return { kind: "map", entries };
  }

  /** What lists and maps share: an opening bracket, parts with commas between them, and `close`. */
  private separated(close: string, part: () => void): void {
    this.position++; // the opening bracket
    this.skipSpace();
    if (this.skip(close)) return;
    while (true) {
      part();
      this.skipSpace();
      if (this.skip(close)) return;
      if (!this.skip(",")) throw this.expected(`a comma or ${close}`);
      this.skipSpace();
    }
  }

  /** Text from the web can be nested as deeply as its sender likes, so it gets the same limit as Tide code. */
  private nested(read: () => Value): Value {
    if (++this.depth > MAX_NESTING) {
      throw new JsonProblem(`it has more than ${MAX_NESTING} lists or maps inside each other`);
    }
    const value = read();
    this.depth--;
    return value;
  }

  private string(): string {
    const start = this.position;
    let end = start + 1;
    // Find the closing quote; a backslash means the next character isn't it.
    while (end < this.text.length && this.text[end] !== '"') end += this.text[end] === "\\" ? 2 : 1;
    try {
      // Strings hold no numbers, so JavaScript's reader is safe here, and
      // it knows every escape, like \n and \u00e9.
      const value = JSON.parse(this.text.slice(start, end + 1)) as string;
      this.position = end + 1;
      return value;
    } catch {
      throw new JsonProblem(
        `the text in quotes at ${this.where()} is never closed, or has a character JSON doesn't allow`,
      );
    }
  }

  /** A whole number becomes an Int; one with a point or an exponent, a Decimal. */
  private number(): Value {
    NUMBER.lastIndex = this.position;
    const match = NUMBER.exec(this.text);
    if (!match) throw this.expected("a value");
    const [digits, fraction, exponent] = match;
    if (exponent !== undefined) {
      const value = Decimal.fromText(digits);
      if (Math.abs(value.magnitude) > MAX_EXPONENT)
        throw new JsonProblem(`the number at ${this.where()} is too long to write out`);
      this.position += digits.length;
      return decimal(value, 0);
    }
    this.position += digits.length;
    return fraction === undefined ? int(BigInt(digits)) : decimalFromText(digits);
  }

  private skipSpace(): void {
    while (" \t\n\r".includes(this.text[this.position] ?? "end")) this.position++;
  }

  /** Steps over `word` if it comes next, and says whether it did. */
  private skip(word: string): boolean {
    if (!this.text.startsWith(word, this.position)) return false;
    this.position += word.length;
    return true;
  }

  private expected(what: string): JsonProblem {
    const found = this.text.codePointAt(this.position);
    return new JsonProblem(
      found === undefined
        ? `it ends where ${what} should be`
        : `expected ${what} at ${this.where()}, but found ${String.fromCodePoint(found)}`,
    );
  }

  /** The place in the text, counted from 1 like places in code. */
  private where(): string {
    const lines = this.text.slice(0, this.position).split("\n");
    return `line ${lines.length}, column ${lines[lines.length - 1].length + 1}`;
  }
}

// ---------------------------------------------------------------------------
// Writing JSON, for `to_json(value)`
// ---------------------------------------------------------------------------

/** A value JSON has no way to write. The message says what, said so it fits in a sentence. */
export class NotJson extends Error {}

/**
 * Writes a value as JSON, on one line, or with one item per line if there's
 * an `indent`. Numbers keep every digit. A record is written like a map of
 * its fields, and a date as text, since JSON has neither.
 */
export function writeJson(value: Value, indent = "", around = "\n"): string {
  const inside = around + indent;
  const wrap = (open: string, parts: string[], close: string): string => {
    if (parts.length === 0) return open + close;
    return indent === "" ? open + parts.join(", ") + close : open + inside + parts.join("," + inside) + around + close;
  };
  const pairs = (entries: Map<string, Value>) =>
    wrap(
      "{",
      [...entries].map(([key, item]) => `${JSON.stringify(key)}: ${writeJson(item, indent, inside)}`),
      "}",
    );
  switch (value.kind) {
    case "none":
      return "null";
    case "string":
      return JSON.stringify(value.value);
    case "int":
    case "decimal":
    case "bool":
      return repr(value);
    case "date":
      return JSON.stringify(display(value));
    case "datetime":
      // The usual way to write a moment for other programs: a T in the
      // middle, and the offset, so everyone reads the same moment from it.
      return JSON.stringify(`${display(value).slice(0, 19).replace(" ", "T")}${offsetText(value.offset)}`);
    case "list":
      return wrap(
        "[",
        value.items.map((item) => writeJson(item, indent, inside)),
        "]",
      );
    case "map": {
      const named = byTextName(value);
      if (named) return pairs(named);
      throw new NotJson("a Map with the same key as both a String and an Int");
    }
    case "record":
      return pairs(value.fields);
    default:
      throw new NotJson(showValue(value));
  }
}
