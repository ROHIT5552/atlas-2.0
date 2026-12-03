# Evidence quality and release checks

Open **Coverage & gaps** to inspect evidence across all 36 jurisdictions, select an assessment date, search states or regulators, and export the report. Research counts are separate from independently reviewed published packages. No jurisdiction is marked complete.

The public `GET /api/v2/atlas/data-quality?assessment_date=YYYY-MM-DD` endpoint reports:

- Seven reference collections, source-reference integrity, duplicate identities, calendar dates, HTTPS URL structure and seventeen unique bundled PDF fingerprints. Repeated references to the same preserved bytes count once.
- ToD season/date boundaries, full-day coverage, signed adjustments and units.
- Consistency between utility IDs, states and benefit/tariff references.
- Saved published packages that fail their evidence or formula validation; active validated package counts use the assessment date.
- Collection source-check dates, later assessment dates, pending independent reviews and overdue scheduled checks.

These are local integrity checks. They do not establish legal completeness, verify live URL availability, reconcile every subsequent amendment or certify eligibility. A missing reference is unknown, not a zero rate or an exemption. Benefits and settlement counts include partial and historical references; tariff-family and ToD counts use the assessment date.

All subjects share a discovery directory. Its utility list remains incomplete and can include historical names from source records. Listing a utility never creates an approved tariff or verifies a licence. Consumer categories still come from the exact utility tariff schedule and period.

Tariff browsing initially excludes generated examples. An explicit checkbox includes them; example calculation mode remains separately explicit. Older bookmarks selecting a particular example remain usable. Shared assessment dates carry into central-law references, access, banking and losses. Changing a state/date resets the loss scenario, and filtered references cannot display or export a response for an earlier selection.

Before a calculation, a published or pinned package is revalidated against its stored evidence and supported formula definitions. A failed package returns `requires_verification` with `published_evidence_integrity`; it cannot produce a bill, dispatch, loss or settlement result. Failed packages are excluded from published tariff choices and approved-network coverage counts. The audit does not change publication states or rewrite immutable history.

`npm run check:data` fails on inconsistent reference assets. It is part of `npm run check`, which also runs regression tests, lint and the production build in the existing cross-platform CI workflow. Readiness includes a reference-data integrity check. `npm run check:data` does not download documents or approve sources.

Directory corrections dated 12 October 2026 reconcile MnERC's current Manipur register and distinguish DNH/DD's retail distribution MYT order from the separate transmission order. These corrections retain the original snapshot date and record the later correction date; they do not imply a new nationwide legal review.

To become an authoritative calculation source, each exact applicable package still needs independently reviewed primary documents, source bytes and hashes, effective periods, tariff categories, all relevant charges/losses/settlement rules, supported formulas and publication approval. The 17 October official recheck adds selected Maharashtra loss allowances; national extraction remains partial. See [the source audit and demo guide](OFFICIAL_RECHECK_2026-10-17.md).
