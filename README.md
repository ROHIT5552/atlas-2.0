# NewRa Atlas 2.1

NewRa Atlas is the shared regulatory workspace for reviewing sources, resolving applicable tariff components and preserving project assessments. It has two data modes: **published and reviewed** (the default), and **explicit examples**. Generated catalogue records are never presented as official verified rates.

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

`npm run check` runs syntax checks, the regression suite, active UI lint and the production build. `npm run format:check` checks active release formatting. GitHub Actions is configured to run these checks on Windows and Linux, together with dependency audits. It starts running when this repository is pushed to GitHub; no remote run has been claimed. Dependency update pull requests are configured through Dependabot.

## Working through an assessment

1. Check Coverage. Counts distinguish generated examples from published applicability packages.
2. Choose state, DISCOM, category, voltage, route and date in Project workspace. Optional injection context can further restrict the package. Unsupported combinations remain unresolved, with missing fields shown.
3. To explore the catalogue, use “Explore a 2025 example” from Coverage. Example mode is visibly marked throughout. It cannot supply a downstream analysis snapshot intended for commercial use.
4. Sign in under Data review to save a project with GES and generator IDs. Create a passport to freeze the resolved definitions, assumptions and project revision. A refresh creates another passport, preserving the earlier record.
5. Open Calculations for bill line items, chronological settlement, regime comparison, captive numeric checks, TOD blocks, route components or commercial scenarios. These screens use the same backend services as the SDKs.

## Evidence and publication

**Ask Atlas:** In Library, select a tariff category and expand Ask Atlas to inspect recorded rates, check missing ToD coverage, read conditions, or search research notes. Answers retain their date, selection, evidence and review warnings, and can be exported. Data review includes WeKnora connection checks, hash-checked PDF indexing and parsing status controls. AI explanations are disabled by default; model configuration is deferred. No WeKnora runtime is running on this workstation. See [the connection and use-case guide](docs/WEKNORA.md) to activate document retrieval and later add a model. `npm start` reads the server's local `.env`; no credential is bundled into the browser.

Register an official HTTPS document, publication and effective dates, and the SHA-256 of its exact bytes. A second person reviews the evidence. A package contains an exact context, effective interval, unique components with values/units/bases/source pages/clauses, supported formula definitions, scope and interpretation notes.

Editors can extract and correct records. Reviewers can independently approve sources and packages. Publishers can publish or withdraw reviewed packages and manage accounts. Readers can inspect saved project data. Session identity supplies the audit actor; request bodies cannot choose it. A reviewer cannot approve their own extracted source or package. These are local team roles; this release does not provide organization tenancy or enterprise SSO.

Packages are immutable. Corrections create new versions. Overlapping publication is blocked for the same context; explicitly withdraw the superseded package before publishing its replacement. Withdrawn versions require `historical_replay: true` for API replay and remain preserved inside existing passports.

The original June 2025 MSEDCL candidate remains available through `node server/atlas/import-pilot-evidence.js`. The 10 October 2026 recheck adds 17 pending official references, including the March 2026 post-remand MSEDCL order and three central notifications. Four retrieved PDFs have actual SHA-256 fingerprints. Run `node server/atlas/import-regulatory-review.js <evidence-directory>` with the matching retrieved PDFs to register those references in another local database; the importer preflights hashes and never approves sources or publishes a package. The operational database currently has 18 pending sources and zero published packages.

Coverage now includes a dated research review, a 36-jurisdiction census, 12 open findings, 23 MSEDCL category families and 22 HT/EHV base-rate candidates. Nineteen jurisdictions remain absent from the example catalogue. The findings export is research data, not a commercial rate feed. See [REGULATORY_RECHECK.md](REGULATORY_RECHECK.md) for primary sources, precise scope, missing current-order chains and the correction backlog. The existing captive numerical scenario does not implement the amended 2026 Rule 3 and explicitly returns a legal assessment requiring verification.

## API and SDKs

