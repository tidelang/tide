# Releasing

How a new version of Tide gets to npm. Publishing is manual for now; automated tags and publishing are on the infrastructure roadmap in `status.md`.

## Once, before the first release

1. Sign in to [npmjs.com](https://www.npmjs.com/) and create the free organization `tidelang`, so the scoped name `@tidelang/tide` is yours.
2. Turn on two-factor authentication for "authorization and writes" (Account settings → Two-Factor Authentication). After the first publish, in the package's settings choose "Require two-factor authentication and disallow tokens", so a stolen token can't publish.
3. In a terminal: `npm login`, then `npm whoami` to check.

## Every release

1. **Bump the version:** in Claude Code, `/release <version>` (for example `/release 0.1.0`). It updates `package.json`, `package-lock.json`, `src/version.ts`, `CHANGELOG.md` and `status.md`, runs every check, and gives you the git commands. Before 1.0, a feature release bumps the minor number (0.2.0) and a fix bumps the patch (0.1.1).
2. **Commit and tag** with the commands it gives you, then push the commit and the tag: `git push && git push --tags`.
3. **Look at what will be published:** `npm pack --dry-run`. It should list only `dist/` (`.js` files), `skills/tide/SKILL.md`, `README.md`, `LICENSE`, `CHANGELOG.md` and `package.json`.
4. **Check Tidepool in a real browser:** `npm run browser:check`, and the quick look in Safari and Firefox described in `docs/maintenance.md`.
5. **Check the folders for AI agents:** the site's `start/agents` page names where agents look for skills. See that they're still right (`docs/agents.md`).
6. **Check the scorecard passed** for this version ("Results" in `docs/agents.md`). The `release` skill runs it.
7. **Publish:** `npm publish --ignore-scripts=false`. The flag matters: `.npmrc` turns scripts off (see `docs/security.md`), and this turns them back on for this one command so `prepublishOnly` runs `npm run check` and a clean build first; a failing check stops the publish. The `publishConfig` in `package.json` makes the scoped package public.
8. **Try it like a user:** `npm install -g @tidelang/tide`, then `tide --version` and `tide run` on an example.

A published version can't be changed or reused. To fix a bad release, publish a new patch version; `npm deprecate @tidelang/tide@<version> "<why>"` warns anyone installing the bad one.
