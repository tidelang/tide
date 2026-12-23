// Built-ins for data: csv, to_csv, to_json and group_by.

import { CsvProblem, parseCsv, writeCsv } from "../csv.js";
import { TideError, TideFailure, type Span } from "../errors.js";
import { NotJson, writeJson } from "../json.js";
import {
  byTextName,
  copyValue,
  display,
  list,
  mapKeyId,
  showValue,
  str,
  type ListValue,
  type MapValue,
  type Value,
} from "../values.js";
import {
  checkEach,
  eachItem,
  expectArgs,
  itemsOf,
  need,
  textOf,
  type BuiltinBody,
  type BuiltinSite,
} from "./shared.js";

/** What's between the cells: a comma, unless another character is given (a tab, or the ; some countries use). */
function separator(by: Value | undefined, span: Span): string {
  const text = by === undefined ? "," : textOf(by);
  if (text.length === 1 && !'"\r\n'.includes(text)) return text;
  throw new TideError("E211", "'by' must be one character, like ; or a tab.", span, 'For example: csv(text, by: ";")');
}

/** The cells of a row for to_csv, by column name. */
function cellsOf(row: Value, i: number, call: BuiltinSite): Map<string, Value> {
  const cells = row.kind === "record" ? row.fields : byTextName(row as MapValue);
  if (cells) return cells;
  throw new TideError(
    "E211",
    `Row ${i + 1} has the same key as both a String and an Int, so two cells would get one name.`,
    call.argSpans[0],
  );
}

/** What a map can be grouped under. */
export function requireGroupKey(key: Value, call: BuiltinSite): string {
  const id = mapKeyId(key);
  if (id !== null) return id;
  throw new TideError(
    "E206",
    `The function given to group_by must give a String or an Int, but it gave ${showValue(key)}.`,
    call.argSpans[1],
    'What it gives becomes a map key. To use another value, put it in a string: x => "{x.date}"',
  );
}

export const DATA_BUILTINS = {
  // Every cell is a String, even one that looks like a number: "007" and a
  // phone number would lose digits if Tide guessed. int() and decimal() say
  // which cells are numbers.
  //
  // The first row names the columns, each row is a Map of Strings, and a row of another length is a failure.
  csv: {
    kind: "builtin",
    params: ["text", "by"],
    gives: ["list"],
    check(args, call) {
      const example = 'csv(read_file("sales.csv"))';
      expectArgs("csv", this.params, args, call, 1, example);
      need("csv", this.params, args, 0, "string", call, `For example: ${example}`);
      if (args[1]) need("csv", this.params, args, 1, "string", call, 'For example: csv(text, by: ";")');
    },
    async run([text, by], call) {
      const between = separator(by, call.argSpans[1]);
      try {
        return parseCsv(textOf(text), between);
      } catch (error) {
        if (!(error instanceof CsvProblem)) throw error;
        throw new TideFailure(
          "E231",
          `csv can't read this text: ${error.message}.`,
          call.argSpans[0],
          "To handle it, add else: csv(text) else err { … }",
        );
      }
    },
  },

  // Rows are Maps or records; the columns are every name used, in the order they first appear.
  to_csv: {
    kind: "builtin",
    params: ["rows", "by"],
    gives: ["string"],
    check(args, call) {
      const example = 'to_csv([["name": "Tea", "price": 3]])';
      expectArgs("to_csv", this.params, args, call, 1, example);
      need("to_csv", this.params, args, 0, "list", call, `For example: ${example}`);
      if (args[1]) need("to_csv", this.params, args, 1, "string", call, 'For example: to_csv(rows, by: ";")');
      for (const [i, row] of itemsOf(args[0] as Value).entries()) {
        if (row.kind === "map" || row.kind === "record") continue;
        throw new TideError(
          "E211",
          `to_csv needs each row to be a Map or a record, but row ${i + 1} is ${showValue(row)}.`,
          call.argSpans[0],
          `Give each cell the name of its column: ${example}`,
        );
      }
    },
    async run([rows, by], call) {
      const between = separator(by, call.argSpans[1]);
      const cells = itemsOf(rows).map((row, i) => cellsOf(row, i, call));
      const names = [...new Set(cells.flatMap((row) => [...row.keys()]))];
      if (names.length === 0) return str("");
      const written = cells.map((row, i) =>
        names.map((name) => {
          const value = row.get(name);
          if (value === undefined || value.kind === "none") return "";
          if (["string", "int", "decimal", "bool", "date", "datetime"].includes(value.kind)) return display(value);
          throw new TideError(
            "E211",
            `A cell can't hold ${showValue(value)}: it's in row ${i + 1}, under ${JSON.stringify(name)}.`,
            call.argSpans[0],
            'A cell is one piece of text. To put a list in one, join it: join(items, "; ")',
          );
        }),
      );
      return str(writeCsv([names, ...written], between));
    },
  },

  // Records become objects, dates become text and none becomes null; `pretty` puts each item on its own line.
  to_json: {
    kind: "builtin",
    params: ["value", "pretty"],
    gives: ["string"],
    check(args, call) {
      expectArgs("to_json", this.params, args, call, 1, 'to_json(["name": "Sam"])');
      if (args[1]) need("to_json", this.params, args, 1, "bool", call, "For example: to_json(data, pretty: true)");
    },
    async run([value, pretty], call) {
      try {
        return str(writeJson(value, pretty?.kind === "bool" && pretty.value ? "  " : ""));
      } catch (error) {
        if (!(error instanceof NotJson)) throw error;
        throw new TideError(
          "E211",
          `JSON can't hold ${error.message}.`,
          call.argSpans[0],
          "It can hold text, numbers, true and false, none, lists, maps, records and dates.",
        );
      }
    },
  },

  // A Map from what the function gives to a List of the items, both in the order they first appear.
  group_by: {
    kind: "builtin",
    params: ["items", "fn"],
    gives: ["map"],
    check(args, call) {
      checkEach("group_by", args, call);
    },
    async run(args, call) {
      const entries: MapValue["entries"] = new Map();
      await eachItem("group_by", args, call, (item, key) => {
        const id = requireGroupKey(key, call);
        const group = entries.get(id) ?? { key, value: list([]) };
        (group.value as ListValue).items.push(copyValue(item));
        entries.set(id, group);
      });
      return { kind: "map", entries };
    },
  },
} satisfies Record<string, BuiltinBody>;
