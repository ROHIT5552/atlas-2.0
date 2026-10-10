# Ask Atlas and WeKnora

Atlas includes a source-aware reading assistant in **Library → select a tariff category → Ask Atlas**. Model configuration is deferred by default.

## Available immediately

- **Show recorded rates** reads the selected category's stored values, units, voltage bands and review state. No model generates the numbers.
- **Check ToD coverage** shows the linked schedule or explicitly reports missing evidence. Missing evidence never means a zero charge.
- **Conditions and gaps** reads recorded conditions.
- **Search evidence** finds local extraction notes until WeKnora is connected. Notes are labelled as notes, not document quotations or AI answers.
- **Export answer** saves the selection, date, facts, passages, citations and warnings as JSON.
- **Reviewed sources only** excludes unreviewed source documents; it also refuses to present pending/example tariff facts as published records.

Indexing and AI answers cannot review sources, publish packages or change the calculation engine. Document retrieval is research assistance. A whole tariff PDF can cover several categories and years: check the returned passage's applicability against the selected category and date. Unknown commencement dates remain explicit gaps.

## Connect a service when ready

WeKnora runs as a separate service. Atlas does not vendor its source, install operating-system features, or select a paid model. Docker/WSL/Go/Ollama were unavailable on this Windows machine during integration, so no real WeKnora service or model was started. The connector is covered by isolated HTTP contract fixtures, not a live provider acceptance test.

The integration was checked against the official v0.8.2 API documentation on 2026-10-10:

