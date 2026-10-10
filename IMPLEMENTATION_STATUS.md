# Atlas implementation status — 10 October 2026

This engineering release implements the approved plan's foundation and project workflow. It is **not** a declaration that the regulatory production gates have passed.

| Plan area | Delivered | Remaining acceptance work |
| --- | --- | --- |
| F01–F03 Baseline and truthfulness | Original app preserved in Git and ZIP; regression suite replaces the old assumption-based checks; seeds, generators, API and UI label examples honestly; fabricated document links disabled | Regulatory reviewers must establish genuine verified coverage |
| F04–F09 Resolution and contracts | Canonical context/aliases, strict numbers and dates, exact voltage/FY selection, explicit unresolved/conflict states, v2 API, Node/Python clients, URL navigation and cancelled stale requests | Migrate every external v1 caller; current v1 routes intentionally return 410 |
| F10–F12 Storage and publication | SQLite schema migration, durable records/projects/passports/audit, online backup, independently reviewed sources/packages, immutable versions, withdrawal, roles and session-supplied actors | Review operational deployment access and the first real package; local roles are not enterprise tenancy |
| F13–F17 Arithmetic | Shared bill, chronological energy ledger, charge bases, declared units, TOD windows, captive numeric checks and explicit-volume change scenarios | Validate real pilot bills and settlement statements; unsupported formulas and regimes need separately reviewed implementations |
| A01 Passport | Saved project, GES/generator IDs, injection context, immutable package snapshot, assumptions, project revision and export | Reconcile one real project through downstream apps |
| A02 Explanations | Component units/bases, exact source page/clause links, reviewer and formula/rule inspection | Complete evidence for each production interpretation |
| A03 Calendar | Package effective intervals, tariff/FAC values, corrections/withdrawal state, historical example periods | Publish actual monthly FAC adjustments; no automated source monitoring is implied |
| A04 Review workbench | Source register, hashes, independent review notes, package definitions, publishing, pending-record correction/creation and audit history | Human source interpretation and real extraction review; package editing is a structured JSON workflow, not automated OCR |
| A05 Coverage | Published versus example coverage, pending evidence and overdue source-check metadata | Assign owners and check dates for real source-maintenance work |
| A06 Integration | Versioned product feeds, Node snapshot/replay adapter, SDK contract tests | Load DNA and GridFlex have not been modified or connected; prove a real scenario keeps the same version end to end |
| A07 Route | Injection context plus source-backed transmission/distribution/consumer component inspection; unassessed approvals remain visible | Full multi-state, multi-segment path authoring and approval validation |
| A08 Regime comparison | Same input ledger compared under no banking and reviewed monthly same-slot/no-carry banking | Other banking/cross-slot/carry-forward policies and transition rules |
| A09 Change impact | Immutable version differences, affected saved project/passport IDs, explicit-volume commercial scenarios, audit events | Downstream recalculation orchestration and saved review decisions per affected analysis |
| A10 Further app contracts | Scope-gated Connect, Ledger, Guard, LFDE and VPP feeds | Consumer-specific integration and acceptance checks |
| A11 Assistant | Deterministic approved-component retrieval plus category-scoped Ask Atlas facts/notes/export; optional WeKnora document indexing, scoped retrieval and cited explanations with human-review labels | Start a real WeKnora service, configure retrieval/chat models, complete live provider acceptance and evaluate answers against original sources |
| A12 Expansion | New pending records and evidence can enter the same package review workflow | Populate central/state/licensee/category packages with real approved evidence |

## First production package gate

The operational database has no approved commercial package. The 10 October 2026 regulatory recheck adds 17 pending official references to the original June 2025 MERC/MSEDCL candidate, including the 25 March 2026 post-remand order. Four newly retrieved PDFs have actual SHA-256 fingerprints and are preserved locally; all 18 source entries remain pending. Check the principal MYT order, review orders, subsequent proceedings/corrections, assessment period, relevant category/voltage, monthly FAC, taxes, complete billing definitions, and any applicable OA/loss/banking/DSM provisions. A distinct reviewer must approve the evidence and package. Test against independently checked actual bills and settlement records before publishing the package for those calculation scopes.

