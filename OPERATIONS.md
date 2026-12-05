# Atlas 2.1 operations

Atlas serves a built React frontend and the versioned APIs from a single Node 24 process. It supports SQLite for standalone operation and PostgreSQL for migrated installations.

## Configuration

Copy `.env.example` to a private `.env` and run `npm start` from the repository root, or supply process environment variables through your service manager. `npm start` loads `.env` when present; existing process variables take precedence. Never put credentials in Vite variables, Git, container images or browser code.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `127.0.0.1`, `8000` | Bind interface and port |
| `ATLAS_STORAGE` | `sqlite` | Set to `postgresql` to serve API reads and writes from a migrated database |
| `ATLAS_POSTGRES_URL` | Unset | Private PostgreSQL connection URL for the migration or runtime account |
| `ATLAS_DB_PATH` | `server/data/atlas.sqlite` | Private persistent SQLite file |
| `ATLAS_ADMIN_PASSWORD` | Random, first startup only | Bootstrap local admin; does not reset existing accounts |
| `NODE_ENV` | Development | `production` enables deployment requirements |
| `ATLAS_PUBLIC_URL` | Unset | Exact public origin; production requires HTTPS. Railway's provided public domain is a fallback in production |
| `ATLAS_BOOTSTRAP_RESEARCH` | `false` | Import pending references from the prepared hosting package, without approving them |
| `ATLAS_ALLOWED_ORIGINS` | Unset | Comma-separated extra HTTP(S) origins allowed to write; no paths or wildcards. This is CSRF protection, not a CORS grant |
| `ATLAS_SECURE_COOKIE` | True in production, false locally | HttpOnly/SameSite Strict cookie uses HTTPS |
| `ATLAS_TRUST_PROXY_HOPS` | `0` | Trusted reverse-proxy hops; set only for the actual network topology |
| `ATLAS_LOG_REQUESTS` | `true` | Structured access/lifecycle logging to stdout |
| `ATLAS_API_RATE_LIMIT` | `600` | Requests per IP per minute for v2 routes, excluding health |
| `ATLAS_LOGIN_RATE_LIMIT` | `10` | Failed sign-ins per IP per minute; successful sign-ins release their slot |
| `ATLAS_REQUEST_TIMEOUT_MS` | `30000` | Maximum time to receive an HTTP request |
| `ATLAS_SHUTDOWN_TIMEOUT_MS` | `10000` | Drain deadline before remaining connections close |

For local split development, start the backend on `127.0.0.1:8001` with `npm.cmd start` and run `npm.cmd run client` in a second terminal. Vite serves the frontend on `127.0.0.1:3000` and proxies `/api` to port 8001. It fails if the requested address is occupied. If another service owns the IPv4 loopback on port 3000, `npm.cmd --prefix client run dev -- --host ::1` can serve Atlas at `http://[::1]:3000` when IPv6 loopback is available. When the backend also binds IPv6, set `ATLAS_API_TARGET=http://[::1]:8001` in the Vite terminal.

Development permits the Vite origins `http://localhost:3000`, `http://127.0.0.1:3000` and `http://[::1]:3000`. Production adds no implicit development origins. Browser origins are compared with scheme, host and port. CLI/SDK clients without an Origin header still require the same authentication and role checks on protected routes.

## Health and diagnosis

`GET /api/v2/atlas/health/live` indicates that the process responds. `GET /api/v2/atlas/health/ready` checks database connectivity, frontend build availability and draining state, returning 503 when unavailable. The `X-Atlas-Database` response header identifies the configured storage engine.

`GET /api/v2/atlas/operations` requires a publisher account. It exposes process uptime, request count, active requests, cumulative request duration, server failures and schema version. Counts reset on restart and cover one process. Data review offers the same manual health snapshot. No external metrics exporter, recurring monitor or alert destination is connected.

Every response carries `X-Request-ID`. Errors retain the existing `error`, `code`, `details` fields and add problem details and `request_id`. Access logs contain method, route template, status, duration and request ID. They omit queries, record IDs, credentials and bodies. Keep logs private and configure retention/rotation in the service manager. `ATLAS_LOG_REQUESTS=false` disables these logs while keeping counters.

