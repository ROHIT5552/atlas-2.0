const { brainMap, brainMapScope } = require("./brain-map");
const { dataQuality } = require("./data-quality");
const { centralLaws } = require("./central-laws");
const { officialRecheck, sourceCheck } = require("./official-recheck");
const { reviewPrerequisites } = require("./source-applicability");
const { AtlasError } = require("./validation");

const OVERVIEW_REPRESENTATIONS = ["dashboard", "changes", "full"];
const WATCHLIST_PREVIEW_SIZE = 4;
const ACTIVITY_PREVIEW_SIZE = 20;

const selectFields = (record, keys) =>
  Object.fromEntries(keys.map((key) => [key, record[key]]));

function scopeDescription(context) {
  return {
    registry: "All registered sources and rule sets, across all jurisdictions",
    selection: context,
    date_note:
      "The assessment date filters rule-set validity and research extracts. Source review and publication states reflect the current register, not historical approval states.",
  };
}

function watchlist(day, representation) {
  const laws = centralLaws({ assessment_date: day });
  const recorded = laws.records
    .filter(
      (r) =>
        r.notification_date &&
        r.notification_date <= day &&
        r.legal_status !== "draft",
    )
    .sort(
      (a, b) =>
        b.notification_date.localeCompare(a.notification_date) ||
        a.id.localeCompare(b.id),
    );
  const drafts = laws.records.filter(
    (r) =>
      r.legal_status === "draft" &&
      (!r.notification_date || r.notification_date <= day),
  );
  const metadata = {
    scope: "Dated central-law research references only; not a live change feed",
    checked_on: laws.as_of,
  };
  if (representation === "full") return { ...metadata, recorded, drafts };

  const preview = representation === "dashboard";
  const recordFields = [
    "id",
    "notification_date",
    "title",
    "effective_from",
    "legal_status",
    "date_relation",
  ];
  if (!preview) recordFields.push("summary");
  const sourceFields = preview ? ["url"] : ["url", "page", "clause"];
  const project = (rows) =>
    (preview ? rows.slice(0, WATCHLIST_PREVIEW_SIZE) : rows).map((record) => ({
      ...selectFields(record, recordFields),
      sources: record.sources
        .slice(0, 1)
        .map((s) => selectFields(s, sourceFields)),
    }));
  return {
    ...metadata,
    counts: { recorded: recorded.length, drafts: drafts.length },
    recorded: project(recorded),
    drafts: project(drafts),
  };
}

function sortedActivity(store) {
  return store
    .events()
    .slice()
    .sort((a, b) => b.at.localeCompare(a.at));
}

function changeRegister(store, input) {
  const { day, state, discom } = brainMapScope(store, input);
  const activity = sortedActivity(store);
  return {
    schema_version: "1.0",
    assessment_date: day,
    generated_at: new Date().toISOString(),
    scope: scopeDescription({
      state_id: state.id,
      discom_id: discom?.id || "",
      assessment_date: day,
    }),
    instrument_watchlist: watchlist(day, "changes"),
    activity_count: activity.length,
    activity: activity
      .slice(0, ACTIVITY_PREVIEW_SIZE)
      .map((event) => selectFields(event, ["id", "at", "type", "version"])),
  };
}

function dashboardDetails(overview) {
  const { selection, sources, coverage, integrity, official_recheck } =
    overview;
  return {
    ...overview,
    selection: {
      state: selectFields(selection.state, ["id", "name"]),
      discom: selection.discom,
      topics: selection.topics.map((topic) => ({
        ...selectFields(topic, [
          "id",
          "title",
          "count",
          "metric",
          "scope",
          "checked_on",
          "published_package_count",
          "gaps",
        ]),
        sources: topic.sources.map((s) =>
          selectFields(s, ["url", "title", "page", "clause"]),
        ),
      })),
    },
    sources: sources.map((source) => ({
      ...selectFields(source, [
        "id",
        "title",
        "url",
        "authority",
        "jurisdiction",
        "legal_status",
        "review_status",
        "publication_date",
        "effective_from",
        "next_check_date",
        "fingerprint_recorded",
        "review_metadata_missing",
        "check_status",
      ]),
      official_check: source.official_check
        ? selectFields(source.official_check, [
            "resolved_url",
            "checked_on",
            "check_result",
            "finding",
            "alternative_url",
          ])
        : null,
    })),
    coverage: coverage.map((state) =>
      selectFields(state, [
        "id",
        "tariff_category_families",
        "tod_profiles",
        "benefit_references",
        "settlement_provisions",
        "numeric_loss_rates",
        "active_published_packages",
      ]),
    ),
    integrity: { status: integrity.status },
    official_recheck: {
      ...selectFields(official_recheck, [
        "checked_on",
        "original_inventory",
        "additional_primary_documents",
        "gaps",
      ]),
      loss_schedule_count: official_recheck.loss_schedules.length,
      checks: official_recheck.checks.map((check) => ({
        ...selectFields(check, [
          "id",
          "url",
          "resolved_url",
          "title",
          "check_result",
          "classification",
          "finding",
          "retrieval_status",
          "fingerprint_matches",
        ]),
        ...(check.retrieval_status === "recovered" && {
          initial_observation: selectFields(check.initial_observation, [
            "retrieval_error",
          ]),
          recovery_documents: check.recovery_documents.map((document) =>
            selectFields(document, ["id", "url", "page", "document_hash"]),
          ),
        }),
      })),
    },
  };
}

// This endpoint measures the evidence workflow. It never approves research,
// infers nationwide completeness, or treats registry activity as legal change.
function regulatoryOverview(
  store,
  input = {},
  { representation = "full" } = {},
) {
  if (!OVERVIEW_REPRESENTATIONS.includes(representation))
    throw new AtlasError(
      "Choose an overview representation: dashboard, changes or full.",
      422,
      "invalid_representation",
      ["representation"],
    );
  if (representation === "changes") return changeRegister(store, input);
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
    review_metadata_missing: reviewPrerequisites(s),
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
  const packageCounts = Object.fromEntries(
    ["draft", "reviewed", "published", "withdrawn"].map((status) => [
      status,
      packages.filter((p) => p.publication_status === status).length,
    ]),
  );
  const overview = {
    schema_version: "1.0",
    assessment_date: day,
    generated_at: new Date().toISOString(),
    scope: scopeDescription(map.context),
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
    instrument_watchlist: watchlist(day, representation),
    ...(representation === "full" && { activity: sortedActivity(store) }),
    nationwide_complete: false,
    legal_currentness_verified: false,
    notes: [
      "Independent source review approves a document record. A published rule set approves only its exact context, period and supported scope.",
      "Research counts use different units and are never added into a completeness score. Missing extracts are unknown, not zero charges or exemptions.",
      "Scheduled checks describe the review calendar; they do not prove that every subsequent instrument has been reconciled.",
    ],
  };
  return representation === "dashboard" ? dashboardDetails(overview) : overview;
}

module.exports = { regulatoryOverview, OVERVIEW_REPRESENTATIONS };
