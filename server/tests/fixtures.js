const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const context = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  consumer_category_id: "ht-industrial-cont",
  voltage_level: "33 kV",
  assessment_date: "2025-04-01",
  procurement_type: "third-party",
  mode: "published",
};
function fixtureStore(filename = ":memory:") {
  const s = createStore(filename);
  for (const [user, role] of [
    ["editor", "editor"],
    ["reviewer", "reviewer"],
    ["publisher", "publisher"],
    ["reader", "reader"],
  ])
    s.addUser(user, `test-password-${user}`, role);
  return s;
}
function packageFixture(store) {
  // Deliberately synthetic test evidence, used only in isolated test stores.
  const source = store.saveSource(
    {
      title: "Independent arithmetic fixture — NOT REGULATORY DATA",
      url: "https://example.org/test-fixture.pdf",
      authority: "Test suite",
      legal_status: "effective",
      publication_date: "2025-03-01",
      effective_from: "2025-04-01",
      document_hash: "a".repeat(64),
    },
    "editor",
  );
  store.reviewSource(
    source.id,
    "reviewer",
    "Independent synthetic fixture checked for test isolation.",
  );
  const component = (component_id, value, unit, basis) => ({
    component_id,
    value,
    unit,
    basis,
    source_references: [
      { source_id: source.id, page: "1", clause: "Arithmetic fixture only" },
    ],
  });
  return {
    context,
    effective_from: "2025-04-01",
    effective_until: "2026-03-31",
    scope: ["tariff", "bill", "settlement", "dispatch"],
    components: [
      component("tariff.energy", 10, "INR/kWh", "metered_energy"),
      component("tariff.demand", 20, "INR/kVA/month", "billing_demand"),
      component("tariff.fac", 1, "INR/kWh", "metered_kwh"),
      component("tariff.duty", 10, "%", "assessable_base"),
      component("tariff.cess", 0.5, "INR/kWh", "metered_kwh"),
      component("tariff.fixed", 0, "INR/month", "billing_month"),
      component("loss.transmission", 10, "%", "injected_energy"),
      component("loss.wheeling", 20, "%", "post_transmission_energy"),
      component("banking.deduction", 10, "%", "energy_entering_bank"),
      component("oa.wheeling", 2, "INR/kWh", "delivered"),
      component("oa.transmission", 5, "INR/MW/day", "reserved_capacity"),
      component("oa.css", 1, "INR/kWh", "accepted_energy"),
      component("oa.as", 0, "INR/kWh", "accepted_energy"),
      component("oa.sldc", 10, "INR/month", "billing_month"),
      component("oa.scheduling", 1, "INR/day", "operating_days"),
    ],
    rules: {
      billing: {
        demand_floor_pct: 75,
        minimum_demand_kva: 0,
        overdraw_multiplier: 2,
        pf_model: "none",
        duty_base: ["energy", "demand", "fac", "cess"],
        tod_required: false,
      },
      tod_slots: [
        {
          slot_name: "All day",
          start_time: "00:00",
          end_time: "24:00",
          rate_delta: 0,
          unit: "INR/kWh",
          source_references: [
            {
              source_id: source.id,
              page: "1",
              clause: "Synthetic ToD arithmetic fixture",
            },
          ],
        },
      ],
      banking_policy: {
        period: "calendar-month",
        carry_forward: false,
        allowed_slots: ["All day"],
      },
    },
  };
}
function publish(store, input = packageFixture(store)) {
  const service = createService(store),
    draft = service.createPackage(input, "editor");
  service.transition(
    draft.atlas_version,
    "reviewed",
    "reviewer",
    "Independently checked all synthetic source and arithmetic definitions.",
  );
  return service.transition(
    draft.atlas_version,
    "published",
    "publisher",
    "Release isolated synthetic fixture for this automated test only.",
  );
}
function settlementInput() {
  return {
    ppa_tariff: 3,
    ppa_payment_basis: "generated",
    reserved_capacity_mw: 0,
    operating_days: 1,
    billing_months: 0,
    settlement_mode: "slot-banking",
    blocks: [0, 1, 2].map((n) => ({
      timestamp: `2025-04-01T00:${String(n * 15).padStart(2, "0")}:00+05:30`,
      injection_kwh: [100, 100, 0][n],
      load_kwh: [90, 10, 90][n],
      grid_rate_inr_kwh: 8,
      slot: "All day",
      settlement_period: "2025-04",
    })),
  };
}
module.exports = {
  fixtureStore,
  context,
  packageFixture,
  publish,
  settlementInput,
};
