// Research references never supply rates to the applicability resolver.
const { getReference } = require("./reference-context");

function reviewCoverage(library, published) {
  const snapshot = getReference("regulatory");
  const catalogue = new Map(library.states.map((s) => [s.id, s]));
  const jurisdictions = [
    ...snapshot.jurisdictions,
    ...library.states.filter(
      (s) => !snapshot.jurisdictions.some((j) => j.id === s.id),
    ),
  ];
  return {
    summary: {
      as_of: snapshot.as_of,
      review_status: snapshot.review_status,
      scope_note: snapshot.scope_note,
      total_jurisdictions: snapshot.jurisdictions.length,
      absent_from_example_catalogue: snapshot.jurisdictions.filter(
        (j) => !catalogue.has(j.id),
      ).length,
      open_gaps: snapshot.gaps.filter((g) => g.status === "open").length,
      reference_sources: snapshot.sources.length,
      category_candidates: snapshot.category_candidates.length,
      commercial_use: false,
    },
    states: jurisdictions.map((s) => ({
      id: s.id,
      name: s.name,
      authority: s.authority,
      checked_on: s.checked_on || snapshot.as_of,
      in_example_catalogue: catalogue.has(s.id),
      example_tariffs: library.tariffs.filter(
        (t) => t.state_id === s.id && t.review_status === "example",
      ).length,
      published_packages: published.filter((p) => p.context.state_id === s.id)
        .length,
      screening_status: s.screening_status || "not_established",
      source_url: s.source_url || null,
      findings: s.findings || "Not included in the dated research snapshot.",
    })),
  };
}

function regulatoryReview(store) {
  const data = structuredClone(getReference("regulatory"));
  const library = store.library();
  const published = store
    .packages()
    .filter((p) => p.publication_status === "published");
  const coverage = reviewCoverage(library, published);
  data.jurisdictions = coverage.states;
  data.summary = coverage.summary;
  return data;
}

module.exports = { regulatoryReview, reviewCoverage };