API callers should handle 401/403 (account, role or origin), 409 (reload a changed revision), 422 (correct inputs), 429 (respect `Retry-After`) and 503 (readiness). The browser can retry a transient GET or designated read-only JSON POST once. Saves require an explicit retry. Preserve the request ID when diagnosing a failure. `/api/v2/atlas/openapi.json` documents routes and common shapes. Detailed domain validation lives in the resolver and calculations and is exercised by the regression suite.

The frontend stores working filters in tab and history state. It sends filtered API reads to the endpoint path with an `application/json` POST body, including pagination and comparison selectors. Existing GET routes retain their query parameters for SDKs and integrations.

## Storage and backup

Keep `server/data` on private, persistent local storage. SQLite uses foreign keys, WAL and a busy timeout; schema migrations are recorded. Reference reads cache immutable parsed records and invalidate on same-connection or other-connection database changes. Editing records keeps optimistic revision checks; publication and passport immutability remain unchanged.

For SQLite, run `npm run backup -- C:\backups\atlas-2026-10-10.sqlite` with a new target filename. For PostgreSQL, use `pg_dump --format=custom` with a protected libpq credential. Back up evidence files separately. Backups contain private projects and account records. Test restoration in a separate private environment.

### Prepare a PostgreSQL cutover

Create a new private PostgreSQL database and configure `ATLAS_POSTGRES_URL` in the migration environment. Use a dedicated database account with access to create the `atlas` schema. Capture a consistent SQLite backup, then run `npm run migrate:postgres -- <path-to-sqlite-backup>`. The import uses one transaction, refuses a destination that already contains Atlas rows, and verifies row contents and counts before committing.

The migration includes accounts, assessments, review history, and evidence metadata. Users sign in again after cutover because the import excludes existing sessions. Preserve evidence files separately. Run `npm run verify:postgres -- <path-to-sqlite-backup>` to compare bootstrap, coverage, and Overview responses with the migrated data.

Stop the SQLite writer and confirm the migrated data matches its final committed snapshot. Configure the service with `ATLAS_STORAGE=postgresql`, `ATLAS_BOOTSTRAP_RESEARCH=false`, and an `ATLAS_POSTGRES_URL` using a runtime role with table access and no schema ownership. Start Atlas and check that readiness returns HTTP 200 and `X-Atlas-Database: postgresql`. Run sign-in, a protected read and sign-out to verify the live session write path.

Keep the final SQLite snapshot for rollback. Restore the previous runtime settings if cutover fails before new PostgreSQL writes. If PostgreSQL has accepted new business writes, reconcile those writes before returning to SQLite.

### Import ToD reference data into an existing PostgreSQL installation

Run `npm.cmd run migrate:tod-postgres` with `ATLAS_POSTGRES_URL` set for the migration account. The command imports the versioned ToD snapshot and checks its stored bytes and checksum in one transaction. Running it again with the same snapshot leaves the existing version in place. New PostgreSQL cutovers import the snapshot as part of `migrate:postgres`.

The publishing migration below uses the original ToD snapshot to initialize the active datasets. Standalone SQLite and offline tools continue to use the original reference files.

### Store reference JSON import drafts

For an existing PostgreSQL installation, run `npm.cmd run migrate:reference-imports-postgres` with the migration account. A new SQLite-to-PostgreSQL cutover creates the draft table during migration. Grant the runtime role `SELECT, INSERT` on `atlas.reference_import_drafts`. For example, run `GRANT SELECT, INSERT ON TABLE atlas.reference_import_drafts TO atlas_runtime`. Restart Atlas.

In **Evidence review → Import JSON**, select a reference dataset, download its example, and upload a JSON file in that format. Editors, reviewers, and publishers can save a validated file as a draft. Identical imports of the same dataset return the existing draft. Atlas records the uploader, timestamp and SHA-256 for each new draft.

### Enable approval and live reference publishing

Run `npm.cmd run migrate:reference-publishing-postgres` with the migration account. The migration initializes the eight active reference datasets and preserves existing import drafts and publications. On a fresh PostgreSQL cutover, the main migration handles this setup.

