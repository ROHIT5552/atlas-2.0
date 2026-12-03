# Official-recheck verification - 17 October 2026

Story: an IPP reader selects Maharashtra/MSEDCL and an assessment date, browses tariff/ToD/access/banking/loss references, follows official evidence and exports the findings while independent-review and publication states remain explicit.

| Boundary | Result | Evidence |
| --- | --- | --- |
| UI renders | Passed | Desktop 1440x1000 and mobile 390x844 inspected. Audit, pending counts and links readable. No page overflow; browser console returned no errors. |
| Client to API | Passed | Live overview, tariff library, ToD, open-access and knowledge requests returned expected results; source registers and subject navigation worked. |
| API to data | Passed | SQLite has 31 pending sources and zero published packages; original 18 audit checks recorded without independent approvals. Seventeen unique bundled PDF fingerprints pass integrity checks. |
| Data to response | Passed | FY 2026-27 loss references are 3.26% InSTS, 7.5% HT wheeling and 12% LT wheeling, each separately scoped. LT II returns three load bands and the conditional 20 kW unit boundary. |
| Response to UI | Passed | Tariff band names, units, source dashes, signed seasonal ToD, OA meter circular, CSS/election and monthly banking findings displayed. Ask Atlas answered for the selected 2026-10-17 date. |
| Exports | Passed | Downloaded LT II category export has three pending rate bands. Downloaded overview retains all 18 checks, 31 pending sources and three selected-date loss allowances. |
| Software checks | Passed | 154 tests, syntax, reference integrity, lint, production build and formatting passed. Impeccable detector returned no findings for the changed UI. |

Issues corrected during verification:

- Ask Atlas had defaulted to the UTC calendar date. It now inherits the selected assessment date; its fallback uses Asia/Kolkata. Regression checks cover the midnight boundary and tariff-period limits.
- LT answers now retain the exact source band and conditions instead of grouping all rows under LT alone.
- The older HT-only research table filters out the newly added LT row schema, avoiding an undefined-number render failure.
- The national OA response carries the original audit inventory once, instead of repeating eighteen checks in every jurisdiction row.
- The older gap descriptions now reflect the preserved post-remand order and extracted LT/loss data, while their unresolved review work stays open.

Local proof files: `outputs/atlas-official-recheck-desktop.png`, `outputs/atlas-official-recheck-mobile.png`, `outputs/atlas-official-losses-desktop.png`, `outputs/recheck-final-verification.json`, and `outputs/recheck-full-check.log`. Runtime server is on port 8000. No model credential is configured or needed for recorded-data answers.

These checks establish software behavior and recorded evidence consistency. Independent legal/source review, the complete later-order/court chain, exact route accounting and nationwide coverage remain incomplete. See [the audit and demo guide](OFFICIAL_RECHECK_2026-10-17.md).
