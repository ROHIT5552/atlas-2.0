const { readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");
const root = resolve(__dirname, "..");
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    ["node_modules", "data", "seedData", "__pycache__"].includes(entry.name)
      ? []
      : entry.isDirectory()
        ? files(join(dir, entry.name))
        : entry.name.endsWith(".js")
          ? [join(dir, entry.name)]
          : [],
  );
}
const targets = ["server", "sdk/node", "scripts"].flatMap((dir) =>
  files(join(root, dir)),
);
for (const file of targets) {
  const result = spawnSync(process.execPath, ["--check", file], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    process.exit(1);
  }
}
console.log(`Syntax checked ${targets.length} server, SDK and tooling files.`);
