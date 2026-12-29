// Scopes: where variables live while a program runs.
//
// An Environment holds the names made in one block, plus a link to the
// enclosing scope. Looking a name up walks outward until it's found:
//
//   globals ── { total, greet }
//      └── greet's call ── { name }        ← looking up `total` here walks up
//
// Each `{ }` block, each loop iteration and each function call gets a fresh
// Environment. That's what gives Tide block scope and fresh loop variables.
//
// It lives in its own file because function values (values.ts) hold on to
// the Environment they were made in. That's what makes a *closure*: a
// function made inside another call can keep using that call's variables
// after the call has finished, because it still points at that scope.

import type { TypeAnnotation } from "./ast.js";
import type { NoneValue, Value } from "./values.js";

/**
 * How a name was made. Only `var` can change; the others exist so errors can
 * say *why* something can't change ("'n' is a parameter", not "made with let").
 */
export type BindingKind = "let" | "var" | "parameter" | "loop variable" | "case name" | "function" | "type" | "file";

/**
 * A variable: its current value, how it was made, and its type annotation
 * if it has one (`var count: Int = 0`), so later changes are checked too.
 */
export interface Binding {
  value: Value;
  kind: BindingKind;
  type: TypeAnnotation | null;
  /** For a file the program uses: everything it made. The name isn't a value, so `value` is only none. */
  file: Environment | null;
}

/** How names in a used file are written from outside it: "shapes.area". Those that start with _ are the file's own. */
export function namesInFile(file: string, names: string[]): string[] {
  return names.filter((name) => !name.startsWith("_")).map((name) => `${file}.${name}`);
}

export class Environment {
  private readonly vars = new Map<string, Binding>();

  constructor(readonly parent: Environment | null) {}

  lookup(name: string): Binding | undefined {
    return this.vars.get(name) ?? this.parent?.lookup(name);
  }

  /** The binding made in this very scope (not an outer one), if any. */
  own(name: string): Binding | undefined {
    return this.vars.get(name);
  }

  declare(name: string, value: Value, kind: BindingKind, type: TypeAnnotation | null = null): void {
    this.vars.set(name, { value, kind, type, file: null });
  }

  /** Makes the name of a used file: `shapes`, for `shapes.area(…)`. `value` is only there because every binding has one. */
  declareFile(name: string, value: NoneValue, file: Environment): void {
    this.vars.set(name, { value, kind: "file", type: null, file });
  }

  /** Looks up a name that may be in a used file, like "shapes.Circle". */
  lookupIn(name: string): Binding | undefined {
    const [first, inside] = name.split(".");
    const found = this.lookup(first);
    return inside === undefined ? found : found?.file?.own(inside);
  }

  /** The names made in this very scope. */
  ownNames(): string[] {
    return [...this.vars.keys()];
  }

  /** Every visible name, and those in used files ("shapes.area"), for "Did you mean …?" suggestions. */
  allNames(): string[] {
    const inFiles = [...this.vars].flatMap(([name, { file }]) => namesInFile(name, file?.ownNames() ?? []));
    return [...this.vars.keys(), ...inFiles, ...(this.parent?.allNames() ?? [])];
  }
}
