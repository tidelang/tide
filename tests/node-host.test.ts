// The terminal host, driven through in-memory streams instead of a real
// keyboard and screen.
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { NodeHost } from "../hosts/node.js";

/** A host wired to fake stdin/stdout, plus a way to read what it wrote. */
function fakeTerminal(lines: string[]) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  let written = "";
  stdout.on("data", (chunk) => (written += chunk));
  stdin.end(lines.map((line) => line + "\n").join(""));
  return { host: new NodeHost(stdin, stdout), written: () => written };
}

describe("NodeHost", () => {
  it("prints each value on its own line", () => {
    const { host, written } = fakeTerminal([]);
    host.print("hello");
    host.print("world");
    expect(written()).toBe("hello\nworld\n");
  });

  it("shows the prompt and reads lines in order, then null at the end", async () => {
    const { host, written } = fakeTerminal(["Ana", "42"]);
    expect(await host.input("Name? ")).toBe("Ana");
    expect(await host.readLine("> ")).toBe("42");
    expect(await host.readLine("> ")).toBeNull();
    expect(written()).toBe("Name? > > ");
    host.close();
  });

  it("can be closed before reading anything, and closed twice", () => {
    const { host } = fakeTerminal([]);
    host.close();
    host.close();
  });

  it("uses the real terminal by default", () => {
    // Constructing it touches nothing until it's used.
    const host = new NodeHost();
    host.close();
  });
});
