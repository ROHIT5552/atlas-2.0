# Maharashtra / MSEDCL independent review handoff

Prepared 17 October 2026. This is a regulatory evidence handoff. No independent source approval or package publication has been performed by the preparation work.

## Recovery completed

All three original retrieval gaps are resolved. The original failed URLs and error observations remain in `server/reference/official-recheck-2026-10-17.json`; recovered attachments are separate pending source records with preserved PDF bytes and SHA-256 fingerprints.

| Original gap | Official recovery | Classification and limit |
| --- | --- | --- |
| BESCOM legacy hostname certificate mismatch | [BESCOM document register](https://srtpv.bescom.org/SRTPV/) links the KERC 25 August 2026 tariff order and DSPV Regulations Gazette | DSPV generation/export instruments, outside the Maharashtra pilot and distinct from retail tariffs. Gazette dated 24 August; notification dated 19 August. |
| MoP aggregation letter URL returned 404 | [Recovered letter and attached amendment](https://powermin.gov.in/static/uploads/2025/07/dae2ed5cdecc48652266d21a3d7980f5.pdf) | Letter dated 12 February 2024 confirms central electricity **division** wording. Maharashtra **circle** wording still requires legal reconciliation. July 2025 CMS metadata is migration metadata. |
| MoP consumer-rights draft URL returned 404 | [Recovered consultation PDF](https://powermin.gov.in/static/uploads/2026/04/7cec279f2d03dd673b6c2185c6cfb8ee.pdf) | Circulated 12 March 2026; scanned cover and selected proposal pages checked. **Draft**, with no operative date recorded. Proposed 1 October commencement does not establish final notification. |

The original 18 checks now comprise seven document checks and eleven register/directory screens. Three links were recovered. Five original document fingerprints matched. Seventeen additional primary PDFs are retained from the two recheck passes. The operational source register contains 35 pending records, including historical URLs and separate recovered attachments; this is not 35 independently approved instruments or a national completeness score.

## Concrete first-release candidate

The Evidence review page now contains a fixed **Maharashtra / MSEDCL review handoff**, available without login. Its dossier contains the 53 FY 2026-27 tariff variants, four ToD groups covering nine category profiles, ten settlement provisions, nine Maharashtra OA findings and the selected FY's three separate loss allowances. All retain research status and exact source locators.

The separate prepared candidate covers only **HT I(A) Industry - General, one 33 kV connection, FY 2026-27**, with a third-party procurement context. It defines base retail schedule rates, not OA eligibility or a complete bill:

| Definition | Value | Source |
| --- | --- | --- |
| Energy | INR 8.44/kVAh | [25 March 2026 post-remand order](https://www.mahadiscom.in/wp-content/uploads/2026/07/Tariff-Order_Case-No.-75-of-2025-dated-25th-March-2026.pdf), PDF p.100, HT I(A) HT row |
| Demand | INR 650/kVA/month | Same row; billing-demand formula needs separate review |
| Schedule wheeling | INR 0.81/kVAh | Same row; separate from OA charge applicability |
| Category applicability | Manufacturing/processing and specified ancillary uses | [Original MYT order](https://www.mahadiscom.in/consumer/wp-content/uploads/2025/08/MSEDCL-MYT-Order_Case_no_217-of-2024.pdf), PDF pp.753-756, read with post-remand p.90 paragraph 26.10 |

Candidate scope is `tariff`. ToD, FAC, duty, cess, billing-demand formula, rebates, OA, settlement, dispatch and network-route calculations are deliberately not declared as supported scopes in this candidate. They have separate review checklist entries. Source dates and independent reviews are required before the existing package-creation service accepts it.

## Publication exceptions to resolve

1. **Source metadata:** confirm publication dates for the post-remand order and original MYT using actual publication evidence. Their signed order dates and upload months are distinct. Do not fill unknown fields with guessed dates. If a source record needs correction, an editor can register a corrected record with the same official URL and fingerprint, evidenced dates and notes referencing the earlier source ID. Preserve the original record. The dossier binds the latest registration; a different person must review the corrected evidence.
2. **Later proceedings:** a [secondary discovery copy](https://indiankanoon.org/doc/181322235/) identifies Bombay High Court judgment **2026:BHC-OS:10584-DB**, 24 April 2026, WP(L) 12167/2026, concerning Case 75/2025. It reports dismissal of the writ in favour of the APTEL remedy, with merits left open. Obtain the primary court copy and check subsequent appeals, interim stays and directions through the assessment date. A no-stay finding has **not** been established. This is a manual legal publication check, not an automated docket clearance.
3. **Connection eligibility:** verify the actual connection's use, sanctioned/contract demand, voltage, licence area and tariff classification. A directory label alone is insufficient.
4. **Extended scopes:** reconcile the DOA amendment chain, central division versus Maharashtra circle wording, ToD meter applicability, monthly 8% banking basis, allowed transfer directions, MSLDC procedures/DSM and fees, route-specific losses and transmission charging election before any settlement or delivered-cost scope is released.

The dossier checklist has eight items, each assigned to the appropriate reviewer role, with PDF locators. It contains no invented attestations. Downloading it, reading it or passing schema checks does not close these exceptions.

## Reviewer and publisher sequence

1. Open **Overview → Open Maharashtra / MSEDCL review handoff**, or **Evidence review**. Download the dossier and prepared tariff candidate. The handoff is dated; it does not silently inherit another selected state or date.
2. Independently verify bytes, dates, clauses and later proceedings. Record findings and supporting primary evidence. Have an editor register any evidenced source corrections before source review; source registration never implies approval.
3. A different person records source review using the existing reviewer account workflow. Self-review remains blocked. Do not approve drafts as operative package sources.
4. Once source gates pass, an editor can load the prepared candidate in the package form, inspect its exact context, dates, three components and tariff-only scope, and submit a draft.
5. A separate reviewer checks the package and records a decision. The publisher confirms legal exceptions, period and context overlap before publication. Existing immutable version and audit rules apply.
6. For the demo, show the source ledger, unresolved review decisions and narrow supported scope. Label unapproved OA/ToD/settlement/loss extracts as research. Do not claim all-state completeness or certified legal currentness.

## Reproducibility

- Read-only API: `GET /api/v2/atlas/review-packet/msedcl`. It binds runtime source IDs by official URL and returns missing metadata, fingerprints, checklist, recovery provenance and the candidate. It never changes sources, approval states or packages.
- Recovery import: `node server/atlas/import-official-recheck.js`. Requires the original inventory; verifies hashes before writes, records three recovery observations and four new primary documents, and is idempotent. No approvals are created.
- Public PDFs live under `server/reference/evidence/`. Runtime database, credentials, backups and generated review ZIP remain ignored by Git.
- On another Atlas instance, use that instance's dossier export to obtain its source IDs; local database UUIDs are not portable legal identifiers.
