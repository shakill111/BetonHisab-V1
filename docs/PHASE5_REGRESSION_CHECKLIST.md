# BetonHisab V1 — Phase 5 Regression Checklist

Verdict: **`PHASE 5 — COMPLETE (CODE-LEVEL)`**

## Automated Regression Matrix (`src/utils/leaveHolidayEngine.test.ts` & full suite)

| # | Scenario | Status | Verified By |
|---|---|---|---|
| 1 | Cross-year leave visibility (Dec 31 – Jan 2 visible in both years, no duplicate record) | PASS | `P5-01` unit test + `LeavesPage.tsx` (`doesLeaveOverlapYear`, `getLeaveRecordYears`) |
| 2 | Cross-year leave day attribution sums to total span (`1 + 2 = 3`) | PASS | `P5-01` (`countLeaveDaysInYear`, `computeLeaveBalanceForRule`) |
| 3 | Overlapping full-day & identical pending requests deduplicated | PASS | `P5-02` (`pending_leave = 4.5`, `reserved_pending_leave = 3`) |
| 4 | Complementary `first_half` + `second_half` pending = `1.0` | PASS | `P5-02` |
| 5 | Duplicate identical `first_half` / `second_half` = `0.5` (leave engine & payroll) | PASS | `P5-02` & `P5-05` (`aggregateMonthlyLeaveMetrics`) |
| 6 | Cross-year pending requests attribute per calendar year | PASS | `P5-02b` |
| 7 | Contradictory `total_days` / `day_portion` / date-span sanitized | PASS | `P5-05` (`getLeaveRecordDayCount`) + `LeavesPage.tsx` & `AppContext.tsx` coercion |
| 8 | Carry-forward idempotency & no double-crediting | PASS | `P5-03 & P5-04` (`computeCarryForwardPlan` `deltaCarryForward = 0`, `alreadyCarriedForward = true`) |
| 9 | Non-carry-forward rule (e.g., Casual Leave) yields `0` | PASS | `P5-03 & P5-04` + existing `TEST A` |
| 10 | Refused leave protected beyond ordinary cap (`per_workday` & `per_service_period`) | PASS | `P5-03 & P5-04` |
| 11 | Carry-forward preserves Sec. 117(7) refused leave beyond ordinary cap | PASS | `P5-03 & P5-04` (`40 + 12 = 52`) |
| 12 | Encashment does not double-count used or refused leave | PASS | `P5-03 & P5-04` |
| 13 | Custom categories independent + custom `company_policy` annual rule not overridden | PASS | `P5-06 & P5-07` |
| 14 | All 7 leave statuses handled properly + reactivation clears active `cancelled_at` / `cancelled_reason` while preserving history | PASS | `P5-09 & P5-10` + existing `TEST B` |
| 15 | Strict owner isolation excludes foreign, blank, and whitespace-only user IDs | PASS | `P5-09 & P5-10` + `AppContext.tsx` hydration & mutation guards |
| 16 | Demo Mode local-only isolation & `leavePolicy` normalization | PASS | `P5-09 & P5-10` (`sanitizeDemoSnapshot`) |
| 17 | Historical effective-date rules stable when newer rules are introduced | PASS | `P5-Historical effective rules remain stable` |
| 18 | Future attendance excluded when `asOfDate` clamped to `todayIso` | PASS | `P5-06 & P5-07` + `LeavesPage.tsx` (`attendanceAsOfDateForYear`) |
| 19 | `allow_intentional_overlap` false blocks / true warns; custom category edit credit; pending warning when `reservePendingBalance = true` | PASS | `P5-06 & P5-07` |
| 20 | Payroll/payslip consistency & locked payslip untouched | PASS | Existing `leaveHolidayEngine.test.ts` + `payrollAudit.test.ts` + `phase4Audit.test.ts` |
| 21 | All 9 established statutory EL cap combinations (`factory`/`road_transport` adult 40; `tea`/`shop`/`commercial` adult 60; `factory`/`tea` adolescent 60; `shop`/`commercial` adolescent 80) | PASS | `P5 Final Correction` |
| 22 | All 5 undefined-cap combinations (`newspaper`/`adult`, `custom`/`adult`, `road_transport`/`adolescent`, `newspaper`/`adolescent`, `custom`/`adolescent`) return `null`, display `''` (placeholder `∞`), evaluate uncapped (never `40`) | PASS | `P5 Final Correction` |
| 23 | Capped ↔ undefined-cap & adult ↔ adolescent transitions never fabricate `40` | PASS | `P5 Final Correction` + `LeavesPage.tsx` |
| 24 | Explicit custom caps (`true`) and legacy provenance (`null`/`undefined`) preserved across hydrate, transition, save, and Demo Mode | PASS | `P5 Final Correction` |
| 25 | `LeavesPage.tsx` no longer imports or calls `getDefaultEarnedLeaveCapForEstablishment()` | PASS | `P5 Final Correction` static check |

## Static & Build Verification

- [x] `npx tsx --test src/utils/*.test.ts` — `276/276` passing (`0` failed, `10` suites)
- [x] `tsc --noEmit` (`lint_applet`) — `0` errors
- [x] Production Vite build (`compile_applet`) — succeeded
- [x] EN/BN translation-key parity — `1239` EN / `1239` BN (`0` missing)
- [x] Historical migrations `001`–`013` untouched; no new SQL migration created
- [ ] Live Supabase SQL / RLS execution — not run (code-level verification only)
- [ ] Interactive browser E2E smoke test — not run (code-level verification only)
