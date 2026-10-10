// Replaces the old assumption-based checks with independent v2 regressions.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const result = spawnSync(
  process.execPath,
  ["--test", "server/tests/*.test.js"],
  { cwd: path.resolve(__dirname, ".."), stdio: "inherit" },
);
process.exitCode = result.status ?? 1;
