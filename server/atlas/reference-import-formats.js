const { AtlasError, date } = require("./validation");
const { daySlots, energyUnit, validationDates } = require("./tod-pricing");
const { validSettlementRuleValue } = require("./settlement-rulebook");

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function invalid(path, reason) {
  throw new AtlasError(
    path + " " + reason + ".",
    422,
    "invalid_reference_import",
    [path],
  );
}

function check(matches, reason) {
  return (value, path) => {
    if (!matches(value)) invalid(path, reason);
  };
}

const string = check((value) => typeof value === "string", "must be text");
const text = check(
  (value) => typeof value === "string" && value.trim().length > 0,
  "must be text and cannot be blank",
);
const id = check(
  (value) =>
    typeof value === "string" && /^[a-z0-9][a-z0-9._:-]{0,149}$/i.test(value),
  "must be a valid identifier",
);
const number = check(Number.isFinite, "must be a finite number");
const integer = check(
  (value) => Number.isSafeInteger(value) && value > 0,
  "must be a positive whole number",
);
const boolean = check(
  (value) => typeof value === "boolean",
  "must be true or false",
);
const object = check(isObject, "must be an object");
const equal = (expected) =>
  check(
    (value) => value === expected,
    "must equal " + JSON.stringify(expected),
  );
const nullable = (validate) => (value, path) => {
  if (value !== null) validate(value, path);
};
const optional = (validate) => (value, path) => {
  if (value !== undefined) validate(value, path);
};

function calendarDate(value, path) {
  try {
    date(value, path);
  } catch {
    invalid(path, "must be a calendar date in YYYY-MM-DD format");
  }
}

function https(value, path) {
  text(value, path);
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return;
  } catch {
    // Malformed and unsupported links share the same validation error.
  }
  invalid(path, "must be an HTTPS URL without credentials");
}

const field = (path, key) => path + "." + key;
const itemAt = (path, index) => path + "[" + index + "]";

function list(validate, min = 0) {
  return (value, path) => {
    if (!Array.isArray(value)) invalid(path, "must be an array");
    if (value.length < min) invalid(path, "must contain at least one entry");
    value.forEach((item, index) => validate(item, itemAt(path, index)));
  };
}

function record(fields, strict = false) {
  return (value, path) => {
    object(value, path);
    if (strict) {
      for (const key of Object.keys(value))
        if (!Object.hasOwn(fields, key))
          invalid(field(path, key), "is not supported for this dataset");
    }
    for (const [key, validate] of Object.entries(fields))
      validate(
        Object.hasOwn(value, key) ? value[key] : undefined,
        field(path, key),
      );
  };
}

const records = (fields, min = 0) => list(record(fields), min);
const strings = list(text);
const ids = list(id);
const source = { id, title: text, url: https };
const link = { title: text, url: https };
const named = { id, name: text };
const effectiveDates = {
  effective_from: calendarDate,
  effective_until: calendarDate,
};
const nullableDates = {
  effective_from: nullable(calendarDate),
  effective_until: nullable(calendarDate),
};
const pending = { review_status: text, commercial_use: equal(false) };
const page = check(
  (value) =>
    (typeof value === "string" && value.trim()) ||
    (Number.isSafeInteger(value) && value > 0),
  "must be a page number or page label",
);
const citation = { url: https, clause: text, page };
const observation = {
  topic: text,
  finding: text,
  evidence_level: text,
  source_references: records(citation),
};
const scopedFinding = {
  id,
  state_id: id,
  discom_ids: ids,
  checked_on: calendarDate,
  source_references: records({ ...citation, source_id: id, title: text }, 1),
  ...pending,
};
const tariff = {
  tariff_code: text,
  name: text,
  source_id: id,
  page: integer,
  period: text,
  ...pending,
};
const common = {
  schema_version: equal(1),
  as_of: calendarDate,
  ...pending,
  scope_note: text,
  updated_on: optional(calendarDate),
};

