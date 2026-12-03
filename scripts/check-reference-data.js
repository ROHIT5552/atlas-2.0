const { referenceIntegrity } = require("../server/atlas/data-quality");
const result = referenceIntegrity();
for (const issue of result.issues)
  console.error(`${issue.collection}: ${issue.location}: ${issue.message}`);
console.log(
  `Reference integrity ${result.status}: ${result.checks.documents} collections, ${result.checks.source_references} source references, ${result.checks.local_pdf_hashes} PDF fingerprints. Legal review remains separate.`,
);
if (result.status !== "passed") process.exitCode = 1;
