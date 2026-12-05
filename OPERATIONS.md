# Atlas 2.1 operations

Atlas is a single Node 24 process with a durable SQLite database and a built React frontend. These services improve local operation and provide deployment foundations. The app has not been publicly deployed, and this release does not certify regulatory data or enterprise compliance.

## Configuration

Copy `.env.example` to a private `.env` and run `npm start` from the repository root, or supply process environment variables through your service manager. `npm start` loads `.env` when present; existing process variables take precedence. Never put credentials in Vite variables, Git, container images or browser code.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT` | `127.0.0.1`, `8000` | Bind interface and port |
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

Development writes from `http://localhost:3000` and `http://127.0.0.1:3000` are allowed for the Vite proxy. Production adds no implicit development origins. Browser origins are compared with scheme, host and port. CLI/SDK clients without an Origin header still require the same authentication and role checks on protected routes.

## Health and diagnosis

`GET /api/v2/atlas/health/live` indicates that the process responds. `GET /api/v2/atlas/health/ready` checks database connectivity, frontend build availability and draining state, returning 503 when unavailable. Health does not imply that regulatory packages have been approved.

`GET /api/v2/atlas/operations` requires a publisher account. It exposes process uptime, request count, active requests, cumulative request duration, server failures and schema version. Counts reset on restart and cover one process. Data review offers the same manual health snapshot. No external metrics exporter, recurring monitor or alert destination is connected.

Every response carries `X-Request-ID`. Errors retain the existing `error`, `code`, `details` fields and add problem details and `request_id`. Access logs contain method, route template, status, duration and request ID. They omit queries, record IDs, credentials and bodies. Keep logs private and configure retention/rotation in the service manager. `ATLAS_LOG_REQUESTS=false` disables these logs while keeping counters.

API callers should handle 401/403 (account/role), 409 (reload a changed revision), 422 (correct inputs), 429 (respect `Retry-After`) and 503 (readiness). The browser repeats a transient GET once; saves are never automatically repeated. Preserve the request ID when diagnosing a failure. `/api/v2/atlas/openapi.json` documents routes and common shapes. Detailed domain validation lives in the resolver/calculations and is exercised by the regression suite.

## Storage and backup

Keep `server/data` on private, persistent local storage. SQLite uses foreign keys, WAL and a busy timeout; schema migrations are recorded. Reference reads cache immutable parsed records and invalidate on same-connection or other-connection database changes. Editing records keeps optimistic revision checks; publication and passport immutability remain unchanged.

Run `npm run backup -- C:\backups\atlas-2026-10-10.sqlite` with a new target filename. The online SQLite backup includes committed database data; separately back up evidence files and protect the credential file. Backups contain private projects and session/user records. Test restoration in a separate private environment; do not overwrite a running database. The existing regression suite checks backup restoration and frozen passports.

### Prepare a PostgreSQL cutover

Create a new private PostgreSQL database and configure `ATLAS_POSTGRES_URL` in the migration environment. Use a dedicated database account with access to create the `atlas` schema. Capture a consistent SQLite backup, then run `npm run migrate:postgres -- <path-to-sqlite-backup>`. The import uses one transaction, refuses a destination that already contains Atlas rows, and verifies row contents and counts before committing.

The migration includes accounts, assessments, review history, and evidence metadata. Users will need to sign in again after a cutover because existing sessions are deliberately excluded. Preserve evidence files separately. Run `npm run verify:postgres -- <path-to-sqlite-backup>` to compare the bootstrap, coverage, and Overview responses from the migrated data. The running Atlas API still uses its SQLite repository.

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
