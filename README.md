# NewRa Atlas 2.1

NewRa Atlas is a shared regulatory layer for reviewing official evidence, resolving applicable rules and preserving versioned regulatory assessments. It has two data modes: **published and reviewed** (the default), and **explicit examples**. Generated catalogue records are never presented as official verified rates.

**Regulatory overview:** The default landing page shows database-backed publication/review KPIs, national research availability, a context-specific topic explorer, pending review prerequisites and explicit gaps. Changes & versions separates dated central references and draft proposals from actual publication activity. Completeness and update turnaround remain unassessed where their measurement inputs are absent. See [the regulatory-layer overview and KPI definitions](docs/REGULATORY_OVERVIEW.md).

**Evidence coverage:** Coverage & gaps now reports integrity checks and dated evidence availability across all 36 jurisdictions. Tariff browsing excludes generated examples by default, all subjects share a utility discovery directory, and calculations revalidate saved package evidence. See [data quality and remaining review requirements](docs/DATA_QUALITY.md). This remains a partial research library until exact applicable packages receive independent review and publication approval.

**Brain map:** Explore connected regulatory topics, inspect their source evidence, and compare all 36 states/UTs in a clickable coverage matrix. Counts retain their utility/date scope and review limits; map connections never establish legal applicability. See [the brain-map guide](docs/BRAIN_MAP.md).

**State settlement rulebook:** Energy settlement combines clause-backed decisions, project/cohort branches and explicit gaps for all 36 jurisdictions. The 19 October snapshot contains 157 structured extracts across 26 jurisdictions; the other 10 still need settlement extraction. Derived instructions distinguish banking periods, charge bases, source priority, ToD transfers and closing treatment, with PDF/clauses/fingerprints and JSON export. Every combined policy remains pending independent review; no definitive settlement calculation or national completeness is claimed. See [the rulebook, evidence and remaining checks](docs/SETTLEMENT_RULEBOOK.md). Register its retrieved documents as pending evidence in another local database with `node server/atlas/import-settlement-rulebook.js`.

## Run locally

Use Node 24 or newer and Python 3.10+ for the Python SDK regression.

```powershell
npm run setup
npm run build
npm start
```

Open http://127.0.0.1:8000. The server binds to the loopback interface by default. For frontend development, start the server and run `npm run client` separately. Both lockfiles are committed inputs to reproducible installation.

On first startup, Atlas creates `server/data/atlas.sqlite` and a local publisher account. Its generated password is in `server/data/local-admin.txt`. Alternatively set `ATLAS_ADMIN_PASSWORD` **before the first startup**. Changing this variable later does not reset an existing account. Local runtime data, uploaded evidence, sessions and credentials are excluded from Git. The four hash-checked public reference PDFs under `server/reference/evidence` are intentional source assets and are included in Git. Do not publish `server/data` or serve it as static content.

Commit `.gitignore`, `.dockerignore`, `.env.example`, both package lockfiles and the app's source/test/reference files. Keep real configuration in an ignored `.env`; the template contains development defaults and empty model credentials. `npm start` loads that file when present, and process variables take precedence. Build outputs, dependencies, SQLite files/backups, logs and private keys are ignored. Before committing, inspect `git status --short` and `git diff --cached`; use `git add -A` to include new source files as well as tracked changes. Ignoring a file does not remove it from old commits or override explicit `git add -f`.

## Smooth browsing and service foundations (2.1)

Library now searches on the server, pages through every matching record, switches between current-context and whole-library scope, and exports the selected page. Search supports Ctrl/Cmd K, arrow keys, Enter and Escape. Calculations and review screens load on demand. Fonts are local; the active app no longer downloads the legacy stylesheet or calls Google Fonts. Loading, offline and retry states preserve context; only transient GET reads retry automatically, never saves.

The API adds live/readiness checks, a publisher-only operations snapshot, request IDs, structured access logs, secure response headers, bounded request sizes, JSON-object validation, sign-in/API rate limits and an OpenAPI document. A publisher can check service health inside Data review. See [OPERATIONS.md](OPERATIONS.md) for configuration, monitoring, backups, container setup and exact deployment limitations.

On the local Atlas preview, open the browser console and run `atlasInspect()` to see the selected jurisdiction, public catalogue directory and recent public API request statuses, timing and correlation IDs. Browser DevTools Network shows the full responses already available to the current session. The inspector records operation names and response metadata and is exposed only on loopback hosts.

