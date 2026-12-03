# Electricity law and distribution open-access settlement

The **Acts & central rules** sidebar page now provides 32 dated central references. Search by text, topic and instrument status; inspect the recorded notification/commencement dates, the selected date relation, related instrument, section guide, official source and remaining checks. Filtering by date describes a reference's recorded dates; it does not produce a consolidated legal opinion.

The register includes the Electricity Act, the 2019 territorial change, the 2026 Jan Vishwas amendment and its 1 June 2026 commencement, green-energy open-access amendments, captive rules, consumer rights, CEA metering and CERC grid/access/settlement/tariff instruments. Draft proposals remain separate, including the retrieved Electricity Amendment Bill and 2026 consumer-rights proposals. No draft is used to supply operative rules. The final Jan Vishwas Act Gazette was retrieved and Schedule entry 58 read on PDF pages 123–125: sections 139, 140, 141, 142, 146 and 152 are affected. The current India Code text was indexed but its complete PDF could not be downloaded. Older CERC reproductions must not be mistaken for a current Act consolidation.

The **Open access** sidebar page keeps all 36 jurisdictions visible. Each has 11 DOA/settlement checks: access eligibility, procedure, metering, direct adjustment, banking cycle, banking charge basis, cap, ToD transfers, expiry/REC, deviation and utility settlement, and operative amendment chain. Twelve jurisdictions have selected clause extracts: Maharashtra, Sikkim, Telangana, Delhi, Punjab, Gujarat and the six jurisdictions covered by the shared JERC amendment. The other 24 remain explicit extraction gaps. None has a complete independently approved settlement regime.

The findings preserve material differences and conflicts:

- Maharashtra's 2019/2023 DOA amendments supersede older annual banking/charge and deemed-purchase provisions. The 2026 MSEDCL order's directional normal/solar/peak permissions apply to that licensee; they are not copied to every Maharashtra licensee. Central “division” and state “circle” aggregation language needs reconciliation.
- JERC's shared amendment specifies a charge at drawal and directional peak/off-peak permissions. Its recorded maximum 30% cap differs from the central minimum formulation; the denominator and detailed accounting procedure remain to be reconciled. Shared regulatory text does not establish network feasibility in an island jurisdiction.
- Sikkim's retrieved main text and Schedule II describe different unused-energy treatment. Both findings remain visible; Atlas does not select a compensation rule from the conflicting provisions.
- Telangana's 2026 amendment addresses pre-agreement injections and REC ownership. Delhi's base eligibility extract still requires reconciliation with its 2026 amendment. These extracts do not establish a full banking regime.
- Punjab's Thirteenth Amendment, published 13 May 2026, changes month-to-month bank carry-forward to a June–May settlement year. Its Twelfth Amendment leaves seasonal restrictions to the current tariff approval. The 2023 captive procedure's 10% deposit deduction is source-specific and still requires reconciliation; it is not replaced by the 15% consultation proposal or a national 8% default.
- Gujarat's final Sixth Amendment and September errata were retrieved. The final text sets INR 1.00/unit from 1 September 2026 through 31 March 2027, with subsequent determination provisions. This monetary charge is not supported by the in-kind energy illustration; neither a consultation draft nor an assumed percentage is substituted.

Sources retain PDF page/clause and SHA-256 when the document was retrieved. Every research record remains pending independent review and outside published package resolution. This release adds read-only reference files and requires no database migration or evidence approval.

## Energy ledger illustration

The **Energy settlement** sidebar page opens the calculator. It accepts consecutive 15-minute readings in one Indian calendar month, delivered after applicable network losses. It starts with a zero opening bank; missing readings are never invented. It supports direct use without banking, or explicit calendar-month banking without carry-forward. A partial series is an illustration, not a full monthly utility statement.

Banking assumptions declare named bands, permitted directional transfers, withdrawal priority, an in-kind charge and optionally a cumulative gross-deposit kWh cap. The browser exposes two example bands; the API supports up to 12. Bands are user supplied and their clock/season classification is not certified. Additional charge regimes, billing-cycle banks and opening balances remain unsupported.

Three charge bases are deliberately distinct:

| Basis                       | Example with 8% and 100 kWh                           |
| --------------------------- | ----------------------------------------------------- |
| Deposit                     | 100 gross deposited → 92 banked; 8 charged            |
| Gross bank debit at drawal  | 100 bank debit → 92 usable; 8 charged                 |
| Usable withdrawal at drawal | 100 bank debit → 100 ÷ 1.08 usable; remainder charged |

Withdrawals use only earlier deposits and permitted source/drawal pairs. Deposit limits measure cumulative gross deposits, so earlier withdrawals do not replenish the cap. A percentage-of-consumption cap must first be independently converted to kWh; this avoids silently using the wrong consumption denominator or a circular grid-consumption calculation.

Optional closure requires the final 23:45 block of the Indian calendar month and expires the closing balance. Unprovided earlier readings are still not inferred. Supply and load balances are checked separately. Output includes totals, closing balances by band, every block, source-band withdrawal traces, assumptions and residuals. JSON export retains the whole ledger; the screen shows the first 96 blocks.

The ledger does not assess scheduled versus actual deviations, state DSM, OA monetary charges, utility demand/energy prices, reactive energy, standby, taxes, surplus compensation or REC issuance. The reviewed package settlement service remains restricted to its existing supported policy. Research findings do not automatically change it.

## API

- `GET /api/v2/atlas/central-laws?q=&topic=&legal_status=&assessment_date=`
- `GET /api/v2/atlas/open-access?state_id=&assessment_date=` now includes `distribution_access` and `energy_settlement` for each jurisdiction.
- `POST /api/v2/atlas/calculate/settlement-scenario` takes `state_id`, `assessment_date`, `billing_month`, `assumptions_acknowledged: true`, `mode`, `blocks`, optional `close_period`, and an explicit `banking` object in banking mode. See the OpenAPI document for the complete schema.

These routes never approve evidence, publish packages, certify policy or alter saved projects. The checked-on date is 10 October 2026; later orders, court directions and primary-source gaps still require review.
