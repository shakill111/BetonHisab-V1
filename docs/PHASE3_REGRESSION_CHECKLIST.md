# BetonHisab V1 — Phase 3 Regression Checklist

**Phase:** Phase 3 of 5  
**Date:** 2026-12-22  
**Legend:** `PASS` (executed & verified) · `FAIL` · `NOT TESTED` (not run this turn) · `DEFERRED` (postponed by roadmap / requires live Supabase or deploy)

---

## A. Build, Typecheck, Unit Tests & Localization

- [x] `PASS` — TypeScript check (`tsc --noEmit` via `lint_applet`) passes with 0 errors.
- [x] `PASS` — Production Vite build (`compile_applet`) succeeds cleanly.
- [x] `PASS` — Full unit test suite (`npx --yes tsx --test src/utils/*.test.ts`) passes: **204 / 204 tests, 0 failures, 10 suites**.
- [x] `PASS` — EN/BN localization key parity verified: **1,220 EN / 1,220 BN, 0 missing**.
- [x] `PASS` — Updated `quotaInfoBody` text verified in both `src/i18n/en.json` and `src/i18n/bn.json`.

---

## B. Payroll Engine & Deduplication Accuracy

- [x] `PASS` — Shared `dedupeAttendanceByDate` prevents duplicate date rows from inflating `presentDays`, `absentDays`, `holidayDutyBonus`, `calculatePresentDaysForMonth`, and `countCompletedHolidayAdjustments`. *(Unit test: `Phase 3: duplicate attendance records...`)*
- [x] `PASS` — `calculateMonthlyPayroll` and `calculateMonthSalary` agree on historical stored OT pay and stripped snack/night allowances via shared `resolveOvertimeEntryPurePay`. *(Unit test: `Phase 3: calculateMonthlyPayroll preserves historical stored OT rate...`)*
- [x] `PASS` — `buildPaySlipMonthSummaries`, `buildYearlyReportData`, and `reconcileAppDataForSettlement` match `calculateMonthSalary` on live month OT, allowances, holiday duty bonus, and net pay. *(Unit test in `payrollAudit.test.ts`)*
- [x] `PASS` — Overtime formula `((basic + DA) / 208) * 2` preserved (Sec. 108 & Rule 102). *(Unit tests in `calculations.test.ts` & `payrollAudit.test.ts`)*
- [x] `PASS` — Friday General Duty vs Legacy Friday/Holiday Duty vs OT-only duty separated accurately; `countFestivalHolidayDutiesInMonth` deduplicates by date and excludes OT-only records. *(Unit tests in `fridayDutyEngine.test.ts` & `payrollAudit.test.ts`)*

---

## C. Leave Eligibility, 7 Statuses & Act No. 43 of 2026 Compliance

- [x] `PASS` — `createDefaultLeavePolicySettings().earned_leave_divisor === 14` (factory default effective `2026-04-10`).
- [x] `PASS` — `getDefaultAccrualDivisorForEstablishment`: `factory -> 14`, `commercial_industrial -> 18`, `shop -> 18`, `road_transport -> 18`, `tea_plantation -> 22`, `newspaper -> 11`.
- [x] `PASS` — Historical pre-amendment date (`2026-04-09`) resolves `rule-annual-2006` (`1:18`) even when current policy divisor is `14`.
- [x] `PASS` — Post-amendment date (`2026-04-10`) resolves `rule-annual-2026` (`1:14`).
- [x] `PASS` — Overlapping active leave dates cap at `1.0/day` in both `aggregateMonthlyLeaveMetrics` and `computeLeaveBalanceForRule`, while complementary `first_half` + `second_half` sum to `1.0`.
- [x] `PASS` — Combined paid + unpaid leave on the same date cannot exceed `1.0`, and `absentDateSet` prevents double LWP deduction.
- [x] `PASS` — All 7 leave statuses verified (`draft`, `pending`, `approved`, `rejected`, `cancelled`, `taken`, `partially_taken`), including `reservePendingBalance: true`.
- [x] `PASS` — Maternity leave resolves `112d` (`<= 2025-11-16`) vs `120d` (`>= 2025-11-17`), 6-month service eligibility boundary checked, and `infoHubData.ts` `maternity-leave` updated to `120 days (60+60)` in EN & BN.
- [x] `PASS` — `LeavesPage.tsx` fallback divisors updated to `14` and `asOfDateForYear` passes `todayIso` for the current year so future attendance rows are excluded.

---

## D. Final Settlement & Wage Schedules

- [x] `PASS` — `getDefaultEarnedLeaveDivisor()` returns `14`; `calculateEarnedLeaveFromAttendance` defaults omitted divisor to `14` while keeping `18` selectable.
- [x] `PASS` — Sec. 27(4) resignation tiers, retrenchment/termination/retirement, notice shortfall, negative net flag, and invalid date ranges covered by `finalSettlementEngine.test.ts` & `payrollAudit.test.ts`.
- [x] `PASS` — `OFFICIAL_2023_GRADES` matches Dec 20, 2023 Gazette (`15035`, `14273`, `13550`, `12500`; OT `80.67`, `75.79`, `71.15`, `64.42`).
- [x] `PASS` — `WAGE_SCHEDULES_METADATA['rmg-2026'].verification_status` remains `'board_finalized_sro_pending'` (not falsely marked Gazette-verified).
- [x] `PASS` — `WAGE_BOARD_2023_GRADES` (7 legacy bands) left intact; `infoHubHelpers.test.ts` passes.

---

## E. Preserved Features & Security Scope

- [x] `PASS` — Phase 1 & Phase 2 test suites (atomic RPC routing, `deleteDayLog` fallback reconciliation, holiday conflict target row integrity, `public_user_id` static SQL checks) all pass inside the 204/204 run.
- [x] `PASS` — Historical Supabase migrations `001–012` NOT modified.
- [x] `PASS` — Existing UI layout, brand colors (`#0B0D0E`, `#39FF14`, `#FFFFFF`), Light/Dark Mode, and Demo Mode preserved.
- [x] `PASS` — Phase 4 and Phase 5 NOT started.

---

## F. Interactive Browser & Live Environment Checks

- [ ] `NOT TESTED` — Visual browser walkthrough of Dashboard / History / Salary / Leaves / Final Settlement / Info Hub in Light & Dark Mode (pure logic/data/copy edits verified by unit tests, `tsc`, and Vite build).
- [ ] `NOT TESTED` — Git commit SHA verification via `git` CLI (`.git` directory is absent in container).
- [ ] `DEFERRED` — Live Supabase execution of migration `20261223_012_phase2_public_user_id_and_strict_owner_rls.sql`.
- [ ] `DEFERRED` — Authenticated live Postgres RLS, ownership isolation, and atomic RPC integration testing.
- [ ] `DEFERRED` — GitHub push & Vercel production deployment.
