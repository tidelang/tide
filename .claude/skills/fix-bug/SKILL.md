---
name: fix-bug
description: Fix a bug in the Tide implementation (wrong output, an "Internal error in Tide" crash, or a wrong or confusing error message). Reproduces it as a failing example or test first, then fixes it. Use when the user reports something Tide does wrong.
argument-hint: <what goes wrong, ideally with the Tide code>
---

# Fix a bug in Tide

Bug: $ARGUMENTS

1. **Reproduce it** with the smallest Tide snippet: put it in a scratch file outside the repo and run `npm run dev -- run <file>`.
2. **Bug or spec?** Check `docs/tide-language-spec.md` and `docs/decisions.md`. If Tide is doing what the spec says, explain that instead of changing it (or suggest a spec change and let the user decide).
3. **Write the failing check first**: an example in `examples/` or `examples/errors/` with a hand-written `.out` holding the *correct* output, or a unit test. Run `npm test` and confirm it fails for the right reason.
4. **Find the stage** with `npm run inspect -- tokens "<code>"` and then `ast`:
   - wrong tokens → `src/lexer.ts`
   - wrong tree → `src/parser.ts`
   - right tree, wrong result → `src/interpreter.ts`, `src/operators.ts` or `src/values.ts`
   - "Internal error in Tide" means a JavaScript exception escaped. The fix is usually a `TideError` with a span and hint thrown at the right place.
5. **Fix it minimally**, with a comment if the reason isn't obvious. Coverage must stay at 100%: if the fix adds a branch, test both sides of it.
6. **Docs**: a "Fixed: …" line in `CHANGELOG.md` under **Unreleased**; update `docs/status.md` "Known limitations" if relevant, and the guide for AI agents (`skills/tide/SKILL.md`) if it describes what changed.
7. **Done loop**: run the loop in "Definition of done" in CLAUDE.md until a whole pass is clean. For a bug, also check in the review: the test from step 3 fails without the fix (it did in step 3) and passes with it; the original snippet from step 1 now behaves correctly through the built command; and the same mistake isn't lurking in similar code nearby (if it is, fix and test that too).
8. **Report** the root cause in plain words (the owner is learning from this code), the fix, the test that now guards it, and anything the done loop caught. Never stage or commit. End with a suggested commit message in the format in `docs/commits.md` (usually `fix(<scope>): …`).
