// The terminal host, driven through in-memory streams instead of a real
// keyboard and screen.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NodeHost } from "../hosts/node.js";
import { NodeFiles } from "../hosts/node-files.js";
import { isPrivate, notAllowed, requirePublic } from "../hosts/node-web.js";
import { shown } from "../hosts/terminal.js";
import { NO_CONNECTION, fetchPage, sleep } from "../hosts/web.js";
import { run } from "../src/index.js";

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
    for (const code of ["EPIPE", "ENOTCONN"]) {
      exit.mockClear();
      new NodeHost(new PassThrough(), brokenOutput(code, "now")).print("hello");
      expect(exit, code).toHaveBeenCalledWith(141);
    }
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
      const sendTo = { "/moved": "/hello", "/circle": "/circle", "/inside": "http://127.0.0.1:1/" }[request.url!];
      if (sendTo) return response.writeHead(302, { location: sendTo }).end("Moved");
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
    const host = new NodeHost(new PassThrough(), new PassThrough(), new NodeFiles(), [], true);
    await host.wait(1);
    expect(await host.fetch(`${base}/hello`)).toEqual({ status: 200, text: "Hello!" });
  });

  it("checks every address a page sends it on to", async () => {
    const seen: string[] = [];
    const check = async (url: URL) => {
      seen.push(url.href);
      if (url.port === "1") throw notAllowed("no");
    };
    const get = (path: string) => fetchPage(base + path, 5000, NO_CONNECTION, check);
    expect(await get("/moved")).toEqual({ status: 200, text: "Hello!" });
    expect(seen).toEqual([`${base}/moved`, `${base}/hello`]);
    expect((await get("/nothing")).status).toBe(404);
    await expect(get("/inside")).rejects.toMatchObject({ message: "no", blocked: true });
    seen.length = 0;
    await expect(get("/circle")).rejects.toBe(NO_CONNECTION);
    expect(seen).toHaveLength(21);
  });

  it("refuses this computer and its network, however the address is written", async () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0"]) {
      expect(isPrivate(address), address).toBe(true);
      expect(isPrivate(`::ffff:${address}`), `::ffff:${address}`).toBe(true);
    }
    for (const address of ["::1", "::", "fd00::1", "fe80::1"]) expect(isPrivate(address), address).toBe(true);
    for (const address of ["1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) {
      expect(isPrivate(address), address).toBe(false);
    }
    // 2130706433 is 127.0.0.1 written as one number.
    for (const url of ["http://localhost/", "http://127.0.0.1/", "http://2130706433/", "http://[::1]:80/"]) {
      await expect(requirePublic(new URL(url)), url).rejects.toMatchObject({ blocked: true });
    }
    await requirePublic(new URL("http://1.1.1.1/"));
    await expect(fakeTerminal([]).host.fetch(`${base}/hello`)).rejects.toMatchObject({ blocked: true });
  });

  /** Runs a program that may use one new folder, and gives its output or error. */
  async function inFolder(source: string, allowWeb = false): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), "tide-web-"));
    await writeFile(join(folder, "a.txt"), "private");
    await writeFile(join(folder, "code.tide"), 'look() = read_file("a.txt")');
    const stdout = new PassThrough();
    let written = "";
    stdout.on("data", (chunk) => (written += chunk));
    const host = new NodeHost(new PassThrough(), stdout, new NodeFiles(folder), [], allowWeb);
    const result = await run(source, { host });
    await rm(folder, { recursive: true });
    return written + (result.ok ? "" : result.message);
  }

  it("closes the web to a program that has looked at files, and else can't hide it", async () => {
    for (const look of [
      'read_file("a.txt")',
      "list_folder()",
      'read_file("b.txt") else { }',
      'rename_file("b.txt", "c.txt") else { }',
      'delete_file("b.txt") else { }',
      'write_file("a.txt/b", "x") else { }',
      // The write in the other task succeeds later, and mustn't make Tide forget the read.
      'let t = start write_file("b.txt", "x")\nread_file("a.txt")\nt.result',
    ]) {
      const output = await inFolder(`${look}\nfetch("${base}/hello") else { }\nprint("sent")`);
      expect(output, look).toContain("Error E230");
      expect(output, look).toContain("this program has looked at your files");
      expect(output, look).toContain("tide run --allow-web <file.tide>");
      expect(output, look).not.toContain("sent");
    }
  });

  it("stays open to a program in several files, until one of them looks at a file", async () => {
    // Past the check for files, only the private address of this test's server stops it.
    const web = `fetch("${base}/hello")`;
    expect(await inFolder(`use "./code.tide"\n${web}`)).toContain("it's on your own computer or network");
    expect(await inFolder(`use "./code.tide"\ncode.look()\n${web}`)).toContain("this program has looked at your files");
  });

  it("allows both with --allow-web, and a web page saved to a file without it", async () => {
    const both = `read_file("a.txt")\nprint(fetch("${base}/hello").text)`;
    expect(await inFolder(both, true)).toBe("Hello!\n");
    // Not "looked at your files": writing alone leaves the web open, so only the private address stops this.
    const save = await inFolder(`write_file("b.txt", "x")\nfetch("${base}/hello")`);
    expect(save).toContain("it's on your own computer or network");
  });
});

describe("text that could fool a terminal", () => {
  it("loses its hidden codes in a terminal, and nowhere else", () => {
    const text = "\x1b[31mred\x07\r\x9b2J\ttab\nπ👋🏽";
    expect(shown(text, { isTTY: true })).toBe("\uFFFD[31mred\uFFFD\uFFFD\uFFFD2J\ttab\nπ👋🏽");
    expect(shown(text, {})).toBe(text);
  });

  it("is cleaned by print and input", async () => {
    const stdin = new PassThrough();
    const stdout = Object.assign(new PassThrough(), { isTTY: true });
    let written = "";
    stdout.on("data", (chunk) => (written += chunk));
    stdin.end("Ana\n");
    const host = new NodeHost(stdin, stdout);
    host.print("\x1b[2J");
    await host.input("\x1b[2J? ");
    host.close();
    expect(written).toContain("\uFFFD[2J\n\uFFFD[2J? ");
    expect(written).not.toContain("\x1b[2J");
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
