const { getReference } = require("./reference-context");
const { getTodReference } = require("./tod-reference");
const { officialRecheck } = require("./official-recheck");
const { validatePackage } = require("./resolver");
// The dated candidate transcribes rates from these exact PDF versions.
const candidateFingerprints = {
  "msedcl-march-2026": "5b1111fa8a7d8f3c44669b649bb12ca9bf3f8a19b8cbac2aa274de51718cd9b3",
  "msedcl-myt-2025": "934701e580059cdf7923aa066117364c413ace1bf7a3c0a599c05357a7558671",
};

// A review handoff, not a package registration, approval or legal opinion.
// Runtime source IDs are bound by official URL, never hardcoded database UUIDs.
function msedclReviewPacket(store) {
  const regulatory = getReference("regulatory");
  const settlement = getReference("state-settlement");
  const recheck = getReference("official-recheck");
  const { snapshot: tod } = getTodReference();
  const day = "2026-10-17";
  const registered = store.sources();
  const ids = [
    "msedcl-march-2026",
    "msedcl-myt-2025",
    "merc-doa-2016",
    "merc-doa-2019",
    "merc-doa-2023",
    "merc-myt-2024",
    "insts-208-2024",
    "msedcl-smart-meter-355",
    "mop-geoa-aggregation-2024",
    "mop-consumer-rights-draft-2026",
    "kerc-dspv-tariff-2026",
    "kerc-dspv-regulations-2026",
  ];
  const sources = ids.map((id) => {
    const evidence = regulatory.sources.find((s) => s.id === id);
    if (!evidence)
      return {
        reference_id: id,
        title: id,
        url: null,
        registered: false,
        review_status: "not_registered",
        fingerprint_matches: false,
        metadata_missing: ["Evidence is absent from the current reference snapshot"],
        purpose: "Dated review evidence",
      };
    const current = registered.find((s) => s.url === evidence.url);
    return {
      ...structuredClone(evidence),
      reference_id: id,
      source_id: current?.id || null,
      registered: Boolean(current),
      review_status: current?.review_status || "not_registered",
      reviewed_by: current?.reviewed_by || null,
      fingerprint_matches: Boolean(
        current?.document_hash &&
        current.document_hash === evidence.document_hash,
      ),
      registered_publication_date: current?.publication_date || null,
      registered_effective_from: current?.effective_from || null,
      metadata_missing: current
        ? require("./source-applicability").reviewPrerequisites(current)
        : ["Source registration"],
      purpose: id.startsWith("kerc-")
        ? "Retrieval closure only; outside Maharashtra pilot"
        : id.includes("draft")
          ? "Proposal watch only; excluded from operative rules"
          : "Maharashtra review evidence",
    };
  });
  const sourceRef = (id, page, clause) => ({
    source_id:
      sources.find((s) => s.reference_id === id)?.source_id ||
      `unregistered:${id}`,
    page,
    clause,
  });
  const rateRef = sourceRef(
    "msedcl-march-2026",
    "100",
    "FY 2026-27 HT I(A) Industry - General, HT row",
  );
  const eligibilityRef = sourceRef(
    "msedcl-myt-2025",
    "753-756",
    "HT I(A) Industry - General applicability; read with post-remand order paragraph 26.10, PDF page 90",
  );
  const candidate = {
    context: {
      state_id: "maharashtra",
      discom_id: "msedcl",
      consumer_category_id: "ht-industrial-cont",
      voltage_level: "33 kV",
      connection_type: "HT",
      procurement_type: "third-party",
      assessment_date: day,
      mode: "published",
    },
    effective_from: "2026-04-01",
    effective_until: "2027-03-31",
    scope: ["tariff"],
    components: [
      {
        component_id: "tariff.energy",
        value: 8.44,
        unit: "INR/kVAh",
        basis: "metered_energy",
        description:
          "HT I(A) base energy charge; excludes ToD and other adjustments",
        source_references: [rateRef, eligibilityRef],
      },
      {
        component_id: "tariff.demand",
        value: 650,
        unit: "INR/kVA/month",
        basis: "billing_demand",
        description:
          "Printed demand rate; billing-demand formula is outside this definition",
        source_references: [rateRef],
      },
      {
        component_id: "tariff.wheeling",
        value: 0.81,
        unit: "INR/kVAh",
        basis: "metered_energy",
        description:
          "Printed HT retail schedule wheeling component; OA charge applicability is a separate review",
        source_references: [rateRef],
      },
    ],
    rules: { tariff_category: { code: "HT I(A)", name: "Industry - General" } },
    interpretation_notes:
      "Prepared definition for independent review, not an approved or published rule set. Single 33 kV HT I(A) connection, FY 2026-27, base retail schedule rates only. Confirm category eligibility, source publication metadata and later orders/appeals/stays before approval. ToD, complete billing, FAC, taxes, rebates, OA charges, banking, network route and settlement are outside this candidate's scope. Do not treat these rates as a complete delivered-power price or as a finding on third-party OA eligibility.",
  };
  const hasCandidateEvidence = Object.entries(candidateFingerprints).every(
    ([id, fingerprint]) =>
      sources.find((s) => s.reference_id === id)?.document_hash === fingerprint,
  );
  let technicalValidation;
  try {
    if (!hasCandidateEvidence)
      throw new Error(
        "The current reference snapshot lacks the exact PDF versions used for this extraction.",
      );
    if (
      sources.some(
        (s) =>
          ["msedcl-march-2026", "msedcl-myt-2025"].includes(s.reference_id) &&
          s.registered &&
          !s.fingerprint_matches,
      )
    )
      throw new Error(
        "The registered evidence fingerprint differs from this extraction; reconcile a new document version before using the candidate.",
      );
    validatePackage(candidate, store);
    technicalValidation = {
      valid: true,
      reason:
        "Source and schema checks pass; manual legal/applicability review and separate package approval still required.",
    };
  } catch (error) {
    technicalValidation = { valid: false, reason: error.message };
  }
  const checklist = [
    {
      id: "source-chain",
      topic: "Sources and dates",
      owner: "Independent source reviewer",
      publication_scope: "pilot",
      check:
        "Verify exact PDF bytes, issue/order date, publication evidence, commencement and amendment chain. Record a page/clause for each date; do not substitute the upload month for publication. Missing metadata must be evidenced in a corrected source registration before source approval.",
      evidence: ["msedcl-march-2026", "msedcl-myt-2025"],
      pages: "March order 89-90, 100; MYT applicability 753-756",
    },
    {
      id: "later-proceedings",
      topic: "Later orders, appeals and stays",
      owner: "Regulatory/legal reviewer",
      publication_scope: "pilot",
      check:
        "Obtain the primary Bombay High Court judgment 2026:BHC-OS:10584-DB dated 24 April 2026, WP(L) 12167/2026, and reconcile any subsequent APTEL appeal, interim stay, court order, MERC direction and MSEDCL circular through 17 October 2026. Record docket/search evidence. A secondary copy reports alternate-remedy dismissal with merits left open; no absence of a later stay has been established.",
      evidence: ["msedcl-march-2026"],
      pages: "Secondary lead: paragraphs 32-34; primary copy pending",
    },
    {
      id: "ht-pilot",
      topic: "Tariff and connection mapping",
      owner: "Independent tariff reviewer",
      publication_scope: "pilot",
      check:
        "Confirm HT I(A) Industry - General use and 33 kV supply against actual connection documents. Check 8.44 INR/kVAh energy, 650 INR/kVA/month demand and 0.81 INR/kVAh wheeling in the FY 2026-27 HT row. Do not use the original MYT's replaced rates. Sign off a tariff-only scope; complete bill formulas, FAC and taxes require another package.",
      evidence: ["msedcl-march-2026", "msedcl-myt-2025"],
      pages: "March order 100; MYT 753-756",
    },
    {
      id: "tod",
      topic: "Time of day",
      owner: "Independent tariff reviewer",
      publication_scope: "extension",
      check:
        "Check all-day coverage and seasonal percentages: normal 00:00-09:00 zero; solar 09:00-17:00 minus 15% Apr-Sep and minus 25% Oct-Mar in FY 2026-27; peak 17:00-24:00 plus 20%, all on energy charge. Verify tariff category, meter applicability and legal status before a ToD-enabled package. Do not carry forward replaced night rebates or promote the 2026 MoP draft.",
      evidence: ["msedcl-march-2026", "mop-consumer-rights-draft-2026"],
      pages: "March order 76-77; draft 1-4",
    },
    {
      id: "oa",
      topic: "Open access",
      owner: "Regulatory/legal reviewer",
      publication_scope: "extension",
      check:
        "Consolidate DOA 2016/2019/2023 eligibility, licence area, route, approvals and captive/third-party exemptions. Reconcile central division versus MSEDCL circle wording before aggregating connections. Verify industrial CSS kWh/kVAh basis and any exemption. Do not equate an unapproved additional-surcharge claim with a universal zero charge.",
      evidence: [
        "merc-doa-2016",
        "merc-doa-2019",
        "merc-doa-2023",
        "mop-geoa-aggregation-2024",
        "msedcl-march-2026",
        "msedcl-myt-2025",
      ],
      pages:
        "DOA amended clauses; March order 106; MYT 678-679; MoP letter 1-4",
    },
    {
      id: "settlement",
      topic: "Banking and settlement",
      owner: "Settlement reviewer",
      publication_scope: "extension",
      check:
        "Confirm calendar-month banking, 8% in-kind deduction basis, expiry and conditional REC treatment. Validate directional transfers: normal to normal/solar; solar to solar; peak to any slot. Normal/solar energy cannot offset peak. Reconcile approval dates and MSLDC accounting, DSM, SLDC fees and meter data; do not infer cash purchase for lapsed energy.",
      evidence: [
        "merc-doa-2019",
        "merc-doa-2023",
        "msedcl-march-2026",
        "msedcl-smart-meter-355",
      ],
      pages: "DOA 2019 15-25; 2023 6-9; March order 78-79; circular 355 1",
    },
    {
      id: "losses",
      topic: "Network losses and transmission",
      owner: "Network/accounting reviewer",
      publication_scope: "extension",
      check:
        "For FY 2026-27 verify InSTS approved 3.26% and MSEDCL wheeling 7.5% HT / 12% LT. Match actual networks traversed and allocation denominator; preserve stage input/output accounting. Reconcile renewable MTOA/LTOA capacity/per-unit election and the conditional 2x rule before costing. No ISTS loss or EHV distribution exemption is inferred.",
      evidence: ["insts-208-2024", "msedcl-myt-2025"],
      pages: "InSTS 73-74, 85 Table 29; MYT 644 paragraph 7.34.17",
    },
    {
      id: "release",
      topic: "Independent approval and publication",
      owner: "Separate reviewer and publisher",
      publication_scope: "pilot",
      check:
        "Record independent source decisions; create the exact-context package only after sources pass. A different person reviews the package, then a publisher checks period, scope, overlaps and all applicable legal exceptions before publishing. Retain version and audit trail. This handoff performs none of these decisions.",
      evidence: ["msedcl-march-2026", "msedcl-myt-2025"],
      pages: "Atlas source and immutable-package review workflow",
    },
  ].map((c) => ({ ...c, status: "awaiting_independent_attestation" }));
  return {
    schema_version: "1.0",
    packet_id: "maharashtra-msedcl-2026-10-17",
    title: "Maharashtra / MSEDCL independent review handoff",
    checked_on: day,
    assessment_date: day,
    review_status: "pending_independent_review",
    commercial_use: false,
    readiness: {
      prepared_for_independent_review: hasCandidateEvidence,
      retrieval_gaps: officialRecheck("maharashtra", "msedcl", day)
        .original_inventory.retrieval_gaps,
      publication_ready: false,
      publication_note:
        "A prepared candidate is not a registered, reviewed or published package. Checklist attestations are not recorded by this read-only report.",
      technical_validation: technicalValidation,
    },
    pilot: {
      label: "HT I(A) Industry - General · 33 kV · one connection · FY 2026-27",
      candidate_scope: ["tariff"],
      excluded_scopes: [
        "bill",
        "settlement",
        "dispatch",
        "losses",
        "connect",
        "guard",
      ],
      candidate,
    },
    sources,
    checklist,
    research: {
      status: "pending_independent_review",
      commercial_use: false,
      tariff_extracts: structuredClone(
        regulatory.tariff_extracts.filter(
          (r) => r.source_id === "msedcl-march-2026",
        ),
      ),
      tod_groups: structuredClone(
        tod.groups.filter(
          (g) =>
            g.state_id === "maharashtra" &&
            g.licensees.some((l) => l.id === "msedcl"),
        ),
      ),
      settlement_provisions: structuredClone(
        (settlement.provisions.maharashtra || []).filter(
          (p) => !p.discom_ids?.length || p.discom_ids.includes("msedcl"),
        ),
      ),
      ...officialRecheck("maharashtra", "msedcl", day, {
        includeInventory: false,
      }),
    },
    recoveries: structuredClone(
      recheck.checks.filter((c) => c.retrieval_status === "recovered"),
    ),
    litigation_watch: {
      status: "primary_copy_and_subsequent_docket_pending",
      neutral_citation: "2026:BHC-OS:10584-DB",
      case: "WP(L) 12167/2026",
      judgment_date: "2026-04-24",
      secondary_discovery_url: "https://indiankanoon.org/doc/181322235/",
      authoritative_evidence: false,
      official_docket_registers: [
        "https://bombayhighcourt.nic.in/",
        "https://aptel.gov.in/",
        "https://merc.gov.in/",
        "https://www.mahadiscom.in/en/consumer/tariff-details/",
      ],
      note: "Discovery lead only. Do not use the secondary copy as approved legal evidence or infer no later stay. Obtain and independently reconcile primary records before publication.",
    },
  };
}
module.exports = { msedclReviewPacket };
