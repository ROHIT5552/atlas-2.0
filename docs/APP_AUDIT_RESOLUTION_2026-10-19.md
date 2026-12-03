# Application audit resolution — 19 October 2026

The five implementation findings in `APP_AUDIT_2026-10-17.md` are addressed. The original report is retained as historical evidence. Independent legal/data review and complete national extraction remain separate prerequisites.

| Finding | Resolution | Verification |
| --- | --- | --- |
| P1 utility scope lost across views / Ask Atlas | State, DISCOM and date pass through the subject views; source applicability is explicit and enforced in local/remote knowledge selection and package evidence | Tata excludes MSEDCL-only clauses and wheeling allowances; current state-wide InSTS evidence remains visible |
| P1 tariff-only invalid units/bases | Component-specific unit/basis validation applies to every package scope, including runtime revalidation | Invalid energy/demand/duty units, unsupported bases and unknown components fail before review/publication |
| P2 search omits evidence | Search includes source records, official category codes and validated published definitions with explicit statuses and destinations | HT I(A), DOA amendments and Circular 355 are discoverable; generated examples are opt-in |
| P2 correction workflow | Prefilled evidenced corrections preserve URL/fingerprint and link to the original; review prerequisites are visible and disable premature submission | Synthetic isolated-browser correction and independent-review guards tested; no live approvals created |
| P3 small coverage controls | Matrix controls have a 44px minimum height | 216 rendered mobile matrix buttons measured at least 44px; no page-wide overflow |

Additional hardening: source deep-link context is cleared when leaving Evidence review; its focused selection no longer uses a cascading state effect. The new settlement rulebook also preserves procurement context, cancels stale requests, exposes connection-dependent gaps and cannot publish a partial policy.

Evidence: regression/API tests in `server/tests/audit-fixes.test.js` and `server/tests/settlement-rulebook.test.js`; verification logs and screenshots in ignored `outputs/`. No commit, remote push, source approval or policy publication was performed.
