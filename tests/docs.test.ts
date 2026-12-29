// Keeps the docs honest. These checks fail when code changes without the
// docs that describe it, so the docs can't quietly drift out of date, and
// when a doc grows past its size limit, so docs stay quick to read.
// See "Keeping the docs current" and "Doc size limits" in CLAUDE.md.
import { readFile, readdir, stat } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFile(new URL(path, root), "utf8");

/** Every source file the docs should know about. */
async function sourceFiles(): Promise<string[]> {
  const files: string[] = [];
  for (const dir of ["src", "hosts", "cli", "scripts"]) {
    for (const name of await readdir(new URL(`${dir}/`, root), { recursive: true })) {
      if (name.endsWith(".ts")) files.push(`${dir}/${name.replaceAll("\\", "/")}`);
    }
  }
  return files.sort();
}

/** Markdown files under a folder (recursively), as forward-slash paths from the repo root. */
async function markdownIn(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(new URL(`${dir}/`, root), { recursive: true });
    return entries.filter((e) => e.endsWith(".md")).map((e) => `${dir}/${e.replaceAll("\\", "/")}`);
  } catch {
    return []; // the folder doesn't exist (yet)
  }
}

/**
 * A doc and its split-out parts: `docs/<name>.md` plus everything in
 * `docs/<name>/`. Reading both means splitting a doc that grew too big
 * never breaks the checks below.
 */
async function readDocGroup(name: string): Promise<string> {
  const parts = [`docs/${name}.md`, ...(await markdownIn(`docs/${name}`))];
  return (await Promise.all(parts.map(read))).join("\n");
}

// ---------------------------------------------------------------------------
// Doc size limits, in KB (1 KB = 1000 bytes). Generous on purpose: they exist
// so a doc gets split by topic before it becomes a wall of text. Raise one
// only with the owner's OK.
// ---------------------------------------------------------------------------

