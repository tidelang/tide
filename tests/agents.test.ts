// `tide agents`, which copies the guide for AI agents to where they look for
// it. These use a real folder, since the point of the command is the files.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ownGuide } from "../cli/agents.js";
import { main, nodeIO, type CliIO } from "../cli/main.js";
import { VERSION } from "../src/version.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const guide = readFileSync(join(root, "skills/tide/SKILL.md"), "utf8").replaceAll("\r\n", "\n");

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "tide-agents-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const copies = () => [".agents", ".claude"].map((folder) => join(home, folder, "skills", "tide", "SKILL.md"));
const read = (path: string) => readFileSync(path, "utf8");

/** Runs `tide agents --global` with a scratch folder as the home folder. */
async function agents(options: { answers?: string[]; guide?: string } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const answers = [...(options.answers ?? [])];
  let closed = 0;
  const real = nodeIO();
  const io: CliIO = {
    ...real,
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    home,
    guide: async () => options.guide ?? guide,
    createHost: (given) =>
      Object.assign(real.createHost(given), {
        readLine: async (prompt: string) => (asked.push(prompt), answers.shift() ?? null),
        close: () => closed++,
      }),
  };
  const code = await main(["agents", "--global"], io);
  expect(closed).toBe(1);
  return { code, out: out.join("\n"), err: err.join("\n"), asked: asked.length };
}

describe("tide agents", () => {
  it("adds the guide where agents look, making the folders", async () => {
    const { code, out, err, asked } = await agents();
    expect({ code, err, asked }).toEqual({ code: 0, err: "", asked: 0 });
    const [shared, claude] = copies();
    expect(out).toBe(
      `Added ${shared}, for Codex, Gemini CLI, Cursor, GitHub Copilot and others.\n` +
        `Added ${claude}, for Claude Code.\n` +
        "\nStart your agent again so it finds the guide, then ask it for a Tide program.\n" +
        "After you update Tide, run this again to update the guide.",
    );
    for (const path of copies()) {
      expect(read(path).startsWith(guide)).toBe(true);
      expect(read(path).slice(guide.length)).toMatch(
        new RegExp(
          `^\\n<!-- Copied by "tide agents" from Tide ${VERSION.replaceAll(".", "\\.")}, [0-9a-f]{16} -->\\n$`,
        ),
      );
    }
  });

  it("changes nothing the second time, even if Git changed the line endings", async () => {
    await agents();
    const [shared] = copies();
    const windows = read(shared).replaceAll("\n", "\r\n");
    writeFileSync(shared, windows);
    const { code, out, asked } = await agents();
    expect({ code, asked }).toEqual({ code: 0, asked: 0 });
    for (const path of copies()) expect(out).toContain(`${path} is already up to date.`);
    expect(read(shared)).toBe(windows);
    // Nothing changed, so there's no reason to start the agent again.
    expect(out).not.toContain("Start your agent again");
  });

  it("updates an old copy, or one copied by hand, without asking", async () => {
    await agents({ guide: "an older guide\n" });
    const [shared, claude] = copies();
    writeFileSync(claude, guide);
    const { code, out, asked } = await agents();
    expect({ code, asked }).toEqual({ code: 0, asked: 0 });
    for (const path of [shared, claude]) {
      expect(out).toContain(`Updated ${path}, for `);
      expect(read(path).startsWith(guide)).toBe(true);
    }
  });

  it("asks before replacing a guide somebody changed", async () => {
    await agents({ guide: "an older guide\n" });
    const [shared, claude] = copies();
    writeFileSync(shared, read(shared).replace("older", "edited"));
    writeFileSync(claude, "my own guide");
    const { code, out, asked } = await agents({ answers: ["n", " Yes "] });
    expect({ code, asked }).toEqual({ code: 0, asked: 2 });
    expect(out).toContain(`${shared} isn't the guide from this Tide, and may have changes you made.`);
    expect(out).toContain(`Left ${shared} as it was.`);
    expect(read(shared)).toContain("an edited guide");
    expect(out).toContain(`Updated ${claude}, for Claude Code.`);
    expect(read(claude).startsWith(guide)).toBe(true);
  });

  it("keeps a changed guide when there's nobody to ask, and exits with 1", async () => {
    const [shared, claude] = copies();
    mkdirSync(dirname(shared), { recursive: true });
    writeFileSync(shared, "my own guide");
    const { code, out } = await agents();
    expect(code).toBe(1);
    expect(out).toContain(`Left ${shared} as it was.`);
    expect(read(shared)).toBe("my own guide");
    expect(read(claude).startsWith(guide)).toBe(true);
  });

  it("says when it can't save one, and still adds the other", async () => {
    // A file where a folder has to go.
    writeFileSync(join(home, ".agents"), "");
    const { code, err } = await agents();
    const [shared, claude] = copies();
    expect(code).toBe(1);
    expect(err).toBe(`Can't save the file '${shared}'. Check that you're allowed to change it.`);
    expect(read(claude).startsWith(guide)).toBe(true);
  });

  it("refuses an option it doesn't know, and writes nothing", async () => {
    const err: string[] = [];
    const io: CliIO = { ...nodeIO(), err: (text) => err.push(text), home };
    expect(await main(["agents", "--global", "--gobal"], io)).toBe(1);
    expect(err[0]).toMatch(/^Unknown option '--gobal'\.\nUse tide agents for this project/);
    expect(() => read(copies()[0])).toThrow();
  });

  it("finds its own guide from the source folder and from the built one", async () => {
    expect(await ownGuide()).toBe(guide);
    expect(await nodeIO().guide()).toBe(guide);
    mkdirSync(join(home, "skills", "tide"), { recursive: true });
    writeFileSync(join(home, "skills", "tide", "SKILL.md"), "built\r\n");
    expect(await ownGuide(pathToFileURL(join(home, "dist", "cli", "agents.js")).href)).toBe("built\n");
  });

  it("works for the project in the current folder, as a real command", () => {
    const run = (input: string) =>
      spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(root, "cli", "tide.ts"), "agents"], {
        cwd: home,
        input,
        encoding: "utf8",
      });
    const first = run("");
    expect(first.stderr).toBe("");
    expect(first.status).toBe(0);
    expect(first.stdout).toContain(`Added ${join(".claude", "skills", "tide", "SKILL.md")}, for Claude Code.`);
    // Both answers arrive at once, and both questions get theirs.
    for (const path of copies()) writeFileSync(path, "my own guide");
    expect(run("y\ny\n").status).toBe(0);
    for (const path of copies()) expect(read(path).startsWith(guide)).toBe(true);
  });
});
