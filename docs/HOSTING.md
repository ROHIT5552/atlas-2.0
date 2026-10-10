# Hosting Atlas

Atlas needs Node 24, one running server process, and a persistent writable directory for SQLite and evidence PDFs. The React frontend is served by the same process. Hosting the frontend alone leaves the library's backend and saved work unavailable.

## Railway deployment

Use the connected Railway account to create a project and one service, using the Dockerfile from the repository root. For a local source upload, deploy the **prepared deployment directory** described below with `railway up`; the repository does not need to become public. No Railway project has been provisioned yet.

Before the first deployment:

1. Attach a volume mounted at `/app/server/data`. Keep exactly one replica for this SQLite database.
2. Generate a Railway domain targeting port `8000`, or the actual `PORT` variable if changed. Railway supplies `RAILWAY_PUBLIC_DOMAIN`; Atlas uses its HTTPS origin unless `ATLAS_PUBLIC_URL` explicitly overrides it.
3. Set the following server variables. Keep secrets in the host's private variables, never browser settings or source control.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `8000` |
| `ATLAS_DB_PATH` | `/app/server/data/atlas.sqlite` |
| `ATLAS_EVIDENCE_DIR` | `/app/server/data/evidence` |
| `ATLAS_SECURE_COOKIE` | `true` |
| `ATLAS_TRUST_PROXY_HOPS` | `1` for a direct Railway edge connection; verify the real request path before launch |
| `ATLAS_ADMIN_PASSWORD` | A unique secret of at least 12 characters, used only to create the first `admin` account |
| `ATLAS_BOOTSTRAP_RESEARCH` | `true` when deploying the prepared package with its four verified public PDFs |
| `ATLAS_WEKNORA_GENERATION` | `false` until the separately configured model is accepted |
| `RAILWAY_RUN_UID` | `0` as required by Railway for its root-owned volume; the generic container otherwise runs as `node` |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15` to allow Atlas's 10-second graceful shutdown |

4. Set the service health-check path to `/api/v2/atlas/health/ready` and allow 120 seconds for startup. Use the Dockerfile's start command. Disable sleeping for an always-available service if the selected plan supports that setting. Review the workspace plan and spending limit before enabling billable resources.
5. Deploy, confirm an HTTPS response for the app and readiness endpoint, and sign in using the newly configured admin account. Check that writes from a different browser origin are rejected. Restart the service and confirm saved records and evidence survive before sharing the URL.

The explicit proxy count must match the deployed network. Do not add a CDN or another proxy without revisiting that setting. Railway's root-volume requirement means this service runs as root with the variable above; this is distinct from the default non-root Docker deployment.

## Prepare a clean source upload

From the Atlas repository, run:

```powershell
npm run package:hosting -- "C:\path\to\a-new\atlas-deployment"
```

The command refuses to overwrite an existing directory. It includes the app sources, locked dependencies, reference snapshot and four public official PDFs whose SHA-256 hashes match that snapshot. It excludes the operational SQLite database, accounts, sessions, projects, passports, private environment files, credentials, logs, dependencies and build outputs. `HOSTING_PACKAGE.json` records every included file and hash.

With `ATLAS_BOOTSTRAP_RESEARCH=true`, startup registers the snapshot's 17 research candidates and preserves their four PDFs on the mounted volume. Repeat startups skip already registered source URLs. This creates no approvals or published packages. A missing or altered PDF stops startup before research records are imported. The older local pilot candidate is not migrated; user accounts and private work also require a separately authorized migration.

The prepared directory is a deployment input: Docker builds its frontend and installs dependencies on the host. A local Docker engine is not required for Railway's remote build. This workstation has no Docker engine, so container-image execution must still be verified on the host. A healthy local Node process alone is not evidence of a successful cloud deployment.

## WeKnora

The Atlas connector and local research features are included. WeKnora itself is a separate service with its own storage and model configuration; this deployment does not provision it. Leave the connection variables unset and generation disabled until configured using [WEKNORA.md](WEKNORA.md). Never point a hosted Atlas service to this computer's `127.0.0.1`; loopback on a host means that host's own container.

## Backups and release status

Use the host's volume backups plus Atlas's online SQLite backup. Include the evidence directory in restoration exercises. This deployment changes availability, not regulatory approval: example tariffs and pending research retain their labels.

No public URL is recorded until a successful host deployment and external HTTPS check. The local instance is available at `http://127.0.0.1:8000` while this computer and its server are running.

Provider references checked on 10 October 2026: [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles), [volumes and permissions](https://docs.railway.com/volumes), [provided variables](https://docs.railway.com/variables/reference), [edge networking](https://docs.railway.com/networking/edge-networking), [CLI deployment](https://docs.railway.com/cli/up), and [current pricing](https://railway.com/pricing).