Library starts with **State → DISCOM → Tariff period → Consumer / connection category**. Category codes and names come from that schedule; the generic category master no longer supplies assessment dropdown options. Category pages show recorded rate variants, units, conditions, linked ToD profiles and source pages. Missing bands and ToD remain explicit gaps. Selections survive reload and each category can be exported. Regulations and other records remain available in the expandable catalogue below.

MSEDCL's FY 2026–27 source extract contains 23 category families and 22 HT/EHV base-rate variants, all pending independent review. Other recorded schedules are mostly generated examples. Browsing does not approve a tariff or establish that its order chain is complete.

An LLM is optional for finding and explaining source provisions. If added, retrieve exact source passages with document, page, clause, effective date and review status; answer tariff numbers from reviewed structured records and keep calculations in the existing services. Unsupported questions should identify the evidence gap. No external LLM provider or document upload is configured by this release.

The contract is `/api/v2/atlas`:

- `/bootstrap`, `/coverage`, `/regulatory-review`, `/search`, `/catalogue/:kind` — catalogue, coverage and dated research findings. Research extracts remain outside commercial resolution. Catalogue reads support `q`, `state_id`, `discom_id`, `review_status`, `limit` (1–100) and `offset`, with stable ID ordering and a total count. `/records/:kind` remains available for existing callers.
- `/tariff-library` — state/licensee schedules and source categories, rates, ToD and citations. Requires `state_id` and `discom_id`; optional `period_id`, `category_id`, `assessment_date` and `mode`. The assessment category list includes only published packages, or generated records in explicit example mode.
- `GET` or `POST /resolve` — exact context resolution; `status` is `resolved`, `example`, `requires_verification` or `conflict`.
- `POST /calculate/:kind` — `bill`, `settlement`, `settlement-compare`, `captive`, `dispatch`, `routes`, `change`.
- `/projects`, `/projects/:id/passports`, `/passports` — authenticated project history.
- `/sources`, `/sources/:id/review`, `/packages`, `/packages/:version/:action` — evidence, independent review, publication and withdrawal.
- `/calendar`, `/compare`, `/events`, `/assistant` — effective periods, version differences, change events and approved-component evidence retrieval.
- `/feed/:product` — `lens`, `load-dna`, `gridflex`, `ledger`, `connect`, `guard`, `lfde`, `vpp`.
- `/session`, `/users`, `/audit` — local sign-in, publisher-managed accounts and attributable history.
- `/health/live`, `/health/ready`, `/operations`, `/openapi.json` — service lifecycle, publisher-only runtime counters and machine-readable API reference.

Mutating routes require the appropriate session role. Cookie sessions are HttpOnly and SameSite Strict. Cross-site writes are rejected. Set `ATLAS_SECURE_COOKIE=true` behind a configured HTTPS deployment; explicitly configure allowed development origins when needed. Public reads expose catalogue/source/package data; saved projects and audit history require sign-in. The default deployment remains local. Production startup requires an explicit HTTPS public origin and secure cookies; terminating TLS and managing that environment remain deployment work.

```javascript
const { NewRaAtlasClient } = require('./sdk/node/NewRaAtlasClient');
const atlas = new NewRaAtlasClient();
const context = {
  state_id: 'maharashtra', discom_id: 'msedcl',
  consumer_category_id: 'ht-industrial-cont', voltage_level: '33 kV',
  assessment_date: '2025-04-01', procurement_type: 'third-party',
  mode: 'published'
};
const result = await atlas.resolve(context);
// Check result.status. Never substitute another state, voltage or period.
```

The Python client is standard-library-only. Both SDKs preserve zeros, FY/date parameters, package versions, request timeouts and structured server errors. Node also accepts documented camelCase context aliases. `sdk/node/adapters.js` captures a published package with a downstream analysis and pins its version on replay. The downstream applications are **not yet wired to these adapters**.

**Migration:** `/api/v1/atlas/*` now returns HTTP 410. Its old calculations had unsupported substitutions and universal assumptions. Migrate callers to explicit v2 context and result-status handling; old result shapes are not silently emulated. The original implementation is preserved in the Git baseline and pre-change ZIP.

## Calculation scope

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
