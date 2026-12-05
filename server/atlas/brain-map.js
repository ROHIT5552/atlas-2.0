const { AtlasError, date } = require("./validation");
const { directory } = require("./directory");
const { dataQuality, REFERENCES } = require("./data-quality");
const { tariffLibrary } = require("./tariff-library");
const { timeOfDayReview } = require("./tod");
const { incentivesReview } = require("./incentives");
const { centralLaws } = require("./central-laws");
const { stateSettlement } = require("./state-settlement");
const { lossStages } = require("./network-losses");
const { officialRecheck } = require("./official-recheck");

const EDGES = [
  [
    "central-laws",
    "regulations",
    "Read central and state instruments together",
  ],
  ["regulations", "selection", "Explore the selected jurisdiction"],
  ["selection", "tariffs", "Choose this utility's source tariff category"],
  ["selection", "open-access", "Check the state access framework"],
  ["tariffs", "tod", "Check category-specific time bands"],
  ["tariffs", "incentives", "Check separate benefit eligibility"],
  ["open-access", "losses", "Review the networks used by the route"],
  ["open-access", "settlement", "Review energy adjustment and banking"],
];

function sources(refs, checkedOn) {
  return [
    ...new Map(
      refs
        .filter((r) => r?.url)
        .map((r) => [
          `${r.url}:${r.page || ""}:${r.clause || ""}`,
          {
            title: r.title || r.document || "Official source",
            url: r.url,
            page: r.page || null,
            clause: r.clause || null,
            checked_on: r.checked_on || checkedOn,
          },
        ]),
    ).values(),
  ];
}
function topic(
  id,
  title,
  summary,
  count,
  metric,
  scope,
  checkedOn,
  records,
  refs,
  gaps,
) {
  return {
    id,
    title,
    summary,
    count,
    metric,
    scope,
    checked_on: checkedOn,
    status: count ? "research" : "missing",
    commercial_use: false,
    records: records.slice(0, 12),
    preview_limit: 12,
    sources: sources(refs, checkedOn),
    gaps,
    related: EDGES.filter(([a, b]) => a === id || b === id)
      .flatMap(([a, b]) => [a, b])
      .filter((x) => x !== id && x !== "selection"),
  };
}

function brainMapScope(store, input = {}) {
  for (const key of ["state_id", "discom_id", "assessment_date"])
    if (
      input[key] !== undefined &&
      (typeof input[key] !== "string" || input[key].length > 100)
    )
      throw new AtlasError(`${key} must be one short text value`);
  const day = date(input.assessment_date);
  const entities = directory(store.library());
  const state = entities.states.find((s) => s.id === input.state_id);
  if (!state)
    throw new AtlasError("Choose a recorded state or Union Territory", 404);
  const discom = input.discom_id
    ? entities.discoms.find(
        (d) => d.id === input.discom_id && d.state_id === state.id,
      )
    : null;
  if (input.discom_id && !discom)
    throw new AtlasError(
      "The utility is not recorded in this state",
      422,
      "context_conflict",
    );
  return { day, entities, state, discom };
}

