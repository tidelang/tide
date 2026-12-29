// The browser host (hosts/browser.ts), driven the way Tidepool's worker
// drives it: messages in, messages out, no browser needed.
import { describe, expect, it } from "vitest";
import { WorkerHost, programFromFragment, shareFragment, type ToPage } from "../hosts/browser.js";

/** A WorkerHost plus everything it has sent to the page. */
function makeHost() {
  const sent: ToPage[] = [];
  return { host: new WorkerHost((message) => sent.push(message)), sent };
}

/** Waits until the host has sent a message matching `done`. */
async function until(sent: ToPage[], done: (message: ToPage) => boolean): Promise<void> {
  while (!sent.some(done)) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("WorkerHost", () => {
  it("sends each printed line, then done", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: 'print("Hi")\nprint(7 / 2)' });
    expect(sent).toEqual([
      { type: "print", text: "Hi" },
      { type: "print", text: "3.5" },
      { type: "done", ok: true },
    ]);
  });

  it("sends the friendly error message when the program stops with one", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: "print(totl)" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: "done", ok: false });
    const message = (sent[0] as { message: string }).message;
    expect(message).toContain("Error E201 on line 1, column 7 in main.tide");
    expect(message).toContain("Unknown name 'totl'.");
  });

  it("asks the page for input and carries on with the answer", async () => {
    const { host, sent } = makeHost();
    const running = host.receive({ type: "run", source: 'let name = input("Name? ")\nprint("Hi, {name}!")' });
    await until(sent, (m) => m.type === "input");
    expect(sent).toEqual([{ type: "input", prompt: "Name? " }]);

    await host.receive({ type: "answer", text: "Sam" });
    await running;
    expect(sent.slice(1)).toEqual([
      { type: "print", text: "Hi, Sam!" },
      { type: "done", ok: true },
    ]);
  });

  it("treats a null answer as the end of the input", async () => {
    const { host, sent } = makeHost();
    const running = host.receive({ type: "run", source: 'print(input("? "))' });
    await until(sent, (m) => m.type === "input");
    await host.receive({ type: "answer", text: null });
    await running;
    expect(sent.at(-1)).toMatchObject({ type: "done", ok: false });
    expect((sent.at(-1) as { message: string }).message).toContain("input() found no more input to read.");
  });

  it("ignores an answer when nothing is waiting for one", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "answer", text: "early" });
    await host.receive({ type: "run", source: "print(1)" });
    expect(sent).toEqual([
      { type: "print", text: "1" },
      { type: "done", ok: true },
    ]);
  });
});

describe("share links", () => {
  it("round-trips a program, including text beyond ASCII", () => {
    const program = 'let wave = "🌊 olá"\nprint("{wave} + 1 / 2")\n';
    const fragment = shareFragment(program);
    expect(fragment).toMatch(/^#code=[A-Za-z0-9_-]+$/); // safe in an address, no padding
    expect(programFromFragment(fragment)).toBe(program);
  });

  it("round-trips a long program", () => {
    const program = 'print("x")\n'.repeat(20_000);
    expect(programFromFragment(shareFragment(program))).toBe(program);
  });

  it("uses - and _ where base64 would use + and /", () => {
    // In plain base64 this is "PDw/Pz8+Pj4=": it has a /, a + and padding.
    const program = "<<???>>>";
    const fragment = shareFragment(program);
    expect(fragment).toBe("#code=PDw_Pz8-Pj4");
    expect(programFromFragment(fragment)).toBe(program);
  });

  it("gives null for an address without a program, or a damaged one", () => {
    expect(programFromFragment("")).toBeNull();
    expect(programFromFragment("#intro")).toBeNull();
    expect(programFromFragment("#code=%%%")).toBeNull(); // not base64
    expect(programFromFragment("#code=_w")).toBeNull(); // the byte 0xFF alone isn't valid UTF-8
  });
});

describe("WorkerHost tests and tasks", () => {
  it("runs the test blocks when asked, and sends the report", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: 'print("hi")\ntest "a" {\n  assert 1 == 1\n}', tests: true });
    expect(sent).toEqual([
      { type: "print", text: "hi" },
      { type: "done", ok: true, report: '✅ "a"\n\nThe test passes.', passed: true },
    ]);
  });

  it("sends the program's error instead of a report when it stops", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: 'print(nope)\ntest "a" {\n  assert true\n}', tests: true });
    expect(sent[0]).toMatchObject({ type: "done", ok: false });
  });

  it("reads the real clock", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: "print(now().year)" });
    const [year] = sent.flatMap((message) => (message.type === "print" ? [Number(message.text)] : []));
    expect(Math.abs(year - new Date().getFullYear())).toBeLessThanOrEqual(1);
  });

  it("rolls real dice", async () => {
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: "for i in 1 to 100 { print(random(1 to 1_000)) }" });
    const rolls = sent.flatMap((message) => (message.type === "print" ? [Number(message.text)] : []));
    expect(rolls).toHaveLength(100);
    expect(rolls.every((roll) => roll >= 1 && roll <= 1_000)).toBe(true);
    expect(new Set(rolls).size).toBeGreaterThan(1);
  });

  it("waits and fetches for real", async () => {
    const { host } = makeHost();
    await host.wait(1);
    await expect(host.fetch("http://127.0.0.1:1/")).rejects.toThrow("no connection");
  });

  it("explains that a browser can only fetch sites that allow it", async () => {
    // A browser gives the same error for "no connection" and "this site
    // doesn't let other pages read it", so the message names both.
    const { host, sent } = makeHost();
    await host.receive({ type: "run", source: 'fetch("http://127.0.0.1:1/")' });
    const message = (sent[0] as { message: string }).message;
    expect(message).toContain(
      "fetch couldn't reach http://127.0.0.1:1/: the site doesn't let pages in a browser read it, or there's no connection.",
    );
    expect(message).toContain(
      "Hint: This page runs Tide in your browser, which can only fetch sites that allow it. tide run, in a terminal, can fetch any public site.",
    );
  });
});