function provisions(value, path) {
  object(value, path);
  if (!Object.keys(value).length)
    invalid(path, "must include at least one jurisdiction");
  for (const [state, entries] of Object.entries(value)) {
    const at = field(path, state);
    id(state, at);
    records(observation)(entries, at);
  }
}

const formats = new Map(
  [
    [
      "regulatory",
      "Regulatory and tariffs",
      {
        title: text,
        sources: records(
          {
            ...source,
            ...pending,
            authority: text,
            jurisdiction: text,
            evidence_level: text,
            legal_status: text,
            checked_on: calendarDate,
            notes: string,
            applicability_scope: text,
            discom_ids: ids,
          },
          1,
        ),
        jurisdictions: records(
          {
            ...named,
            authority: text,
            source_url: https,
            screening_status: text,
            findings: string,
            in_example_catalogue: boolean,
            commercial_status: text,
          },
          1,
        ),
        gaps: records({
          id,
          severity: text,
          title: text,
          detail: text,
          status: text,
        }),
        category_candidates: records({
          ...tariff,
          licensee_id: id,
          jurisdiction: id,
          effective_from: calendarDate,
        }),
        tariff_extracts: records({
          ...tariff,
          ...effectiveDates,
          voltage_class_as_printed: text,
          energy_charge: optional(nullable(number)),
          demand_charge: optional(nullable(number)),
          wheeling_charge: optional(nullable(number)),
          charges: optional(
            records({ name: text, unit: text, value: nullable(number) }),
          ),
        }),
        connection_dimensions: records({
          ...named,
          examples: strings,
          status: text,
        }),
        billing_layers: strings,
      },
    ],
    [
      "open-access",
      "Open access",
      {
        central_sources: records({ ...link, notes: string }),
        logic_checks: records({ ...named, detail: text }),
        loss_guidance: strings,
        jurisdictions: records(
          {
            id,
            authority: text,
            evidence_level: text,
            conventional_framework: text,
            green_framework: text,
            latest_change: text,
            notes: string,
            sources: records({ ...link, document_status: text }),
          },
          1,
        ),
      },
    ],
    [
      "tod",
      "Time of day (ToD)",
      {
        central_reference: record({ ...link, note: text }),
        page_convention: text,
        sources: records(
          {
            ...source,
            page,
            clause: text,
            document_hash: nullable(text),
            evidence_level: text,
            checked_on: calendarDate,
            ...pending,
          },
          1,
        ),
        jurisdictions: records(
          {
            ...named,
            authority: text,
            status: text,
            note: text,
            references: records(link),
          },
          1,
        ),
        groups: records(
          {
            id,
            state_id: id,
            licensees: records(named, 1),
            categories: records({ code: text, name: text }, 1),
            slots: records(
              {
                slot_name: text,
                start_time: text,
                end_time: text,
                unit: text,
                basis: text,
                adjustment_type: optional(text),
                rate_delta: optional(number),
                energy_rate: optional(number),
                minimum_energy_rate: optional(number),
                months: optional(list(integer, 1)),
              },
              1,
            ),
            source_ids: list(id, 1),
            conditions: strings,
            energy_units: list(text, 1),
            ...effectiveDates,
            voltage_scope: text,
            ...pending,
          },
          1,
        ),
        unextracted_categories: records({
          state_id: id,
          discom_id: id,
          code: text,
          name: text,
          status: text,
          note: text,
        }),
      },
    ],
    [
      "state-settlement",
      "State settlement",
      {
        nationwide_complete: equal(false),
        fields: records({ ...named, check: text }, 1),
        provisions,
      },
    ],
    [
      "central-law",
      "Central acts and rules",
      {
        nationwide_complete: equal(false),
        topics: list(text, 1),
        records: records(
          {
            id,
            title: text,
            topic: text,
            instrument_type: text,
            legal_status: text,
            jurisdiction: text,
            ...pending,
            evidence_level: text,
            notification_date: nullable(calendarDate),
            ...nullableDates,
            parent_id: nullable(id),
            summary: text,
            sources: records(
              { ...link, clause: text, page: nullable(page) },
              1,
            ),
            remaining_checks: text,
          },
          1,
        ),
      },
    ],
    [
      "incentives",
      "Incentives and subsidies",
      {
        sources: records(
          {
            ...source,
            clause: text,
            evidence_level: text,
            checked_on: calendarDate,
          },
          1,
        ),
        licensees: records({ ...named, state_id: id }),
        records: records(
          {
            id,
            title: text,
            state_id: nullable(id),
            scope: text,
            discom_ids: ids,
            kind: text,
            beneficiaries: strings,
            source_ids: list(id, 1),
            benefit: record({ headline: text, basis: text }),
            eligibility: strings,
            exclusions: strings,
            ...nullableDates,
            policy_status: text,
            validity_note: text,
            stacking_note: text,
            application: record({ method: text }),
          },
          1,
        ),
      },
    ],
    [
      "official-recheck",
      "Official source rechecks",
      {
        sources: records({
          ...source,
          authority: text,
          jurisdiction: text,
          legal_status: text,
          page,
          clause: text,
          publication_date: nullable(calendarDate),
          effective_from: nullable(calendarDate),
          notes: string,
          evidence_level: text,
          local_evidence: optional(id),
          document_hash: text,
          document_pages: integer,
          ...pending,
          checked_on: calendarDate,
          applicability_scope: text,
          discom_ids: ids,
        }),
        additional_source_ids: ids,
        checks: records(
          {
            ...source,
            jurisdiction: text,
            checked_on: calendarDate,
            classification: text,
            retrieval_status: text,
            check_result: text,
            retrieved_sha256: nullable(text),
            registered_sha256: nullable(text),
            fingerprint_matches: nullable(boolean),
            finding: text,
            independent_approval: equal(false),
          },
          1,
        ),
        loss_schedules: records({
          ...scopedFinding,
          ...effectiveDates,
          network: text,
          stage: text,
          voltage_scope: text,
          rate_percent: number,
          rate_basis: text,
        }),
        oa_findings: records({
          ...scopedFinding,
          ...nullableDates,
          title: text,
          topic: text,
          finding: text,
        }),
        demo_gaps: records({ id, title: text, detail: text }),
        untrusted_directory_links: records({
          url: https,
          checked_on: calendarDate,
          finding: text,
        }),
      },
    ],
    [
      "settlement-rulebook",
      "Settlement rulebook",
      {
        nationwide_complete: equal(false),
        fields: records(named, 1),
        sources: records(
          {
            ...source,
            ...pending,
            authority: text,
            jurisdiction: text,
            document_hash: text,
            checked_on: calendarDate,
            legal_status: text,
            retrieval_status: text,
            pages: integer,
          },
          1,
        ),
        jurisdictions: records(
          {
            id,
            authority: text,
            framework: text,
            framework_checked_on: calendarDate,
            official_registers: records({ ...link, document_status: text }),
            observations: records(observation),
            ...pending,
            remaining_research: text,
          },
          1,
        ),
        rules: records(
          {
            id,
            state_id: id,
            field: id,
            value: object,
            display: text,
            source_references: records(citation, 1),
            when: record(
              {
                power_type: optional(strings),
                procurement_type: optional(strings),
                technology: optional(strings),
                route: optional(strings),
                installation: optional(strings),
                discom_ids: optional(ids),
                capacity_pct_max: optional(number),
                capacity_pct_gt: optional(number),
                commissioned_from: optional(calendarDate),
                commissioned_until: optional(calendarDate),
                oa_granted_from: optional(calendarDate),
                oa_granted_until: optional(calendarDate),
              },
              true,
            ),
            checked_on: calendarDate,
            ...pending,
          },
          1,
        ),
        central_references: records({
          ...citation,
          source_id: id,
          sha256: text,
        }),
      },
    ],
  ].map(([dataset, label, schema]) => [
    dataset,
    {
      id: dataset,
      label,
      example_filename: dataset + "-example.json",
      validate: record({ ...common, ...schema }, true),
    },
  ]),
);

