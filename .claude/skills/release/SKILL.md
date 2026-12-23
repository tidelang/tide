---
name: release
description: Bump Tide's version and turn the Unreleased changelog into release notes. Only when the user explicitly asks to release or bump the version.
argument-hint: <new version, e.g. 0.1.0>
disable-model-invocation: true
---

# Release a new Tide version

New version: $ARGUMENTS

1. **Check the version.** Before 1.0, a new feature set bumps the minor version (0.1.0) and fixes bump the patch (0.1.1). If the version is a roadmap milestone (v0.1, v0.2, v0.3), compare its scope and "Done when" line in the spec's Roadmap with `docs/status.md`, and tell the user what's missing before going on.
2. **Update the version everywhere:**
   - `package.json` `version`, then `npm install --package-lock-only` to update the lockfile
   - `src/version.ts`
   - `CHANGELOG.md`: rename **Unreleased** to `## <version>` and add a new empty **Unreleased** above it
   - `docs/status.md`: the "Last updated" line
3. **Verify:** `npm run check`, `npm run build`, and `node dist/cli/tide.js --version`.
4. **Run the scorecard:** read `.claude/skills/scorecard/SKILL.md` and follow it. It uses the owner's Claude plan, so say so first. If it doesn't pass, stop: report what went wrong, and let the owner decide what to fix before releasing.
5. **Report** the changes and the scorecard's result and give the owner the commands to run themselves (`git add`, `git commit`, `git tag v<version>`), then point them to `docs/releasing.md` for pushing and publishing. Never run git. Publishing with `npm publish` is public and can't be undone: only do it if the user asks for that explicitly in this conversation.

Automated tags, GitHub Releases and npm publishing are on the infrastructure roadmap in `docs/status.md`. Once they exist, update this skill to use them.
