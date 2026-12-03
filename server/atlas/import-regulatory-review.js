// Registers evidence candidates; never reviews sources or publishes packages.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createStore } = require("./store");
const { regulatoryReview } = require("./regulatory-review");

function importReview(store, evidenceDirectory) {
  const review = regulatoryReview(store);
  const sources = store.sources();
  const result = { registered: [], existing: [] };
  // Preflight all document hashes before the first database write.
  const candidates = review.sources.map((item) => {
    let bytes;
    if (item.local_evidence) {
      bytes = fs.readFileSync(
        path.join(evidenceDirectory, `${item.local_evidence}.pdf`),
      );
      if (
        bytes.subarray(0, 5).toString() !== "%PDF-" ||
        createHash("sha256").update(bytes).digest("hex") !== item.document_hash
      )
        throw new Error(`Evidence hash mismatch: ${item.id}`);
    }
    return { item, bytes };
  });
  for (const { item, bytes } of candidates) {
    const existing = sources.find((s) => s.url === item.url);
    if (existing) {
      if (
        item.document_hash &&
        existing.document_hash &&
        item.document_hash !== existing.document_hash
      )
        throw new Error(
          `The official document at this URL has changed; register its new version explicitly: ${item.id}`,
        );
      result.existing.push(existing.id);
      continue;
    }
    if (bytes && store.filename !== ':memory:') {
      const directory = path.join(path.dirname(store.filename), "evidence");
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(
          directory,
          `${item.id}-${item.document_hash.slice(0, 12)}.pdf`,
        ),
        bytes,
      );
    }
    const source = store.saveSource(
      {
        ...item,
        excerpt: `Research checked ${item.checked_on || review.as_of}; ${item.evidence_level}. ${item.notes} Independent review pending. Research reference only; no commercial approval inferred.`,
      },
      "workspace-regulatory-recheck",
    );
    sources.push(source);
    result.registered.push({ id: source.id, reference_id: item.id });
  }
  return result;
}

if (require.main === module) {
  const store = createStore();
  try {
    if (!process.argv[2])
      throw new Error(
        "Provide the directory containing the retrieved official evidence PDFs.",
      );
    console.log(
      JSON.stringify(
        importReview(store, path.resolve(process.argv[2])),
        null,
        2,
      ),
    );
  } finally {
    store.close();
  }
}
module.exports = { importReview };
