const { AtlasError, number, round, date } = require("./validation");

const NETWORKS = [
  "injection-distribution",
  "injection-transmission",
  "ists",
  "delivery-transmission",
  "delivery-distribution",
  "dedicated-line",
];
function lossStages(resolution) {
  const components = resolution.components || [];
  const losses = components.filter((c) => c.component_id.startsWith("loss."));
  const byId = Object.fromEntries(losses.map((c) => [c.component_id, c]));
  const plan = resolution.rules?.network_losses;
  if (
    plan !== undefined &&
    plan !== null &&
    (typeof plan !== "object" ||
      Array.isArray(plan) ||
      !Array.isArray(plan.stages))
  )
    throw new AtlasError("A network path needs an ordered stages array");
  const crossState =
    resolution.context?.generator_state_id &&
    resolution.context.generator_state_id !== resolution.context.state_id;
  if (!plan && crossState)
    throw new AtlasError(
      "An inter-state route needs a reviewed network loss path, including ISTS. State loss templates cannot supply it.",
      422,
      "requires_verification",
      ["network_losses"],
    );
  if (
    !plan &&
    (resolution.context?.generator_state_id ||
      resolution.context?.generator_voltage)
  )
    throw new AtlasError(
      "An explicit injection context needs a reviewed network path. Legacy delivery losses do not assess injection-side networks.",
      422,
      "requires_verification",
      ["network_losses"],
    );
  if (
    !plan &&
    losses.some(
      (c) => !["loss.transmission", "loss.wheeling"].includes(c.component_id),
    )
  )
    throw new AtlasError(
      "Additional network losses need an explicit ordered path",
      422,
      "requires_verification",
      ["network_losses"],
    );
  const stages = plan?.stages || [
    {
      component_id: "loss.transmission",
      network: "delivery-transmission",
      basis: "injected_energy",
    },
    {
      component_id: "loss.wheeling",
      network: "delivery-distribution",
      basis: "post_transmission_energy",
    },
  ];
  if (!Array.isArray(stages) || !stages.length || stages.length > 12)
    throw new AtlasError("Supply 1 to 12 ordered loss stages");
  if (plan) {
    if (
      !["intra-state", "inter-state", "dedicated"].includes(plan.route) ||
      plan.path_complete !== true
    )
      throw new AtlasError("Declare a complete network path and its route");
    if (crossState && plan.route !== "inter-state")
      throw new AtlasError(
        "The network path does not cover the inter-state context",
      );
    if (
      plan.route === "inter-state" &&
      !stages.some((s) => s?.network === "ists")
    )
      throw new AtlasError(
        "An inter-state path must explicitly assess ISTS losses, including any evidenced zero rate",
      );
    if (
      resolution.status === "resolved" &&
      (!resolution.context?.generator_state_id ||
        !resolution.context?.generator_voltage)
    )
      throw new AtlasError(
        "Reviewed network paths require the injection state and voltage",
        422,
        "requires_verification",
      );
  }
  const seen = new Set();
  const result = stages.map((stage, i) => {
    if (!stage || typeof stage !== "object" || Array.isArray(stage))
      throw new AtlasError("Each network stage must be an object");
    const c = byId[stage.component_id];
    if (!c)
      throw new AtlasError(
        `Missing component: ${stage.component_id}`,
        422,
        "requires_verification",
        [stage.component_id],
      );
    if (seen.has(c.component_id))
      throw new AtlasError("A loss component cannot be applied twice");
    seen.add(c.component_id);
    if (c.unit !== "%")
      throw new AtlasError(`${c.component_id} needs %`, 422, "unit_mismatch");
    if (!NETWORKS.includes(stage.network))
      throw new AtlasError("Unknown loss network");
    const basis = stage.basis || c.basis;
    const allowed = plan
      ? ["stage_input", "stage_output", "injected_energy"]
      : [i ? "post_transmission_energy" : "injected_energy"];
    if (!allowed.includes(basis) || c.basis !== basis)
      throw new AtlasError(
        `Unsupported or conflicting loss basis for ${c.component_id}`,
      );
    const value = number(c.value, c.component_id, undefined, {
      max: 99.999999,
    });
    return {
      component_id: c.component_id,
      name: stage.name || stage.network,
      network: stage.network,
      basis,
      loss_pct: value,
      source_references: c.source_references || [],
    };
  });
  if (losses.length !== seen.size)
    throw new AtlasError(
      "Every loss component must be accounted for in the network path",
    );
  deliveryFactor(result);
  return result;
}

