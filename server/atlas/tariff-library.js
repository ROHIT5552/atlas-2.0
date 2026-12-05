const { AtlasError, same, date, digest, fiscalYear } = require("./validation");
const { getReference } = require("./reference-context");
const { categoryTod } = require("./tod");
const { directory } = require("./directory");
const { validatePackage } = require("./resolver");

function scalar(value, name) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > 250)
    throw new AtlasError(`${name} must be a short text value`);
  return value.trim();
}
const within = (period, day) =>
  !day ||
  (period.effective_from &&
    period.effective_from <= day &&
    (!period.effective_until || period.effective_until >= day));
const fy = (record) => {
  try {
    return fiscalYear(record.financial_year || record.period);
  } catch {
    return record.effective_from?.slice(0, 4) || "Undated period";
  }
};
const charge = (name, value, unit, basis) => ({
  name,
  value: value ?? null,
  unit: unit || "Unit not recorded",
  basis,
});

// This is a reading catalogue. Research extracts never enter resolve/calculations.
function tariffLibrary(store, input = {}) {
  const research = getReference("regulatory");
  const stateId = scalar(input.state_id, "State"),
    discomId = scalar(input.discom_id, "DISCOM"),
    periodId = scalar(input.period_id, "Tariff period"),
    categoryId = scalar(input.category_id, "Category"),
    assessmentDate = scalar(input.assessment_date, "Assessment date"),
    mode = scalar(input.mode, "Mode");
  if (!stateId || !discomId) throw new AtlasError("Choose a state and DISCOM");
  if (assessmentDate) date(assessmentDate);
  if (mode && !["example", "published", "reference"].includes(mode))
    throw new AtlasError("Unsupported tariff library mode");
  const library = store.library();
  const entities = directory(library);
  const state = entities.states.find((s) => same(s.id, stateId));
  const discom = entities.discoms.find((d) => same(d.id, discomId));
  if (!state || !discom) throw new AtlasError("State or DISCOM not found", 404);
  if (!same(discom.state_id, state.id))
    throw new AtlasError("The DISCOM does not belong to the selected state");
  const periods = new Map();
  const blockedPackages = [];
  function period(meta) {
    if (!periods.has(meta.id))
      periods.set(meta.id, { ...meta, categories: new Map() });
    return periods.get(meta.id);
  }
  function category(p, meta) {
    if (!p.categories.has(meta.id))
      p.categories.set(meta.id, {
        ...meta,
        rates: [],
        tod: [],
        conditions: [],
        sources: [],
        voltage_levels: [],
      });
    return p.categories.get(meta.id);
  }
  const sources = store.sources();
  function citations(refs = []) {
    return refs.map((ref) => {
      const source = sources.find((s) => s.id === ref.source_id);
      return {
        ...ref,
        title: source?.title || ref.document || ref.source_id,
        url: source?.url || null,
      };
    });
  }

  if (mode !== "example") {
    for (const pack of store
      .packages()
      .filter(
        (p) =>
          p.publication_status === "published" &&
          p.scope?.some((s) => ["tariff", "bill"].includes(s)) &&
          same(p.context.state_id, state.id) &&
          same(p.context.discom_id, discom.id),
      )) {
      try {
        validatePackage(pack, store);
      } catch (error) {
        if (!(error instanceof AtlasError)) throw error;
        blockedPackages.push(pack.atlas_version);
        continue;
      }
      const p = period({
        id: `published:${pack.effective_from}:${pack.effective_until}`,
        label: `${fy(pack.context)} · Published`,
        source_type: "published",
        review_status: "published",
        commercial_use: true,
        effective_from: pack.effective_from,
        effective_until: pack.effective_until,
      });
      const classification = pack.rules?.tariff_category || {};
      const c = category(p, {
        id: pack.context.consumer_category_id,
        consumer_category_id: pack.context.consumer_category_id,
        code: classification.code || pack.context.tariff_category_code || "",
        name: classification.name || pack.context.consumer_category_id,
        review_status: "published",
        commercial_use: true,
      });
      c.rates.push({
        id: pack.atlas_version,
        voltage: pack.context.voltage_level,
        context: {
          ...pack.context,
          assessment_date: pack.effective_from,
          mode: "published",
        },
        charges: pack.components
          .filter((v) => v.component_id.startsWith("tariff."))
          .map((v) =>
            charge(v.component_id.slice(7), v.value, v.unit, v.basis),
          ),
        conditions: [
          "Applicable only to the published package's route and connection context.",
        ],
        source_references: citations(
          pack.components.flatMap((v) => v.source_references || []),
        ),
        review_status: "published",
        commercial_use: true,
      });
      if (pack.rules?.tod_slots?.length)
        c.tod.push({
          profile_id: pack.atlas_version,
          slots: pack.rules.tod_slots,
          voltage: pack.context.voltage_level,
          route: pack.context.procurement_type,
          review_status: "published",
          source_references: citations(
            pack.rules.tod_slots.flatMap((s) => s.source_references || []),
          ),
        });
      c.voltage_levels.push(pack.context.voltage_level);
    }
  }

  if (!mode || mode === "reference") {
    for (const item of research.category_candidates.filter(
      (c) => same(c.jurisdiction, state.id) && same(c.licensee_id, discom.id),
    )) {
      const source = research.sources.find((s) => s.id === item.source_id);
      const p = period({
        id: `research:${item.source_id}:${item.period}`,
        label: `${item.period} · Order ${source.order_date || source.publication_date || "date pending"} · Pending review`,
        source_type: "research",
        review_status: "pending_independent_review",
        commercial_use: false,
        effective_from: item.effective_from,
        effective_until:
          research.tariff_extracts.find((r) => r.source_id === item.source_id)
            ?.effective_until || null,
      });
      const c = category(p, {
        id: item.tariff_code,
        code: item.tariff_code,
        name: item.name,
        consumer_category_id: null,
        review_status: item.review_status,
        commercial_use: false,
      });
      c.sources.push({
        title: source.title,
        url: source.url,
        page: item.page,
        clause: "FY 2026-27 tariff schedule",
        document_hash: source.document_hash,
      });
      c.conditions.push(
        "Category family extracted from the order. Detailed eligibility, load/slab bands and subsequent changes await review.",
      );
      c.tod.push(
        ...categoryTod(
          state.id,
          discom.id,
          item.tariff_code,
          p.effective_from,
          p.effective_until,
        ),
      );
      for (const r of research.tariff_extracts.filter(
        (r) =>
          r.source_id === item.source_id && r.tariff_code === item.tariff_code,
      )) {
        c.rates.push({
          id: `${item.tariff_code}:${r.variant_id || r.voltage_class_as_printed}`,
          voltage: r.voltage_class_as_printed,
          band: r.band_as_printed || null,
          raw_source_cells: r.raw_source_cells || null,
          context: null,
          charges: r.charges || [
            charge("Demand", r.demand_charge, r.demand_unit),
            charge("Energy", r.energy_charge, r.energy_unit),
            charge("Wheeling", r.wheeling_charge, r.energy_unit),
          ],
          conditions: r.conditions || [
            "Base schedule only. A source dash remains unassessed; FAC, taxes, ToD and complete billing conditions require review.",
          ],
          source_references: [
            {
              title: source.title,
              url: source.url,
              page: r.page,
              clause: r.clause,
              checked_on: r.checked_on || source.checked_on,
            },
          ],
          review_status: r.review_status,
          commercial_use: false,
        });
      }
    }
  }

  if (mode !== "published") {
    for (const r of library.tariffs.filter(
      (t) =>
        (mode !== "example" || t.review_status === "example") &&
        (mode !== "reference" || t.review_status !== "example") &&
        same(t.state_id, state.id) &&
        same(t.discom_id, discom.id),
    )) {
      const example = r.review_status === "example";
      const status = example ? "example" : "pending_independent_review";
      const key = digest({
        source: r.source_document,
        fy: r.financial_year,
        from: r.effective_from,
        until: r.effective_until || r.effective_to,
      }).slice(0, 16);
      const p = period({
        id: `${example ? "example" : "pending"}:${key}`,
        label: `${fy(r)} · ${example ? "Generated example" : "Pending review"}`,
        source_type: example ? "example" : "pending",
        review_status: status,
        commercial_use: false,
        effective_from: r.effective_from,
        effective_until: r.effective_until || r.effective_to || null,
      });
      const keyCategory = `${r.consumer_category_id}:${r.tariff_category_code || ""}`;
      const c = category(p, {
        id: keyCategory,
        code: r.tariff_category_code || "",
        name: r.tariff_category_name || r.name || r.consumer_category_id,
        consumer_category_id: r.consumer_category_id,
        review_status: status,
        commercial_use: false,
      });
      c.rates.push({
        id: r.id,
        voltage: r.voltage_level,
        context: example
          ? {
              state_id: state.id,
              discom_id: discom.id,
              consumer_category_id: r.consumer_category_id,
              voltage_level: r.voltage_level,
              assessment_date: r.effective_from,
              connection_type: r.connection_type,
              mode: "example",
            }
          : null,
        charges: [
          charge("Energy", r.energy_charge, r.energy_charge_unit),
          charge("Demand", r.demand_charge, r.demand_charge_unit),
          charge("Fixed", r.fixed_charge, r.fixed_charge_unit),
          charge(
            "FAC / FPPAS",
            r.fac_fppas,
            r.fac_fppas_unit || "Unit not separately recorded",
          ),
          charge(
            "Electricity duty",
            r.electricity_duty,
            r.electricity_duty_unit,
          ),
          charge("Other cess", r.other_cess, "Unit not separately recorded"),
        ],
        conditions: [
          r.notes,
          r.power_factor_incentive,
          r.power_factor_penalty,
        ].filter(Boolean),
        source_references: r.source_references?.length
          ? citations(r.source_references)
          : [
              {
                title: r.source_document || "Reference not recorded",
                page: r.source_page,
                url: null,
                review_status: status,
              },
            ],
        review_status: status,
        commercial_use: false,
      });
      c.voltage_levels.push(r.voltage_level);
      // Never borrow another category's ToD or an adjacent period's profile.
      for (const tod of library.todProfiles.filter(
        (t) =>
          same(t.state_id, state.id) &&
          same(t.discom_id, discom.id) &&
          t.tariff_category_code === r.tariff_category_code &&
          t.voltage_level === r.voltage_level &&
          t.effective_from === p.effective_from &&
          (t.effective_until || t.effective_to || null) === p.effective_until,
      )) {
        if (
          example &&
          tod.review_status === "example" &&
          !c.tod.some((t) => t.profile_id === tod.id)
        )
          c.tod.push({
            profile_id: tod.id,
            season: tod.season,
            voltage: tod.voltage_level,
            conditions: [tod.notes].filter(Boolean),
            slots: tod.slots,
            review_status: "example",
          });
      }
    }
  }
  const rank = { published: 0, research: 1, pending: 2, example: 3 };
  const available = [...periods.values()]
    .filter((p) => within(p, assessmentDate))
    .sort(
      (a, b) =>
        rank[a.source_type] - rank[b.source_type] ||
        String(b.effective_from).localeCompare(String(a.effective_from)) ||
        a.id.localeCompare(b.id),
    );
  const selected = periodId
    ? available.find((p) => p.id === periodId)
    : available[0];
  if (periodId && !selected)
    throw new AtlasError(
      "Tariff period is not available for this DISCOM and date",
      404,
    );
  const categories = [...(selected?.categories.values() || [])].map((c) => ({
    ...c,
    voltage_levels: [...new Set(c.voltage_levels)],
  }));
  const detail = categoryId
    ? categories.find((c) => c.id === categoryId)
    : categories[0];
  if (categoryId && !detail)
    throw new AtlasError("Category is not in the selected tariff period", 404);
  const assessmentCategories = new Map();
  for (const p of available) {
    if (
      p.source_type !== "published" &&
      !(mode === "example" && p.source_type === "example")
    )
      continue;
    for (const c of p.categories.values()) {
      if (!c.consumer_category_id) continue;
      const previous = assessmentCategories.get(c.id);
      assessmentCategories.set(c.id, {
        id: c.id,
        code: c.code,
        name: c.name,
        consumer_category_id: c.consumer_category_id,
        voltage_levels: [
          ...new Set([
            ...(previous?.voltage_levels || []),
            ...c.voltage_levels,
          ]),
        ],
      });
    }
  }
  return {
    state: { id: state.id, name: state.name },
    discom: { id: discom.id, name: discom.name },
    periods: available.map(({ categories: rows, ...p }) => ({
      ...p,
      category_count: rows.size,
    })),
    selected_period_id: selected?.id || null,
    categories: categories.map(
      ({ rates, tod, conditions, sources: refs, ...c }) => c,
    ),
    selected_category_id: detail?.id || null,
    assessment_categories: [...assessmentCategories.values()],
    detail: detail || null,
    warnings: [
      ...(blockedPackages.length
        ? [
            `${blockedPackages.length} published package(s) failed current evidence checks and are excluded from these tariff records.`,
          ]
        : []),
      "Categories come from this DISCOM's tariff schedules. Research and example records are not approved calculation inputs.",
    ],
  };
}
module.exports = { tariffLibrary };
