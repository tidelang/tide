// Runs Tidepool in a real browser and checks that it works there.
//
//   npm run browser:check
//
// The tests in tests/ run Tidepool's code in Node, which is quick but can't
// notice a browser that behaves differently. This opens the finished site in
// Chrome (without a window), presses the real buttons, and compares every
// example with its .out file. Then it tries what comes from the browser
// itself: the clock, chance, waiting, web requests, and stopping a program.
//
// It needs no package: Chrome takes orders over a WebSocket (the "Chrome
// DevTools Protocol"), and Node has one built in. Chrome gets a new, empty
// profile, so it never sees your bookmarks, logins or open tabs. It needs
// the internet, since some examples fetch pages from the live docs site.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { EXAMPLES_DIR, listExamples } from "../tests/run.js";

const SITE = fileURLToPath(new URL("../site/dist/", import.meta.url));

/** Where Chrome usually is. Set CHROME to use another one (Edge works too: it's built from the same code). */
const BROWSERS = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];

/** The time zone Chrome is told it's in: one with a half hour, which is easy to get wrong. */
const TIME_ZONE = "Asia/Kolkata";

/** More zones, each checked in a Chrome of its own: what 12:00 UTC is there in January and in July, and a skipped time. */
const OTHER_ZONES = new Map([
  ["America/New_York", "2026-01-15 07:00:00\n2026-07-15 08:00:00\n2026-03-08 03:30:00\nAmerica/New_York\n"],
  ["Australia/Sydney", "2026-01-15 23:00:00\n2026-07-15 22:00:00\n2026-03-08 02:30:00\nAustralia/Sydney\n"],
  ["Pacific/Kiritimati", "2026-01-16 02:00:00\n2026-07-16 02:00:00\n2026-03-08 02:30:00\nPacific/Kiritimati\n"],
]);
const ZONE_PROGRAM = `print(datetime("2026-01-15T12:00:00Z"))
print(datetime("2026-07-15T12:00:00Z"))
print(datetime("2026-03-08 02:30"))
print(now().zone)`;

/** How long one program may take before it counts as stuck. */
const PATIENCE_MS = 20_000;

/** Examples whose output depends on chance, which the tests fix and a browser doesn't. */
const BY_CHANCE = ["random.tide", "guess.tide"];

/** Tidepool explains a site it can't reach in its own words (see hosts/browser.ts). */
const UNREACHABLE = "no connection, or the address doesn't exist";
const UNREACHABLE_HERE = "the site doesn't let pages in a browser read it, or there's no connection";

// ---------------------------------------------------------------------------
// Two small web servers: the site, and another site to fetch from
// ---------------------------------------------------------------------------

const TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".svg", "image/svg+xml"],
]);

