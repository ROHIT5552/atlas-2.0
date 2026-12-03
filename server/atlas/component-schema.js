const { AtlasError } = require("./validation");
const ENERGY = ["INR/kWh", "INR/kVAh"];
const ENERGY_BASES = ["metered_energy", "metered_kwh", "metered_kvah"];
const OA_BASES = ["delivered", "accepted_energy", "injected_energy"];
const schemas = {
  "tariff.energy": [ENERGY, ENERGY_BASES],
  "tariff.wheeling": [ENERGY, ENERGY_BASES],
  "tariff.demand": [["INR/kVA/month", "INR/kW/month"], ["billing_demand"]],
  "tariff.fac": [ENERGY, ENERGY_BASES],
  "tariff.cess": [ENERGY, ENERGY_BASES],
  "tariff.duty": [
    ["%", "INR/unit"],
    ["assessable_base", "metered_kwh"],
  ],
  "tariff.fixed": [["INR/month"], ["billing_month"]],
  "oa.wheeling": [ENERGY, OA_BASES],
  "oa.css": [ENERGY, OA_BASES],
  "oa.as": [ENERGY, OA_BASES],
  "oa.transmission": [
    [...ENERGY, "INR/MW/day", "INR/kW/month"],
    [...OA_BASES, "reserved_capacity"],
  ],
  "oa.sldc": [
    [...ENERGY, "INR/month", "INR/day"],
    [...OA_BASES, "billing_month", "operating_days"],
  ],
  "oa.scheduling": [
    [...ENERGY, "INR/month", "INR/day"],
    [...OA_BASES, "billing_month", "operating_days"],
  ],
  "banking.deduction": [["%"], ["energy_entering_bank"]],
};
function validateComponent(comp) {
  const schema = comp.component_id.startsWith("loss.")
    ? [
        ["%"],
        [
          "injected_energy",
          "stage_input",
          "stage_output",
          "post_transmission_energy",
        ],
      ]
    : schemas[comp.component_id];
  if (!schema)
    throw new AtlasError(
      `Unsupported production component: ${comp.component_id}`,
    );
  if (!schema[0].includes(comp.unit))
    throw new AtlasError(
      `Unsupported billing unit for ${comp.component_id}; allowed: ${schema[0].join(", ")}`,
    );
  if (!schema[1].includes(comp.basis))
    throw new AtlasError(
      `Unsupported charge basis for ${comp.component_id}; allowed: ${schema[1].join(", ")}`,
    );
  // Unit and denominator must agree, not merely appear in separate allowlists.
  if (
    comp.component_id.startsWith("tariff.") &&
    ENERGY.includes(comp.unit) &&
    ((comp.unit === "INR/kWh" && comp.basis === "metered_kvah") ||
      (comp.unit === "INR/kVAh" && comp.basis === "metered_kwh"))
  )
    throw new AtlasError(
      `Charge unit and basis disagree for ${comp.component_id}`,
    );
  if (comp.component_id.startsWith("oa.")) {
    const expected = ENERGY.includes(comp.unit)
      ? OA_BASES
      : ["INR/MW/day", "INR/kW/month"].includes(comp.unit)
        ? ["reserved_capacity"]
        : comp.unit === "INR/month"
          ? ["billing_month"]
          : ["operating_days"];
    if (!expected.includes(comp.basis))
      throw new AtlasError(
        `Charge unit and basis disagree for ${comp.component_id}`,
      );
  }
  if (
    comp.component_id === "tariff.duty" &&
    (comp.unit === "%"
      ? comp.basis !== "assessable_base"
      : comp.basis !== "metered_kwh")
  )
    throw new AtlasError("Charge unit and basis disagree for tariff.duty");
}
module.exports = { validateComponent };
