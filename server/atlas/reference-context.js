const { AsyncLocalStorage } = require("node:async_hooks");

const REFERENCE_FILES = Object.freeze({
  regulatory: "regulatory-review-2026-10-10.json",
  "open-access": "open-access-review-2026-10-10.json",
  tod: "tod-review-2026-10-10.json",
  "state-settlement": "state-settlement-review-2026-10-10.json",
  "central-law": "central-law-review-2026-10-10.json",
  incentives: "incentives-review-2026-10-12.json",
  "official-recheck": "official-recheck-2026-10-17.json",
  "settlement-rulebook": "settlement-rulebook-review-2026-10-19.json",
});
const referenceContext = new AsyncLocalStorage();

function loadReferenceFile(dataset) {
  return require("../reference/" + REFERENCE_FILES[dataset]);
}

function getReference(dataset) {
  if (!Object.hasOwn(REFERENCE_FILES, dataset))
    throw new TypeError("Unknown reference dataset: " + dataset);
  const documents = referenceContext.getStore();
  if (!documents) return loadReferenceFile(dataset);
  if (!Object.hasOwn(documents, dataset) || !documents[dataset])
    throw new Error("Missing active reference dataset: " + dataset);
  return documents[dataset];
}

function withReferences(documents, work) {
  return referenceContext.run(documents, work);
}

module.exports = { REFERENCE_FILES, getReference, loadReferenceFile, withReferences };