// Connections describe research tasks. No edge, count or extract approves a bill.
function brainMap(store, input = {}) {
  const { day, entities, state, discom } = brainMapScope(store, input);
  const quality = dataQuality(store, { assessment_date: day });
  const scope = discom
    ? "Selected utility and date"
    : "Recorded utilities in this state";
  const utilities = entities.discoms.filter(
    (d) => d.state_id === state.id && (!discom || d.id === discom.id),
  );
  const tariffs = [],
    tariffSources = [];
  for (const utility of utilities) {
    const selection = {
      state_id: state.id,
      discom_id: utility.id,
      assessment_date: day,
      mode: "reference",
    };
    const catalogue = tariffLibrary(store, selection);
    for (const period of catalogue.periods) {
      const data = tariffLibrary(store, { ...selection, period_id: period.id });
      for (const category of data.categories) {
        tariffs.push({
          id: `${utility.id}:${period.id}:${category.id}`,
          title: `${category.code ? category.code + " · " : ""}${category.name}`,
          detail: `${utility.name} · ${period.label}`,
          effective_from: period.effective_from,
          effective_until: period.effective_until,
          status: period.source_type,
          discom_id: utility.id,
        });
      }
      tariffSources.push(
        ...(data.detail?.sources || []),
        ...(data.detail?.rates.flatMap((r) => r.source_references) || []),
      );
    }
  }
  const tod = timeOfDayReview({ state_id: state.id, assessment_date: day });
  const profiles = tod.profiles.filter(
    (p) => !discom || p.discom_id === discom.id,
  );
  const benefitQuery = {
    state_id: state.id,
    discom_id: discom?.id || "",
    assessment_date: day,
    limit: "100",
  };
  const benefits = incentivesReview(store, benefitQuery);
  const benefitRecords = [...benefits.records];
  let nextPage = benefits;
  while (nextPage.page.has_more) {
    nextPage = incentivesReview(store, {
      ...benefitQuery,
      offset: String(nextPage.page.offset + nextPage.page.limit),
    });
    benefitRecords.push(...nextPage.records);
  }
  const nonTodBenefits = benefitRecords.filter((r) => r.kind !== "tod_rebate");
  const oa = REFERENCES["open-access"].jurisdictions.find(
    (j) => j.id === state.id,
  );
  const settlement = stateSettlement(state.id, {
    discom_id: discom?.id,
    assessment_date: day,
  });
  const recheck = officialRecheck(state.id, discom?.id, day, {
    includeInventory: false,
  });
  const laws = centralLaws({ assessment_date: day });
  const invalidVersions = new Set(
    quality.integrity.issues
      .filter((i) => i.collection === "published_packages")
      .map((i) => i.location),
  );
  const packages = store
    .packages()
    .filter(
      (p) =>
        p.publication_status === "published" &&
        !invalidVersions.has(p.atlas_version) &&
        p.context.state_id === state.id &&
        (!discom || p.context.discom_id === discom.id) &&
        p.effective_from <= day &&
        p.effective_until >= day,
    );
  const lossPackages = packages.filter((p) => {
    if (!p.scope?.some((s) => ["losses", "settlement", "dispatch"].includes(s)))
      return false;
    try {
      return lossStages({ ...p, status: "resolved" }).length > 0;
    } catch (error) {
      if (!(error instanceof AtlasError)) throw error;
      return false;
    }
  });
  const lossComponents = lossPackages.flatMap((p) =>
    p.components
      .filter((c) => c.component_id.startsWith("loss."))
      .map((c) => ({
        ...c,
        atlas_version: p.atlas_version,
        context: p.context,
      })),
  );
  const registeredSources = store.sources();
  const publishedTod = packages.filter(
    (p) =>
      p.rules?.tod_slots?.length &&
      p.scope?.some((s) =>
        ["tariff", "bill", "dispatch", "settlement"].includes(s),
      ),
  );
  const todRecords = [
    ...profiles.map((p) => ({
      id: p.profile_id,
      title: `${p.tariff_category_code} · ${p.tariff_category_name}`,
      detail: `${p.discom_name} · ${p.slots.length} time bands · ${p.energy_units.join(" / ")}`,
      effective_from: p.effective_from,
      effective_until: p.effective_until,
      status: "research",
    })),
    ...publishedTod.map((p) => ({
      id: p.atlas_version,
      title: p.rules.tariff_category?.name || p.context.consumer_category_id,
      detail: `${p.context.discom_id.toUpperCase()} · ${p.context.voltage_level} · ${p.context.procurement_type} · ${p.rules.tod_slots.length} time bands · exact published context`,
      effective_from: p.effective_from,
      effective_until: p.effective_until,
      status: "published_context",
      context: p.context,
    })),
  ];
  const publishedTodSources = publishedTod.flatMap((p) =>
    p.rules.tod_slots.flatMap((slot) =>
      (slot.source_references || []).map((r) => ({
        ...registeredSources.find((s) => s.id === r.source_id),
        ...r,
      })),
    ),
  );
  const nodes = [
    topic(
      "central-laws",
      "Central laws & rules",
      "Start with the Act, central rules, CEA standards and CERC references.",
      laws.records.length,
      "instrument references",
      "National references · includes drafts and historical instruments",
      laws.as_of,
      laws.records.map((r) => ({
        id: r.id,
        title: r.title,
        detail: r.summary,
        status: r.date_relation,
        effective_from: r.effective_from,
        effective_until: r.effective_until,
      })),
      laws.records.flatMap((r) => r.sources),
      [
        "Clause-specific commencement, amendments and independent review remain pending.",
      ],
    ),
    topic(
      "regulations",
      "State regulations",
      "Identify the state regulator and follow the official instruments behind the access framework.",
      oa.sources.length,
      "official source links",
      "State framework · utility applicability needs review",
      REFERENCES["open-access"].as_of,
      [
        {
          id: "framework",
          title: oa.authority,
          detail: oa.conventional_framework,
        },
        {
          id: "green",
          title: "Green energy open access",
          detail: oa.green_framework,
        },
        {
          id: "changes",
          title: "Changes to reconcile",
          detail: oa.latest_change,
        },
      ],
      oa.sources,
      ["A register link does not establish a complete or operative rule set."],
    ),
    topic(
      "open-access",
      "Open access",
      "Explore eligibility, procurement routes, approvals and access conditions.",
      settlement.provisions.filter((p) =>
        ["distribution_access", "aggregation", "procedure"].includes(p.topic),
      ).length,
      "access clause extracts",
      "State framework · route and connection checks required",
      REFERENCES["open-access"].as_of,
      settlement.provisions
        .filter((p) =>
          ["distribution_access", "aggregation", "procedure"].includes(p.topic),
        )
        .map((p, i) => ({
          id: `access:${i}`,
          title: p.topic.replaceAll("_", " "),
          detail: p.finding,
        })),
      oa.sources,
      [
        "Thresholds, exemptions, charges and operative amendments still need exact-context review.",
      ],
    ),
    topic(
      "settlement",
      "Energy settlement",
      "Follow adjustment, banking, permitted transfers and treatment of surplus energy.",
      settlement.provisions.filter(
        (p) =>
          ![
            "distribution_access",
            "aggregation",
            "procedure",
            "effective_instruments",
          ].includes(p.topic),
      ).length,
      "settlement clause extracts",
      "State framework · no automatic utility policy",
      settlement.checked_on,
      settlement.provisions
        .filter(
          (p) =>
            ![
              "distribution_access",
              "aggregation",
              "procedure",
              "effective_instruments",
            ].includes(p.topic),
        )
        .map((p, i) => ({
          id: `settlement:${i}`,
          title: p.topic.replaceAll("_", " "),
          detail: p.finding,
        })),
      settlement.provisions.flatMap((p) => p.source_references),
      [
        "Selected clauses are partial. Banking rates, cycle, caps, transfers and expiry must be reconciled before calculation.",
      ],
    ),
    topic(
      "tariffs",
      "Tariffs & connections",
      "Consumer and connection categories come from the selected utility's tariff schedule.",
      tariffs.length,
      "source tariff categories",
      scope,
      REFERENCES.regulatory.as_of,
      tariffs,
      tariffSources,
      [
        "Base extracts do not establish a complete bill. FAC, taxes, demand conditions and later orders need review.",
      ],
    ),
    topic(
      "tod",
      "Time of day",
      "Connect the source tariff category to seasonal hours, surcharges and rebates.",
      todRecords.length,
      "dated category profiles",
      scope,
      tod.as_of,
      todRecords,
      [...profiles.flatMap((p) => p.source_references), ...publishedTodSources],
      [
        "Metering, category, voltage and seasonal eligibility still need independent review. Missing profiles are unknown, never a zero surcharge.",
      ],
    ),
    topic(
      "incentives",
      "Rebates & subsidies",
      "Check payment rebates, government bill support and installation grants separately.",
      nonTodBenefits.length,
      "non-ToD benefit references",
      `${scope} · includes state and central discovery references`,
      benefits.as_of,
      nonTodBenefits.map((r) => ({
        id: r.id,
        title: r.title,
        detail: `${r.benefit.headline} · ${r.benefit.basis}`,
        effective_from: r.effective_from,
        effective_until: r.effective_until,
        status: r.date_relation,
      })),
      nonTodBenefits.flatMap((r) => r.source_references),
      [
        "Individual eligibility, utility participation and benefit combinations remain unconfirmed.",
      ],
    ),
    topic(
      "losses",
      "Network losses",
      "Trace injection-to-delivery deductions through the networks actually used.",
      lossComponents.length + recheck.loss_schedules.length,
      "loss references / published components",
      `${scope} · research allowances need route review`,
      recheck.loss_schedules.length ? recheck.checked_on : null,
      [
        ...recheck.loss_schedules.map((c) => ({
          id: c.id,
          title: `${c.network} · ${c.voltage_scope}`,
          detail: `${c.rate_percent}% · ${c.rate_basis}`,
          status: "research",
          effective_from: c.effective_from,
          effective_until: c.effective_until,
        })),
        ...lossComponents.map((c, i) => ({
          id: `${c.atlas_version}:${i}`,
          title: c.component_id,
          detail: `${c.value} ${c.unit} · ${c.basis}`,
          status: "published_context",
          context: c.context,
        })),
      ],
      [
        ...recheck.loss_schedules.flatMap((c) => c.source_references),
        ...lossComponents.flatMap((c) =>
          c.source_references.map((r) => ({
            ...registeredSources.find((s) => s.id === r.source_id),
            ...r,
          })),
        ),
      ],
      [
        "Extracted allowances are pending independent review. Confirm the actual networks, voltage, denominator and settlement procedure; no full route or interstate allowance is inferred. Scenario assumptions are excluded.",
      ],
    ),
  ].map((node) => ({
    ...node,
    status:
      node.count > 0 &&
      ((node.id === "losses" && recheck.loss_schedules.length === 0) ||
        (node.id === "tod" && profiles.length === 0) ||
        (node.id === "tariffs" &&
          tariffs.every((r) => r.status === "published")))
        ? "published_context"
        : node.status,
    published_package_count: packages.filter((p) =>
      node.id === "losses"
        ? lossPackages.includes(p)
        : node.id === "tariffs"
          ? p.scope?.some((s) => ["tariff", "bill"].includes(s))
          : node.id === "settlement"
            ? p.scope?.includes("settlement")
            : node.id === "tod"
              ? publishedTod.includes(p)
              : false,
    ).length,
  }));
  return {
    assessment_date: day,
    context: {
      state_id: state.id,
      discom_id: discom?.id || "",
      assessment_date: day,
    },
    state: { id: state.id, name: state.name, authority: state.authority },
    discom: discom ? { id: discom.id, name: discom.name } : null,
    nodes,
    edges: EDGES.map(([source, target, label]) => ({
      source,
      target,
      label,
      relationship: "research_navigation",
      legal_applicability_confirmed: false,
    })),
    sources: sources(
      nodes.flatMap((node) => node.sources),
      null,
    ),
    // Different units are intentionally never summed into a completeness score.
    summary: {
      topics: nodes.length,
      topics_with_references: nodes.filter((node) => node.count > 0).length,
      topics_missing_extracts: nodes.filter((node) => node.count === 0).length,
      active_published_packages: packages.length,
      mixed_reference_count_is_completeness_score: false,
    },
    coverage: quality.states,
    snapshots: quality.snapshots,
    integrity_status: quality.integrity.status,
    commercial_use: false,
    nationwide_complete: false,
    warnings: [
      "Map connections describe what to research together. They do not establish legal applicability or approval.",
      "Counts describe different record types and cannot be added into a coverage percentage.",
      "National benefits and settlement counts include historical references; category and ToD counts use the assessment date. All jurisdiction coverage remains partial.",
    ],
  };
}
module.exports = { brainMap, brainMapScope };
