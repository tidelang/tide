// Supply-chain guardrails, checked on every `npm run check` so a change
// can't quietly undo them (whether it comes from a person, a malicious pull
// request or an AI agent). docs/security.md explains each one.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFile(join(ROOT, path), "utf8");
const json = async (path: string) => JSON.parse(await read(path));

describe("security guardrails", () => {
  // The tide package and the docs site (site/) each have their own lockfile and .npmrc.
  const LOCKFILES = ["package-lock.json", "site/package-lock.json"];

  it("installs every dependency from the npm registry, with an integrity hash", async () => {
    for (const lockfile of LOCKFILES) {
      const lock = await json(lockfile);
      for (const [path, entry] of Object.entries<{ resolved?: string; integrity?: string; link?: boolean }>(
        lock.packages,
      )) {
        if (path === "" || entry.link) continue; // the project itself
        // A lockfile edited to point at another server (or plain http) would
        // install whatever that server sends.
        expect(entry.resolved, `${lockfile}: ${path}`).toMatch(/^https:\/\/registry\.npmjs\.org\//);
        expect(entry.integrity, `${lockfile}: ${path}`).toMatch(/^sha512-/);
      }
    }
  });

  it("never runs install scripts while developing", async () => {
    for (const npmrc of [".npmrc", "site/.npmrc"]) {
      expect(await read(npmrc), npmrc).toMatch(/^ignore-scripts=true$/m);
    }
  });

  it("keeps the docs site private, with nothing that runs on install", async () => {
    const site = await json("site/package.json");
    // private: npm refuses to publish it, even by accident.
    expect(site.private).toBe(true);
    for (const script of ["preinstall", "install", "postinstall", "prepare"]) {
      expect(site.scripts[script], script).toBeUndefined();
    }
  });

  it("publishes a package that runs nothing on install and ships only what it needs", async () => {
    const pkg = await json("package.json");
    // These would run on every user's machine when they install Tide.
    for (const script of ["preinstall", "install", "postinstall", "prepare"]) {
      expect(pkg.scripts[script], script).toBeUndefined();
    }
    // An allowlist: nothing else in the repository (like .env files) can be published by accident.
    expect(pkg.files).toEqual(["dist", "skills/tide", "CHANGELOG.md"]);
    expect(pkg.bin).toEqual({ tide: "dist/cli/tide.js" });
    expect(pkg.scripts.prepublishOnly).toContain("npm run check");
    // Every runtime dependency would be someone else's code on users'
    // machines. Tide has none.
    for (const kind of ["dependencies", "optionalDependencies", "peerDependencies", "bundleDependencies"]) {
      expect(pkg[kind], kind).toBeUndefined();
    }
  });

  it("keeps what ships free of eval and of packages", async () => {
    for (const folder of ["src", "hosts", "cli"]) {
      const files = await readdir(join(ROOT, folder), { recursive: true });
      for (const file of files.filter((name) => name.endsWith(".ts"))) {
        const source = await readFile(join(ROOT, folder, file), "utf8");
        expect(source, file).not.toMatch(/\beval\s*\(|new Function\s*\(/);
        // import … from "x", import("x") and import "x"
        for (const [, from] of source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"([^"]+)"/gm)) {
          // The CLI may use what comes with Node; docs.test.ts keeps it out of src/.
          expect(/^\.\.?\//.test(from) || from.startsWith("node:"), `${folder}/${file} imports ${from}`).toBe(true);
        }
      }
    }
  });

  it("pins CI actions to commits and gives workflows the least access", async () => {
    const dir = join(ROOT, ".github", "workflows");
    for (const file of await readdir(dir)) {
      const workflow = await readFile(join(dir, file), "utf8");
      // A tag like @v7 can be moved to other code; a 40-character commit SHA can't.
      for (const [, action] of workflow.matchAll(/uses:\s*(\S+)/g)) {
        expect(action, file).toMatch(/@[0-9a-f]{40}$/);
      }
      expect(workflow, file).toMatch(/^permissions:\n {2}contents: read$/m);
      // pull_request_target runs with secrets on code from forks.
      expect(workflow, file).not.toContain("pull_request_target");
      // Text from issues and pull requests (titles, branch names) pasted
      // into a `run:` step can inject shell commands.
      expect(workflow, file).not.toMatch(/\$\{\{[^}]*(github\.event\.|github\.head_ref)/);
      expect(workflow, file).not.toMatch(/npm (ci|install)(?! --global)(?!.*--ignore-scripts)/);
      if (workflow.includes("actions/checkout")) expect(workflow, file).toContain("persist-credentials: false");
    }
  });

  it("waits a week before Dependabot suggests a new version", async () => {
    const dependabot = await read(".github/dependabot.yml");
    expect(dependabot.match(/package-ecosystem:/g)).toHaveLength(2);
    expect(dependabot.match(/cooldown:\n\s+default-days: 7/g)).toHaveLength(2);
    expect(dependabot, "the docs site's packages get the same cooldown").toContain('directories: ["/", "/site"]');
  });

  it("stops AI agents from publishing, pushing or adding packages without asking", async () => {
    const { permissions } = await json(".claude/settings.json");
    for (const command of ["npm publish", "npm token", "npm login", "git push", "git commit", "gh release"]) {
      expect(permissions.deny, command).toContain(`Bash(${command} *)`);
    }
    expect(permissions.ask).toContain("Bash(npm install *)");
    expect(permissions.allow.join(" ")).not.toMatch(/npm (publish|install)|git (push|commit)/);
  });
});
