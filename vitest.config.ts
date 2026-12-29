// Test settings. `npm test` runs the tests; `npm run coverage` also measures
// which lines and branches the tests reach, and fails if coverage drops
// below the thresholds here. The rule for this project is full coverage:
// every code path gets a test (see "Testing" in CLAUDE.md).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // CI's computers can be ten times slower than a laptop, and the usual 5
    // seconds is too short there for the tests that do thousands of sums.
    // This is only for noticing a test that's stuck.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "hosts/**/*.ts", "cli/**/*.ts", "site/src/tidepool/progress.ts"],
      exclude: [
        // Only types, no code that runs.
        "src/ast.ts",
        "src/host.ts",
        // The 3-line entry point. tests/cli.test.ts runs it as a real process,
        // which coverage can't see into; all of its logic is in cli/main.ts.
        "cli/tide.ts",
      ],
      reporter: ["text", "html", "json"],
      // Full coverage is the rule. If code truly can't be reached, mark it
      // with a `/* v8 ignore next */` comment that explains why, rather than
      // lowering these numbers.
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