`npm run check` runs syntax checks, the regression suite, active UI lint and the production build. `npm run format:check` checks active release formatting. GitHub Actions is configured to run these checks on Windows and Linux, together with dependency audits. It starts running when this repository is pushed to GitHub; no remote run has been claimed. Dependency update pull requests are configured through Dependabot.

## Working through an assessment

1. Check Coverage. Counts distinguish generated examples from published applicability packages.
2. Choose state, DISCOM, category, voltage, route and date in Project workspace. Optional injection context can further restrict the package. Unsupported combinations remain unresolved, with missing fields shown.
3. To explore the catalogue, use “Explore a 2025 example” from Coverage. Example mode is visibly marked throughout. It cannot supply a downstream analysis snapshot intended for commercial use.
4. Sign in under Data review to save a project with GES and generator IDs. Create a passport to freeze the resolved definitions, assumptions and project revision. A refresh creates another passport, preserving the earlier record.
5. Open Calculations for bill line items, chronological settlement, regime comparison, captive numeric checks, TOD blocks, route components or commercial scenarios. These screens use the same backend services as the SDKs.

## Evidence and publication

**Ask Atlas:** In Tariffs & connections, select a tariff category and expand Ask Atlas to inspect recorded rates, check missing ToD coverage, read conditions, or search research notes. Answers retain their date, selection, evidence and review warnings, and can be exported. Data review includes WeKnora connection checks, hash-checked PDF indexing and parsing status controls. AI explanations are disabled by default; model configuration is deferred. No WeKnora runtime is running on this workstation. See [the connection and use-case guide](docs/WEKNORA.md) to activate document retrieval and later add a model. `npm start` reads the server's local `.env`; no credential is bundled into the browser.

Register an official HTTPS document, publication and effective dates, and the SHA-256 of its exact bytes. A second person reviews the evidence. A package contains an exact context, effective interval, unique components with values/units/bases/source pages/clauses, supported formula definitions, scope and interpretation notes.

Editors can extract and correct records. Reviewers can independently approve sources and packages. Publishers can publish or withdraw reviewed packages and manage accounts. Readers can inspect saved project data. Session identity supplies the audit actor; request bodies cannot choose it. A reviewer cannot approve their own extracted source or package. These are local team roles; this release does not provide organization tenancy or enterprise SSO.

Packages are immutable. Corrections create new versions. Overlapping publication is blocked for the same context; explicitly withdraw the superseded package before publishing its replacement. Withdrawn versions require `historical_replay: true` for API replay and remain preserved inside existing passports.

The original June 2025 MSEDCL candidate remains available through `node server/atlas/import-pilot-evidence.js`. The 10 October 2026 recheck added 17 pending official references, including the March 2026 post-remand MSEDCL order and three central notifications. Run `node server/atlas/import-regulatory-review.js <evidence-directory>` with the matching retrieved PDFs to register those references in another local database; the importer preflights hashes and never approves sources or publishes a package. The 17 October recheck assessed the original 18 records, resolved their three retrieval gaps and recorded audited retrieval/recovery observations. The 19 October settlement import brings this local database to 63 pending source records and zero packages; that count is a verification snapshot. The Evidence review page provides a downloadable Maharashtra/MSEDCL review dossier and tariff-only HT I(A) candidate; see [the independent review handoff](docs/MSEDCL_REVIEW_HANDOFF_2026-10-17.md), [the official-source audit](docs/OFFICIAL_RECHECK_2026-10-17.md) and [the newer settlement research limits](docs/SETTLEMENT_RULEBOOK.md).

Coverage now includes a dated research review, a 36-jurisdiction census, 12 open findings, 23 MSEDCL category families and 53 LT/HT/EHV source rows. Nineteen jurisdictions remain absent from the example catalogue. The findings export is research data, not a commercial rate feed. See [REGULATORY_RECHECK.md](REGULATORY_RECHECK.md) for primary sources, precise scope, missing current-order chains and the correction backlog. The existing captive numerical scenario does not implement the amended 2026 Rule 3 and explicitly returns a legal assessment requiring verification.

## API and SDKs

**Tariffs & connections** starts with **State → DISCOM → Tariff period → Consumer / connection category**. Category codes and names come from that schedule; the generic category master no longer supplies assessment dropdown options. Category pages show recorded rate variants, units, conditions, linked ToD profiles and source pages. Missing bands and ToD remain explicit gaps. Selections survive reload and each category can be exported. State regulations and other records have their own sidebar destination.

