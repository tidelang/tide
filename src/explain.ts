// `tide explain cart.tide:4`: says what a line of code does, in English.
//
// There's no AI in this. The parser has already worked out what the code
// means, so each kind of statement needs only a template ("Repeats … 3
// times"), filled in from the syntax tree. That makes it instant, and it
// always matches what the code really does. This file decides which lines
// have something to say and writes the sentences; english.ts puts the
// expressions inside them into words.
//
// A line can be only part of something: the middle of a list, a `}`, a step of
// a pipeline. Those say what part they are, and the header of a block (`if
// …{`, `for …{`) explains only itself, since the lines inside have their own
// explanations.

import type * as ast from "./ast.js";
import { English, joinSteps, joinWords, onlyExpression } from "./english.js";
import { tokenize, type Token } from "./lexer.js";
import { parse } from "./parser.js";
import { withArticle } from "./values.js";

const CODE_INSIDE = "the code inside { }";

export interface LineExplanation {
  line: number;
  /** The line's code, without the spaces around it. */
  code: string;
  /** One sentence each. A long one may have line breaks in it. */
  sentences: string[];
}

/** Explains every line that does something. Throws a TideError if the code can't be read. */
export function explain(source: string): LineExplanation[] {
  const explainer = new Explainer(source);
  return [...explainer.explained.keys()].sort((a, b) => a - b).map((line) => explainer.explainLine(line));
}

/** Explains one line, whatever is on it. Null if the program has no such line. */
export function explainLine(source: string, line: number): LineExplanation | null {
  const explainer = new Explainer(source);
  return line >= 1 && line <= explainer.lineCount ? explainer.explainLine(line) : null;
}

/** One line's explanation as text, the way the spec shows it: the code, a blank line, the sentences. */
export function formatLine({ code, sentences }: LineExplanation): string {
  return (code === "" ? "" : `${code}\n\n`) + sentences.join("\n");
}

/** A whole program's explanations as text: each line's number and code, with its sentences indented below. */
export function formatProgram(lines: LineExplanation[]): string {
  if (lines.length === 0) return "There's no code in this file to explain.";
  return lines
    .map(({ line, code, sentences }) => `Line ${line}: ${code}\n${sentences.join("\n").replace(/^/gm, "  ")}`)
    .join("\n\n");
}

/** What's known about the place a statement is in. */
interface Place {
  /** Whether the last line's value is used: it's what the function, or the `if` in `let x = if …`, gives. */
  gives: boolean;
  inFunction: boolean;
}

class Explainer {
  readonly explained = new Map<number, string[]>();
  private readonly lines: string[];
  private readonly english: English;
  /** Each closing bracket, and the opening one it belongs to, by the closing one's line. */
  private readonly closers = new Map<number, { open: Token; first: boolean }>();
  /** How many brackets are open where each line of code starts. */
  private readonly depths = new Map<number, number>();

  constructor(source: string) {
    const tokens = tokenize(source);
    const program = parse(tokens);
    this.lines = source.replace(/\r?\n$/, "").split(/\r?\n/);
    this.english = new English(this.lines, program);
    this.readBrackets(tokens);
    this.visit(program.statements, { gives: false, inFunction: false });
  }

  get lineCount(): number {
    return this.lines.length;
  }

  explainLine(line: number): LineExplanation {
    const code = this.lines[line - 1].trim();
    return { line, code, sentences: this.explained.get(line) ?? this.explainRest(line, code) };
  }

  /** A line with nothing of its own to say: blank, a comment, a closing bracket or part of something longer. */
  private explainRest(line: number, code: string): string[] {
    const depth = this.depths.get(line);
    // No code starts here and it isn't inside a string, so it can only be one of these two.
    if (depth === undefined)
      return [code === "" ? "This line is blank." : "A comment: a note for people. Tide skips it."];
    const closer = this.closers.get(line);
    if (closer?.first) return [`Closes the ${closer.open.text} from line ${closer.open.line}.`];
    // The nearest line above that isn't inside something deeper.
    const starts = [...this.explained.keys()].filter((start) => start < line && this.depths.get(start)! <= depth);
    const start = Math.max(...starts);
    return [
      `Part of the code that starts on line ${start}:`,
      this.lines[start - 1].trim(),
      "",
      ...this.explained.get(start)!,
    ];
  }