- [WeKnora repository and licence](https://github.com/Tencent/WeKnora/tree/v0.8.2)
- [Deployment guide](https://github.com/Tencent/WeKnora/blob/v0.8.2/website-docs/01-getting-started/02-installation.md)
- [API authentication and scoped credentials](https://github.com/Tencent/WeKnora/blob/v0.8.2/website-docs/04-api/01-api-overview.md)
- [Knowledge ingestion/search API](https://github.com/Tencent/WeKnora/blob/v0.8.2/website-docs/04-api/02-api-knowledge.md)
- [Session and cited-answer API](https://github.com/Tencent/WeKnora/blob/v0.8.2/website-docs/04-api/02-api-chat.md)

Use an existing private HTTPS WeKnora service, or deploy the pinned upstream version on a machine with Docker Compose. The upstream Lite edition requires a source build; the release had no downloadable runtime assets when checked. Standard Compose is the documented team deployment. A Windows setup with Docker available can start from:

```powershell
git clone --branch v0.8.2 --depth 1 https://github.com/Tencent/WeKnora.git C:\Services\WeKnora
Set-Location C:\Services\WeKnora
Copy-Item .env.example .env
```

Edit WeKnora's own `.env` before starting it: set database/Redis passwords, `JWT_SECRET`, and a persistent 32-byte `SYSTEM_AES_KEY` using the upstream guide. Pin `WEKNORA_VERSION=v0.8.2` if that tag is available in the chosen registry, and confirm the actual running version. Bind the published API and UI ports to loopback for local use (for example `APP_PORT=127.0.0.1:8080`, `FRONTEND_PORT=127.0.0.1:8081`, where supported by that version's Compose file). Then:

```powershell
docker compose pull
docker compose up -d
docker compose ps
```

The default core services are sufficient for Atlas. This connector does not require the agent, browser, sandbox, graph or web-search profiles. Follow upstream migration/backup instructions for an existing deployment.

1. Open WeKnora's own UI, create an account and an **Atlas** document knowledge base. Configure its parsing and retrieval models/embeddings when ready. Document ingestion and search may themselves need a model even while Atlas's AI explanation switch is off.
2. Create a server API credential limited to that knowledge base. Grant the capabilities needed to list/read/search and ingest documents (`retrieve`, `ingest`); enable `chat` when adding explanations. Verify the credential's permissions using the upstream credential UI. Never use a browser-exposed API key.
3. In the Atlas project, copy `.env.example` to `.env` only if `.env` does not exist. Set the private connection there:

```dotenv
ATLAS_WEKNORA_URL=http://127.0.0.1:8080
ATLAS_WEKNORA_API_KEY=your-private-scoped-credential
ATLAS_WEKNORA_GENERATION=false
ATLAS_WEKNORA_TIMEOUT_MS=20000
```

Only loopback HTTP or HTTPS origins are accepted; paths, embedded credentials, redirects and browser-supplied service URLs are rejected. Existing environment variables take precedence over `.env`. Restart Atlas with `npm start` from the project root; it now reads `.env`. `npm run server` remains the plain environment-only development entry point.

4. In **Data review**, sign in with an editor/reviewer/publisher account, expand **Ask Atlas connection**, and choose **Check WeKnora connection**. A configured address is not a successful connectivity check; the button probes the service and permitted knowledge bases.
5. Select a registered source PDF and knowledge base, then **Index selected source PDF**. Atlas uploads only a regular PDF from `server/data/evidence` (or the server's `ATLAS_EVIDENCE_DIR`) whose SHA-256 equals the source register. PDFs are limited to 50 MiB. Atlas does not fetch arbitrary URLs or accept browser file paths.
6. For a state source whose licensee is not already known, explicitly choose the source's DISCOM or confirm state-wide scope. The known MSEDCL source is fixed to MSEDCL; central sources are available across jurisdictions, subject to their dates and review state.
7. Choose **Refresh status** until parsing reports `completed`. A pending/failed/stale source is excluded from retrieval. Atlas keeps source-ID, file hash, WeKnora document/knowledge-base IDs and audit events in SQLite. Repeat indexing of an unchanged linked revision is idempotent. An upload with an uncertain outcome can be retried manually; an upstream duplicate is accepted only when its Atlas source ID and file hash metadata match.
8. Return to **Library → Ask Atlas** and search. Matching excerpts link to the original registered source. Actual PDF page locators are used when supplied; Atlas does not invent a passage page from broad source notes.

## Enable AI later

Configure and check the chat model inside WeKnora, grant the credential `chat`, set `ATLAS_WEKNORA_GENERATION=true` in Atlas's `.env`, and restart Atlas. After a successful source search, a signed-in Atlas reader or higher can choose **Explain these sources with AI**. There are no automatic background explanation requests.

Every explanation starts a separate WeKnora session. Agent, web search and local browser tools are disabled. Atlas allows only linked documents in the selected jurisdiction/licensee/date/review scope and rejects references outside it. It withholds incomplete, truncated, malformed or uncited answers. AI prose is rendered as plain text and labelled as awaiting human review. Retrieved citations do not prove that every generated sentence is correct. WeKnora may retain sessions and model requests according to its own deployment settings; manage retention and provider choices there.

## First acceptance use cases

1. Maharashtra → MSEDCL → FY 2026–27 pending order → HT I(A): **Show recorded rates** returns the research extract and units; the original pending status remains visible.
2. Same selection → **Check ToD coverage**: reports the currently missing linked ToD schedule, without assigning zero.
3. **Try a captive rules question**: works now with labelled local notes. After indexing the captive-rules PDF, it should return actual document passages with source links. Switch to **Reviewed sources only**: the current unreviewed sources should disappear.
4. Select another DISCOM: MSEDCL's linked tariff PDF must not be searched. Select a date outside a source's recorded effective period: that source must not be sent to WeKnora.
5. Once a model is enabled, request an explanation and compare its statements with the linked original pages. A citation from an unlinked document or knowledge base must cause the answer to be withheld.
6. Stop WeKnora temporarily: source search should disclose the failure and fall back to explicitly labelled local notes; recorded tariff facts must still work.

## API and operating limits

All routes are under `/api/v2/atlas` and documented in `/openapi.json`:

| Route                                         | Access                                   | Purpose                                         |
| --------------------------------------------- | ---------------------------------------- | ----------------------------------------------- |
| `GET /knowledge/status`                       | Public                                   | Configuration-only status; never exposes keys   |
| `POST /knowledge/ask`                         | Public, 20/min/IP shared research budget | Local facts, notes or scoped document retrieval |
| `POST /knowledge/explain`                     | Signed in, 5/min/IP                      | Optional cited AI research explanation          |
| `GET /knowledge/documents`                    | Signed in                                | Registered source/index bindings                |
| `POST /knowledge/check`                       | Editor or higher                         | Health and permitted knowledge bases            |
| `POST /knowledge/documents`                   | Editor or higher                         | Hash-checked PDF indexing                       |
| `POST /knowledge/documents/:sourceId/refresh` | Editor or higher                         | Parsing status refresh                          |

Remote responses are capped at 1 MiB; questions at 2,000 characters. Each remote operation has a bounded timeout (500–25,000 ms; default 20,000). Session creation and answer generation share that timeout. Browser cancellation disconnects upstream work. Search/index/explanation writes are not automatically retried. No provider secret or raw upstream failure is returned to the client.

Back up Atlas SQLite, its preserved evidence folder, and WeKnora's database/files/secrets separately. A source revision change requires reindexing; an old binding cannot make a new source revision searchable. Review and publication remain independent human actions. This integration does not establish nationwide regulatory completeness or the legal applicability of unreviewed extracts.
