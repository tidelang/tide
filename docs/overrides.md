# npm overrides

Why this project makes npm install a different version of a package than the one that was asked for. `tests/docs.test.ts` checks that every override in `package.json` and `site/package.json` has a row here, and that every row is still in use.

## What an override is

Packages use other packages, and each one says which versions it accepts. Most of what npm installs is there because something else asked for it. When one of those has a security problem, the usual fix is to update the package that asked for it. Sometimes that isn't possible yet, because its newest version still asks for the old one.

An `overrides` entry in `package.json` settles it: whatever a package asks for, npm installs the version written there.

The risk is that the package was never tested with that version, so something could break. That's why an override is a last resort, is checked by hand, and is removed as soon as it isn't needed.

## Overrides in use

The `tide` package itself has none: it needs no other package to run.

| Package | Version | Where | Since | Remove when |
| --- | --- | --- | --- | --- |
| `css-what` | 8.1.0 | `site/package.json` | 2026-12-22 | `svgo` asks for `css-what` 8.1.0 or newer |
| `css-select` | 7.0.0 | `site/package.json` | 2026-12-22 | the same time as `css-what` |

### css-what and css-select

**The chain:** the docs site uses Astro, which uses `svgo` to shrink SVG pictures. `svgo` uses `css-select` to find the parts of a picture that a style applies to, and both use `css-what` to read CSS selectors like `g > rect`.

**The problem:** `css-what` before 8.1.0 has three known security problems, all rated moderate: [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942) and [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff). A specially made selector could crash it or slip extra CSS through. `npm audit` counted this as 6 warnings, one for each package in the chain.

**How much it mattered here:** very little. It only runs while the site is built, on our own pictures. It never reaches visitors or the `@tidelang/tide` package. Fixing it keeps `npm audit` empty, so a warning that does matter stands out.

**Why not a normal update:** the newest `svgo` (4.1.0) still asks for `css-what` 7, and `npm audit fix --force` would have gone back to Astro 5, two major versions older.

**Why both:** `css-select` 6 asks for `css-what` 7. Version 7 is the one made to work with `css-what` 8.

**How it was checked:** `svgo` still applied styles correctly to a test picture using these selectors, the site built all its pages, and `npm audit` found nothing. Every new version was more than two weeks old and had no install scripts.

## Checking whether one can go

Every few months, or when Dependabot updates Astro:

1. See what `svgo` asks for now: `npm view svgo dependencies`. If `css-what` is `^8.1.0` or newer, carry on. (`^8.0.0` isn't enough by itself, but `npm audit` in step 4 will say.)
2. Delete the `overrides` entries from `site/package.json`.
3. In `site/`, run `npm install`.
4. In `site/`, run `npm audit`. If it finds nothing, the overrides aren't needed. If the warnings are back, undo steps 2 and 3.
5. Run `npm run site:build` from the root, and delete the rows and the section above.

## Adding one

1. Look for a normal update first: `npm outdated`, and `npm ls <package>` to see who asks for it.
2. Pick a version that's at least a week old (the same wait as Dependabot, see `security.md`) and has no install scripts.
3. Write an exact version, not a range, so it can't change by itself.
4. Test whatever uses the package, not only that it installs.
5. Add a row and a section here: the chain, the problem, why a normal update won't do, and when it can go.
