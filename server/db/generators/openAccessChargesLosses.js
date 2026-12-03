const { states } = require("./states");
const { discoms } = require("./discoms");

// Illustrative historical scenarios only; these are not approved regulatory rates.
const stateOAMatrix = {
  maharashtra: {
    wheelingCharge: 1.42, // Rs/kWh at 33kV
    wheelingLoss: 7.2, // %
    transmissionCharge: 4250, // Rs/MW/day or ~0.45 Rs/kWh
    transmissionLoss: 3.18, // %
    css: 2.18, // Rs/kWh
    additionalSurcharge: 1.25, // Rs/kWh
    sldcCharge: 2850, // Rs/month
    schedulingCharge: 1500, // Rs/day
    standbyCharge: 380, // Rs/kVA/month
    reactiveCharge: 0.15, // Rs/kVArh
  },
  gujarat: {
    wheelingCharge: 0.22, // Illustrative Rs/kWh
    wheelingLoss: 3.5,
    transmissionCharge: 3850,
    transmissionLoss: 3.52,
    css: 1.68,
    additionalSurcharge: 0.65,
    sldcCharge: 2500,
    schedulingCharge: 1200,
    standbyCharge: 310,
    reactiveCharge: 0.1,
  },
  rajasthan: {
    wheelingCharge: 0.32,
    wheelingLoss: 4.8,
    transmissionCharge: 2950,
    transmissionLoss: 3.35,
    css: 1.95,
    additionalSurcharge: 0.8,
    sldcCharge: 2200,
    schedulingCharge: 1000,
    standbyCharge: 275,
    reactiveCharge: 0.12,
  },
  karnataka: {
    wheelingCharge: 0.58,
    wheelingLoss: 4.1,
    transmissionCharge: 3450,
    transmissionLoss: 3.05,
    css: 2.3,
    additionalSurcharge: 0.95,
    sldcCharge: 3100,
    schedulingCharge: 1400,
    standbyCharge: 330,
    reactiveCharge: 0.14,
  },
  "tamil-nadu": {
    wheelingCharge: 0.85,
    wheelingLoss: 5.6,
    transmissionCharge: 3950,
    transmissionLoss: 3.75,
    css: 2.45,
    additionalSurcharge: 1.1,
    sldcCharge: 3000,
    schedulingCharge: 1250,
    standbyCharge: 400,
    reactiveCharge: 0.16,
  },
  telangana: {
    wheelingCharge: 0.72,
    wheelingLoss: 4.9,
    transmissionCharge: 3600,
    transmissionLoss: 3.25,
    css: 2.1,
    additionalSurcharge: 0.9,
    sldcCharge: 2600,
    schedulingCharge: 1100,
    standbyCharge: 320,
    reactiveCharge: 0.12,
  },
  "andhra-pradesh": {
    wheelingCharge: 0.65,
    wheelingLoss: 4.7,
    transmissionCharge: 3400,
    transmissionLoss: 3.2,
    css: 2.05,
    additionalSurcharge: 0.85,
    sldcCharge: 2400,
    schedulingCharge: 1050,
    standbyCharge: 310,
    reactiveCharge: 0.11,
  },
  "madhya-pradesh": {
    wheelingCharge: 0.6,
    wheelingLoss: 5.2,
    transmissionCharge: 3100,
    transmissionLoss: 3.4,
    css: 1.85,
    additionalSurcharge: 0.75,
    sldcCharge: 2100,
    schedulingCharge: 1000,
    standbyCharge: 290,
    reactiveCharge: 0.1,
  },
  "uttar-pradesh": {
    wheelingCharge: 0.95,
    wheelingLoss: 6.5,
    transmissionCharge: 3800,
    transmissionLoss: 3.65,
    css: 2.25,
    additionalSurcharge: 1.05,
    sldcCharge: 2900,
    schedulingCharge: 1300,
    standbyCharge: 350,
    reactiveCharge: 0.15,
  },
  haryana: {
    wheelingCharge: 0.82,
    wheelingLoss: 5.4,
    transmissionCharge: 3500,
    transmissionLoss: 2.95,
    css: 2.15,
    additionalSurcharge: 0.92,
    sldcCharge: 2700,
    schedulingCharge: 1200,
    standbyCharge: 315,
    reactiveCharge: 0.13,
  },
  punjab: {
    wheelingCharge: 0.75,
    wheelingLoss: 5.1,
    transmissionCharge: 3300,
    transmissionLoss: 2.85,
    css: 1.98,
    additionalSurcharge: 0.88,
    sldcCharge: 2500,
    schedulingCharge: 1150,
    standbyCharge: 300,
    reactiveCharge: 0.12,
  },
  delhi: {
    wheelingCharge: 1.1,
    wheelingLoss: 4.2,
    transmissionCharge: 4100,
    transmissionLoss: 1.95,
    css: 2.35,
    additionalSurcharge: 0.7,
    sldcCharge: 3200,
    schedulingCharge: 1500,
    standbyCharge: 280,
    reactiveCharge: 0.18,
  },
  chhattisgarh: {
    wheelingCharge: 0.48,
    wheelingLoss: 4.3,
    transmissionCharge: 2800,
    transmissionLoss: 3.1,
    css: 1.7,
    additionalSurcharge: 0.6,
    sldcCharge: 2000,
    schedulingCharge: 950,
    standbyCharge: 260,
    reactiveCharge: 0.09,
  },
  odisha: {
    wheelingCharge: 0.52,
    wheelingLoss: 4.6,
    transmissionCharge: 3000,
    transmissionLoss: 3.3,
    css: 1.8,
    additionalSurcharge: 0.65,
    sldcCharge: 2150,
    schedulingCharge: 980,
    standbyCharge: 270,
    reactiveCharge: 0.1,
  },
  "west-bengal": {
    wheelingCharge: 0.88,
    wheelingLoss: 5.8,
    transmissionCharge: 3750,
    transmissionLoss: 3.45,
    css: 2.2,
    additionalSurcharge: 0.9,
    sldcCharge: 2800,
    schedulingCharge: 1250,
    standbyCharge: 340,
    reactiveCharge: 0.14,
  },
  uttarakhand: {
    wheelingCharge: 0.45,
    wheelingLoss: 4.1,
    transmissionCharge: 2700,
    transmissionLoss: 2.7,
    css: 1.65,
    additionalSurcharge: 0.55,
    sldcCharge: 1900,
    schedulingCharge: 900,
    standbyCharge: 250,
    reactiveCharge: 0.08,
  },
  jharkhand: {
    wheelingCharge: 0.55,
    wheelingLoss: 4.9,
    transmissionCharge: 2900,
    transmissionLoss: 3.2,
    css: 1.75,
    additionalSurcharge: 0.62,
    sldcCharge: 2050,
    schedulingCharge: 920,
    standbyCharge: 265,
    reactiveCharge: 0.09,
  },
};