  private readBrackets(tokens: Token[]): void {
    const open: Token[] = [];
    for (const token of tokens) {
      if (token.kind === "newline" || token.kind === "doc" || token.kind === "eof") continue;
      const first = !this.depths.has(token.line);
      if (first) this.depths.set(token.line, open.length);
      // The lines inside a """ string are part of it, even if they look like a comment.
      const lastLine = token.line + token.text.split("\n").length - 1;
      for (let line = token.line + 1; line <= lastLine; line++) this.depths.set(line, open.length);
      if (token.kind !== "op") continue;
      if ("([{".includes(token.text)) open.push(token);
      if (")]}".includes(token.text) && !this.closers.has(token.line)) {
        this.closers.set(token.line, { open: open.at(-1)!, first });
      }
      if (")]}".includes(token.text)) open.pop();
    }
  }

  // -------------------------------------------------------------------------
  // Finding what's on each line
  // -------------------------------------------------------------------------

  /** Notes what a line does. The first thing on a line wins, since its sentences cover the rest of that line. */
  private add(line: number, sentences: () => string[]): void {
    if (!this.explained.has(line)) this.explained.set(line, sentences());
  }

  /** Walks the tree, noting every statement, and every part of one that's on a line of its own. */
  private visit(node: unknown, place: Place): void {
    if (Array.isArray(node)) {
      for (const child of node) this.visit(child, place);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    if ("statements" in node) return this.visitBlock(node as ast.Block, place);
    if (!("kind" in node)) return this.visitChildren(node, place);

    const part = node as ast.Stmt | ast.Expr;
    const value = { ...place, gives: true };
    switch (part.kind) {
      case "Function":
      case "Arrow":
        if (part.kind === "Function") this.add(part.span.line, () => this.sentences(part, place));
        return this.visitChildren(part, { gives: true, inFunction: true });
      case "If":
        this.visit(part.condition, value);
        this.visit(part.then, place);
        if (part.otherwise) {
          const { otherwise } = part;
          this.add(otherwise.span.line, () => this.otherwise(otherwise, place));
          this.visit(otherwise, place);
        }
        return;
      case "Match":
        this.visit(part.value, value);
        for (const matchCase of part.cases) {
          this.add(matchCase.span.line, () => [this.matchCase(part, matchCase, place), ...this.english.takeNotes()]);
          this.visit(matchCase.patterns, value);
          this.visit(matchCase.body, place);
        }
        return;
      case "Else":
        this.visit(part.value, value);
        return this.visit(part.body, place);
      case "Together":
        this.visit(part.loop.iterable, value);
        return this.visit(part.loop.body, value);
      case "Pipe":
        for (const { clause, line } of this.english.steps(part).slice(1)) this.add(line, () => [`Then ${clause}.`]);
        this.english.takeNotes(); // the first line's explanation has them
        return this.visitChildren(part, value);
      case "List":
        this.addParts(part.items, (items) => `In the list: ${this.english.nouns(items)}.`);
        return this.visitChildren(part, value);
      case "Map":
        this.addParts(
          part.entries.map((entry) => entry.key),
          (keys) => {
            const entries = part.entries.filter((entry) => keys.includes(entry.key));
            return `In the map: ${joinWords(entries.map(({ key, value }) => this.english.entry(key, value)))}.`;
          },
        );
        return this.visitChildren(part, value);
      case "Type":
        this.add(part.span.line, () => this.sentences(part, place));
        this.addParts(part.fields, (fields) => `${fields.length > 1 ? "Fields" : "A field"}: ${this.params(fields)}.`);
        return this.visitChildren(part, value);
      case "While":
      case "Repeat":
      case "For":
      case "Test":
        this.add(part.span.line, () => this.sentences(part, place));
        return this.visitChildren(part, { ...place, gives: false });
      case "ExprStmt":
        this.add(part.span.line, () => this.sentences(part, place));
        return this.visit(part.expr, place);
      case "Let":
      case "Assign":
      case "Return":
      case "Break":
      case "Continue":
      case "Assert":
      case "Use":
        this.add(part.span.line, () => this.sentences(part, place));
        return this.visitChildren(part, value);
      default:
        return this.visitChildren(part, value);
    }
  }

  private visitChildren(node: object, place: Place): void {
    for (const child of Object.values(node)) this.visit(child, place);
  }

  private visitBlock(block: ast.Block, place: Place): void {
    block.statements.forEach((statement, i) => {
      this.visit(statement, { ...place, gives: place.gives && i === block.statements.length - 1 });
    });
  }

  /** Notes the items of a list (or a map, or a type's fields) that are on lines of their own, line by line. */
  private addParts<T extends { span: ast.Expr["span"] }>(parts: T[], sentence: (parts: T[]) => string): void {
    for (const { span } of parts) {
      this.add(span.line, () => [
        sentence(parts.filter((part) => part.span.line === span.line)),
        ...this.english.takeNotes(),
      ]);
    }
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  /** What a statement does, a sentence at a time. */
  private sentences(statement: ast.Stmt, place: Place): string[] {
    const { english } = this;
    /** Sentences, then any notes made while writing them (what each {…} is, or a pipeline's steps). */
    const say = (...sentences: string[]) => [...sentences, ...english.takeNotes()];

    switch (statement.kind) {
      case "Let": {
        const { name, mutable, type, value } = statement;
        return [
          ...say(`Creates ${name} and sets it to ${english.noun(value)}.`),
          ...(value.kind === "Together" ? this.together(value, place) : []),
          ...this.failure(value, place),
          ...(type ? [`${name} has to be ${typeName(type)}.`] : []),
          mutable
            ? `${name} can change later, because it's made with var.`
            : `${name} can't change later, because it's made with let.`,
        ];
      }
      case "Assign":
        return [...say(`${capital(this.change(statement))}.`), ...this.failure(statement.value, place)];
      case "ExprStmt":
        return this.expression(statement.expr, place);
      case "While":
        if (statement.condition.kind === "Bool" && statement.condition.value)
          return say(this.rounds(statement.body, "forever, until something like break or return stops it", place));
        return say(
          `As long as ${english.condition(statement.condition)}, ${this.isLong(statement.body) ? "" : "repeats this: "}${this.does(statement.body, place)}${this.isLong(statement.body) ? " again and again" : ""}.`,
        );
      case "Repeat": {
        const { count } = statement;
        if (count.kind !== "Int")
          return say(this.rounds(statement.body, `again and again, this many times: ${english.noun(count)}`, place));
        return say(this.rounds(statement.body, count.value === 1n ? "once" : `${count.value} times`, place));
      }
      case "For":
        return say(...this.loop(statement, place));
      case "Function":
        return this.definition(statement);
      case "Return": {
        const leaves = place.inFunction ? "Leaves the function" : "Ends the program here";
        if (!statement.value) return [`${leaves}.`];
        return [
          ...say(
            `${leaves}${place.inFunction ? " and gives back" : ", after working out"} ${english.noun(statement.value)}.`,
          ),
          ...this.failure(statement.value, place),
        ];
      }
      case "Break":
        return ["Leaves the loop."];
      case "Continue":
        return ["Skips the rest of this round of the loop."];
      case "Type": {
        const fields = statement.fields.length > 0 ? ` with ${this.params(statement.fields)}` : "";
        return say(`Defines a new type of value named ${statement.name}${fields}.`);
      }
      case "Test":
        return [`Defines a test named "${statement.name}". tide test runs it, and tide run skips it.`];
      case "Use":
        return [
          `Uses the code in another file, ${statement.path}.`,
          `What it makes is written with ${statement.name}. in front, like ${statement.name}.something.`,
        ];
      case "Assert":
        return say(`Checks that ${english.condition(statement.condition)}, and stops with an error if not.`);
    }
  }

  /** `x = 2`, `items[1] = 2` or `door.height = 3`. */
  private change({ target, value }: ast.AssignStmt): string {
    const { english } = this;
    if (target.kind !== "Name") return `sets ${english.noun(target)} to ${english.noun(value)}`;
    // `tries = tries + 1` is easier to follow as "adds 1 to tries".
    if (value.kind === "Binary" && value.left.kind === "Name" && value.left.name === target.name) {
      if (value.op === "+") return `adds ${english.nouns([value.right])} to ${target.name}`;
      if (value.op === "-") return `subtracts ${english.nouns([value.right])} from ${target.name}`;
    }
    return `changes ${target.name} to ${english.noun(value)}`;
  }

  /** A line that's just an expression, like a call. */
  private expression(e: ast.Expr, place: Place): string[] {
    const { english } = this;
    if (e.kind === "If") return this.choice(e, place);
    if (e.kind === "Match") {
      return [
        `Finds the first case that fits ${english.noun(e.value)}, and uses only that one.`,
        ...english.takeNotes(),
      ];
    }
    if (e.kind === "Together") {
      return this.together(e, place);
    }
    const back = place.gives ? " and gives back the result" : "";
    if (e.kind === "Else") return [...this.expression(e.value, place), ...this.failure(e, place)];
    if (english.hasSteps(e)) {
      const steps = capital(joinSteps(english.steps(e)));
      return [`${steps}${back}.`, ...english.takeNotes()];
    }
    const action = english.action(e);
    const sentence = action
      ? `${capital(action)}${action.startsWith("calls ") ? back : ""}.`
      : `${place.gives ? "Gives back" : "Works out"} ${english.noun(e)}.`;
    return [sentence, ...english.takeNotes()];
  }

  private together({ loop }: ast.TogetherExpr, place: Place): string[] {
    const sentences = this.loop(loop, { ...place, gives: true });
    return [...sentences, "All the rounds run at the same time.", ...this.english.takeNotes()];
  }

  private definition({ name, params, returns, body }: ast.FunctionStmt): string[] {
    const { english } = this;
    const takes = params.length > 0 ? this.params(params) : "no values";
    const gives = returns ? ` and gives back ${typeName(returns)}` : "";
    const defines = `Defines a function named ${name} that takes ${takes}${gives}.`;
    const only = onlyExpression(body);
    if (this.isLong(body) || !only) return [defines, ...english.takeNotes(), "Its code runs each time it's called."];

    if (english.hasSteps(only)) {
      const steps = english.steps(only, params.length === 1 ? params[0].name : undefined);
      const sums = /^adds .* together$/.test(steps.at(-1)!.clause);
      return [defines, `It ${joinSteps(steps)} and returns the ${sums ? "sum" : "result"}.`, ...english.takeNotes()];
    }
    const action = english.action(only);
    const does = only.kind === "If" ? null : action;
    return [
      defines,
      does && !does.startsWith("calls ") ? `It ${does}.` : `It returns ${english.noun(only)}.`,
      ...english.takeNotes(),
      ...this.failure(only, { gives: true, inFunction: true }),
    ];
  }

  private params(params: ast.Param[]): string {
    return joinWords(
      params.map(({ name, type, default: fallback }) => {
        const details = [
          ...(type ? [typeName(type)] : []),
          ...(fallback ? [`${this.english.noun(fallback)} if left out`] : []),
        ];
        return details.length > 0 ? `${name} (${details.join(", ")})` : name;
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Blocks
  // -------------------------------------------------------------------------

  /** Whether a block takes several lines, which then have their own explanations. */
  private isLong(block: ast.Block): boolean {
    const written = this.lines[block.span.line - 1].slice(block.span.column - 1);
    return written.startsWith("{") && !written.slice(0, block.span.length).trimEnd().endsWith("}");
  }

  /** What a block does, to finish a sentence: itself if it's short, or a pointer to the lines inside. */
  private does(block: ast.Block, place: Place): string {
    const [only] = block.statements;
    if (only === undefined) return "does nothing";
    if (this.isLong(block)) return `runs ${CODE_INSIDE}`;
    const [sentence, ...rest] = this.sentences(only, place);
    return [sentence[0].toLowerCase() + sentence.slice(1), ...rest].join(" ").replace(/\.$/, "");
  }

  private choice(e: ast.IfExpr, place: Place): string[] {
    const { english } = this;
    const sentences = [`If ${english.condition(e.condition)}, ${this.does(e.then, place)}.`, ...english.takeNotes()];
    if (e.otherwise && e.otherwise.span.line === e.span.line) sentences.push(...this.otherwise(e.otherwise, place));
    return sentences;
  }

  private otherwise(block: ast.Block, place: Place): string[] {
    const only = onlyExpression(block);
    if (only?.kind === "If" && !this.startsWithBrace(block)) {
      const [first, ...rest] = this.choice(only, place);
      return [`Otherwise, i${first.slice(1)}`, ...rest];
    }
    return [`Otherwise, ${this.does(block, place)}.`];
  }

  private startsWithBrace({ span }: ast.Block): boolean {
    return this.lines[span.line - 1][span.column - 1] === "{";
  }

  private matchCase(match: ast.MatchExpr, { patterns, body }: ast.MatchCase, place: Place): string {
    const { english } = this;
    const does = this.does(body, place);
    if (patterns.some((pattern) => pattern.kind === "Wildcard")) return `If no case above fits, ${does}.`;
    const fits = patterns.map((pattern) => english.pattern(pattern, patterns.length > 1));
    const either = fits.length < 2 ? fits[0] : `${fits.slice(0, -1).join(", ")} or ${fits.at(-1)}`;
    return `If ${english.noun(match.value)} is ${either}, ${does}.`;
  }

  /** "Runs the code inside { } 3 times.", or for a body on the same line, "Does this 3 times: shows …". */
  private rounds(body: ast.Block, howOften: string, place: Place): string {
    if (this.isLong(body)) return `Runs ${CODE_INSIDE} ${howOften}.`;
    return `Does this ${howOften}: ${this.does(body, place)}.`;
  }

  private loop({ item, position, iterable, body }: ast.ForStmt, place: Place): string[] {
    const { english } = this;
    const kind = english.kindOf(iterable);
    if (iterable.kind === "Range") {
      const over = `once for each number from ${english.range(iterable)}`;
      const count = position ? `, and ${position} counts the rounds: 1, 2, 3 and so on` : "";
      return [this.rounds(body, over, place), `Each time, ${item} is the next number${count}.`];
    }
    const over = `once for each ${kind === "Map" ? "key" : "item"} in ${english.noun(iterable)}`;
    const first = this.rounds(body, over, place);
    if (kind === "Map")
      return [first, `Each time, ${item} is the next key${position ? ` and ${position} is its value` : ""}.`];
    return [
      first,
      `Each time, ${item} is the next item${position ? ` and ${position} is its position: 1, 2, 3 and so on` : ""}.`,
      // Only running the program would tell, so say what happens either way.
      ...(kind === null
        ? [`(If it's a map, ${item} is the next key${position ? ` and ${position} is its value` : ""}.)`]
        : []),
    ];
  }

  /** The `else err { … }` after a value that might fail. */
  private failure(e: ast.Expr, place: Place): string[] {
    if (e.kind !== "Else") return [];
    const only = onlyExpression(e.body);
    const instead =
      only && !this.isLong(e.body) && this.english.action(only) === null
        ? `uses ${this.english.noun(only)} instead`
        : `${this.does(e.body, place)} instead`;
    return [`If that fails, ${instead}${e.name ? `, with the error in ${e.name}` : ""}.`, ...this.english.takeNotes()];
  }
}

/** "an Int", "a List of Ints", "a Map of Strings to Ints", "a String or none" */
function typeName({ name, of, optional }: ast.TypeAnnotation): string {
  const held = of.length > 0 ? ` of ${of.map(typeNames).join(" to ")}` : "";
  return withArticle(name) + held + (optional ? " or none" : "");
}

/** Several of a type: "Ints", "Lists of Ints", "Strings (or none)" */
function typeNames({ name, of, optional }: ast.TypeAnnotation): string {
  const held = of.length > 0 ? ` of ${of.map(typeNames).join(" to ")}` : "";
  return `${name}s${held}${optional ? " (or none)" : ""}`;
}

function capital(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}
