# State settlement rulebook

Research cut-off: **19 October 2026**. This is a regulatory evidence and decision-trace feature, not an approved utility settlement engine.

Open **Energy settlement → Combined rules & logic**, also linked from **Open access**. Select the state, licensee, procurement arrangement, technology and transaction route. Add project dates or RE capacity relative to contract demand only when known. The procurement selection updates the shared Atlas context. Changing state/licensee resets project-specific selections.

## What is implemented

The national register contains all **28 states and 8 Union Territories**. The snapshot has **157 structured clause extracts across 26 jurisdictions** and **28 newly retrieved primary documents**. These counts represent partial research, not legal completeness. Existing clause references and official source registers remain available beside the new extracts.

Each context produces 12 decisions: permission/banking eligibility, accounting interval, scheduled versus actual energy, delivery boundary/losses, source adjustment priority, banking period, charge and deduction basis, quantum limit/denominator, directional ToD transfers, closing surplus/attributes, deviations/residual utility supply, and the amendment/procedure/legal chain.

Every decision includes its matching rule IDs, PDF pages/clauses, document fingerprints, conditional branches, derived instruction and unresolved dependencies. Export preserves the entire selected context, evidence, decision trace, banking-period result, blockers and logic fingerprint.

No central template supplies a missing state rate, bank period, cap, loss percentage, ToD direction or clock band. Connection categories and ToD prices remain tied to the actual utility tariff. A list of transfer permissions does not define clock hours or prices.

## Material distinctions preserved

| Jurisdiction | Recorded distinction | Required reconciliation |
| --- | --- | --- |
| Maharashtra / MSEDCL | Final 2016/2019/2023 chain; source priority after losses; same-ToD surplus; monthly banking for the recorded non-firm RE cohort; 8% in kind; MSEDCL-specific ToD directions | Grant/agreement cohort, legacy transition, exact deduction operation, current tariff/DSM/procedure. The 2026 DOA draft is excluded. |
| Tamil Nadu | Third-party banking prohibition; modern captive monthly bank; wind commissioned by 31 March 2018 has an April–March/14% branch | Eligibility, complete current agreements/orders, price cohort and deduction procedure |
| Rajasthan | Captive grid-connected capacity up to 100% of CD differs from above 100% through 200%; annual versus billing-cycle banking; illustrated 100 gross bank → 92 usable | Approved capacity/units, annual limits/transition, later BESS/policy directions, declaration of peak hours |
| Andhra Pradesh | Current consolidation, grant-date transition, consumer-end limits, specific source allocation priority and paid closing bank versus cap-excess lapse | Pre-GEOA agreements, SLDC allocation, current price/cohort, exact charge timing |
| Bihar | Two consecutive financial quarters including the commencement quarter; seasonal withdrawal restrictions; minimum entitlement versus a maximum cap | Actual bank commencement and applicable tariff/operating procedure |
| Madhya Pradesh | Definition establishes three continuous months from commencement; reasoned licensee extension cannot exceed financial-year end. Monthly availability/charge adjustment does not mean monthly bank expiry | Approved period/end date and any extension, operating procedure, current orders |
| Meghalaya | Three-month definition and possible reasoned extension; monthly transactions are distinct from cycle closure | Gazette commencement, approved period and current procedures |
| Gujarat | Recorded monetary INR 1/kWh period from 1 September 2026 through 31 March 2027 | Principal/amendment/errata chain and subsequent rate decisions; no 8% energy debit inferred |
| Punjab | June–May settlement year under the May 2026 amendment; older captive charge procedure remains qualified | Current rate, central/state wording and carry-forward versus deposit ceiling |
| Odisha | Solar 8%, wind/hybrid 5%; withdrawal only off-peak; limited deemed-purchase payment | Principal regulation versus later order denominator and GRIDCO allocation methodology: the cap decision remains a conflict |
| Uttar Pradesh | Selected solar/wind/hybrid captive branch: charge on usable withdrawal; FIFO; closing balance then monthly carry-forward ceiling | Other technology/co-generation branches, the 2026 OA removal-of-difficulties instrument and operating agreements |
| Telangana | Final Gazette of 3 February 2026 changes REC ownership from the consumer to the RE generating station | Principal ToD permission versus model-agreement peak restrictions, operating procedure and pre-agreement injection |
| Himachal Pradesh / Manipur | Monthly availability wording is not used to invent an unconfirmed banking-cycle definition. Manipur has a conditional off-peak-to-peak direction | Commencement, principal definition, approved procedure and additional charge |
| Sikkim | Payment-versus-lapse wording is retained as an unresolved conflict | Commission clarification and current operative chain |
| JERC Goa/UT jurisdictions | Drawal charge basis, central/state quantum wording and local applicability remain distinct | Exact gross/net withdrawal denominator, local utility/SLDC conditions and island network feasibility |

