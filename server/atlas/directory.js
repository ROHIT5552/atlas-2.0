const { getReference } = require("./reference-context");
const { getTodReference } = require("./tod-reference");

// Entity discovery is shared across subjects. It never establishes tariff
// applicability, licence validity, completeness or permission to calculate.
function directory(library) {
  const census = getReference("regulatory");
  const benefits = getReference("incentives");
  const { snapshot: tod } = getTodReference();
  const states = census.jurisdictions.map((j) => ({
    ...library.states.find((s) => s.id === j.id),
    id: j.id,
    name: j.name,
    authority: j.authority,
    source_url: j.source_url,
  }));
  const discoms = new Map(library.discoms.map((d) => [d.id, { ...d }]));
  for (const d of [
    ...benefits.licensees,
    ...tod.groups.flatMap((g) =>
      g.licensees.map((d) => ({ ...d, state_id: g.state_id })),
    ),
  ]) {
    if (!discoms.has(d.id)) discoms.set(d.id, { ...d });
  }
  return {
    states,
    discoms: [...discoms.values()],
    complete: false,
    note: "Recorded utilities only. Listing an entity does not establish current licensing or published calculation coverage.",
  };
}
module.exports = { directory };