const openAccessRules = [];
const oaCharges = [];
const lossRules = [];

let oaChargeCounter = 1;
let lossRuleCounter = 1;

states.forEach((state) => {
  const oaMeta = stateOAMatrix[state.id];
  if (!oaMeta) return;

  // State OA Rules
  openAccessRules.push({
    id: `oa-rules-${state.id}`,
    state_id: state.id,
    oa_threshold_conventional_mw: null,
    oa_threshold_green_energy_kw: null,
    captive_threshold:
      "Requires pathway-specific legal review, including substituted Rule 3 in 2026",
    st_oa_duration: null,
    mt_oa_duration: null,
    lt_oa_duration: null,
    nodal_agency_st: null,
    nodal_agency_lt_mt: null,
    interstate_allowed: null,
    intrastate_allowed: null,
    single_window_portal: null,
    approval_turnaround_days: null,
    priority_order: null,
    research_reference: `/api/v2/atlas/open-access?state_id=${state.id}`,
    applicability_note:
      "No common state threshold, duration, approval timeline or nodal agency is assumed. See the dated state source review.",
    verification_status: "Example data",
  });

  // Voltage-wise Technical Loss Rules
  const voltageLossTable = [
    { volt: "400 kV", txLoss: 1.8, whLoss: 0.0 },
    { volt: "220 kV", txLoss: 2.5, whLoss: 0.0 },
    { volt: "132 kV / 110 kV", txLoss: oaMeta.transmissionLoss, whLoss: 0.0 },
    {
      volt: "66 kV / 33 kV",
      txLoss: oaMeta.transmissionLoss,
      whLoss: Number((oaMeta.wheelingLoss * 0.5).toFixed(2)),
    },
    {
      volt: "11 kV / 22 kV",
      txLoss: oaMeta.transmissionLoss,
      whLoss: oaMeta.wheelingLoss,
    },
    {
      volt: "415 V (LT)",
      txLoss: oaMeta.transmissionLoss,
      whLoss: Number((oaMeta.wheelingLoss * 1.6).toFixed(2)),
    },
  ];

  voltageLossTable.forEach((vLoss) => {
    lossRules.push({
      id: `loss-${state.id}-${vLoss.volt.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}-${lossRuleCounter++}`,
      state_id: state.id,
      voltage_level: vLoss.volt,
      transmission_loss_pct: vLoss.txLoss,
      wheeling_loss_pct: vLoss.whLoss,
      total_technical_loss_pct: Number(
        (
          (1 - (1 - vLoss.txLoss / 100) * (1 - vLoss.whLoss / 100)) *
          100
        ).toFixed(6),
      ),
      loss_method: "sequential",
      applicability_note:
        "Synthetic two-stage intra-state example only; not a DISCOM-approved loss order. ISTS and injection-side networks are unassessed.",
      effective_from: "2025-04-01",
      effective_until: "2026-03-31",
      financial_year: "FY 2025-26",
      source: "Synthetic scenario; no regulatory source",
      verification_status: "Example data",
    });
  });
});