MSEDCL's FY 2026–27 source extract contains 23 category families and 53 LT/HT/EHV source rows, all pending independent review. Other recorded schedules are mostly generated examples. Browsing does not approve a tariff or establish that its order chain is complete.

An LLM is optional for finding and explaining source provisions. If added, retrieve exact source passages with document, page, clause, effective date and review status; answer tariff numbers from reviewed structured records and keep calculations in the existing services. Unsupported questions should identify the evidence gap. No external LLM provider or document upload is configured by this release.

The contract is `/api/v2/atlas`:

- `/central-laws`, `/settlement-rules` and `POST /calculate/settlement-scenario` — central legal research, context-specific settlement decisions with explicit review gates, and a separate assumption-based energy ledger. The current structured settlement snapshot has partial extracts for 26 of 36 jurisdictions. See [the current rulebook](docs/SETTLEMENT_RULEBOOK.md) and [the illustrative arithmetic contract](docs/LEGAL_AND_SETTLEMENT.md).
- `/open-access` — dated source findings for all 36 states and UTs, conventional/green frameworks, amendment leads and explicit verification gaps. Optional `state_id` and `assessment_date`. See [state review and network losses](docs/OPEN_ACCESS.md) for the evidence limits and calculation contracts.
- `/bootstrap`, `/coverage`, `/regulatory-review`, `/search`, `/catalogue/:kind` — catalogue, coverage and dated research findings. Research extracts remain outside commercial resolution. Catalogue reads support `q`, `state_id`, `discom_id`, `review_status`, `limit` (1–100) and `offset`, with stable ID ordering and a total count. `/records/:kind` remains available for existing callers.
- `/tariff-library` — state/licensee schedules and source categories, rates, ToD and citations. Requires `state_id` and `discom_id`; optional `period_id`, `category_id`, `assessment_date` and `mode`. The assessment category list includes only published packages, or generated records in explicit example mode.
- `/tod` and `POST /tod/illustrate` — national ToD gap register, signed category / seasonal pricing and explicit energy-cost illustrations. Selected primary-source extracts cover nine states; all remain pending review. See [Time of day](docs/TIME_OF_DAY.md) for exact coverage, source references, units and limitations.
- `GET` or `POST /resolve` — exact context resolution; `status` is `resolved`, `example`, `requires_verification` or `conflict`.
- `POST /calculate/:kind` — `bill`, `settlement`, `settlement-compare`, `captive`, `dispatch`, `routes`, `change`, `losses`, `loss-scenario`.
- `/projects`, `/projects/:id/passports`, `/passports` — authenticated project history.
- `/sources`, `/sources/:id/review`, `/packages`, `/packages/:version/:action` — evidence, independent review, publication and withdrawal.
- `/calendar`, `/compare`, `/events`, `/assistant` — effective periods, version differences, change events and approved-component evidence retrieval.
- `/feed/:product` — `lens`, `load-dna`, `gridflex`, `ledger`, `connect`, `guard`, `lfde`, `vpp`.
- `/session`, `/users`, `/audit` — local sign-in, publisher-managed accounts and attributable history.
- `/health/live`, `/health/ready`, `/operations`, `/openapi.json` — service lifecycle, publisher-only runtime counters and machine-readable API reference.

Mutating routes require the appropriate session role. Cookie sessions are HttpOnly and SameSite Strict. Cross-site writes are rejected. Set `ATLAS_SECURE_COOKIE=true` behind a configured HTTPS deployment; explicitly configure allowed development origins when needed. Public reads expose catalogue/source/package data; saved projects and audit history require sign-in. The default deployment remains local. Production startup requires an explicit HTTPS public origin and secure cookies; terminating TLS and managing that environment remain deployment work.

```javascript
const { NewRaAtlasClient } = require("./sdk/node/NewRaAtlasClient");
const atlas = new NewRaAtlasClient();
const context = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  consumer_category_id: "ht-industrial-cont",
  voltage_level: "33 kV",
  assessment_date: "2025-04-01",
  procurement_type: "third-party",
  mode: "published",
};
const result = await atlas.resolve(context);
// Check result.status. Never substitute another state, voltage or period.
```

The Python client is standard-library-only. Both SDKs preserve zeros, FY/date parameters, package versions, request timeouts and structured server errors. Node also accepts documented camelCase context aliases. `sdk/node/adapters.js` captures a published package with a downstream analysis and pins its version on replay. The downstream applications are **not yet wired to these adapters**.