const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
const dateFields = new Set([
  "as_of",
  "updated_on",
  "checked_on",
  "framework_checked_on",
  "notification_date",
  "publication_date",
  "order_date",
  "document_date",
  "gazette_date",
  "gazette_issue_date",
  "letter_date",
  "circulation_date",
  "effective_from",
  "effective_until",
]);
const hashFields = new Set([
  "document_hash",
  "sha256",
  "retrieved_sha256",
  "registered_sha256",
  "archive_sha256",
]);
const unapprovedFields = new Set([
  "commercial_use",
  "independent_approval",
  "nationwide_complete",
]);
const reviewStatuses = new Set(["pending_independent_review", "incomplete"]);
const maxNodes = 65_000;

function validateStructure(document) {
  if (Array.isArray(document.sources) && document.sources.length > maxNodes)
    invalid("$.sources", "exceeds JSON complexity limits");
  const sourceIds = new Set(
    Array.isArray(document.sources)
      ? document.sources.map((entry) => entry?.id)
      : [],
  );
  let nodes = 0;
  function inspect(value, path, depth) {
    if (++nodes > maxNodes || depth > 25)
      invalid(path, "exceeds JSON complexity limits");
    if (typeof value === "number") {
      number(value, path);
      return;
    }
    if (typeof value === "string") {
      if (
        value.length > 15_000 ||
        value.includes("\0") ||
        !value.isWellFormed()
      )
        invalid(path, "contains oversized or invalid text");
      return;
    }
    if (Array.isArray(value)) {
      const seen = new Set();
      value.forEach((item, index) => {
        const at = itemAt(path, index);
        if (isObject(item) && Object.hasOwn(item, "id")) {
          id(item.id, field(at, "id"));
          if (seen.has(item.id))
            invalid(field(at, "id"), "is duplicated in this list");
          seen.add(item.id);
        }
        inspect(item, at, depth + 1);
      });
      return;
    }
    if (!isObject(value)) return;
    if (
      typeof value.effective_from === "string" &&
      typeof value.effective_until === "string" &&
      value.effective_from > value.effective_until
    )
      invalid(field(path, "effective_until"), "precedes effective_from");
    for (const [key, item] of Object.entries(value)) {
      if (
        forbiddenKeys.has(key) ||
        key.length > 150 ||
        key.includes("\0") ||
        !key.isWellFormed()
      )
        invalid(path, "contains an unsupported property name");
      const at = field(path, key);
      if (unapprovedFields.has(key) && item !== false)
        invalid(at, "must be false for reference imports");
      if (key === "review_status" && !reviewStatuses.has(item))
        invalid(at, "must indicate research pending review");
      if (dateFields.has(key) && item !== null) calendarDate(item, at);
      if ((key === "url" || key.endsWith("_url")) && item !== null)
        https(item, at);
      if (
        key === "local_evidence" &&
        item !== null &&
        (typeof item !== "string" || !/^[a-z0-9-]+$/.test(item))
      )
        invalid(at, "must be a local evidence identifier");
      if (
        hashFields.has(key) &&
        item !== null &&
        (typeof item !== "string" || !/^[a-f0-9]{64}$/i.test(item))
      )
        invalid(at, "must be a SHA-256 fingerprint");
      if (key === "source_id" || key === "source_ids") {
        const entries = key === "source_id" ? [item] : item;
        ids(entries, at);
        if (entries.some((id) => !sourceIds.has(id)))
          invalid(at, "points to a missing source in this file");
      }
      inspect(item, at, depth + 1);
    }
  }
  inspect(document, "$", 0);
}

