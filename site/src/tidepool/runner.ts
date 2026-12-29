// Runs programs for Tidepool and the Tour's examples, and shows what they
// print. Each run gets a new Web Worker (worker.ts), so a loop that never
// ends can't freeze the page, and stopping a program simply ends its worker.
// hosts/browser.ts defines the messages the page and the worker send each
// other. Only its types are used here: importing anything else from it
// would load the whole interpreter with the page, instead of on the first run.
import type { ToPage, ToWorker } from "../../../hosts/browser.js";

/** A program that prints forever is stopped after this many lines, so the page stays responsive. */
const MAX_LINES = 5_000;

/** Where the error-code pages live: the site's base address, then errors/. */
const ERRORS_PAGE = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/errors/`;

/** The parts of the page that a running program uses. */
export interface RunnerParts {
  output: HTMLElement;
  /** Says "Running…", "Tests pass" and so on. */
  status: HTMLElement;
  stopButton: HTMLButtonElement;
  /** Shown while the program waits for an answer to `input()`. */
  inputForm: HTMLFormElement;
  prompt: HTMLElement;
  answer: HTMLInputElement;
  /** Called when a challenge passes all of its tests. */
  onSolved?: () => void;
}

export class Runner {
  private worker: Worker | null = null;
  private lines = 0;
  private checking = false;

  // A program can print thousands of lines a second. Adding each one to the
  // page separately would freeze it, so lines wait in `pending` and are
  // added together once per frame (about 60 times a second).
  private pending = document.createDocumentFragment();
  private flushScheduled = false;

  constructor(private readonly parts: RunnerParts) {
    const { inputForm, prompt, answer, status, stopButton } = parts;
    inputForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.write(prompt.textContent + answer.value, "echo");
      inputForm.hidden = true;
      status.textContent = "Running…";
      this.send({ type: "answer", text: answer.value });
    });
    stopButton.addEventListener("click", () => {
      this.finish();
      this.write("Stopped.", "note");
    });
  }

  /** Runs a program; with `tests`, its test blocks too, like `tide test`. */
  run(source: string, tests = false): void {
    this.start({ type: "run", source, tests });
  }

  /** Checks a challenge: runs the learner's code, then the challenge's own tests. */
  check(source: string, tests: string): void {
    this.start({ type: "check", source, tests });
  }

  private start(message: ToWorker): void {
    this.checking = message.type === "check";
    this.finish();
    this.clear();
    this.lines = 0;
    const current = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker = current;
    // Messages can still arrive from a worker that was just stopped; only
    // the current one counts.
    current.addEventListener("message", (event: MessageEvent<ToPage>) => {
      if (this.worker === current) this.receive(event.data);
    });
    current.addEventListener("error", () => {
      if (this.worker !== current) return;
      this.write("Something went wrong on this page, and the program couldn't run. Try reloading the page.", "error");
      this.finish();
    });
    this.parts.stopButton.disabled = false;
    this.parts.status.textContent = "Running…";
    this.send(message);
  }

  /** Ends the program, if one is running. */
  finish(note = ""): void {
    this.worker?.terminate();
    this.worker = null;
    this.parts.inputForm.hidden = true;
    this.parts.stopButton.disabled = true;
    this.parts.status.textContent = note;
  }

  /** Empties the output. */
  clear(): void {
    this.parts.output.replaceChildren();
    this.pending = document.createDocumentFragment();
  }

  /** Adds a line to the output. Always as text, never as HTML: a program's output is just text. */
  write(text: string, kind?: "error" | "note" | "echo"): void {
    if (kind) {
      const line = document.createElement("span");
      line.append(kind === "error" ? withCodeLinks(text + "\n") : text + "\n");
      line.className = kind;
      this.pending.append(line);
    } else {
      this.pending.append(text + "\n");
    }
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      requestAnimationFrame(() => this.flush());
    }
  }

  private flush(): void {
    const { output } = this.parts;
    this.flushScheduled = false;
    output.append(this.pending);
    this.pending = document.createDocumentFragment();
    // Follow what's being printed, except in a challenge's report, which reads from the top.
    if (!this.checking) output.scrollTop = output.scrollHeight;
  }

  private send(message: ToWorker): void {
    this.worker?.postMessage(message);
  }

  private receive(message: ToPage): void {
    if (message.type === "print") {
      this.lines++;
      if (this.lines > MAX_LINES) {
        this.finish();
        this.write(`Stopped after ${MAX_LINES.toLocaleString("en")} lines of output.`, "note");
      } else {
        this.write(message.text);
      }
    } else if (message.type === "input") {
      const { prompt, answer, inputForm, status } = this.parts;
      prompt.textContent = message.prompt;
      answer.value = "";
      inputForm.hidden = false;
      status.textContent = "Waiting for your answer";
      answer.focus();
    } else if (!message.ok) {
      this.write(message.message, "error");
      this.finish();
    } else if (message.report !== undefined) {
      // A failing test's lines (its ❌ line and the indented error under
      // it, blank lines included) are shown like an error; passing tests
      // and the count are plain.
      let failing = false;
      for (const line of message.report.split("\n")) {
        if (line.startsWith("❌")) failing = true;
        else if (line !== "" && !line.startsWith("   ")) failing = false;
        this.write(line, failing ? "error" : undefined);
      }
      if (message.passed && this.checking) {
        this.finish("Solved!");
        this.parts.onSolved?.();
      } else {
        this.finish(message.passed ? "Tests pass" : this.checking ? "Not yet" : "Tests didn't all pass");
      }
    } else {
      this.finish();
    }
  }
}

/**
 * Error text, with each error code (in "Error E201 on line …" and "More:
 * tide explain E201") made a link to that code's page.
 */
function withCodeLinks(text: string): DocumentFragment {
  const pieces = document.createDocumentFragment();
  let last = 0;
  for (const match of text.matchAll(/(?<=Error |tide explain )E[123]\d\d\b/g)) {
    pieces.append(text.slice(last, match.index));
    const link = document.createElement("a");
    link.href = ERRORS_PAGE + match[0].toLowerCase() + "/";
    link.target = "_blank";
    link.textContent = match[0];
    pieces.append(link);
    last = match.index + match[0].length;
  }
  pieces.append(text.slice(last));
  return pieces;
}
