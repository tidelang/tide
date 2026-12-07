#!/bin/sh
# Stop hook: when Claude finishes a turn, run `npm run check` (types,
# formatting, tests, and the docs-sync checks in tests/docs.test.ts).
# If anything fails, Claude is sent back once to fix it, so a change never
# ends with broken tests or out-of-date docs.
#
# Exit 0 = fine, let Claude stop. Exit 2 = block, and stderr goes to Claude.

input=$(cat)

# If Claude is already continuing because of this hook, don't block again:
# that prevents an endless loop when something can't be fixed in one go.
if [ "$(printf '%s' "$input" | jq -r '.stop_hook_active // false')" = "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if output=$(npm run --silent check 2>&1); then
  exit 0
fi

{
  echo "npm run check is failing. Fix it before finishing: update the code, the tests, or the docs"
  echo "(see 'Keeping the docs current' in CLAUDE.md). If the failure is expected work in progress, say so."
  echo
  printf '%s\n' "$output" | tail -40
} >&2
exit 2
