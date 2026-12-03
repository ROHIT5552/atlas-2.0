# Time of day in Atlas

Open **Time of day (ToD)** in the left sidebar. Choose a state / UT, licensee, tariff category and date. Categories follow the source tariff; a variant distinguishes load-factor bands or special rebate floors within the same code. The date selects seasonal bands, including Punjab’s mid-month cutoffs. The separate tariff-category page and Ask Atlas also show linked MSEDCL ToD extracts with their source references.

Positive adjustments are surcharges; negative adjustments are rebates. A recorded zero band is distinct from a missing schedule. Supported representations are:

- A signed amount in INR/kWh or INR/kVAh, matching the tariff’s metered unit.
- A signed percentage of **energy charges**, rather than total bill charges.
- An absolute band energy rate. Uttarakhand’s RTS-5 tables use this form; Atlas derives the signed adjustment from the source normal rate without replacing the source’s rounding with an inferred percentage.

**Coverage checked 10 October 2026: 111 category / variant / licensee profiles across selected categories in nine states.** These are pending primary-source extracts, not independently approved tariffs. All 28 states and eight UTs appear in the national gap register. Coverage is incomplete even in states with extracted schedules; absence of a category, licensee, period or voltage decision never means zero or exemption.

| State        | Extracted scope                               | Details retained                                                                                                     |
| ------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Maharashtra  | Selected MSEDCL LT / HT category families     | Post-remand seasonal percentages, residential solar rebate, removed night rebate, unresolved load-band discrepancies |
| Chhattisgarh | Listed CSPDCL LV / HV categories              | July commencement, smart-meter / load conditions, distinct fixed and percentage rebates                              |
| Punjab       | PSPCL NRS / BS / LS / MS                      | Mid-month seasons, fixed kVAh adjustments and separate general / eligible water-waste rebate floors                  |
| Bihar        | Selected NBPDCL / SBPDCL LT and HT categories | Different peak percentages, smart-meter OR load threshold; exact kWh / kVAh load bands                               |
| Odisha       | Selected LT families at four DISCOMs          | July commencement, AMR / smart meter AND load threshold, agriculture / pumping exclusion                             |
| Goa          | Selected NDS / HTS / EHTS categories          | Overnight peak, meter / captive / wheeling exceptions; energy-only view                                              |
| Uttarakhand  | UPCL RTS-5 industry                           | Absolute rates, summer / winter hours and HT load-factor variants; April corrigendum checked                         |
| Karnataka    | HRECS selected LT / HT categories             | Optional / mandatory thresholds, monsoon zero bands, winter fixed adjustments; other ESCOMs pending                  |
| Jharkhand    | DVC and TSUISL HTS / HT institutional         | Optional ToD, explicit licensee scope; not propagated to JBVNL                                                       |

Source URLs, physical PDF pages, clauses and retrieved document SHA-256 hashes are in `server/reference/tod-review-2026-10-10.json`. The catalogue expands source groups into exact licensee / category profiles. It is separate from the operational source register and package resolver: reading or illustrating these extracts does not register, review or publish them. Later amendments, stays, implementation circulars and complete category eligibility still require reconciliation.

## Energy cost illustration

Expand **Estimate the ToD cost effect**. Enter the normal energy rate, correct metering unit, and consumption in **every active band**, including explicit zero readings. Check the displayed connection and meter conditions. The result shows surcharge, rebate, signed net adjustment, effective band rates and energy including ToD. Export preserves context, conditions, source references and assumptions.

For example, at INR 10/unit, 30 units at +20% add INR 60; 20 units at −20% rebate INR 40. Net ToD is +INR 20. Percentage pricing is applied before display rounding. A rebate floor clips the rebate, never increases a base rate already below that floor.

Illustrations are for a single date / seasonal regime. **Split billing-period readings at every tariff or seasonal change.** Demand, FAC / fuel adjustments, taxes, open-access settlement, excess-demand energy and other rebates are outside this view. Punjab’s cumulative interaction with exclusive-night and other rebates needs a full bill review. Acknowledging conditions is a user assumption, not automated eligibility verification.

## API and reviewed packages

`GET /api/v2/atlas/tod` returns national coverage, source category profiles and gaps. Optional exact filters: `state_id`, `discom_id`, `tariff_category_code`, `assessment_date`. The default date is the research snapshot date. Wrong state / licensee / category combinations fail explicitly. Profiles outside the requested effective interval are omitted, with gaps preserved.

`POST /api/v2/atlas/tod/illustrate` requires `profile_id`, `state_id`, `discom_id`, `tariff_category_code`, `assessment_date`, `base_energy_rate`, `energy_unit`, `tod_units: [{slot, units}]`, and `conditions_acknowledged: true`. An absolute-price schedule requires the source normal rate. The response is always `scenario_assessment`, `commercial_use: false`; it creates no approval or saved package. See `/api/v2/atlas/openapi.json`.

Reviewed packages use the same fixed / percent / absolute pricing helper in bill audit and 96-block dispatch. Bill energy already includes ToD; the separate surcharge / rebate breakdown is informational and is not added twice. Dispatch returns the actual energy unit; the legacy kWh-specific delta is null for kVAh pricing. Banking classifies each block using its actual Indian calendar date and seasonal schedule, independently of retail price calculations.

Every published ToD band, including zero bands, requires its own independently reviewed source / page / clause references. Publication checks time coverage and prices across month boundaries and slot-specific effective dates, not just the first day. Tariff, bill, settlement and dispatch scopes remain explicit; a loss-only package cannot authorize retail pricing.

Migration 5 corrects untouched generated ToD examples: units now match the kVAh example tariffs, voltage is explicit, the Tamil Nadu synthetic time gap is filled, and unsupported all-category applicability is removed. Example rates remain unverified. Edited records, sources, packages and passports are preserved. Never use the generated example schedules as actual state tariffs.