function validateTod(document) {
  const jurisdictions = new Set(
    document.jurisdictions.map((entry) => entry.id),
  );
  let scheduleWork = 0;
  for (const [index, group] of document.groups.entries()) {
    const path = itemAt("$.groups", index);
    if (!jurisdictions.has(group.state_id))
      invalid(path + ".state_id", "is missing from jurisdictions");
    const units = new Set(group.energy_units.map(energyUnit));
    if ([...units].some((unit) => !["INR/kWh", "INR/kVAh"].includes(unit)))
      invalid(
        path + ".energy_units",
        "must contain supported ToD energy units",
      );
    if (
      new Set(group.categories.map(({ code }) => code)).size !==
      group.categories.length
    )
      invalid(path + ".categories", "contains duplicate tariff category codes");
    for (const [slotIndex, slot] of group.slots.entries()) {
      const at = itemAt(path + ".slots", slotIndex);
      const kind = slot.adjustment_type || "fixed";
      if (kind === "percent") {
        number(slot.rate_delta, at + ".rate_delta");
        if (
          slot.unit !== "%" ||
          slot.basis !== "energy_charge" ||
          slot.rate_delta < -100
        )
          invalid(
            at,
            "must use an energy-charge percentage and a rebate no lower than -100%",
          );
      } else {
        if (
          !["fixed", "absolute"].includes(kind) ||
          !units.has(energyUnit(slot.unit))
        )
          invalid(at, "must use a supported adjustment type and energy unit");
        const rateField = kind === "absolute" ? "energy_rate" : "rate_delta";
        number(slot[rateField], field(at, rateField));
        if (kind === "absolute" && slot.energy_rate < 0)
          invalid(at + ".energy_rate", "cannot be negative");
      }
      if (slot.minimum_energy_rate < 0)
        invalid(at + ".minimum_energy_rate", "cannot be negative");
    }
    const years =
      Number(group.effective_until.slice(0, 4)) -
      Number(group.effective_from.slice(0, 4));
    scheduleWork +=
      (12 * (years + 1) + 2 * group.slots.length) * group.slots.length;
    if (scheduleWork > 100_000)
      invalid(path + ".slots", "exceeds schedule validation limits");
    try {
      for (const day of validationDates(
        group.slots,
        group.effective_from,
        group.effective_until,
      ))
        daySlots(group.slots, day);
    } catch (error) {
      if (!(error instanceof AtlasError)) throw error;
      invalid(path + ".slots", error.message.replace(/[.!]$/, ""));
    }
  }
}

