# BetonHisab V1 — Phase 5 Final Settlement Regression Checklist

| # | Scenario | Verification Type | Status |
|---|---|---|---|
| 1 | Adult factory EL cap = `40` | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 2 | Adult commercial / shop / tea EL cap = `60` | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 3 | Adolescent factory EL cap = `60` | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 4 | Adolescent tea EL cap = `60` | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 5 | Adolescent shop / commercial EL cap = `80` | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 6 | Adult newspaper: no invented cap (`null`) | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 7 | Adult custom establishment: no invented cap (`null`) | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 8 | Adolescent road transport: no invented cap (`null`) | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 9 | Adolescent newspaper: no invented cap (`null`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 10 | Adolescent custom establishment: no invented cap (`null`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 11 | Explicit custom cap preserved (`earned_leave_max_cap_is_custom: true`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 12 | Legacy `null` / `undefined` custom flag preserved | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 13 | Capped-to-uncapped policy transition | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 14 | Uncapped-to-capped policy transition | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 15 | Reload and preference round-trip (incl. legacy auto-`40` guard) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 16 | Demo Mode `sessionStorage` preference isolation | Static source check (`finalSettlementEngine.test.ts`) | **PASS** |
| 17 | Sec. 117(7) refused leave protection beyond ordinary cap | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 18 | No double deduction of used annual leave (incl. dup `first_half`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 19 | Pending leave reservation not deducted as taken leave | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 20 | Final Settlement & authoritative Leave Balance Engine parity | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 21 | Exact one-year eligibility boundary (`1y-1d` vs `1y`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 22 | Six-month service boundary (`5m29d` vs `6m`, `9y6m`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 23 | Invalid / reversed date range | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 24 | All four separation reasons | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 25 | Temporary vs permanent worker categories | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 26 | Full, partial, and absent notice | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 27 | Leave encashment wage base (`gross` vs `basic_da`) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 28 | Partial month pending wages | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 29 | Multiple unpaid months | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 30 | Paid / locked PaySlip exclusion (incl. locked winning over unlocked dup) | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 31 | Locked PaySlip immutability | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 32 | Historical OT metadata precedence (incl. unpaid month `pureOtPay`) | Unit test (`finalSettlementEngine.test.ts`, `phase4Audit.test.ts`) | **PASS** |
| 33 | Legacy OT rows with NULL metadata | Unit test (`phase4Audit.test.ts`) | **PASS** |
| 34 | No double counting of snack/night allowances | Unit test (`finalSettlementEngine.test.ts`, `phase4Audit.test.ts`) | **PASS** |
| 35 | Duplicate same-day OT entries & cumulative daily 16h cap | Unit test (`phase4Audit.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 36 | Duplicate attendance entries | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 37 | Foreign owner data excluded | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 38 | Blank / whitespace owner IDs excluded | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 39 | Negative deductions & deductions exceeding earnings (incl. share text) | Unit test (`finalSettlementEngine.test.ts`, `payrollAudit.test.ts`) | **PASS** |
| 40 | Rounding & invalid numeric input | Unit test (`finalSettlementEngine.test.ts`) | **PASS** |
| 41 | Interactive browser E2E (EN/BN, Light/Dark, reload, snapshot invalidation) | Manual browser check | **NOT RUN** |
| 42 | Live Supabase SQL / RLS enforcement | Live DB execution | **NOT RUN** |
