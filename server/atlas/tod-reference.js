const { getReference, loadReferenceFile } = require("./reference-context");

const TOD_REFERENCE_DATASET = "tod";
const TOD_REFERENCE_VERSION = "2026-10-10-v1";
const namesByCensus = new WeakMap();

function referenceBundle(snapshot, census) {
  if (!namesByCensus.has(census)) {
    namesByCensus.set(
      census,
      census.jurisdictions.map(({ id, name }) => ({ id, name })),
    );
  }
  return { snapshot, jurisdictionNames: namesByCensus.get(census) };
}

function loadTodReferenceFiles() {
  return referenceBundle(
    loadReferenceFile(TOD_REFERENCE_DATASET),
    loadReferenceFile("regulatory"),
  );
}

function getTodReference() {
  return referenceBundle(
    getReference(TOD_REFERENCE_DATASET),
    getReference("regulatory"),
  );
}

module.exports = {
  TOD_REFERENCE_DATASET,
  TOD_REFERENCE_VERSION,
  getTodReference,
  loadTodReferenceFiles,
};
