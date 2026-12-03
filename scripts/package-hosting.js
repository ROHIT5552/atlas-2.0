// Prepare a new deployment directory without copying the operational database or secrets.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const ROOT = path.resolve(__dirname, "..");
const INCLUDED = [
  "Dockerfile",
  ".dockerignore",
  "package.json",
  "README.md",
  "OPERATIONS.md",
  "docs/HOSTING.md",
  "docs/WEKNORA.md",
  "client/package.json",
  "client/package-lock.json",
  "client/index.html",
  "client/vite.config.js",
  "client/src",
  "client/public",
  "server/package.json",
  "server/package-lock.json",
  "server/server.js",
  "server/atlas",
  "server/platform",
  "server/db/seedData",
  "server/reference",
];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function packageHosting(destination) {
  if (!destination) throw new Error("Provide a new deployment directory.");
  const target = path.resolve(destination);
  if (fs.existsSync(target))
    throw new Error(
      "The deployment directory already exists; choose a new directory.",
    );
  const files = [];
  function collect(relative) {
    const source = path.join(ROOT, relative);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink())
      throw new Error(`Deployment sources cannot contain links: ${relative}`);
    // Evidence is added separately from the exact hash-checked snapshot allowlist.
    if (relative.replaceAll("\\", "/") === "server/reference/evidence") return;
    const name = path.basename(source);
    if (
      ["data", "node_modules", "evidence", "dist", ".git", "outputs"].includes(
        name,
      ) ||
      /^\.env(?:\.|$)/i.test(name) ||
      /\.(?:sqlite|db|log|pem|key)(?:-(?:wal|shm))?$/i.test(name) ||
      name === "local-admin.txt"
    )
      throw new Error(
        `Private or generated file in deployment sources: ${relative}`,
      );
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(source))
        collect(path.join(relative, entry));
    } else if (stat.isFile()) {
      files.push({ relative, source });
    } else {
      throw new Error(`Unsupported deployment file: ${relative}`);
    }
  }
  INCLUDED.forEach(collect);
  const snapshot = require("../server/reference/regulatory-review-2026-10-10.json");
  const settlement = require("../server/reference/settlement-rulebook-review-2026-10-19.json");
  const evidenceSources = [
    ...new Map(
      [...snapshot.sources, ...settlement.sources]
        .filter((s) => s.local_evidence)
        .map((s) => [s.local_evidence, s]),
    ).values(),
  ];
  // Only these public documents are taken from local storage, after hash verification.
  for (const item of evidenceSources) {
    if (
      !/^[a-z0-9-]+$/i.test(item.local_evidence) ||
      !/^[a-z0-9-]+$/i.test(item.id)
    )
      throw new Error("Unsafe evidence filename in the research snapshot.");
    const source = path.join(
      ROOT,
      "server/reference/evidence",
      `${item.local_evidence}.pdf`,
    );
    if (!fs.lstatSync(source).isFile() || fs.lstatSync(source).isSymbolicLink())
      throw new Error(`Expected a preserved public PDF: ${item.id}`);
    const bytes = fs.readFileSync(source);
    if (
      bytes.subarray(0, 5).toString() !== "%PDF-" ||
      sha256(bytes) !== item.document_hash
    )
      throw new Error(`Public evidence failed verification: ${item.id}`);
    files.push({
      relative: path.join(
        "server/reference/evidence",
        `${item.local_evidence}.pdf`,
      ),
      source,
      bytes,
    });
  }
  // All source and evidence checks finish before the first output write.
  fs.mkdirSync(target, { recursive: true });
  const manifest = [];
  for (const file of files) {
    const output = path.join(target, file.relative);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    if (file.bytes) fs.writeFileSync(output, file.bytes, { flag: "wx" });
    else fs.copyFileSync(file.source, output, fs.constants.COPYFILE_EXCL);
    const bytes = fs.readFileSync(output);
    manifest.push({
      path: file.relative.replaceAll("\\", "/"),
      bytes: bytes.length,
      sha256: sha256(bytes),
    });
  }
  const result = {
    created_at: new Date().toISOString(),
    research_as_of: snapshot.as_of,
    reference_sources: snapshot.sources.length,
    settlement_research_as_of: settlement.as_of,
    settlement_reference_sources: settlement.sources.length,
    preserved_pdfs: evidenceSources.length,
    operational_database_included: false,
    accounts_and_sessions_included: false,
    model_credentials_included: false,
    files: manifest,
  };
  fs.writeFileSync(
    path.join(target, "HOSTING_PACKAGE.json"),
    JSON.stringify(result, null, 2) + "\n",
    { flag: "wx" },
  );
  return result;
}

if (require.main === module) {
  try {
    const result = packageHosting(process.argv[2]);
    console.log(
      JSON.stringify({
        directory: path.resolve(process.argv[2]),
        files: result.files.length,
        public_pdfs: result.preserved_pdfs,
      }),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { packageHosting };