// DISCOM-wise OA Charges for FY 2025-26
discoms.forEach((discom) => {
  const oaMeta = stateOAMatrix[discom.state_id];
  if (!oaMeta) return;

  const oaTypes = [
    {
      type: "Third-Party Commercial OA",
      route: "third-party",
      cssMultiplier: 1.0,
      asMultiplier: 1.0,
      label: "Conventional 3rd Party",
    },
    {
      type: "Green Energy Open Access (GEOA)",
      route: "green",
      cssMultiplier: 1.0,
      asMultiplier: 0.0,
      label: "Green Energy OA",
    },
    {
      type: "Captive Power Plant (CPP)",
      route: "captive",
      cssMultiplier: 0.0,
      asMultiplier: 0.0,
      label: "Captive (CSS & AS Exempt)",
    },
    {
      type: "Group Captive",
      route: "group-captive",
      cssMultiplier: 0.0,
      asMultiplier: 0.0,
      label: "Group Captive",
    },
  ];

  oaTypes.forEach((oaItem) => {
    oaCharges.push({
      id: `oacharge-${discom.id}-${oaItem.label.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}-${oaChargeCounter++}`,
      state_id: discom.state_id,
      discom_id: discom.id,
      oa_type: oaItem.type,
      procurement_type: oaItem.route,
      applicability_note:
        "Synthetic monetary scenario only. Zero surcharges are assumptions, not established legal exemptions. Assess current green/captive eligibility and each charge separately.",
      consumer_category: "HT Industrial / Commercial",
      voltage_level: "33 kV / 11 kV",
      wheeling_charge: oaMeta.wheelingCharge,
      wheeling_charge_unit: "Rs/kWh",
      wheeling_loss_pct: null,
      transmission_charge: oaMeta.transmissionCharge,
      transmission_charge_unit: "Rs/MW/day",
      transmission_loss_pct: null,
      loss_rate_source:
        "lossRules (illustrative only); OA monetary charges do not define energy losses",
      css: Number((oaMeta.css * oaItem.cssMultiplier).toFixed(2)),
      css_unit: "Rs/kWh",
      additional_surcharge: Number(
        (oaMeta.additionalSurcharge * oaItem.asMultiplier).toFixed(2),
      ),
      additional_surcharge_unit: "Rs/kWh",
      sldc_charge: oaMeta.sldcCharge,
      sldc_charge_unit: "Rs/month",
      scheduling_charge: oaMeta.schedulingCharge,
      scheduling_charge_unit: "Rs/day",
      banking_charge: null,
      standby_charge: oaMeta.standbyCharge,
      standby_charge_unit: "Rs/kVA/month (if drawn from DISCOM)",
      reactive_energy_charge: oaMeta.reactiveCharge,
      reactive_energy_charge_unit: "Rs/kVArh",
      effective_from: "2025-04-01",
      effective_until: "2026-03-31",
      financial_year: "FY 2025-26",
      source_document: "Synthetic scenario; no regulatory source",
      verification_status: "Example data",
    });
  });
});

module.exports = { openAccessRules, oaCharges, lossRules };
