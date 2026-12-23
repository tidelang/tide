// CSV, the plain-text format spreadsheets save: one row per line, with
// commas between the cells. `csv(text)` reads it and `to_csv(rows)` writes
// it.
//
// It looks as if split(line, ",") would do, until a cell has a comma in it.
// Such a cell is written in double quotes ("Doe, Jane"), and then it can
// hold quotes ("" stands for one) and even new lines. So this goes through
// the text character by character, like the lexer.

import { mapKeyId, str, list, type MapValue, type Value } from "./values.js";

/** Text that isn't CSV. The message says what's wrong, said so it fits in a sentence. */
export class CsvProblem extends Error {}

/** One row's cells, and the line of the text it starts on. */
interface Row {
  cells: string[];
  line: number;
}

/** Splits the text into rows of cells, leaving out blank lines. `by` is what's between the cells. */
function readRows(text: string, by: string): Row[] {
  const rows: Row[] = [];
  let row: Row = { cells: [], line: 1 };
  let line = 1;
  let at = 0;

  const endRow = (blank: boolean) => {
    if (!blank) rows.push(row);
    row = { cells: [], line: ++line };
  };

  while (at < text.length) {
    let cell = "";
    const quoted = text[at] === '"';
    if (quoted) {
      const start = line;
      at++;
      while (text[at] !== '"' || text[at + 1] === '"') {
        if (at >= text.length) throw new CsvProblem(`the double quote on line ${start} is never closed`);
        if (text[at] === "\n") line++;
        if (text[at] === '"') at++; // "" stands for one quote
        cell += text[at++];
      }
      at++;
    }
    const rest = at;
    while (at < text.length && !text.startsWith(by, at) && text[at] !== "\n") at++;
    const more = text.slice(rest, at).replace(/\r$/, "");
    if (quoted && more !== "") throw new CsvProblem(`there's more text after the closing quote on line ${line}`);
    cell += more;
    row.cells.push(cell);
    if (text.startsWith(by, at)) {
      at += by.length;
      // A comma at the very end still starts one more, empty, cell.
      if (at < text.length) continue;
      row.cells.push("");
    }
    at++; // the new line
    endRow(row.cells.length === 1 && cell === "" && !quoted);
  }
  return rows;
}

/** Reads CSV into a List of Maps, one for each row, with the first row's cells as the keys. */
export function parseCsv(text: string, by: string): Value {
  // Excel starts its files with an invisible mark, which isn't part of the first name.
  const [header, ...rows] = readRows(text.replace(/^\uFEFF/, ""), by);
  if (!header) throw new CsvProblem("there's nothing in it");
  const names = header.cells;
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) {
    throw new CsvProblem(twice === "" ? "two columns have no name" : `two columns are called ${JSON.stringify(twice)}`);
  }
  return list(
    rows.map(({ cells, line }) => {
      if (cells.length !== names.length) {
        const count = (n: number) => `${n} ${n === 1 ? "cell" : "cells"}`;
        throw new CsvProblem(`line ${line} has ${count(cells.length)}, but the first row has ${names.length}`);
      }
      const entries: MapValue["entries"] = new Map(
        names.map((name, i) => [mapKeyId(str(name)) as string, { key: str(name), value: str(cells[i]) }]),
      );
      return { kind: "map", entries };
    }),
  );
}

/** Writes rows of cells as CSV, quoting only the cells that need it. */
export function writeCsv(rows: string[][], by: string): string {
  const written = (cell: string) =>
    /["\r\n]|^\s|\s$/.test(cell) || cell.includes(by) ? `"${cell.replaceAll('"', '""')}"` : cell;
  return rows
    .map((cells) => {
      const line = cells.map(written).join(by);
      // A row with one empty cell would be a blank line, which reading skips.
      return (line === "" ? '""' : line) + "\n";
    })
    .join("");
}
