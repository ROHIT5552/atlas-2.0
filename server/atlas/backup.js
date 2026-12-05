const path = require("node:path");
const fs = require("node:fs");
const { createStore } = require("./store");
async function main() {
  if (process.env.ATLAS_STORAGE === "postgresql")
    throw new Error("Use pg_dump to back up the active PostgreSQL database.");
  const target = process.argv[2];
  if (!target)
    throw new Error(
      "Usage: npm run backup -- C:\\backups\\atlas-YYYY-MM-DD.sqlite",
    );
  const resolved = path.resolve(target);
  if (fs.existsSync(resolved))
    throw new Error(
      "Choose a new backup filename; existing backups are preserved.",
    );
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const store = createStore();
  try {
    await store.backup(resolved);
    console.log(`Atlas backup saved: ${resolved}`);
  } finally {
    store.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