function sizeLimitKB(file: string): number {
  if (file === "CLAUDE.md") return 20; // loaded into every agent session, so keep it lean
  if (file === "docs/tide-language-spec.md") return 64; // the owner's spec: ask before splitting
  if (/^(\.claude\/)?skills\//.test(file)) return 12; // loaded whenever a skill runs
  return 24; // README.md, CHANGELOG.md, everything in docs/
}

async function allDocs(): Promise<string[]> {
  const rootDocs = (await readdir(root)).filter((name) => name.endsWith(".md"));
  return [
    ...rootDocs,
    ...(await markdownIn("docs")),
    ...(await markdownIn(".claude/skills")),
    ...(await markdownIn("skills")),
  ].sort();
}

describe("docs stay in sync with the code", () => {
  it("every // SPEC-GAP: in the code is listed in docs/decisions.md, and nothing stale is", async () => {
    const decisions = await readDocGroup("decisions");
    const inCode = new Set<string>();
    for (const file of await sourceFiles()) {
      for (const match of (await read(file)).matchAll(/SPEC-GAP: ([a-z0-9-]+)/g)) inCode.add(match[1]);
    }
    const inDocs = new Set([...decisions.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]));

    const undocumented = [...inCode].filter((key) => !inDocs.has(key));
    const stale = [...inDocs].filter((key) => !inCode.has(key));
    expect(undocumented, "SPEC-GAP keys missing from docs/decisions.md").toEqual([]);
    expect(stale, "keys in docs/decisions.md with no SPEC-GAP comment left in the code").toEqual([]);
  });

  it("every npm override is explained in docs/overrides.md, and nothing stale is", async () => {
    const rows = [...(await readDocGroup("overrides")).matchAll(/^\| `([^`]+)` \| (\S+) \| `([^`]+)` \|/gm)];
    const explained = rows.map(([, name, version, file]) => `${file}: ${name} ${version}`);
    const used: string[] = [];
    for (const file of ["package.json", "site/package.json"]) {
      const overrides: Record<string, string> = JSON.parse(await read(file)).overrides ?? {};
      for (const [name, version] of Object.entries(overrides)) used.push(`${file}: ${name} ${version}`);
    }
    expect(explained.sort()).toEqual(used.sort());
  });

  it("every source file appears in the file map in docs/architecture.md", async () => {
    const architecture = await readDocGroup("architecture");
    const missing = (await sourceFiles()).filter((file) => !architecture.includes(`\`${file}\``));
    expect(missing, "add these to the file map in docs/architecture.md").toEqual([]);
  });

  it("every part of Node that Tide uses is in docs/maintenance.md", async () => {
    const maintenance = await readDocGroup("maintenance");
    const used = new Set<string>();
    for (const file of await sourceFiles()) {
      if (!/^(hosts|cli)\//.test(file)) continue;
      for (const [, module] of (await read(file)).matchAll(/"(node:[a-z/]+)"/g)) used.add(module);
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((module) => !maintenance.includes(`\`${module}\``))).toEqual([]);
  });

  it("the version in src/version.ts matches package.json and has a CHANGELOG entry", async () => {
    const pkg = JSON.parse(await read("package.json"));
    expect(VERSION).toBe(pkg.version);
    expect(await read("CHANGELOG.md")).toContain(`## ${VERSION}`);
  });

  // CI runs these tests without installing the site's packages, and a file in
  // site/ can't be loaded without them (its tsconfig comes from Astro). It
  // works on a computer that has them, so only CI would notice.
  it("the tests don't import code from site/", async () => {
    for (const name of (await readdir(new URL("tests/", root))).filter((file) => file.endsWith(".ts"))) {
      expect(await read(`tests/${name}`), name).not.toMatch(/(from|import\()\s*"[^"]*\/site\//);
    }
  });

  it("src/ never imports Node or browser APIs (everything goes through Host)", async () => {
    for (const file of (await sourceFiles()).filter((f) => f.startsWith("src/"))) {
      const code = await read(file);
      expect(code, file).not.toMatch(
        /from "node:|from "(fs|path|readline|process|os)"|\bprocess\.|\bdocument\.|\bwindow\./,
      );
    }
  });

  it("the safety page explains every flag that gives a program more access, and both errors for a refusal", async () => {
    const page = await readFile("site/src/content/docs/start/safety.md", "utf8");
    const cli = await readFile("cli/main.ts", "utf8");
    const flags = new Set(cli.match(/--allow[a-z-]*/g));
    expect(flags.size).toBeGreaterThan(1);
    for (const flag of [...flags, "E229", "E230"]) expect(page).toContain(flag);
    for (const flag of flags) expect(page, flag).toMatch(new RegExp(`^\\| \`${flag}[ \`]`, "m"));
  });

  it("every doc is within its size limit (split it if not: see 'Doc size limits' in CLAUDE.md)", async () => {
    const docs = await allDocs();
    expect(docs).toContain("CLAUDE.md"); // make sure the scan actually finds the docs
    expect(docs).toContain(".claude/skills/add-feature/SKILL.md");
    expect(docs).toContain("skills/tide/SKILL.md");
    const tooBig: string[] = [];
    for (const file of docs) {
      const kb = (await stat(new URL(file, root))).size / 1000;
      const limit = sizeLimitKB(file);
      if (kb > limit) tooBig.push(`${file} is ${kb.toFixed(1)} KB, over its ${limit} KB limit`);
    }
    expect(tooBig, "split these docs by topic, as 'Doc size limits' in CLAUDE.md describes").toEqual([]);
  });

  it("the size limits apply the right limit to each kind of doc", () => {
    expect(sizeLimitKB("CLAUDE.md")).toBe(20);
    expect(sizeLimitKB("docs/tide-language-spec.md")).toBe(64);
    expect(sizeLimitKB(".claude/skills/trace/SKILL.md")).toBe(12);
    expect(sizeLimitKB("skills/tide/SKILL.md")).toBe(12);
    expect(sizeLimitKB("docs/status.md")).toBe(24);
    expect(sizeLimitKB("docs/status/roadmap.md")).toBe(24);
    expect(sizeLimitKB("README.md")).toBe(24);
  });
});
