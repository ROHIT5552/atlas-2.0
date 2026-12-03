# Incentives, rebates and subsidies

The Library sidebar opens `?view=incentives`. Browse state/UT, recorded utility, benefit type and text. More filters exposes beneficiary group, exact source tariff code, assessment date and source period. Exports contain the current filtered page and its filters, source evidence and pagination.

`GET /api/v2/atlas/incentives` accepts `state_id`, `discom_id`, `kind`, `beneficiary`, `tariff_category_code`, `q`, `assessment_date`, `period`, `offset` and `limit` (1–100). See OpenAPI for enums. A DISCOM requires its matching state. State/central frameworks remain visible for discovery but explicitly do not establish that utility's participation. Direct utility references require an exact match.

Research lives in `server/reference/incentives-review-2026-10-12.json`. Each entry retains benefit basis, eligibility, exclusions, combination restrictions, application information, source and check date. Unknown operative dates are null, never guessed. Historical periods and proposals have separate filters; an included date is not proof of present eligibility. Tamil Nadu's proposed top-up is not treated as a sanctioned benefit. Different threshold-based domestic schemes preserve their different treatment of excess consumption.

Negative ToD bands are derived from the existing source schedule with its original check date and exact category, season and energy unit. Absolute prices count as rebates only when the schedule establishes a normal price. They are already included in ToD energy pricing and must not be deducted again.

All 36 jurisdictions have coverage rows, with missing benefit types and incomplete utility-directory status. Central references do not count as state coverage. Recorded counts include partial and historical evidence; no jurisdiction is marked complete. Missing extraction means unknown, not zero entitlement.

The 12 October 2026 research snapshot contains 70 non-ToD references and 57 primary-source documents/pages, with local references in all 36 jurisdictions. This is partial coverage of benefit types and licensees, not certification of every existing benefit. Meghalaya's December 2025 amendment, Maharashtra SMART, and the actual July/May 2026 commencement of Chhattisgarh/Manipur tariffs retain their distinct dates. Advance-payment interest is kept separate from prepaid-meter discounts. A&N solar assistance retains the minimum consumer contribution and vendor-cost-dependent cap.

This read-only catalogue is deliberately isolated from approved packages, source indexing and financial calculations. No imported benefit becomes a published billing rule. To extend it, read the operative official instrument, preserve its scope and period, register its source, and add meaningful boundary/eligibility checks before enabling any future calculation.
