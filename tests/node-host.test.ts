// The terminal host, driven through in-memory streams instead of a real
// keyboard and screen.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough, Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NodeHost } from "../hosts/node.js";
import { fetchPage, sleep } from "../hosts/web.js";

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

describe("output nobody can read", () => {
  /** A stdout whose writes fail with `code`, right away or a moment later. */
  function brokenOutput(code: string, when: "now" | "later") {
    const fail = (done: (error: Error) => void) => done(Object.assign(new Error(`write ${code}`), { code }));
    return new Writable({
      write: (_chunk, _encoding, done) => (when === "now" ? fail(done) : setImmediate(() => fail(done))),
    });
  }

  it("stops the program as soon as a print has no reader", () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    new NodeHost(new PassThrough(), brokenOutput("EPIPE", "now")).print("hello");
    expect(exit).toHaveBeenCalledWith(141);
    exit.mockRestore();
  });

  it("stops the program when the system only says so later", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const stdout = brokenOutput("EPIPE", "later");
    new NodeHost(new PassThrough(), stdout).print("hello");
    expect(exit).not.toHaveBeenCalled();
    await new Promise((resolve) => stdout.once("close", resolve));
    expect(exit).toHaveBeenCalledWith(141);
    exit.mockRestore();
  });

  it("doesn't hide any other problem, like a full disk", () => {
    const stdout = brokenOutput("ENOSPC", "now");
    const host = new NodeHost(new PassThrough(), stdout);
    stdout.removeAllListeners("error").on("error", () => {}); // it would be thrown a second time, outside this test
    expect(() => host.print("hello")).toThrow("write ENOSPC");
  });
});

describe("waiting and web requests (hosts/web.ts)", () => {
  // A real web server on this computer, so fetch is tested without the internet.
  let server: Server;
  let base = "";
  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === "/slow") return; // never answers
      response.statusCode = request.url === "/hello" ? 200 : 404;
      response.end(request.url === "/hello" ? "Hello!" : "Not found");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("waits about as long as it's asked to", async () => {
    const before = Date.now();
    await sleep(30);
    expect(Date.now() - before).toBeGreaterThanOrEqual(25);
  });

  it("gets a page's status and text, even for a page that isn't there", async () => {
    expect(await fetchPage(`${base}/hello`)).toEqual({ status: 200, text: "Hello!" });
    expect(await fetchPage(`${base}/nothing`)).toEqual({ status: 404, text: "Not found" });
  });

  it("explains no answer: nothing listening, or too slow", async () => {
    // Port 1 on this computer has nothing listening, so the connection is refused.
    await expect(fetchPage("http://127.0.0.1:1/")).rejects.toThrow("no connection, or the address doesn't exist");
    await expect(fetchPage(`${base}/slow`, 50)).rejects.toThrow("no answer after 0.05 seconds");
  });

  it("is what the terminal host uses", async () => {
    const { host } = fakeTerminal([]);
    await host.wait(1);
    expect(await host.fetch(`${base}/hello`)).toEqual({ status: 200, text: "Hello!" });
  });
});

describe("NodeHost.random", () => {
  it("gives fractions from 0 up to 1, not always the same", () => {
    const host = new NodeHost();
    const rolls = Array.from({ length: 100 }, () => host.random());
    expect(rolls.every((roll) => roll >= 0 && roll < 1)).toBe(true);
    expect(new Set(rolls).size).toBeGreaterThan(1);
  });
});
