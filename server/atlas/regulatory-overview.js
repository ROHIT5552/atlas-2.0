const { brainMap } = require("./brain-map");
const { dataQuality } = require("./data-quality");
const { centralLaws } = require("./central-laws");
const { officialRecheck, sourceCheck } = require("./official-recheck");

// This endpoint measures the evidence workflow. It never approves research,
// infers nationwide completeness, or treats registry activity as legal change.
function regulatoryOverview(store, input = {}) {
  const map = brainMap(store, input);
  const day = map.assessment_date;
  const quality = dataQuality(store, { assessment_date: day });
  const invalid = new Set(
    quality.integrity.issues
      .filter((i) => i.collection === "published_packages")
      .map((i) => i.location),
  );
  const packages = store.packages();
  const active = packages.filter(
    (p) =>
      p.publication_status === "published" &&
      !invalid.has(p.atlas_version) &&
      p.effective_from <= day &&
      p.effective_until >= day,
  );
  const sources = store.sources().map((s) => ({
    id: s.id,
    title: s.title,
    url: s.url,
    authority: s.authority,
    jurisdiction: s.jurisdiction,
    legal_status: s.legal_status,
    review_status: s.review_status,
    publication_date: s.publication_date,
    effective_from: s.effective_from,
    effective_until: s.effective_until,
    next_check_date: s.next_check_date,
    fingerprint_recorded: Boolean(s.document_hash),
    evidence_check_recorded: Boolean(s.official_check),
    review_metadata_missing:
      require("./source-applicability").reviewPrerequisites(s),
    check_status: !s.next_check_date
      ? "not_scheduled"
      : s.next_check_date < day
        ? "overdue"
        : s.next_check_date === day
          ? "due_today"
          : "scheduled",
    official_check: sourceCheck(s.url),
  }));
  const reviewed = sources.filter((s) => s.review_status === "reviewed");
  const components = active.flatMap((p) => p.components);
  const traceable = components.filter((c) =>
    c.source_references?.some(
      (r) => r.source_id && (String(r.page || "").trim() || r.clause?.trim()),
    ),
  );
  const laws = centralLaws({ assessment_date: day });
  const dated = laws.records
    .filter((r) => r.notification_date && r.notification_date <= day)
    .sort(
      (a, b) =>
        b.notification_date.localeCompare(a.notification_date) ||
        a.id.localeCompare(b.id),
    );
  const packageCounts = Object.fromEntries(
    ["draft", "reviewed", "published", "withdrawn"].map((status) => [
      status,
      packages.filter((p) => p.publication_status === status).length,
    ]),
  );
  return {
    schema_version: "1.0",
    assessment_date: day,
    generated_at: new Date().toISOString(),
    scope: {
      registry:
        "All registered sources and rule sets, across all jurisdictions",
      selection: map.context,
      date_note:
        "The assessment date filters rule-set validity and research extracts. Source review and publication states reflect the current register, not historical approval states.",
    },
    registry: {
      registered_sources: sources.length,
      reviewed_sources: reviewed.length,
      pending_sources: sources.length - reviewed.length,
      fingerprints_recorded: sources.filter((s) => s.fingerprint_recorded)
        .length,
      overdue_checks: sources.filter((s) => s.check_status === "overdue")
        .length,
      checks_due_today: sources.filter((s) => s.check_status === "due_today")
        .length,
      checks_without_schedule: sources.filter(
        (s) => s.check_status === "not_scheduled",
      ).length,
      packages: packageCounts,
      active_validated_packages: active.length,
      invalid_published_packages: invalid.size,
    },
    measurements: {
      scope_completeness: {
        status: "not_assessed",
        value: null,
        reason:
          "An agreed inventory of required utility, category, voltage, route, period and subject combinations has not been defined. Directory rows are not a completeness denominator.",
      },
      published_component_traceability: {
        status: components.length ? "measured" : "not_assessed",
        with_locator: traceable.length,
        total: components.length,
        percentage: components.length
          ? Math.round((traceable.length / components.length) * 10000) / 100
          : null,
        definition:
          "Components in active validated published rule sets with at least one source ID and a page or clause locator. This does not measure research completeness or legal currentness.",
      },
      update_turnaround: {
        status: "not_measured",
        value: null,
        reason:
          "Detection times for official changes are not linked to review and publication events. Registration time cannot substitute for detection time.",
      },
    },
    sources,
    official_recheck: officialRecheck(
      map.context.state_id,
      map.context.discom_id,
      day,
    ),
    active_rule_sets: active.map((p) => ({
      atlas_version: p.atlas_version,
      context: p.context,
      effective_from: p.effective_from,
      effective_until: p.effective_until,
      scope: p.scope,
      components: p.components.length,
    })),
    selection: {
      state: map.state,
      discom: map.discom,
      topics: map.nodes,
      sources: map.sources,
      active_published_packages: map.summary.active_published_packages,
    },
    coverage: quality.states,
    snapshots: quality.snapshots,
    integrity: quality.integrity,
    instrument_watchlist: {
      scope:
        "Dated central-law research references only; not a live change feed",
      checked_on: laws.as_of,
      recorded: dated.filter((r) => r.legal_status !== "draft"),
      drafts: laws.records.filter(
        (r) =>
          r.legal_status === "draft" &&
          (!r.notification_date || r.notification_date <= day),
      ),
    },
    activity: store
      .events()
      .slice()
      .sort((a, b) => b.at.localeCompare(a.at)),
    nationwide_complete: false,
    legal_currentness_verified: false,
    notes: [
      "Independent source review approves a document record. A published rule set approves only its exact context, period and supported scope.",
      "Research counts use different units and are never added into a completeness score. Missing extracts are unknown, not zero charges or exemptions.",
      "Scheduled checks describe the review calendar; they do not prove that every subsequent instrument has been reconciled.",
    ],
  };
}

module.exports = { regulatoryOverview };
