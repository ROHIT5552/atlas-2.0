const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { AtlasError, date } = require("./validation");
const { directory } = require("./directory");
const { validatePackage } = require("./resolver");
const { daySlots, validationDates, energyUnit } = require("./tod-pricing");
const { officialRecheck } = require("./official-recheck");

const REFERENCES = Object.fromEntries(
  [
    "regulatory",
    "open-access",
    "tod",
    "state-settlement",
    "central-law",
    "incentives",
  ].map((name) => [
    name,
    require(
      `../reference/${name}-review-${name === "incentives" ? "2026-10-12" : "2026-10-10"}.json`,
    ),
  ]),
);
REFERENCES[
  "official-recheck"
] = require("../reference/official-recheck-2026-10-17.json");
REFERENCES[
  "settlement-rulebook"
] = require("../reference/settlement-rulebook-review-2026-10-19.json");
const referenceRoot = path.resolve(__dirname, "../reference");
const dateKeys = new Set([
  "as_of",
  "updated_on",
  "checked_on",
  "notification_date",
  "publication_date",
  "order_date",
  "document_date",
  "effective_from",
  "effective_until",
]);

// Offline integrity checks establish consistency, never the legal correctness
// or currentness of a source. No approval state is written by this audit.
function referenceIntegrity(documents = REFERENCES) {
  const fingerprints = new Set();
  const issues = [],
    checks = {
      documents: 0,
      links: 0,
      source_references: 0,
      local_pdf_hashes: 0,
      tod_day_schedules: 0,
    };
  const jurisdictions = new Set(
    documents.regulatory.jurisdictions.map((j) => j.id),
  );
  const error = (file, location, message) =>
    issues.push({ severity: "error", collection: file, location, message });
  for (const [file, document] of Object.entries(documents)) {
    checks.documents++;
    if (document.commercial_use !== false)
      error(
        file,
        "commercial_use",
        "Research must remain outside approved calculations.",
      );
    const sourceIds = new Set((document.sources || []).map((s) => s.id));
    const recordIds = new Set((document.records || []).map((r) => r.id));
    function walk(value, location) {
      if (Array.isArray(value)) {
        const ids = value.map((v) => v?.id).filter(Boolean);
        if (new Set(ids).size !== ids.length)
          error(file, location, "Duplicate IDs in a collection.");
        value.forEach((v, i) => walk(v, `${location}[${i}]`));
        return;
      }
      if (!value || typeof value !== "object") return;
      if (value.commercial_use === true)
        error(file, location, "Research cannot claim approved commercial use.");
      if (
        value.effective_from &&
        value.effective_until &&
        value.effective_from > value.effective_until
      )
        error(file, location, "Effective dates are reversed.");
      if (value.state_id && !jurisdictions.has(value.state_id))
        error(file, location, "State is absent from the national directory.");
      if (value.parent_id && !recordIds.has(value.parent_id))
        error(file, location, "Parent instrument is missing.");
      for (const [key, item] of Object.entries(value)) {
        const at = `${location}.${key}`;
        if (dateKeys.has(key) && item !== null && item !== undefined) {
          try {
            date(item, key);
          } catch {
            error(file, at, "Invalid calendar date.");
          }
        }
        if (["url", "source_url"].includes(key) && item) {
          checks.links++;
          try {
            const link = new URL(item);
            if (link.protocol !== "https:" || link.username || link.password)
              throw new Error();
          } catch {
            error(
              file,
              at,
              "Evidence link must be a public HTTPS URL without credentials.",
            );
          }
        }
        if (
          ["document_hash", "sha256"].includes(key) &&
          item &&
          !/^[a-f0-9]{64}$/i.test(item)
        )
          error(file, at, "Invalid SHA-256 fingerprint.");
        if (key === "source_id" || key === "source_ids") {
          for (const id of Array.isArray(item) ? item : [item]) {
            checks.source_references++;
            if (!sourceIds.has(id)) error(file, at, `Missing source: ${id}.`);
          }
        }
        walk(item, at);
      }
      if (value.local_evidence) {
        if (!/^[a-z0-9-]+$/.test(value.local_evidence)) {
          error(file, location, "Invalid local evidence identifier.");
          return;
        }
        try {
          const bytes = fs.readFileSync(
            path.join(referenceRoot, "evidence", `${value.local_evidence}.pdf`),
          );
          const hash = createHash("sha256").update(bytes).digest("hex");
          if (hash !== value.document_hash) throw new Error();
          if (!fingerprints.has(hash)) checks.local_pdf_hashes++;
          fingerprints.add(hash);
        } catch {
          error(
            file,
            location,
            "Local evidence is missing or differs from its recorded fingerprint.",
          );
        }
      }
    }
    walk(document, file);
  }
  for (const name of ["open-access", "tod", "settlement-rulebook"]) {
    const ids = new Set(documents[name].jurisdictions.map((j) => j.id));
    if (
      ids.size !== jurisdictions.size ||
      [...jurisdictions].some((id) => !ids.has(id))
    )
      error(
        name,
        "jurisdictions",
        "National coverage rows must match all 36 jurisdictions.",
      );
  }
  const book = documents["settlement-rulebook"];
  const ruleFields = new Set(book.fields.map((f) => f.id));
  const selectors = new Set([
    "power_type",
    "procurement_type",
    "technology",
    "route",
    "installation",
    "discom_ids",
    "capacity_pct_max",
    "capacity_pct_gt",
    "commissioned_from",
    "commissioned_until",
    "oa_granted_from",
    "oa_granted_until",
  ]);
  for (const r of book.rules) {
    if (
      !ruleFields.has(r.field) ||
      !r.value ||
      typeof r.value !== "object" ||
      !r.when ||
      !r.source_references?.length
    )
      error(
        "settlement-rulebook",
        r.id,
        "Structured settlement rules need a known field, typed value, selectors and clause references.",
      );
    for (const [key, value] of Object.entries(r.when || {})) {
      if (!selectors.has(key))
        error("settlement-rulebook", r.id, "Unknown settlement selector.");
      if (/^(commissioned|oa_granted)_(from|until)$/.test(key))
        try {
          date(value, key);
        } catch {
          error(
            "settlement-rulebook",
            r.id,
            "Invalid calendar date in settlement selector.",
          );
        }
      if (
        key.startsWith("capacity_pct_") &&
        (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
      )
        error(
          "settlement-rulebook",
          r.id,
          "Capacity selectors must be positive finite percentages.",
        );
    }
    if (
      r.effective_from === undefined &&
      r.temporal_status !== "commencement_unconfirmed"
    )
      error(
        "settlement-rulebook",
        r.id,
        "Undated settlement clauses must explicitly flag unconfirmed commencement.",
      );
    for (const s of r.source_references || [])
      if (!s.url || !s.page || !s.clause || !(s.sha256 || s.document_hash))
        error(
          "settlement-rulebook",
          r.id,
          "Settlement clauses require a page, clause and PDF fingerprint.",
        );
  }
  for (const group of documents.tod.groups) {
    try {
      for (const day of validationDates(
        group.slots,
        group.effective_from,
        group.effective_until,
      )) {
        daySlots(group.slots, day);
        checks.tod_day_schedules++;
      }
      for (const slot of group.slots) {
        const kind = slot.adjustment_type || "fixed";
        const value = kind === "absolute" ? slot.energy_rate : slot.rate_delta;
        if (typeof value !== "number" || !Number.isFinite(value))
          throw new Error("ToD prices must be finite numbers.");
        if (
          kind === "percent"
            ? slot.unit !== "%" ||
              slot.basis !== "energy_charge" ||
              value < -100
            : !["fixed", "absolute"].includes(kind) ||
              !["INR/kWh", "INR/kVAh"].includes(energyUnit(slot.unit)) ||
              (kind === "absolute" && value < 0)
        )
          throw new Error(
            "ToD adjustment has an unsupported unit, basis or sign.",
          );
      }
    } catch (e) {
      error("tod", group.id, e.message);
    }
  }
  if (jurisdictions.size !== 36)
    error(
      "regulatory",
      "jurisdictions",
      "Expected 28 states and 8 Union Territories.",
    );
  const utilities = new Map();
  for (const d of [
    ...require("../db/seedData/discoms.json"),
    ...documents.incentives.licensees,
    ...documents.tod.groups.flatMap((g) =>
      g.licensees.map((d) => ({ ...d, state_id: g.state_id })),
    ),
  ]) {
    if (utilities.has(d.id) && utilities.get(d.id) !== d.state_id)
      error(
        "directory",
        d.id,
        "Utility is assigned to conflicting jurisdictions.",
      );
    utilities.set(d.id, d.state_id);
  }
  for (const r of documents.incentives.records) {
    for (const id of r.discom_ids) {
      if (!utilities.has(id) || utilities.get(id) !== r.state_id)
        error(
          "incentives",
          r.id,
          `Utility ${id} is missing or belongs to another state.`,
        );
    }
  }
  for (const c of documents.regulatory.category_candidates) {
    if (utilities.get(c.licensee_id) !== c.jurisdiction)
      error(
        "regulatory",
        c.tariff_code,
        "Tariff family has an inconsistent utility or jurisdiction.",
      );
  }
  return {
    status: issues.length ? "failed" : "passed",
    checks,
    issues,
    live_links_checked: false,
    legal_currentness_verified: false,
  };
}

function dataQuality(store, input = {}) {
  if (
    input.assessment_date !== undefined &&
    typeof input.assessment_date !== "string"
  )
    throw new AtlasError("Assessment date must be one calendar date");
  const day = date(
    input.assessment_date ||
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
  );
  const integrity = referenceIntegrity();
  const library = store.library(),
    entities = directory(library);
  const published = store
    .packages()
    .filter((p) => p.publication_status === "published");
  const invalid = [];
  for (const p of published) {
    try {
      validatePackage(p, store);
    } catch (e) {
      invalid.push({
        severity: "error",
        collection: "published_packages",
        location: p.atlas_version,
        message: e.message,
      });
    }
  }
  const usable = published.filter(
    (p) =>
      !invalid.some((i) => i.location === p.atlas_version) &&
      p.effective_from <= day &&
      p.effective_until >= day,
  );
  const states = entities.states.map((s) => ({
    id: s.id,
    name: s.name,
    authority: s.authority,
    source_url: s.source_url,
    recorded_utilities: entities.discoms.filter((d) => d.state_id === s.id)
      .length,
    tariff_category_families: REFERENCES.regulatory.category_candidates.filter(
      (c) =>
        c.jurisdiction === s.id &&
        c.effective_from <= day &&
        REFERENCES.regulatory.tariff_extracts.some(
          (r) =>
            r.source_id === c.source_id &&
            (!r.effective_until || r.effective_until >= day),
        ),
    ).length,
    tod_profiles: REFERENCES.tod.groups
      .filter(
        (g) =>
          g.state_id === s.id &&
          g.effective_from <= day &&
          g.effective_until >= day,
      )
      .reduce((n, g) => n + g.categories.length * g.licensees.length, 0),
    benefit_references: REFERENCES.incentives.records.filter(
      (r) => r.state_id === s.id,
    ).length,
    settlement_provisions: (
      REFERENCES["state-settlement"].provisions[s.id] || []
    ).length,
    oa_status:
      REFERENCES["open-access"].jurisdictions.find((j) => j.id === s.id)
        ?.evidence_level || "not_extracted",
    numeric_loss_rates: officialRecheck(s.id, "", day, {
      includeInventory: false,
    }).loss_schedules.length,
    active_published_packages: usable.filter((p) => p.context.state_id === s.id)
      .length,
    complete: false,
  }));
  const issues = [...integrity.issues, ...invalid];
  return {
    assessed_at: new Date().toISOString(),
    assessment_date: day,
    status: issues.length ? "needs_correction" : "consistent_research_library",
    integrity: {
      ...integrity,
      status: issues.length ? "failed" : "passed",
      issues,
    },
    published_packages: published.length,
    active_validated_packages: usable.length,
    pending_sources: store
      .sources()
      .filter((s) => s.review_status !== "reviewed").length,
    overdue_sources: store
      .sources()
      .filter((s) => s.next_check_date && s.next_check_date < day)
      .map((s) => ({
        id: s.id,
        title: s.title,
        next_check_date: s.next_check_date,
      })),
    snapshots: Object.entries(REFERENCES).map(([id, d]) => ({
      id,
      checked_on: d.as_of,
      corrections_on: d.updated_on || null,
      assessment_after_snapshot: day > d.as_of,
      review_status: d.review_status,
    })),
    states,
    nationwide_complete: false,
    legal_currentness_verified: false,
    notes: [
      "Integrity checks cover identifiers, evidence references, date formats, HTTPS links and bundled PDF fingerprints. They do not verify live link availability or legal completeness.",
      "Tariff and ToD counts use the selected date. Benefit and settlement counts include historical and partial references; they do not establish entitlement or current applicability.",
      "A package is usable only for its exact approved context and scope. Research counts and entity listings never approve calculations.",
    ],
  };
}
module.exports = { REFERENCES, referenceIntegrity, dataQuality };
