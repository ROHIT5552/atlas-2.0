const {
  context,
  same,
  voltageMatches,
  fiscalYear,
  digest,
  absent,
  AtlasError,
} = require("./validation");
const MONEY_UNITS = [
  "INR/kWh",
  "INR/kVAh",
  "INR/kVA/month",
  "INR/kW/month",
  "INR/MW/day",
  "INR/month",
  "INR/day",
  "INR/unit",
  "%",
];
const { directory } = require("./directory");
const component = (component_id, value, unit, basis, source) => ({
  component_id,
  value,
  unit,
  basis,
  source_references: source
    ? [{ document: source, review_status: "example" }]
    : [],
  review_status: "example",
});
const active = (r, day) =>
  (!r.effective_from || r.effective_from <= day) &&
  (!(r.effective_until || r.effective_to) ||
    (r.effective_until || r.effective_to) >= day);
const fyMatch = (r, fy) => {
  try {
    return fiscalYear(r.financial_year) === fy;
  } catch {
    return false;
  }
};
function resolve(store, input = {}) {
  const library = store.library(),
    entities = directory(library),
    c = context(input, entities);
  const missing = [
    "state_id",
    "discom_id",
    "consumer_category_id",
    "voltage_level",
    "assessment_date",
  ].filter((k) => !c[k]);
  const state = entities.states.find((s) => same(s.id, c.state_id));
  const discom = entities.discoms.find((d) => same(d.id, c.discom_id));
  const result = {
    status: "requires_verification",
    requested_context: input,
    context: c,
    missing_fields: missing,
    conflicts: [],
    warnings: [],
    atlas_version: null,
    calculation_version: "2.2.0",
    components: [],
    rules: {},
    source_references: [],
  };
  if (c.state_id && !state) result.missing_fields.push("supported_state");
  if (c.discom_id && !discom) result.missing_fields.push("supported_discom");
  if (
    c.connection_type &&
    !library.connectionTypes.some((t) => t.code === c.connection_type)
  )
    result.missing_fields.push("supported_connection_type");
  if (
    c.generator_state_id &&
    !entities.states.some((t) => same(t.id, c.generator_state_id))
  )
    result.missing_fields.push("supported_injection_state");
  if (
    c.generator_voltage &&
    !library.voltageLevels.some((t) => t.code === c.generator_voltage)
  )
    result.missing_fields.push("supported_injection_voltage");
  if (
    c.consumer_category_id &&
    !library.consumerCategories.some((t) =>
      same(t.id, c.consumer_category_id),
    ) &&
    !library.tariffs.some(
      (t) =>
        same(t.state_id, c.state_id) &&
        same(t.discom_id, c.discom_id) &&
        same(t.consumer_category_id, c.consumer_category_id),
    ) &&
    !store
      .packages()
      .some(
        (p) =>
          ["published", "withdrawn"].includes(p.publication_status) &&
          same(p.context.state_id, c.state_id) &&
          same(p.context.discom_id, c.discom_id) &&
          same(p.context.consumer_category_id, c.consumer_category_id),
      )
  )
    result.missing_fields.push("supported_category");
  if (
    c.voltage_level &&
    !library.voltageLevels.some((t) => t.code === c.voltage_level)
  )
    result.missing_fields.push("supported_voltage");
  if (discom && state && !same(discom.state_id, state.id))
    result.conflicts.push("The DISCOM does not belong to the selected state.");
  if (result.conflicts.length) return { ...result, status: "conflict" };
  if (result.missing_fields.length) return result;
  if (input.atlas_version) {
    const pinned = store.getPackage(input.atlas_version);
    if (
      !pinned ||
      !["published", "withdrawn"].includes(pinned.publication_status)
    )
      return { ...result, missing_fields: ["published_atlas_version"] };
    if (!matches(pinned, c))
      return {
        ...result,
        status: "conflict",
        conflicts: ["The pinned package does not apply to this context."],
      };
    if (
      pinned.publication_status === "withdrawn" &&
      ![true, "true"].includes(input.historical_replay)
    )
      return {
        ...result,
        status: "requires_verification",
        missing_fields: ["replacement_for_withdrawn_version"],
        warnings: [
          "This package was withdrawn. Historical replay must be explicitly requested.",
        ],
      };
    return resolved(result, pinned, store);
  }
  if (c.mode === "published") {
    const matchesFound = store
      .packages()
      .filter((p) => p.publication_status === "published" && matches(p, c));
    if (matchesFound.length > 1)
      return {
        ...result,
        status: "conflict",
        conflicts: [
          "Multiple published packages overlap. Select a version or resolve the overlap.",
        ],
      };
    return matchesFound.length
      ? resolved(result, matchesFound[0], store)
      : {
          ...result,
          missing_fields: ["published_package"],
          warnings: [
            "No reviewed package is published for this combination. Example records are available only in explicit example mode.",
          ],
        };
  }
  const tariffs = library.tariffs.filter(
    (t) =>
      same(t.state_id, c.state_id) &&
      same(t.discom_id, c.discom_id) &&
      same(t.consumer_category_id, c.consumer_category_id) &&
      voltageMatches(t.voltage_level, c.voltage_level) &&
      fyMatch(t, c.financial_year) &&
      active(t, c.assessment_date) &&
      (!c.connection_type || t.connection_type === c.connection_type),
  );
  if (!tariffs.length)
    return { ...result, missing_fields: ["example_tariff_for_exact_context"] };
  if (tariffs.length > 1)
    return {
      ...result,
      status: "conflict",
      conflicts: ["More than one tariff matches the full context."],
    };
  const tariff = tariffs[0];
  const missingTariff = [
    "energy_charge",
    "energy_charge_unit",
    "demand_charge",
    "demand_charge_unit",
    "fac_fppas",
    "electricity_duty",
    "electricity_duty_unit",
    "other_cess",
  ].filter((k) => absent(tariff[k]));
  if (missingTariff.length)
    return {
      ...result,
      missing_fields: missingTariff.map((k) => `tariff.${k}`),
    };
  if (
    !["Rs/kWh", "INR/kWh", "Rs/kVAh", "INR/kVAh"].includes(
      tariff.energy_charge_unit,
    )
  )
    return { ...result, missing_fields: ["supported_energy_unit"] };
  c.connection_type = tariff.connection_type;
  const pick = (rows, label) => {
    if (rows.length > 1)
      throw new AtlasError(`Overlapping ${label} definitions`, 422, "conflict");
    return rows[0];
  };
  const tod = pick(
    library.todProfiles.filter(
      (t) =>
        same(t.state_id, c.state_id) &&
        same(t.discom_id, c.discom_id) &&
        t.tariff_category_code === tariff.tariff_category_code &&
        t.voltage_level === c.voltage_level &&
        active(t, c.assessment_date),
    ),
    "TOD",
  );
  const loss = pick(
    library.lossRules.filter(
      (l) =>
        same(l.state_id, c.state_id) &&
        (!l.discom_id || same(l.discom_id, c.discom_id)) &&
        voltageMatches(l.voltage_level, c.voltage_level) &&
        active(l, c.assessment_date),
    ),
    "loss",
  );
  const routeLabels = {
    "third-party": "Third-Party Commercial OA",
    green: "Green Energy Open Access (GEOA)",
    captive: "Captive Power Plant (CPP)",
    "group-captive": "Group Captive (26%/51%)",
  };
  const oa = pick(
    library.oaCharges.filter(
      (o) =>
        same(o.state_id, c.state_id) &&
        same(o.discom_id, c.discom_id) &&
        (o.procurement_type
          ? o.procurement_type === c.procurement_type
          : o.oa_type === routeLabels[c.procurement_type]) &&
        voltageMatches(o.voltage_level, c.voltage_level) &&
        active(o, c.assessment_date),
    ),
    "OA charge",
  );
  const banking = library.bankingRules.find((b) =>
    same(b.state_id, c.state_id),
  );
  const components = [
    component(
      "tariff.energy",
      tariff.energy_charge,
      tariff.energy_charge_unit.includes("kVAh") ? "INR/kVAh" : "INR/kWh",
      "metered_energy",
      tariff.source_document,
    ),
    component(
      "tariff.demand",
      tariff.demand_charge,
      "INR/kVA/month",
      "billing_demand",
      tariff.source_document,
    ),
    component(
      "tariff.fac",
      tariff.fac_fppas,
      "INR/kWh",
      "metered_kwh",
      tariff.source_document,
    ),
    component(
      "tariff.duty",
      tariff.electricity_duty,
      tariff.electricity_duty_unit === "%" ? "%" : "INR/unit",
      "scenario_assessable_base",
      tariff.source_document,
    ),
    component(
      "tariff.cess",
      tariff.other_cess,
      "INR/kWh",
      "metered_kwh",
      tariff.source_document,
    ),
  ];
  if (oa)
    for (const [key, field, unit, basis] of [
      ["wheeling", "wheeling_charge", "INR/kWh", "delivered"],
      [
        "transmission",
        "transmission_charge",
        "INR/MW/day",
        "reserved_capacity",
      ],
      ["css", "css", "INR/kWh", "accepted_energy"],
      ["as", "additional_surcharge", "INR/kWh", "accepted_energy"],
      ["sldc", "sldc_charge", "INR/month", "billing_month"],
      ["scheduling", "scheduling_charge", "INR/day", "operating_days"],
    ])
      components.push(
        component(`oa.${key}`, oa[field], unit, basis, oa.source_document),
      );
  if (loss) {
    components.push(
      component(
        "loss.transmission",
        loss.transmission_loss_pct,
        "%",
        "injected_energy",
        loss.source,
      ),
    );
    components.push(
      component(
        "loss.wheeling",
        loss.wheeling_loss_pct,
        "%",
        "post_transmission_energy",
        loss.source,
      ),
    );
  }
  if (banking)
    components.push(
      component(
        "banking.deduction",
        banking.banking_charge_pct,
        "%",
        "energy_entering_bank",
        banking.source_order,
      ),
    );
  const payload = {
    context: c,
    components,
    rules: {
      tod_slots: tod?.slots || [],
      banking,
      open_access: library.openAccessRules.find((r) =>
        same(r.state_id, c.state_id),
      ),
      captive: library.captiveRules.find((r) => same(r.state_id, c.state_id)),
      metering: library.meteringRules.find((r) => same(r.state_id, c.state_id)),
      scheduling: library.schedulingRules.find((r) =>
        same(r.state_id, c.state_id),
      ),
      dsm: library.dsmRules.find((r) => same(r.state_id, c.state_id)),
      billing: null,
    },
    source_references: [],
    effective_from: tariff.effective_from,
    effective_until: tariff.effective_until,
    tariff,
    discom,
    state,
    loss,
    oa,
    tod,
  };
  return {
    ...result,
    ...payload,
    status: "example",
    atlas_version: null,
    example_snapshot: `example-${digest(payload).slice(0, 20)}`,
    missing_fields: [],
    warnings: [
      "Generated example data. No regulatory applicability or commercial accuracy has been verified.",
      ...(!tod ? ["No TOD profile exists for this period."] : []),
      ...(!oa
        ? ["No OA charge package exists for this voltage and period."]
        : []),
    ],
  };
}
function matches(p, c) {
  return (
    [
      "state_id",
      "discom_id",
      "consumer_category_id",
      "voltage_level",
      "procurement_type",
    ].every((k) => p.context[k] === c[k]) &&
    (!c.connection_type || p.context.connection_type === c.connection_type) &&
    (!p.context.generator_state_id ||
      p.context.generator_state_id === c.generator_state_id) &&
    (!p.context.generator_voltage ||
      p.context.generator_voltage === c.generator_voltage) &&
    p.effective_from <= c.assessment_date &&
    p.effective_until >= c.assessment_date
  );
}
function resolved(base, p, store) {
  try {
    validatePackage(p, store);
  } catch (error) {
    if (!(error instanceof AtlasError)) throw error;
    return {
      ...base,
      missing_fields: ["published_evidence_integrity"],
      warnings: [
        "The saved package failed its evidence or formula checks. Independent correction is required before calculation.",
      ],
    };
  }
  return {
    ...base,
    ...p,
    status: "resolved",
    context: {
      ...base.context,
      connection_type:
        p.context.connection_type || base.context.connection_type,
    },
    atlas_version: p.atlas_version,
    missing_fields: [],
    warnings:
      p.publication_status === "withdrawn"
        ? ["Historical replay of a withdrawn version."]
        : [],
  };
}
function requireResolution(r) {
  if (!["resolved", "example"].includes(r.status))
    throw new AtlasError(
      "Complete the context or publish a reviewed package before calculating.",
      422,
      r.status,
      [...r.missing_fields, ...r.conflicts],
    );
  return r;
}
function values(r) {
  return Object.fromEntries(r.components.map((c) => [c.component_id, c]));
}
function validatePackage(p, store) {
  if (!p || typeof p !== "object" || !p.context)
    throw new AtlasError("A package needs a context");
  const c = context(
    { ...p.context, assessment_date: p.effective_from },
    directory(store.library()),
  );
  const lookup = resolve(store, { ...c, mode: "example" });
  if (!c.connection_type) c.connection_type = lookup.context.connection_type;
  if (
    lookup.conflicts.length ||
    lookup.missing_fields.some((k) =>
      [
        "supported_state",
        "supported_discom",
        "supported_category",
        "supported_voltage",
        "supported_connection_type",
        "supported_injection_state",
        "supported_injection_voltage",
        "state_id",
        "discom_id",
        "consumer_category_id",
        "voltage_level",
      ].includes(k),
    )
  )
    throw new AtlasError(
      "Package context is incomplete or conflicts with the entity master",
    );
  const { date, number } = require("./validation");
  date(p.effective_from, "effective_from");
  date(p.effective_until, "effective_until");
  if (p.effective_from > p.effective_until)
    throw new AtlasError("Effective end precedes effective start");
  if (!Array.isArray(p.components) || !p.components.length)
    throw new AtlasError("Add at least one reviewed component");
  const sources = store.sources(),
    seen = new Set();
  for (const comp of p.components) {
    if (!comp.component_id || seen.has(comp.component_id))
      throw new AtlasError("Component IDs must be unique");
    seen.add(comp.component_id);
    number(comp.value, comp.component_id, undefined, {
      min: comp.component_id.startsWith("tod.") ? -100000 : 0,
      max: 100000000,
    });
    if (
      comp.review_status === "example" ||
      comp.data_origin === "generated-template" ||
      comp.source_references?.some((r) => r.review_status === "example")
    )
      throw new AtlasError(
        "Generated example components cannot enter a reviewed package",
      );
    if (
      comp.component_id.startsWith("loss.") ||
      comp.component_id === "banking.deduction"
    )
      number(comp.value, comp.component_id, undefined, { max: 99.999999 });
    if (
      comp.component_id.startsWith("loss.") &&
      (comp.unit !== "%" ||
        ![
          "injected_energy",
          "stage_input",
          "stage_output",
          "post_transmission_energy",
        ].includes(comp.basis))
    )
      throw new AtlasError(
        "Loss components require a percentage and a supported energy basis",
      );
    if (
      ![...MONEY_UNITS, "kW", "kVA", "MW", "minutes"].includes(comp.unit) ||
      !comp.basis
    )
      throw new AtlasError(
        `Specify the unit and basis for ${comp.component_id}`,
      );
    require("./component-schema").validateComponent(comp);
    if (
      !Array.isArray(comp.source_references) ||
      !comp.source_references.length
    )
      throw new AtlasError(`Attach source references to ${comp.component_id}`);
    for (const ref of comp.source_references) {
      const source = sources.find((s) => s.id === ref.source_id);
      if (!source || !ref.clause || !ref.page)
        throw new AtlasError(
          `A registered source, page and clause are required for ${comp.component_id}`,
        );
      if (!["notified", "effective"].includes(source.legal_status))
        throw new AtlasError(
          "Draft or unassessed sources cannot supply production packages",
        );
      if (source.review_status !== "reviewed")
        throw new AtlasError("Source evidence must be independently reviewed");
      if (
        !require("./source-applicability").sourceApplies(
          source,
          c.state_id,
          c.discom_id,
        )
      )
        throw new AtlasError(
          "Source applicability does not cover the package state and DISCOM",
        );
      if (source.effective_from && source.effective_from > p.effective_from)
        throw new AtlasError(
          "A component is effective before its governing source",
        );
      if (source.effective_until && source.effective_until < p.effective_until)
        throw new AtlasError("The package outlives a governing source");
    }
  }
  if (p.data_origin === "generated-template" || p.review_status === "example")
    throw new AtlasError("Example packages cannot be published");
  const scope = p.scope || ["tariff"],
    rules = p.rules || {},
    compById = Object.fromEntries(p.components.map((c) => [c.component_id, c]));
  if (
    !Array.isArray(scope) ||
    scope.some(
      (s) =>
        ![
          "tariff",
          "bill",
          "settlement",
          "dispatch",
          "losses",
          "connect",
          "guard",
        ].includes(s),
    )
  )
    throw new AtlasError("Unsupported package scope");
  const need = (keys) => {
    for (const key of keys)
      if (!compById[key])
        throw new AtlasError(`Scope requires component ${key}`);
  };
  if (scope.includes("tariff")) need(["tariff.energy"]);
  if (
    scope.includes("dispatch") ||
    scope.includes("settlement") ||
    scope.includes("losses") ||
    rules.network_losses
  ) {
    require("./network-losses").lossStages({
      ...p,
      context: c,
      rules,
      status: "resolved",
    });
  }
  if (scope.includes("bill")) {
    need([
      "tariff.energy",
      "tariff.demand",
      "tariff.fac",
      "tariff.duty",
      "tariff.cess",
      "tariff.fixed",
    ]);
    const units = {
      "tariff.energy": ["INR/kWh", "INR/kVAh"],
      "tariff.demand": ["INR/kVA/month"],
      "tariff.fac": ["INR/kWh"],
      "tariff.cess": ["INR/kWh"],
      "tariff.duty": ["%", "INR/unit"],
      "tariff.fixed": ["INR/month"],
    };
    for (const [key, allowed] of Object.entries(units))
      if (!allowed.includes(compById[key].unit))
        throw new AtlasError(`Unsupported billing unit for ${key}`);
    if (
      !rules.billing ||
      !Array.isArray(rules.billing.duty_base) ||
      !["none", "stepped-percent"].includes(rules.billing.pf_model) ||
      typeof rules.billing.tod_required !== "boolean"
    )
      throw new AtlasError(
        "Bill scope requires explicit billing formula definitions",
      );
    for (const key of [
      "demand_floor_pct",
      "minimum_demand_kva",
      "overdraw_multiplier",
    ])
      number(rules.billing[key], key);
    if (rules.billing.pf_model === "stepped-percent")
      for (const key of [
        "pf_incentive_threshold",
        "pf_penalty_threshold",
        "pf_rebate_per_point_pct",
        "pf_penalty_per_point_pct",
        "pf_max_rebate_pct",
      ])
        number(rules.billing[key], key);
    if (rules.billing.tod_required && !rules.tod_slots?.length)
      throw new AtlasError("TOD billing requires reviewed time slots");
    if (
      rules.billing.tod_required &&
      rules.billing.tod_energy_unit !== compById["tariff.energy"].unit
    )
      throw new AtlasError(
        "Declare the TOD adjustment unit to match the metered energy tariff",
      );
  }
  if (scope.includes("settlement")) {
    need([
      "oa.wheeling",
      "oa.transmission",
      "oa.css",
      "oa.as",
      "oa.sldc",
      "oa.scheduling",
    ]);
    for (const key of ["oa.wheeling", "oa.css", "oa.as"])
      if (
        !["delivered", "accepted_energy", "injected_energy"].includes(
          compById[key].basis,
        )
      )
        throw new AtlasError(`Unsupported charge basis for ${key}`);
    if (rules.banking_policy) {
      need(["banking.deduction"]);
      if (
        rules.banking_policy.period !== "calendar-month" ||
        rules.banking_policy.carry_forward !== false ||
        !rules.banking_policy.allowed_slots?.length
      )
        throw new AtlasError(
          "Banking definition must specify the supported monthly same-slot policy",
        );
    }
  }
  if (
    scope.includes("dispatch") ||
    rules.billing?.tod_required ||
    rules.tod_slots?.length ||
    rules.banking_policy
  ) {
    // ToD amounts and explicit zero bands need evidence of their own.
    if (!Array.isArray(rules.tod_slots))
      throw new AtlasError("ToD slots must be an array");
    for (const slot of rules.tod_slots || []) {
      if (!slot || typeof slot !== "object")
        throw new AtlasError("Each ToD slot must be an object");
      if (
        !Array.isArray(slot.source_references) ||
        !slot.source_references.length
      )
        throw new AtlasError("Attach source references to every ToD slot");
      for (const ref of slot.source_references) {
        const source = sources.find((s) => s.id === ref.source_id);
        if (
          !source ||
          !ref.page ||
          !ref.clause ||
          source.review_status !== "reviewed" ||
          !["notified", "effective"].includes(source.legal_status) ||
          !require("./source-applicability").sourceApplies(
            source,
            c.state_id,
            c.discom_id,
          ) ||
          (source.effective_from && source.effective_from > p.effective_from) ||
          (source.effective_until &&
            source.effective_until < p.effective_until) ||
          slot.review_status === "example" ||
          slot.data_origin === "generated-template" ||
          ref.review_status === "example"
        )
          throw new AtlasError(
            "ToD slots require independently reviewed, in-period source evidence",
          );
      }
    }
    const days = require("./tod-pricing").validationDates(
      rules.tod_slots,
      p.effective_from,
      p.effective_until,
    );
    for (const day of days) {
      require("./tod-pricing").daySlots(rules.tod_slots, day);
      if (
        compById["tariff.energy"] ||
        scope.includes("dispatch") ||
        rules.billing?.tod_required
      )
        require("./calculations").dispatch({
          ...p,
          status: "resolved",
          context: { ...c, assessment_date: day },
          rules,
          warnings: [],
        });
    }
  }
  if (scope.includes("connect") && !rules.approval_requirements?.length)
    throw new AtlasError("Connect scope needs reviewed approval requirements");
  if (scope.includes("guard") && !rules.guard_conditions?.length)
    throw new AtlasError("Guard scope needs reviewed conditions");
  return {
    context: c,
    effective_from: p.effective_from,
    effective_until: p.effective_until,
    components: p.components,
    rules,
    scope,
    source_references: [
      ...new Set(
        p.components
          .flatMap((x) => x.source_references.map((r) => r.source_id))
          .concat(
            (rules.tod_slots || []).flatMap((s) =>
              (s.source_references || []).map((ref) => ref.source_id),
            ),
          ),
      ),
    ],
    interpretation_notes: p.interpretation_notes || "",
    review_status: "pending",
  };
}
module.exports = {
  resolve,
  requireResolution,
  values,
  matches,
  validatePackage,
  active,
};
