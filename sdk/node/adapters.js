// Persist this object with the downstream analysis; never resolve "latest" when replaying it.
const { NewRaAtlasClient, AtlasClientError } = require("./NewRaAtlasClient");
async function createAnalysisSnapshot(
  product,
  context,
  client = new NewRaAtlasClient(),
) {
  const packageData = await client.feed(product, context);
  if (packageData.status !== "resolved" || !packageData.atlas_version)
    throw new AtlasClientError(
      {
        error: "A downstream analysis requires a published Atlas version",
        code: "requires_verification",
      },
      422,
    );
  return {
    contract_version: "2.0.0",
    product,
    atlas_version: packageData.atlas_version,
    calculation_version: packageData.calculation_version,
    context: packageData.context,
    components: packageData.components,
    rules: packageData.rules,
    source_references: packageData.source_references,
    captured_at: new Date().toISOString(),
  };
}
function replay(snapshot, kind, inputs, client = new NewRaAtlasClient()) {
  return client.calculate(
    kind,
    { ...snapshot.context, atlas_version: snapshot.atlas_version },
    inputs,
  );
}
module.exports = { createAnalysisSnapshot, replay };