The current generated Maharashtra references do not establish those facts. The original candidate identifies a review of Case No. 217 of 2024; the March 2026 post-remand order must also be reconciled. Source registration does not establish complete current applicability. Sources: [official tariff register](https://www.mahadiscom.in/en/consumer/tariff-details/), [25 March 2026 MSEDCL-hosted order](https://www.mahadiscom.in/wp-content/uploads/2026/07/Tariff-Order_Case-No.-75-of-2025-dated-25th-March-2026.pdf). See [REGULATORY_RECHECK.md](REGULATORY_RECHECK.md).

## Verification record

The 2.0 baseline passed 33 automated regression checks. The 2.1 service and interface release adds nine checks (42 total), covering bounded catalogue traversal, cache invalidation, malformed bodies, origin schemes, sign-in limits, log redaction, dependency readiness and safe client retries. The active frontend lint check passed without warnings, and the production build passed. The automated suite exercises isolated synthetic arithmetic and evidence fixtures, including API authentication, SDK parity and restoration. It does not certify the fixture numbers as statutory tariffs. The production frontend builds successfully; active frontend files are lint checked; desktop and 390-pixel mobile operation were inspected. Mechanical design review only flagged the existing Instrument Sans brand font, which was intentionally preserved.

The original 28 checks were not retained as an acceptance claim because they passed while encoding the very substitutions and universal formulas found in the audit. Their original source remains in the baseline. Use `npm test` for the independent v2 regressions.


## Service and interface release 2.1

Delivered: paginated/filterable whole-library browsing and page exports, accessible keyboard search, route focus and titles, lazy-loaded calculations/review, local font and lean active CSS, contextual request failures, safe read-only retries, a publisher service-health view, SQLite reference cache and query indexes. The existing review/calculation boundaries remain in force.

Delivered engineering services: validated environment configuration; modular HTTP/security/telemetry/startup and catalogue services; Helmet headers with local-only assets; expiring in-memory request/sign-in rate limits; JSON size/type boundaries; generated request IDs and redacted structured logs; live/readiness endpoints; protected operations counters; OpenAPI 3.1 reference; startup timeouts and bounded shutdown; Node/Python catalogue and health helpers; formatting, syntax checks, Windows/Linux CI, dependency audits/update configuration, non-root multi-stage Docker packaging and an operations runbook.

This is a single-process SQLite service. It does not claim enterprise tenancy/SSO, shared distributed rate limits, external alerting, a deployed TLS endpoint, a tested Docker runtime, external app connections, or regulatory certification. Docker is unavailable on this workstation, so the container recipe is prepared but has not been executed. No paid service or external account was provisioned.

## Regulatory recheck — 10 October 2026

Delivered a primary-source screening record and visible correction backlog: 36 jurisdiction rows, 12 open gaps, 17 reference entries, 23 MSEDCL category families and 22 pending HT/EHV base-rate candidates. Coverage distinguishes absent examples, source screening and actual published packages. The public `/regulatory-review` endpoint and findings export are documented; research candidates cannot supply the commercial resolver. The source importer checks real PDF hashes and is URL-idempotent. Four pending-source date fields were corrected with audit entries so issue/notification dates are not presented as confirmed publication dates.

The review confirms material gaps: the March 2026 MSEDCL order was missing, source-specific categories and connection dimensions are incomplete, several current retail chains are unresolved, and the captive calculator does not implement amended Rule 3. Its output now explicitly requires legal verification. This work does not certify all current national regulations or promote example data to approved rates.

Verification now passes 46 tests, syntax checks, active UI lint and the production build. The new tests verify census truthfulness, research isolation, live package counts and the public documented endpoint. Desktop and phone layouts and the JSON export were inspected. Full source-by-source interpretation, independent approval and actual-bill reconciliation remain required. The detailed findings and proposed correction sequence are in [REGULATORY_RECHECK.md](REGULATORY_RECHECK.md).

## Simple tariff library — 10 October 2026

Delivered the State → DISCOM → tariff period → source category browser, with category export and reload persistence. It shows recorded rate variants, units, conditions, source pages and exact category/period ToD links. Missing rates or ToD are visible gaps. The assessment dropdown derives its options from tariffs or published packages for the selected DISCOM and date, including categories absent from the generic master. Pending research cannot enter an approved assessment. The existing whole-record catalogue remains expandable below the tariff browser.

MSEDCL's pending FY 2026–27 schedule exposes its 23 source category families and 22 HT/EHV base-rate candidates. This changes access to existing research, not its legal or review status. The operational evidence and publication counts remain unchanged. An LLM is recommended only as an optional cited retrieval/explanation layer; no provider is connected and no documents have been uploaded.

Verification passes 53 automated checks, server syntax checks, active frontend lint and the production build. Desktop and 390-pixel phone layouts were inspected. Live checks covered source categories, state and period isolation, missing rate/ToD messages, category export, reload persistence, assessment selection/clearing and matching filters in the expanded records catalogue. No test fixtures were written to the operational database.

## Ask Atlas / WeKnora connector — 10 October 2026

Delivered Library → Ask Atlas for stored rates, ToD coverage, conditions, keyword research notes and answer exports. Data review now contains connection guidance, an authenticated connectivity check, source/knowledge-base selection, exact-file indexing and parsing refresh. SQLite migration 3 stores private source/document bindings and indexing audit events. A source revision, jurisdiction, DISCOM, recorded publication/effective dates, parsing state and review mode determine which linked documents can be searched. Remote references outside that scope are withheld; outages fall back to labelled notes. Optional AI explanations require sign-in and an explicit server switch, complete cited responses and no agent/web/browser tools. AI prose never publishes data or supplies calculation values.

Verification passes 67 tests, syntax checks, active frontend lint and the production build. Fourteen new checks use isolated synthetic evidence and a real local HTTP fixture to exercise the WeKnora wire contract, hashes, idempotency, duplicate recovery, scope/date/review controls, cancellation, response bounds, SSE completion/citations and endpoint roles. Desktop and 390-pixel phone workflows were inspected, including missing ToD, local captive research notes and a downloaded answer export. No model was called and no source document was uploaded to a third party. The operational source/package approval counts are unchanged.

Activation remains separate: this machine has no usable Docker/WSL/Go/Ollama setup and no WeKnora process. Retrieval/chat models are deliberately deferred. The connector has not passed a live WeKnora/provider acceptance test. [docs/WEKNORA.md](docs/WEKNORA.md) contains the pinned upstream documentation, activation instructions and concrete acceptance use cases.
