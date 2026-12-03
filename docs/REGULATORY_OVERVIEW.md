# Regulatory overview

Atlas's default entry point is a regulatory evidence overview. It remains a regulatory layer: the overview does not introduce portfolio performance, investment rankings, revenue, ROI or purported nationwide legal approval.

## Measures and scope

`GET /api/v2/atlas/regulatory-overview` requires `state_id` and `assessment_date`, with optional `discom_id`. It is a read-only public report. Registered-source and rule-set KPIs always cover the national register; state/utility selection filters the separately labelled topic explorer. The date filters extract/rule-set validity. Review states reflect the current register, not a historical reconstruction of approval.

- **Published rule sets:** currently published, revalidated versions whose effective interval includes the selected date. Invalid, withdrawn and expired versions are excluded. Exact context and supported scope remain visible.
- **Independently reviewed sources:** reviewed documents divided by all registered documents. This inventory is not all documents issued by Indian authorities. Document approval does not imply rule-set applicability approval.
- **Pending sources:** registered documents that have not completed independent review.
- **Review calendar gaps:** registered sources with no next-check date. Overdue checks and checks due today are shown separately. A future scheduled check is not proof of legal currentness.
- **Research availability:** jurisdictions with each recorded evidence type, out of directory jurisdictions. Counts retain their separate units. Benefit and settlement references can be historical or partial. These are not legal completeness percentages.
- **Published component traceability:** active validated published components with at least one source ID and page or clause locator, divided by all such components. No components yields `null`, not 100% or 0%.
- **Scope completeness:** not assessed until a required inventory of utility/category/voltage/route/period/subject combinations is agreed.
- **Update turnaround:** not measured until official-change detection times are linked to review and publication. Registration time is not detection time.

The overview never approves sources, publishes packages, or overwrites immutable history. Missing evidence never means a zero tariff, loss, charge or exemption. Generated examples are excluded from the overview's research and publication counts.

## Navigation and visuals

The sidebar starts with Overview, Applicability explorer, Changes & versions, and Coverage & gaps. Existing subject destinations remain under Library, with Evidence review and Rule calculations under Evidence & tools. Existing bookmarks and API contracts remain valid. Saved project records are presented as saved regulatory assessments; their storage contract is preserved.

The overview includes an interactive KPI register, national evidence-availability bars, an evidence workflow, a state/utility/date topic explorer, source locators and remaining checks, active applicability versions, searchable/paged source-review records, and a JSON export containing definitions and scope.

Changes & versions distinguishes a dated central-instrument research register from actual rule-set publication activity. Draft proposals remain separate. Notification dates and commencement dates are distinct. The research register is not a live nationwide change feed. Selecting an older date suppresses instruments with later recorded notification dates; it does not claim a complete historical consolidation.

The source register highlights missing document fingerprints, publication dates and effective dates, using the existing review prerequisites. It shows unscheduled/overdue checks explicitly. Research references absent from the source register remain outside its denominator.

## Demo limits

The local release initially has zero active published rule sets and thirty-one sources awaiting review after the 17 October source recheck. These counts are read from the database, not hardcoded. Research extracts remain partial. The demo should show the evidence journey and unresolved gaps; an authoritative pilot requires independently reviewed primary documents and published contexts.