const serveSite: RequestListener = (request, response) => {
  const { pathname } = new URL(request.url!, "http://site");
  const path = normalize(decodeURIComponent(pathname.replace(/^\/tide\//, "")));
  readFile(join(SITE, pathname.endsWith("/") ? join(path, "index.html") : path)).then(
    (body) => response.setHeader("content-type", TYPES.get(extname(path) || ".html") ?? "text/plain").end(body),
    () => response.writeHead(404).end(),
  );
};

/** A browser only lets a page read another site that says it may, with this header. "/private" doesn't. */
const serveOther: RequestListener = (request, response) => {
  if (request.url !== "/private") response.setHeader("access-control-allow-origin", "*");
  if (request.url === "/moved") response.writeHead(302, { location: "/hello" }).end();
  else if (request.url === "/missing") response.writeHead(404).end("not here");
  else response.end("héllo 👋🏽");
};

/** Starts a server that only this computer can reach, and gives its address. */
async function serve(listener: RequestListener): Promise<{ server: Server; address: string }> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

// ---------------------------------------------------------------------------
// Chrome
// ---------------------------------------------------------------------------

/** Starts Chrome and gives the address it takes orders at, which it prints as it starts. */
function startChrome(path: string, profile: string, zone: string): { chrome: ChildProcess; address: Promise<string> } {
  const options = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run"];
  const chrome = spawn(path, [...options, "about:blank"], {
    env: { ...process.env, TZ: zone },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const address = new Promise<string>((resolve, reject) => {
    let printed = "";
    chrome.stderr!.on("data", (text) => {
      printed += text;
      const found = /DevTools listening on (\S+)/.exec(printed);
      if (found) resolve(found[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", () => reject(new Error(`Chrome didn't start:\n${printed}`)));
  });
  return { chrome, address };
}

/** Runs something in a fresh Chrome that thinks it's in a time zone, then closes it. */
async function inChrome<T>(path: string, zone: string, use: (tab: Tab) => Promise<T>): Promise<T> {
  const profile = await mkdtemp(join(tmpdir(), "tide-browser-"));
  const { chrome, address } = startChrome(path, profile, zone);
  try {
    const tab = await Tab.open(await address);
    const result = await use(tab);
    tab.close();
    return result;
  } finally {
    chrome.removeAllListeners("exit");
    const ended = new Promise((resolve) => chrome.once("exit", resolve));
    if (chrome.exitCode === null && chrome.kill()) await ended;
    // Chrome's helpers can still be writing for a moment after it ends.
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

type Reply = { id?: number; method?: string; params?: any; result?: any; error?: { message: string } };

/** One browser tab, driven from here. */
class Tab {
  /** Mistakes the page itself reported, which there should be none of. */
  readonly problems: string[] = [];
  private readonly waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private sent = 0;
  private session: string | undefined;

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", ({ data }) => this.receive(JSON.parse(String(data)) as Reply));
  }

  static async open(address: string): Promise<Tab> {
    const socket = new WebSocket(address);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", () => reject(new Error("couldn't connect to Chrome")));
    });
    const tab = new Tab(socket);
    const { targetId } = await tab.order("Target.createTarget", { url: "about:blank" });
    tab.session = (await tab.order("Target.attachToTarget", { targetId, flatten: true })).sessionId;
    await tab.order("Runtime.enable");
    return tab;
  }

  private receive({ id, method, params, result, error }: Reply): void {
    if (method === "Runtime.exceptionThrown") {
      const { text, exception } = params.exceptionDetails;
      this.problems.push(exception?.description ?? text);
    }
    if (id === undefined) return;
    const { resolve, reject } = this.waiting.get(id)!;
    this.waiting.delete(id);
    if (error) reject(new Error(error.message));
    else resolve(result);
  }

  private order(method: string, params = {}): Promise<any> {
    const id = ++this.sent;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params, sessionId: this.session }));
    });
  }

  /** Runs JavaScript in the page and gives back its value. */
  async run<T>(expression: string): Promise<T> {
    const reply = await this.order("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? "page error");
    return reply.result.value as T;
  }

  /** Opens Tidepool afresh, and waits until its script has filled the list of examples. */
  async visit(url: string): Promise<void> {
    // A new address that differs only after the # wouldn't load the page again.
    await this.order("Page.navigate", { url: "about:blank" });
    await this.order("Page.navigate", { url });
    await until(
      () => this.run<boolean>(`document.querySelectorAll("#tp-examples option").length > 0`),
      "Tidepool didn't load",
    );
  }

  /**
   * Puts a program in the editor, presses a button, types the answers it
   * asks for, and gives what's in the output box when it ends (without the
   * lines that repeat a question and its answer, which .out files leave out).
   */
  async play(source: string, { button = "run", answers = [] as string[] } = {}): Promise<string> {
    await this.run(`{
      const code = document.getElementById("tp-code");
      code.value = ${JSON.stringify(source)};
      code.dispatchEvent(new Event("input"));
      document.getElementById("tp-${button}").click();
    }`);
    const left = [...answers];
    await until(async () => {
      const state = await this.run<string>(
        `!document.getElementById("tp-input").hidden ? "asking" : document.getElementById("tp-stop").disabled ? "ended" : "running"`,
      );
      if (state === "asking") {
        if (left.length === 0) throw new Error("it asks for more answers than there are");
        await this.run(`{
          document.getElementById("tp-answer").value = ${JSON.stringify(left.shift())};
          document.getElementById("tp-input").requestSubmit();
        }`);
      }
      return state === "ended";
    }, "it never ended");
    return this.output();
  }

  /** The output box's text. It's filled once a frame, so wait for two frames first. */
  output(): Promise<string> {
    return this.run(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const box = document.getElementById("tp-output").cloneNode(true);
      box.querySelectorAll(".echo").forEach((line) => line.remove());
      resolve(box.textContent);
    })))`);
  }

  close(): void {
    this.socket.close();
  }
}

/** Asks again and again until the answer is yes. */
async function until(ready: () => Promise<boolean>, problem: string): Promise<void> {
  const end = Date.now() + PATIENCE_MS;
  while (!(await ready())) {
    if (Date.now() > end) throw new Error(problem);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

function same(got: unknown, wanted: unknown): void {
  if (got !== wanted) throw new Error(`expected ${JSON.stringify(wanted)}\n   but got  ${JSON.stringify(got)}`);
}

function has(text: string, part: string): void {
  if (!text.includes(part)) throw new Error(`expected ${JSON.stringify(part)} in ${JSON.stringify(text)}`);
}

async function runExample(tab: Tab, example: string): Promise<void> {
  const read = (ending: string) => readFile(join(EXAMPLES_DIR, example.replace(/\.tide$/, ending)), "utf8");
  const answers = await read(".in").then(
    (text) => text.split(/\r?\n/).slice(0, -1),
    () => [],
  );
  const button = example.startsWith("tests") ? "test" : "run";
  const source = await read(".tide");
  const output = await tab.play(source, { button, answers });
  if (/^use "/m.test(source)) {
    // In Tidepool a program is one file, so there's nothing to use, and it says so.
    if (!output.includes("Here, a program is only one file.")) throw new Error(`Got: ${output}`);
    return;
  }
  // Every program in Tidepool is called main.tide.
  const wanted = (await read(".out")).replaceAll(basename(example), "main.tide");
  same(output, wanted.replaceAll(UNREACHABLE, UNREACHABLE_HERE));
}

/** What the browser itself does for Tide: each check has a name for the report. */
function browserChecks(tab: Tab, page: string, other: string): [string, () => Promise<void>][] {
  return [
    [
      "now() and today() read the browser's clock",
      async () => {
        const clock = `(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join(" "); })()`;
        const before = await tab.run<string>(clock);
        const said = await tab.play(
          'let n = now()\nprint("{n.year} {n.month} {n.day} {n.hour} {n.minute}")\nprint(today() == n.date)',
        );
        const after = await tab.run<string>(clock);
        if (said !== `${before}\ntrue\n`) same(said, `${after}\ntrue\n`); // the minute may just have passed
      },
    ],
    [
      "datetime() turns a time zone into the browser's own",
      async () => same(await tab.play('print(datetime("2026-07-01T12:00:00Z"))'), "2026-07-01 17:30:00\n"),
    ],
    [
      "random numbers vary, and stay in their range",
      async () => {
        const rolls = (await tab.play("for i in 1 to 200 { print(random(1 to 6)) }")).trim().split("\n");
        same([...new Set(rolls)].sort().join(""), "123456");
      },
    ],
    [
      "wait() really waits, and tasks wait together",
      async () => {
        const began = Date.now();
        same(await tab.play("together for n in 1 to 3 { wait(0.5) }\nprint(1)"), "1\n");
        const took = Date.now() - began;
        if (took < 500 || took > 1_400) throw new Error(`waiting 0.5 seconds three times at once took ${took} ms`);
      },
    ],
    [
      "fetch() gets pages, follows a page that moved, and takes a 404 as an answer",
      async () => {
        const program = `for path in ["hello", "moved", "missing"] {
  let page = fetch("${other}/{path}")
  print("{page.status} {page.text}")
}`;
        same(await tab.play(program), "200 héllo 👋🏽\n200 héllo 👋🏽\n404 not here\n");
      },
    ],
    [
      "fetch() explains a site that doesn't let browsers read it",
      async () => has(await tab.play(`fetch("${other}/private")`), UNREACHABLE_HERE),
    ],
    [
      "input() waits for what's typed",
      async () => {
        const program = 'let a = input("A? ")\nlet b = input("B? ")\nprint("{a} and {b}")';
        same(await tab.play(program, { answers: ["héllo", ""] }), "héllo and \n");
      },
    ],
    [
      "files last for one run only",
      async () => {
        same(await tab.play('append_file("a.txt", "x")\nappend_file("a.txt", "y")\nprint(read_file("a.txt"))'), "xy\n");
        same(await tab.play("print(list_folder())"), "[]\n");
      },
    ],
    [
      "Stop ends a program that never would",
      async () => {
        const running = tab.play("print(1)\nwhile true { }");
        await until(async () => (await tab.output()) === "1\n", "it never started");
        await tab.run(`document.getElementById("tp-stop").click()`);
        await running;
        same(await tab.output(), "1\nStopped.\n");
      },
    ],
    [
      "a program that prints forever is stopped",
      async () => has(await tab.play("while true { print(1) }"), "Stopped after 5,000 lines of output."),
    ],
    [
      "Explain says what a line does",
      async () => {
        await tab.play("print(1)");
        await tab.run(`document.getElementById("tp-explain").click()`);
        same(await tab.output(), "Shows 1 on its own line.\n\n");
      },
    ],
    [
      "an error links to its page",
      async () => {
        await tab.play("print(1 / 0)");
        same(await tab.run(`fetch(document.querySelector("#tp-output a").href).then((page) => page.status)`), 200);
      },
    ],
    [
      "a shared link opens with its program",
      async () => {
        await tab.play('print("héllo 👋🏽")');
        await tab.run(`document.getElementById("tp-share").click()`);
        const link = await tab.run<string>("location.href");
        await tab.visit(link);
        same(await tab.run(`document.getElementById("tp-code").value`), 'print("héllo 👋🏽")');
        await tab.visit(page);
      },
    ],
  ];
}

async function main(): Promise<number> {
  const browser = BROWSERS.find((path) => path && existsSync(path));
  if (!browser) {
    console.error("No Chrome found. Install it, or say where it is: CHROME=/path/to/chrome npm run browser:check");
    return 1;
  }
  const site = await serve(serveSite);
  const other = await serve(serveOther);
  const page = `${site.address}/tide/tidepool/`;
  try {
    return await inChrome(browser, TIME_ZONE, (tab) => runChecks(tab, page, other.address, browser));
  } finally {
    for (const { server } of [site, other]) {
      server.closeAllConnections();
      server.close();
    }
  }
}

async function runChecks(tab: Tab, page: string, other: string, browser: string): Promise<number> {
  await tab.visit(page);
  console.log(`Tidepool in ${await tab.run<string>("navigator.userAgent.match(/Chrome\\/[0-9.]+/)[0]")}`);

  const examples = (await listExamples()).filter((example) => !BY_CHANCE.includes(example));
  const checks: [string, () => Promise<void>][] = [
    ...examples.map((example): [string, () => Promise<void>] => [example, () => runExample(tab, example)]),
    ...browserChecks(tab, page, other),
    ...[...OTHER_ZONES].map(([zone, wanted]): [string, () => Promise<void>] => [
      `the clock is right in ${zone}`,
      () =>
        inChrome(browser, zone, async (there) => {
          await there.visit(page);
          same(await there.play(ZONE_PROGRAM), wanted);
        }),
    ]),
  ];
  let failed = 0;
  for (const [name, check] of checks) {
    try {
      await check();
      const problem = tab.problems.shift();
      if (problem) throw new Error(`the page reported: ${problem}`);
    } catch (error) {
      failed++;
      console.log(`❌ ${name}\n   ${(error as Error).message}`);
      await tab.visit(page); // so one stuck program doesn't spoil the next
    }
  }
  console.log(`${checks.length - failed} of ${checks.length} checks passed.`);
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main();
