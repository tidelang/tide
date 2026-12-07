#!/usr/bin/env node
// The `tide` command's entry point. All the logic lives in main.ts, where the
// tests can call it directly; this file only connects it to the real process.

import { main } from "./main.js";

process.exitCode = await main(process.argv.slice(2));