Assam, Jharkhand, Uttarakhand, West Bengal and Chhattisgarh also have selected structured extracts. Their inclusion does not establish a complete banking regime. Chhattisgarh's final March 2026 amendment is identified separately from the earlier draft inventory. West Bengal's 2022 accounting/loss provisions explicitly require reconciliation with the 2026 tariff framework.

## Remaining national extraction gaps

**Arunachal Pradesh, Haryana, Karnataka, Kerala, Mizoram, Nagaland, Tripura, Delhi, Jammu and Kashmir, and Ladakh** do not yet have structured settlement clauses in this snapshot. Each has a register/source lead and a specific research note in the interface. Selected older observations may exist, but they do not become operational values.

Some primary sites were migrated, dynamically rendered, certificate-invalid or inaccessible. Those problems are recorded as retrieval/extraction gaps; they are not evidence that banking is prohibited or that no operative regulation exists. TLS checks were not disabled. Drafts, petition submissions, utility power swaps and rooftop net-metering rules are not substituted for consumer OA settlement.

## Date and calculation controls

- Explicit effective periods are applied before selecting a rule. A later Gazette cannot supply an earlier period's value.
- Clauses with unconfirmed commencement are retained as evidence candidates; their dated operational decision is withheld.
- Missing technology, route, grant/commissioning dates or capacity selects no guessed branch. Different applicable values yield a conflict.
- A banking prohibition disables the banking decisions for that case, rather than borrowing another cohort's bank.
- Calendar-month, April–March and June–May boundaries can be derived from their clauses. Bihar needs the actual commencement quarter. Three-month licensee cycles and billing-cycle boundaries require the approved period/procedure; no extension, renewal or monthly reset is inferred.
- Minimum banking entitlement is distinguished from a maximum deposit or carry-forward ceiling. Monetary charges preserve the energy ledger. Only explicitly evidenced debit operations produce a formula.
- Recorded network-loss allowances appear with their licensee, voltage and date scope. Rates are not selected without the required route/boundary evidence; Tata does not inherit MSEDCL wheeling allowances.
- A research assessment after the snapshot date requires a fresh intervening-change check.

The API always returns `calculation_ready: false`, `commercial_use: false` and `approved_calculation_policy: null` for this research snapshot. It does not create a definitive bill or feed an incomplete policy into the existing illustrative calculator. Source approval alone does not approve a combined settlement policy.

## Evidence and independent review

Source snapshot: `server/reference/settlement-rulebook-review-2026-10-19.json`. Public API: `GET /api/v2/atlas/settlement-rules`, documented in the app's OpenAPI description. The resolver is `server/atlas/settlement-rulebook.js`.

Twenty-five of the 28 new PDFs are bundled under `server/reference/evidence/`; the larger Assam, Telangana base and West Bengal scans remain in the ignored local research cache with portable official locators/fingerprints in the snapshot. The UP source is an exact PDF member of an official RAR; archive/member fingerprints are recorded separately. The Rajasthan register requires selecting the named regulation through its public form; retrieval details are recorded.

`server/atlas/import-settlement-rulebook.js` verifies every bundled fingerprint before writing, registers pending evidence only and is idempotent. It refreshes only its own unreviewed research annotations with before/after audit records. It does not overwrite legal dates/scope, user-created evidence or independently reviewed records, and creates no approvals or packages. The live database was backed up before import. At verification there were **63 source records, 0 reviewed sources and 0 packages** across Atlas.

An independent reviewer must establish the complete operative chain and commencement, select the exact utility/consumer/project cohort, reconcile every blocker, verify tariff clock bands/loss boundaries and confirm each ledger equation against official examples and SLDC account formats. Publication must use the existing separate reviewer/publisher workflow and supported versioned policy contract. National source-of-truth readiness is **not established** by this implementation.

## Validation

The server/API suite includes historical-date exclusion, missing context, bank prohibition, legacy wind, capacity boundaries, different bank periods, monetary versus in-kind charges, floor/cap distinction, conflicting Odisha denominators, UP withdrawal arithmetic definitions, Telangana REC substitution, cross-licensee loss evidence, deterministic exports, invalid inputs, pending-only imports and read-only public endpoints. Hosting packaging now includes the hash-verified settlement PDFs; clean startup/restart is tested.

Desktop and 390 × 844 checks cover navigation, labels, context alignment, conditional wind branches, missing-context feedback and JSON export. The mobile brain-map matrix also has 44-pixel-high controls. Tests and screenshots are retained in ignored `outputs/` files. These checks validate implementation integrity, not legal completeness.