Grant the Atlas runtime role access to the publishing tables. Substitute your runtime role if its name differs.

```sql
GRANT SELECT ON TABLE atlas.reference_dataset_heads TO atlas_runtime;
GRANT UPDATE (active_draft_id) ON TABLE atlas.reference_dataset_heads TO atlas_runtime;
GRANT SELECT, INSERT ON TABLE atlas.reference_import_reviews, atlas.reference_import_publications TO atlas_runtime;
```

Restart Atlas once after installing the updated code. The readiness endpoint verifies the active PostgreSQL data. Subsequent publications take effect on the next API request, across Atlas processes.

In **Evidence review → Import JSON**, open a draft to inspect its data. A reviewer or publisher from a different account can approve the upload. A publisher can then activate the approved version for the whole dataset. Atlas validates the replacement against the connected datasets and retains each draft, approval, and publication in PostgreSQL. The publication updates the research library. Commercial rule approval continues through the existing rule-set workflow.

Set `ATLAS_TEST_POSTGRES_URL` to an isolated clone named `atlas_api_verify_<digits>` and run `node --test server/tests/postgres-cutover.test.js` to exercise catalogue and evidence reads, accounts, publication, assessments, and audit APIs. The test creates synthetic records in that database.

## Release checks

Run `npm run setup`, `npm run check`, `npm run format:check`, and both dependency audits before release. The test suite uses isolated synthetic records, never publishes test rates into the operational database, and includes Node/Python API parity. The lint command covers the active Atlas application; archived original pages remain reference code and are outside that active scope.

GitHub Actions is configured for Windows and Linux with Node 24 and Python 3.12. Dependabot is configured for server/client dependencies and Actions updates. These hosted services take effect only when pushed to a GitHub repository with Actions enabled. Review update pull requests before merging.

## Container and deployment boundary

The multi-stage `Dockerfile` builds the client, installs production server dependencies, runs as the `node` user, excludes local secrets/data, and provides a readiness health check. Docker was unavailable on the implementation workstation; build and runtime validation remain required on the deployment host.

See [HOSTING.md](docs/HOSTING.md) for the prepared source package and Railway's persistent-volume configuration, including its root-user requirement. The container includes the regulatory reference snapshot and its readiness probe follows the actual `PORT` variable.

Example preparation: `docker build -t newra-atlas:2.1 .`. Run with a persistent volume mounted at `/app/server/data`, a private environment file, and a loopback-bound port such as `127.0.0.1:8000:8000`. Supply an actual HTTPS `ATLAS_PUBLIC_URL`, secure cookies, and the correct proxy hop count. Terminate TLS through your managed reverse proxy. Do not mount or expose the host's existing credential/database directory to unrelated services.

Run one Atlas writer process per database. In-memory limits and counters are process-local. Multiple replicas, organization isolation, enterprise SSO, distributed queues/cache, external monitoring and downstream app wiring need separate implementation and acceptance. Add those services when a real deployment requires them; this release does not provision external accounts or paid infrastructure.


## Implementation verification (10 October 2026)

The local release passed 42 automated checks, active UI lint, syntax checks, formatting and a production build. Both package audits reported zero known vulnerabilities at verification time. Desktop (1280 px) and mobile (390 px) inspection confirmed the library controls, paging, keyboard search, page export and lazy-loaded calculation/review workflows, with no captured browser errors. The mobile document did not overflow horizontally.

The first tariff page measured 31,168 bytes versus 1,044,365 bytes for the previous unpaginated response (about 97% less transfer for a default page). A local in-memory reference-read benchmark of 100 library reads measured 12.8 ms after caching versus 788.0 ms before; this is a focused benchmark, not a production latency guarantee. Active CSS built to 12.28 kB versus roughly 86 kB previously. Regulatory data remains unverified until the evidence/package gates pass.

Security middleware configuration follows [Express security guidance](https://expressjs.com/en/advanced/best-practice-security/) and [Helmet documentation](https://helmet.js.org/); request-receive and drain settings use the [Node 24 HTTP server API](https://nodejs.org/docs/latest-v24.x/api/http.html).