// Retain full precision for settlement and inverse dispatch calculations.
function deliveryFactor(stages) {
  const factor = stages.reduce(
    (energy, s) =>
      s.basis === "stage_output"
        ? energy / (1 + s.loss_pct / 100)
        : energy -
          ((s.basis === "injected_energy" ? 1 : energy) * s.loss_pct) / 100,
    1,
  );
  if (factor <= 0)
    throw new AtlasError("Network losses leave no deliverable energy");
  return factor;
}

function energyLedger(stages, injected) {
  const gross = number(injected, "injection_kwh");
  let energy = gross;
  const ledger = stages.map((stage) => {
    const before = energy;
    const basis =
      stage.basis === "injected_energy"
        ? gross
        : stage.basis === "stage_output"
          ? before / (1 + stage.loss_pct / 100)
          : before;
    const loss = (basis * stage.loss_pct) / 100;
    if (loss > before + 1e-9)
      throw new AtlasError(
        "The selected loss bases deduct more energy than is available",
      );
    energy = Math.max(0, before - loss);
    return {
      ...stage,
      input_kwh: round(before, 9),
      basis_kwh: round(basis, 9),
      loss_kwh: round(loss, 9),
      output_kwh: round(energy, 9),
    };
  });
  return {
    injection_kwh: round(gross, 9),
    delivered_kwh: round(energy, 9),
    loss_kwh: round(gross - energy, 9),
    effective_loss_pct: gross ? round(((gross - energy) / gross) * 100, 9) : 0,
    stages: ledger,
    energy_balance_residual_kwh: round(
      gross - energy - ledger.reduce((s, r) => s + r.loss_kwh, 0),
      9,
    ),
  };
}
function networkLosses(resolution, input) {
  const stages = lossStages(resolution);
  return {
    status: resolution.status,
    atlas_version: resolution.atlas_version,
    example_snapshot: resolution.example_snapshot,
    calculation_version: "2.2.0",
    route: resolution.rules?.network_losses?.route || "legacy-two-stage",
    ...energyLedger(stages, input.injection_kwh),
    warnings: resolution.warnings || [],
  };
}
function simulateLosses(input = {}) {
  date(input.assessment_date);
  if (
    !Array.isArray(input.stages) ||
    !input.stages.length ||
    input.stages.length > 12
  )
    throw new AtlasError("Supply 1 to 12 ordered loss stages");
  const stages = input.stages.map((s, i) => {
    if (!s || typeof s !== "object" || Array.isArray(s))
      throw new AtlasError("Each network stage must be an object");
    if (!NETWORKS.includes(s.network))
      throw new AtlasError("Unknown loss network");
    if (!["stage_input", "stage_output", "injected_energy"].includes(s.basis))
      throw new AtlasError("Declare the energy basis for each loss");
    if (
      (s.effective_from &&
        date(s.effective_from, "effective_from") > input.assessment_date) ||
      (s.effective_until &&
        date(s.effective_until, "effective_until") < input.assessment_date)
    )
      throw new AtlasError(
        "A loss assumption is outside its declared validity period",
      );
    return {
      component_id: `assumption.${i + 1}`,
      name: String(s.name || s.network).slice(0, 160),
      network: s.network,
      basis: s.basis,
      loss_pct: number(s.loss_pct, `${s.network} loss %`, undefined, {
        max: 99.999999,
      }),
      source_references: [],
      assumption: true,
    };
  });
  return {
    status: "scenario_assessment",
    commercial_use: false,
    assessment_date: input.assessment_date,
    calculation_version: "2.2.0",
    ...energyLedger(stages, input.injection_kwh),
    warnings: [
      "User-supplied loss assumptions; this does not establish eligibility, a complete network path or an approved rate.",
      "Network loss percentages and charge waivers are separate. Use settlement losses from the applicable order, not AT&C losses.",
    ],
  };
}
module.exports = {
  NETWORKS,
  deliveryFactor,
  lossStages,
  energyLedger,
  networkLosses,
  simulateLosses,
};
