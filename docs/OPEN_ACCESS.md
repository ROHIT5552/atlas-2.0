# State open access and network losses

Open **Open access** in the left sidebar, or visit `http://127.0.0.1:8000/?view=open-access`. **Energy settlement** and **Network losses** are separate sidebar pages; the latter opens the network scenario below. Existing library bookmarks continue to work.

The source review is dated **10 October 2026** and covers **28 states and 8 Union Territories**. Each jurisdiction has separate conventional and green OA findings, amendment leads, official links and remaining checks. Export all findings from that screen. The full source register is [open-access-review-2026-10-10.json](../server/reference/open-access-review-2026-10-10.json).

This is a source audit, not a declaration of nationwide approved applicability. Register screening establishes what a regulator lists; it does not resolve every commencement date, amendment, court order, procedure or licensee tariff. Selected clauses have been read in eight jurisdictions. Seven jurisdictions have retrieval or partial-evidence gaps: Karnataka, Kerala, Mizoram, Nagaland, Tripura, Jammu and Kashmir, and Ladakh. Gujarat's official register was available through indexed results, with direct retrieval incomplete. No current numeric state loss schedule was independently reviewed or published by this change. Research does not create sources, approve evidence or enter commercial resolution.

For each state the remaining assessment covers:

1. Conventional/green eligibility, aggregation, captive exceptions and connection voltage.
2. Application procedure, duration bands, nodal agency, connectivity and approvals.
3. Licensee/date-specific charges, payment bases and conditional exemptions.
4. Injection/delivery networks, ISTS, loss allocation, percentage denominator and valid rate period.
5. Banking charges, deposit/withdrawal basis, caps, ToD transfer and expiry.
6. Metering, schedules, settlement, deviation, standby and reactive charges.
7. Operative amendment chain, commencement, repeal, court stays and transitional provisions.

All seven remain unassessed for full transactional applicability even where a selected clause has been read. A date query does not turn today's research snapshot into a historical-law assessment. Jurisdictions absent from the entity catalogue can be researched here; commercial packages still require supported entities and reviewed source definitions.

## What the recheck changed

The register records 2026 developments including [Arunachal Pradesh's new conventional OA regulations](<https://apserc.nic.in/pdf/Regulations/2026/APSERC%20(Terms%20and%20Conditions%20for%20Intra-State%20Open%20Access)%20Regulations,%202026.pdf>), [Punjab's current amendment register](https://pserc.punjab.gov.in/pages/regulations-current.html) and [Delhi's regulation register](https://derc.gov.in/regulations/derc-Regulations). Drafts remain distinct from notified instruments. Shared JERC jurisdiction does not imply shared network losses: the [8 July 2025 DNH/DD decision, paragraphs 7–8](https://jercuts.gov.in/wp-content/uploads/2025/07/Order-Pt.-No.-135-of-2025.pdf), distinguishes separate transmission entities and addresses SLDC loss publication and voltage-specific distribution losses.

Generated OA records previously repeated shared eligibility, duration and nodal-agency assumptions. Those fields are now unresolved, with a link to the state review. Synthetic loss totals now compound the example transmission and distribution percentages. Duplicate percentages inside OA charge records are blank; the illustrative loss records are their single reference. These changes do not turn the remaining example prices or losses into official rates.

Migration 4 updates only revision-1, generated, example records in these three collections. Edited records and immutable packages/passports are preserved. Its audit entry records the correction count. A fresh database imports the corrected examples directly. Migration 3 belongs to the existing WeKnora schema; upgrades preserve it.

## Network loss calculation

The supported stages are injection distribution, injection transmission, ISTS, delivery transmission, delivery distribution and dedicated line. Include only networks actually used, in the applicable order, with 1–12 stages. A charge exemption does not establish a loss exemption. An approved zero and an unknown rate are different: zero is accepted; missing, negative, non-finite or 100% rates are rejected. AT&C and commercial loss targets do not supply OA settlement loss percentages.

The basis is explicit for each stage:

| Basis             | Formula, for input energy E and percentage p  |
| ----------------- | --------------------------------------------- |
| `stage_input`     | Loss = E × p / 100; output = E − loss         |
| `stage_output`    | Output = E / (1 + p / 100); loss = E − output |
| `injected_energy` | Loss = original injection × p / 100           |

`stage_output` must only be chosen when the assessed order defines that denominator. A provision allocating losses in proportion to drawal does not by itself prove a percentage denominator. Systems requiring absolute kWh allocations, changing block-specific rates, network flows or another formula need a separate implementation and evidence assessment; they are not silently converted to one scalar percentage.

For sequential input-based losses of 3% and 5%, **1,000 → 970 → 921.5 kWh**, with 78.5 kWh lost. The effective loss is **7.85%**, not 8%. These are arithmetic example values, not Maharashtra or any other state's approved rates.

`POST /api/v2/atlas/calculate/loss-scenario` is a separate, assumption-only calculation:

```json
{
  "assessment_date": "2026-10-10",
  "injection_kwh": 1000,
  "stages": [
    {
      "network": "delivery-transmission",
      "loss_pct": 3,
      "basis": "stage_input"
    },
    {
      "network": "delivery-distribution",
      "loss_pct": 5,
      "basis": "stage_input"
    }
  ]
}
```

Optional `effective_from`/`effective_until` on scenario stages constrain the scenario date. Output contains the input, loss, basis and output kWh for each stage, the effective total loss and an energy-balance residual. It always returns `status: scenario_assessment` and `commercial_use: false`. It does not establish eligibility, rate validity or route completeness and never writes those assumptions into reviewed records.

## Reviewed packages and settlement

`POST /api/v2/atlas/calculate/losses` takes the existing `context` or pinned `atlas_version`, plus `injection_kwh`. It requires a package with `losses`, `settlement` or `dispatch` scope, or explicit example mode. A loss-only package does not authorize settlement or tariff calculations.

A reviewed multi-network package has:

- Exact delivery context and `generator_state_id` / `generator_voltage`.
- A `loss.*` component per stage, `%` unit, supported basis, value and independently reviewed source/page/clause references.
- `rules.network_losses` with `route` (`intra-state`, `inter-state` or `dedicated`), `path_complete: true`, and an ordered `stages` array containing `component_id`, `network` and matching `basis`.
- An effective interval bounded by every governing source. Shorter-lived or fortnightly rates need corresponding package periods; there is no unreviewed automatic rate refresh.

Inter-state paths must explicitly assess ISTS, even when evidence establishes zero. Every loss component must appear exactly once; unused extras, missing components, conflicting bases or incomplete injection scope are rejected. `path_complete` is a reviewer assertion, not an automated proof that the route is physically complete. Current package context does not distinguish multiple injection licensees at the same state/voltage; use a separate explicit route definition and do not publish ambiguous alternatives.

Legacy two-stage packages retain their original intra-state delivery calculation when no injection context is requested. They cannot supply a cross-state path or assess an explicit injection location. New inter-state and injection-scoped packages need the full path. Generated historical examples remain visibly marked and cannot resolve a commercial assessment.

Settlement now includes `network_losses` alongside its existing energy and cost ledger. Dispatch's loss multiplier uses the same stage definitions. Other banking regimes remain unsupported: for example, a withdrawal-based deduction must not be forced into the existing deposit-based, same-slot monthly banking model. The state review keeps such unresolved logic visible.

`GET /api/v2/atlas/open-access` returns all findings; `state_id` filters the jurisdiction and `assessment_date` selects the date for published-package counts. `/openapi.json` documents the new calculators and `LossScenario` schema.
