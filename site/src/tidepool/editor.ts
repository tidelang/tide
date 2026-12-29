// The code editor that Tidepool and the Tour's examples share.
//
// It colours code as you type with two layers: a <pre> with the coloured
// code, and on top of it the real text box, whose text is invisible. You
// type into the box and see the colours through it. This keeps the two
// scrolled together, and the line numbers beside them if there are any.
// Their styles are in components/EditorStyles.astro.
import { highlight } from "../../../src/highlight.js";

export interface EditorParts {
  code: HTMLTextAreaElement;
  layer: HTMLElement;
  /** Where the line numbers go. Without it, the text box is always as tall as its code. */
  numbers?: HTMLElement;
  /** What Ctrl+Enter (⌘+Enter on a Mac) does. */
  onRun: () => void;
}

export class Editor {
  private readonly code: HTMLTextAreaElement;
  private readonly layer: HTMLElement;
  private readonly numbers: HTMLElement | undefined;

  constructor({ code, layer, numbers, onRun }: EditorParts) {
    this.code = code;
    this.layer = layer;
    this.numbers = numbers;
    code.addEventListener("input", () => this.paint());
    code.addEventListener("scroll", () => this.follow());
    code.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        onRun();
      }
    });
    if (numbers) {
      // Moving the cursor or selecting, by mouse, keyboard or touch. Firefox
      // and Safari send this to the text box, and Chrome to the document.
      const mark = () => this.markCurrentLines(numbers);
      document.addEventListener("selectionchange", mark);
      code.addEventListener("selectionchange", mark);
    }
    // The layer covers the text box's inside, minus any scroll bars, so both
    // can scroll the same distance. This keeps it that size when the box is
    // resized or a scroll bar appears.
    new ResizeObserver(() => {
      layer.style.width = `${code.clientWidth}px`;
      layer.style.height = `${code.clientHeight}px`;
      if (numbers) numbers.style.height = `${code.clientHeight}px`;
      this.follow();
    }).observe(code);
  }

  get text(): string {
    return this.code.value;
  }

  /** Puts a new program in the editor, scrolled to its start. */
  set text(text: string) {
    this.code.value = text;
    this.code.setSelectionRange(0, 0);
    this.code.scrollTop = 0;
    this.code.scrollLeft = 0;
    this.paint();
  }

  /** The numbers of the first and last lines that are selected, or of the cursor's line twice. */
  get selectedLines(): [number, number] {
    return [this.lineAt(this.code.selectionStart), this.lineAt(this.code.selectionEnd)];
  }

  /** The number of the line that a position in the code is on. */
  private lineAt(position: number): number {
    return this.code.value.slice(0, position).split("\n").length;
  }

  /** Redraws the coloured layer from what's in the text box. */
  private paint(): void {
    const pieces = document.createDocumentFragment();
    for (const piece of highlight(this.code.value)) {
      if (piece.kind === "plain") {
        pieces.append(piece.text);
      } else {
        const span = document.createElement("span");
        span.className = `tk-${piece.kind}`;
        span.textContent = piece.text;
        pieces.append(span);
      }
    }
    // A <pre> gives an empty last line no height. This space gives it one,
    // so the layer can scroll exactly as far as the text box.
    pieces.append(" ");
    this.layer.replaceChildren(pieces);
    const count = this.lineAt(this.code.value.length);
    if (this.numbers) this.paintNumbers(this.numbers, count);
    else this.code.rows = count;
    this.follow();
  }

  /** One number per line of code. They only change when the number of lines does. */
  private paintNumbers(numbers: HTMLElement, count: number): void {
    while (numbers.childElementCount > count) numbers.lastElementChild!.remove();
    while (numbers.childElementCount < count) {
      const number = document.createElement("div");
      number.textContent = String(numbers.childElementCount + 1);
      numbers.append(number);
    }
    this.markCurrentLines(numbers);
  }

  /** Brightens the numbers of the lines Explain would explain: the cursor's, or the selected ones. */
  private markCurrentLines(numbers: HTMLElement): void {
    const [first, last] = this.selectedLines;
    [...numbers.children].forEach((number, i) => number.classList.toggle("current", i + 1 >= first && i + 1 <= last));
  }

  /** Scrolls the coloured layer and the line numbers to wherever the text box is scrolled. */
  private follow(): void {
    this.layer.scrollTop = this.code.scrollTop;
    this.layer.scrollLeft = this.code.scrollLeft;
    if (this.numbers) this.numbers.scrollTop = this.code.scrollTop;
  }
}