**Migration:** `/api/v1/atlas/*` now returns HTTP 410. Its old calculations had unsupported substitutions and universal assumptions. Migrate callers to explicit v2 context and result-status handling; old result shapes are not silently emulated. The original implementation is preserved in the Git baseline and pre-change ZIP.

## Calculation scope

The **Open access** sidebar page covers all 28 states and 8 UTs, including jurisdictions absent from the example catalogue. It links official evidence and distinguishes register screening, selected clause checks and retrieval gaps. It does not certify that every operative instrument, tariff or loss rate has been reconciled. All numeric state loss schedules still require extraction and independent review. The separate energy-ledger illustration accepts explicit directional ToD banking permissions, deposit/drawal charge bases, gross-deposit caps and month-end expiry; no partly researched state policy is selected automatically.

Network losses now have an ordered energy ledger for injection-side distribution/transmission, ISTS, delivery-side transmission/distribution and dedicated lines. Reviewed paths require injection state/voltage, a complete route and source-backed components. Percentages may use stage input, stage output or original injected energy, as explicitly defined by the applicable evidence. Settlement and dispatch use the same loss definitions. The separate scenario tool accepts user assumptions and exports a stage-by-stage kWh breakdown without approving them. Synthetic seed totals now compound sequential percentages; shared unverified OA thresholds, durations and nodal agencies were removed. Migration 4 corrects only untouched example records and preserves edited records, packages and passports.

Bill audit handles the declared kWh/kVAh basis, demand floor and excess multiplier, the supported PF model, TOD meter totals, FAC, cess, fixed charges and specified duty base. A published bill uses its package definitions and rejects ad hoc FAC/formula overrides. More complex tariff formulas must be implemented and reviewed before their packages can be approved for calculation.

Settlement conserves both load and delivered generation through a chronological ledger. It supports no banking or calendar-month banking within the same TOD slot, with no carry forward. Timestamps and slots must agree, blocks must be aligned and contiguous, previous deficits cannot use future deposits, and monthly balances expire at the boundary. Energy-based charges respect their declared injection/delivery/acceptance basis; capacity and period charges use explicit inputs. Surplus credit requires authorization and a permitted published cashout definition. Other regimes remain unsupported. Energy scenario totals do not automatically assess the full utility bill's demand, taxes, reactive or standby charges.

Captive output checks supplied numeric thresholds and explicitly leaves legal conditions and surcharge exemptions unassessed. The evidence assistant retrieves approved component records and citations; it does not generate uncited legal conclusions.

## Verify and back up

```powershell
npm test
npm run lint --prefix client -- --deny-warnings src/App.jsx src/atlas src/services/atlas.js
npm run build
npm run backup -- C:\backups\atlas-2026-10-10.sqlite
```

Regression fixtures use isolated databases and deliberately synthetic evidence. They never publish fixture rates into the local operational database. Checks cover lookup defects, zeros and strings, unit distinctions, bill arithmetic, energy/financial reconciliation, banking timing, TOD windows, source/publication controls, roles/origin checks, passport immutability, SDK parity, restart and backup recovery.

To restore, stop Atlas, preserve the current `server/data` directory, then copy a selected backup to `server/data/atlas.sqlite` in a fresh data directory. Do not reuse WAL/SHM files from another database. Evidence PDFs are separate from the SQLite backup; preserve the evidence folder privately as well. Restart and inspect the saved version/passport history. The regression suite exercises restoration into a separate database without overwriting operational data.

See `IMPLEMENTATION_STATUS.md` for delivered scope and the remaining production release gates.

## Navigation

The left sidebar groups Overview, Applicability explorer, Changes & versions and Coverage & gaps under Regulatory layer. Library opens Brain map, Tariffs & connections, Time of day, Incentives & subsidies, Open access, Energy settlement, Network losses, Acts & central rules and State regulations. Evidence & tools contains calculations and evidence review. The mobile Browse Atlas button opens the same menu with keyboard focus and Escape support. State, DISCOM and procurement choices carry across subjects; tariff period/category selections remain in the URL. Existing `?view=library#tod`, `#open-access` and `#central-laws` bookmarks resolve to their corresponding subjects.

The [benefits library](docs/INCENTIVES.md) adds source-linked tariff rebates, domestic/agricultural support, solar assistance, industrial incentives and connection/duty relief. All 36 jurisdictions have explicit extraction status; state and utility coverage remains incomplete. Research references and proposals never become approved calculation inputs automatically.