function validateRulebook(document) {
  const fields = new Set(document.fields.map(({ id }) => id));
  for (const [index, rule] of document.rules.entries()) {
    const path = itemAt("$.rules", index);
    if (!fields.has(rule.field))
      invalid(path + ".field", "is missing from fields");
    if (!Object.keys(rule.value).length)
      invalid(path + ".value", "must specify a rule value");
    if (!validSettlementRuleValue(rule.field, rule.value))
      invalid(path + ".value", "must match this settlement rule field");
    if (
      !rule.effective_from &&
      rule.temporal_status !== "commencement_unconfirmed"
    )
      invalid(
        path + ".effective_from",
        "is required unless commencement is unconfirmed",
      );
    for (const [sourceIndex, reference] of rule.source_references.entries()) {
      if (!reference.sha256 && !reference.document_hash)
        invalid(
          itemAt(path + ".source_references", sourceIndex),
          "must include a PDF fingerprint",
        );
    }
  }
}

function requireReferenceImportFormat(dataset) {
  const format = formats.get(dataset);
  if (!format)
    throw new AtlasError(
      "Choose a supported reference dataset",
      404,
      "unknown_reference_dataset",
    );
  return format;
}

function listReferenceImportFormats() {
  return [...formats.values()].map(({ id, label, example_filename }) => ({
    id,
    label,
    example_filename,
  }));
}

function getReferenceImportExample(dataset) {
  const { example_filename: filename } = requireReferenceImportFormat(dataset);
  const document = require("../reference/examples/" + filename);
  return { filename, document };
}

function validateReferenceImport(dataset, document) {
  const format = requireReferenceImportFormat(dataset);
  object(document, "$");
  validateStructure(document);
  format.validate(document, "$");
  if (dataset === "tod") validateTod(document);
  if (dataset === "settlement-rulebook") validateRulebook(document);
  return document;
}

module.exports = {
  listReferenceImportFormats,
  getReferenceImportExample,
  requireReferenceImportFormat,
  validateReferenceImport,
};
