# BETONHISAB V1 — PHASE 3 FINAL CLOSURE REPORT

**Status Verdict:** **`PHASE 3 — NOT COMPLETE`**  
**Date:** 2026-12-22  
**Scope:** Independent Phase 3 code audit, root-cause fixes, cross-screen consistency, regression verification, and schema dependency documentation.

---

## 1. Executive Summary

This closure audit independently inspected the BetonHisab V1 codebase rather than relying on prior `IMPLEMENTED`, `VERIFIED`, or `PASS` reports. It identified **10 distinct Phase 3 defects/gaps (D-01 through D-10)** across Earned Leave historical segmentation, undefined statutory caps, Final Settlement hard clamping, cross-device policy persistence, profile hydration, strict per-user owner isolation, split-shift daily OT capping, Dashboard net adjustment reconciliation, locked payslip deduction split fallback, and Final Settlement refused-leave wiring.

- **9 defects resolved in application code (D-01, D-02, D-03, D-05, D-06, D-07, D-08, D-09, D-10)** with regression tests added to `src/utils/payrollAudit.test.ts` (without modifying or weakening any existing test).
- **1 defect remains BLOCKED on a separate authorized database task (D-04):** `public.leave_policy_settings` in `supabase/migrations/20261218_009_leave_and_holiday_management.sql` is missing `worker_age_category`, `earned_leave_divisor_is_custom`, and `earned_leave_max_cap_is_custom`. No SQL file was created, modified, or executed in this task.
- Because **D-04** blocks cross-device persistence of those three policy fields, and because **live Supabase/RLS verification and interactive browser E2E tests could not be executed in this container**, the honest Phase 3 verdict is **`PHASE 3 — NOT COMPLETE`**.

---

## 2. Scope & Non-Negotiable Rules Compliance

| Rule | Status | Notes |
| --- | --- | --- |
| Preserve UI, UX, branding, themes, i18n, Demo Mode | PASS | Zero redesign; Demo Mode remains isolated (`worker-local-01`). |
| No duplicate calculation engines or helpers | PASS | Extended existing `leaveHolidayEngine.ts`, `finalSettlementEngine.ts`, `calculations.ts`, and `fridayDutyEngine.ts`. |
| No unsupported legal formulas / invented defaults | PASS | Removed generic `40` fallback for `newspaper`, `custom`, and `adolescent` + `road_transport`. |
| Do not overwrite user-defined policies | PASS | Explicit custom divisors/caps and legacy `undefined` flags preserved; `rmg-2023` hydration fixed. |
| No SQL migrations created/modified/executed | PASS | Zero `.sql` files touched; proposed SQL documented solely as markdown in Section 8. |
| No live Supabase, RLS, GitHub push, or Vercel deploy | PASS | None executed. |
| No Phase 4 / Phase 5 work | PASS | Strictly scoped to Phase 3 closure. |
| Existing tests never weakened or deleted | PASS | Only appended new tests to `src/utils/payrollAudit.test.ts`. |

---

## 3. Environment & Verification Limitations (Honest Disclosure)

1. **No `.git` directory:** `git status` / `git log` returned `fatal: not a git repository (or any of the parent directories): .git`. No commit SHA can be reported.
2. **No live Supabase credentials:** `.env.example` contains empty Supabase URL/key placeholders. Live database queries, RPC execution, and RLS policy enforcement could **not** be run.
3. **No interactive browser E2E:** Visual/interaction flows in a real browser were **not** executed in this closure pass. All verification is static analysis, TypeScript type checking, Vite production build, i18n parity check, and Node.js unit/regression tests.

---

## 4. Complete Defect Register (D-01 to D-10)

| ID | Severity | Status | Root Cause | Affected Files / Functions | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| **D-01** | CRITICAL | **FIXED** | Earned Leave did not segment worked dates across the `2026-04-10` adolescent factory amendment boundary (1:15 pre vs 1:14 on/after). | `src/utils/leaveHolidayEngine.ts`, `src/utils/finalSettlementEngine.ts`, `src/pages/LeavesPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Added `collectEligibleWorkedDatesForEarnedLeave` and `calculateSegmentedEarnedLeaveAccrual` combining fractional accruals before flooring (`floor(pre + post + 1e-9)`). Wired into `computeLeaveBalanceForRule`, `computeAllLeaveBalances`, `LeavesPage`, `reconcileAppDataForSettlement`, and `FinalSettlementPage` (guarded so manual edits/divisors take precedence). |
| **D-02** | HIGH | **FIXED** | Undefined statutory EL caps (`newspaper`, `custom`, `adolescent` + `road_transport`) silently fell back to an invented `40`-day cap; `finalSettlementEngine.ts` also omitted `ageCategory` when checking `isStatutoryEarnedLeaveCapDefined`. | `src/utils/leaveHolidayEngine.ts`, `src/utils/finalSettlementEngine.ts`, `src/pages/LeavesPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Added `getStatutoryEarnedLeaveCapOrNull` returning `null` when undefined. Propagated nullable `maxAccumulationCap` / `maxCapDays` through authoritative EL, balance engine, settlement engine, `LeavesPage` (displays `∞` when null), and `FinalSettlementPage` (null-safe cap notice). Kept numeric `getDefaultEarnedLeaveCap` for backward compatibility with existing tests. |
| **D-03** | HIGH | **FIXED** | `calculateFinalSettlement` hard-clamped `unavailedEarnedLeaveDays` with `Math.min(120, ...)`, silently truncating legitimate cap + formally refused leave balances above 120 days (e.g., 80 + 50 = 130). | `src/utils/finalSettlementEngine.ts` (`calculateFinalSettlement`) | Removed the `Math.min(120, ...)` ceiling while preserving finite non-negative sanitization. |
| **D-04** | HIGH | **BLOCKED (Schema)** | `public.leave_policy_settings` lacks columns `worker_age_category`, `earned_leave_divisor_is_custom`, and `earned_leave_max_cap_is_custom`. `AppContext.tsx` omits them from Supabase upsert, preventing cross-device persistence. | `supabase/migrations/20261218_009_leave_and_holiday_management.sql`, `src/context/AppContext.tsx` (`updateLeavePolicy`) | **Cannot fix safely without an authorized DB migration.** Documented exact schema dependency and proposed SQL migration in Section 8. No `.sql` file created or executed. |
| **D-05** | HIGH | **FIXED** | `mergeHydratedProfile` hardcoded `wage_schedule_id: 'rmg-2026'`, overwriting a user's persisted `'rmg-2023'` schedule. | `src/utils/profileHydrationHelpers.ts` (`mergeHydratedProfile`) | Resolved `'rmg-2023' | 'rmg-2026'` from layers honoring `dbIsStaleOrUnsynced`. |
| **D-06** | HIGH | **FIXED** | Owner-isolation gaps allowed empty/whitespace or foreign `user_id` rows into several calculations/views and validators. | `src/utils/fridayDutyEngine.ts`, `src/utils/leaveHolidayEngine.ts`, `src/utils/calculations.ts`, `src/utils/yearlyReportEngine.ts`, `src/utils/finalSettlementEngine.ts`, `src/pages/DashboardPage.tsx`, `src/components/LeaveSummaryHeroCard.tsx`, `src/pages/LeavesPage.tsx`, `src/pages/HistoryPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Unified strict ownership via `belongsToOwner` across `dedupeAttendanceByDate`, `validateLeaveApplication`, `validateHolidayEvent`, `yearlyReportEngine` (and restored its missing `belongsToOwner` import), `reconcileAppDataForSettlement` (month-level `dedupeAttendanceByDate`), `DashboardPage`, `LeaveSummaryHeroCard`, `LeavesPage`, `HistoryPage`, and `FinalSettlementPage`. |
| **D-07** | HIGH | **FIXED** | `computeMonthlyPayrollCore` applied `maxPayableDailyOtHours` (16h) per OT record instead of cumulatively per calendar date across split-shift entries. | `src/utils/calculations.ts` (`computeMonthlyPayrollCore`) | Tracked `usedPayableHoursByDate` per ISO date so split shifts share the daily payable cap while preserving full `recordedOtHours` and all snack/night bills. |
| **D-08** | MEDIUM/HIGH | **FIXED** | `DashboardPage` `salaryNetAdjustments` omitted `- payroll.unpaidLeaveDeduction`, causing Card 3 breakdown not to sum to `payroll.netSalary` when LWP > 0. | `src/pages/DashboardPage.tsx` | Subtracted `payroll.unpaidLeaveDeduction` from `salaryNetAdjustments`. Confirmed Card 3 already displays `payroll.grossBaseSalary`, so `grossBaseSalary + monthOtTotalTaka + salaryNetAdjustments === payroll.netSalary`. |
| **D-09** | MEDIUM | **FIXED** | `SalaryPage` locked payslip fallback computed `adv = saved.advance_deduction ?? saved.deductions`, ignoring `saved.other_deduction` when `advance_deduction` is undefined. | `src/pages/SalaryPage.tsx` | Updated to `const oth = saved.other_deduction ?? 0; const adv = saved.advance_deduction ?? Math.max(0, roundCurrency((saved.deductions ?? 0) - oth));`. |
| **D-10** | MEDIUM | **FIXED** | `FinalSettlementPage` did not pass `leaveAdjustments` (`refused_leave_adjustment` for `annual`) or policy metadata into `reconcileAppDataForSettlement` / Step 3 EL calculations. | `src/utils/finalSettlementEngine.ts`, `src/pages/FinalSettlementPage.tsx` | Extended `reconcileAppDataForSettlement` to return owner-isolated `refusedLeaveDays` and `segmentedAccrual`, and wired them into `FinalSettlementPage` init, auto-sync, preview, and manual input sync handlers. |

---

## 5. Earned Leave — Legal & Segmented Accrual Matrix

| Establishment | Age Category | Statutory Divisor | Pre-`2026-04-10` | On/After `2026-04-10` | Ordinary Cap (`getStatutoryEarnedLeaveCapOrNull`) | `isStatutoryEarnedLeaveCapDefined` |
| --- | --- | --- | --- | --- | --- | --- |
| `factory` | `adult` | 1:18 | 1:18 | 1:18 | `40` | `true` |
| `road_transport` | `adult` | 1:18 | 1:18 | 1:18 | `40` | `true` |
| `shop` / `commercial_industrial` | `adult` | 1:18 | 1:18 | 1:18 | `60` | `true` |
| `tea_plantation` | `adult` | 1:22 | 1:22 | 1:22 | `60` | `true` |
| `newspaper` | `adult` | 1:11 | 1:11 | 1:11 | `null` (configurable) | `false` |
| `custom` | `adult` | 1:18 | 1:18 | 1:18 | `null` (configurable) | `false` |
| `factory` | `adolescent` | segmented | **1:15** | **1:14** | `60` | `true` |
| `tea_plantation` | `adolescent` | 1:18 | 1:18 | 1:18 | `60` | `true` |
| `shop` / `commercial_industrial` | `adolescent` | 1:14 | 1:14 | 1:14 | `80` | `true` |
| `road_transport` | `adolescent` | 1:18 | 1:18 | 1:18 | `null` (configurable) | `false` |

- Segmented accrual combines exact fractional days from both periods **before** flooring: `Math.floor(preDays / preDivisor + postDays / postDivisor + 1e-9)`.
- Formally refused leave (`refused_leave_adjustment`, Sec. 117(7)) is preserved separately beyond the ordinary cap and is never truncated by the removed 120-day clamp in `calculateFinalSettlement`.
- Explicit user-defined custom divisors override both segments uniformly.

---

## 6. Per-User Owner Isolation Matrix

Static audit (`grep -rnIE ... src/ --exclude='*.test.ts'`) confirmed **zero permissive `user_id` filters**. Every verified module enforces strict ownership via `belongsToOwner(record.user_id, ownerUserId)` (excluding both foreign AND empty/whitespace `user_id` whenever `ownerUserId` is non-empty):

- `fridayDutyEngine.ts`: `dedupeAttendanceByDate`, `dedupeOvertimeRecords`, `groupOvertimeByDate`
- `calculations.ts`: `computeMonthlyPayrollCore`, `calculateMonthlyPayroll` (now accepts optional `userId`), `calculatePresentDaysForMonth`, `calculateLifetimeOtSummary`
- `leaveHolidayEngine.ts`: `collectEligibleWorkedDatesForEarnedLeave`, `computeAllLeaveBalances`, `validateLeaveApplication`, `validateHolidayEvent`
- `yearlyReportEngine.ts`: `buildYearlyReportData` (missing `belongsToOwner` import restored)
- `finalSettlementEngine.ts`: `reconcileAppDataForSettlement` (both global and month-level `dedupeAttendanceByDate`, `leaveAdjustments`, `leaves`, `overtime`, `paySlips`)
- `DashboardPage.tsx`: `ownerUserId = user?.id ?? profile.id`, filters `recentLogs`, `todayAttendance`, `todayOvertime`, passes to payroll/helpers and `LeaveSummaryHeroCard`
- `LeaveSummaryHeroCard.tsx`: accepts optional `ownerUserId` prop, defaults to `profile.id`, included in `useMemo` deps
- `LeavesPage.tsx`: filters `ownedAttendance`, `yearLeaves`, `yearHolidays`, `yearAdjustments`, `yearOptions`; passes `ownerUserId` to validators
- `HistoryPage.tsx`: memoized `ownedAttendance`, `ownedOvertime`, `ownedLeaves`, `ownedHolidayEvents` used for maps, payroll, groups, links, and day inspector
- `FinalSettlementPage.tsx`: `ownerUserId = user?.id ?? profile.id` passed to `reconcileAppDataForSettlement`
- `notificationEngine.ts:53`: uses strict equality `a.user_id === userId` (does not accept empty `user_id`).

---

## 7. Cross-Screen Payroll, OT, Friday Duty & Locked Payslip Parity

- **Split-shift OT daily cap (D-07):** Two 10h entries on `2026-05-05` yield `recordedOtHours = 20`, `totalOtHours = 20` (display contract), `payableOtHours = 16`, `otAmount = roundCurrency(16 * hourlyOtRate)`, `snackBillCount = 1`, `nightBillCount = 1`, `otBillsPay = 160` (both bills preserved).
- **Dashboard vs Salary net reconciliation (D-08):** `payroll.grossBaseSalary + (payroll.otAmount + monthSnackPay + monthNightPay) + (holidayDutyBonus + attendanceBonusEarned + targetBonus + festivalBonus - absenceDeduction - unpaidLeaveDeduction) === payroll.netSalary` (verified with `unpaidLeaveDeduction > 0`).
- **Dashboard Card 2 vs HistoryPage:** `calculatePresentDaysForMonth` matches `payroll.presentDays + payroll.fridayDutyDays + payroll.holidayDutyDays`.
- **Locked payslip immutability & deduction split fallback (D-09):** `SalaryPage` preserves locked slip values unchanged and computes `adv = saved.advance_deduction ?? Math.max(0, roundCurrency((saved.deductions ?? 0) - oth))`, preventing double-counting of `other_deduction`.
- **RMG 2026 wage schedule transparency:** `InfoHubWageBoardTab.tsx` continues to display `verificationBoardBadge` and `estimatedSplitBadge` accurately (board-finalized / SRO-pending).

---

## 8. Blocked Schema Dependency (D-04) — Proposed Migration Only

> **IMPORTANT:** This SQL is **NOT** saved as a migration file and was **NOT** executed against any database. It is documented strictly for a separate authorized database task.

**Missing columns in `public.leave_policy_settings` (`supabase/migrations/20261218_009_leave_and_holiday_management.sql`):**
- `worker_age_category` — distinguishes `'adult'` vs `'adolescent'` workers under BLA Sec. 117(1)/(2).
- `earned_leave_divisor_is_custom` — tri-state boolean (`true` = explicit custom, `false` = statutory default, `NULL` = legacy unreviewed).
- `earned_leave_max_cap_is_custom` — tri-state boolean (`true` = explicit custom, `false` = statutory default, `NULL` = legacy unreviewed).

**Proposed Migration SQL (Design Reference Only — Do Not Execute Without Authorization):**

```sql
-- PROPOSAL ONLY: Do not apply until reviewed & authorized in a separate DB task.
ALTER TABLE public.leave_policy_settings
  ADD COLUMN IF NOT EXISTS worker_age_category text
    NOT NULL DEFAULT 'adult'
    CHECK (worker_age_category IN ('adult', 'adolescent')),
  ADD COLUMN IF NOT EXISTS earned_leave_divisor_is_custom boolean,
  ADD COLUMN IF NOT EXISTS earned_leave_max_cap_is_custom boolean;
```

**Why client-only fallback is insufficient:** Without these columns, updating policy settings in `AppContext.tsx` (`updateLeavePolicy`) persists locally on one device but loses `worker_age_category` and custom-vs-default flags on fresh login or cross-device hydration. Using `NULL` (no default) for the two `*_is_custom` columns preserves legacy rows without falsely marking them as statutory defaults or explicit custom overrides.

---

## 9. Verification Results (Actual Executed Outputs)

| Check | Command / Tool | Result |
| --- | --- | --- |
| Unit & Regression Tests (baseline before edits) | `npx tsx --test src/utils/*.test.ts` | 214 tests, 10 suites, 214 pass, 0 fail (4376.91ms) |
| Unit & Regression Tests (after fixes + 7 new tests) | `npx tsx --test src/utils/*.test.ts` | **221 tests, 10 suites, 221 pass, 0 fail (3107.20ms)** |
| EN/BN i18n Parity | Node flat-key diff (`en.json` vs `bn.json`) | **`enCount: 1227, bnCount: 1227, onlyEn: [], onlyBn: []`** |
| Static Owner Filter Audit | `grep -rnIE ... src/ --exclude='*.test.ts'` | **Clean** (no permissive filters; only strict `belongsToOwner` and `a.user_id === userId`) |
| TypeScript Type Check | `lint_applet` (`tsc --noEmit`) | **PASS (0 errors)** |
| Production Build | `compile_applet` (`vite build`) | **PASS — Build succeeded** |
| Live Supabase / RLS Tests | N/A (no credentials) | **NOT RUN** |
| Interactive Browser E2E | N/A (container environment) | **NOT RUN** |
| Git Status / Diff / SHA | `git status` / `git log` | **NOT AVAILABLE** (not a `.git` repo) |

---

## 10. New Regression Tests Added (`src/utils/payrollAudit.test.ts`)

1. `Phase 3 Closure D-01: Segmented EL accrual across 2026-04-10 combines fractions before floor`
2. `Phase 3 Closure D-02: Undefined statutory EL caps return null (no invented 40d fallback)`
3. `Phase 3 Closure D-03: calculateFinalSettlement never silently truncates EL > 120 days`
4. `Phase 3 Closure D-05: mergeHydratedProfile preserves persisted rmg-2023 wage_schedule_id`
5. `Phase 3 Closure D-06: Strict belongsToOwner isolation across dedupe, validators, and yearly report`
6. `Phase 3 Closure D-07: Split-shift OT entries share cumulative daily 16h payable cap while preserving bills`
7. `Phase 3 Closure D-08/D-09/D-10: Unpaid leave net reconciliation, locked slip fallback, and settlement refused leave`

*(Zero existing tests were modified, weakened, or removed.)*

---

## 11. Files Modified / Created

**Modified:**
- `src/utils/leaveHolidayEngine.ts`
- `src/utils/fridayDutyEngine.ts`
- `src/utils/calculations.ts`
- `src/utils/profileHydrationHelpers.ts`
- `src/utils/yearlyReportEngine.ts`
- `src/utils/finalSettlementEngine.ts`
- `src/pages/DashboardPage.tsx`
- `src/components/LeaveSummaryHeroCard.tsx`
- `src/pages/SalaryPage.tsx`
- `src/pages/HistoryPage.tsx`
- `src/pages/LeavesPage.tsx`
- `src/pages/FinalSettlementPage.tsx`
- `src/utils/payrollAudit.test.ts`

**Created:**
- `docs/PHASE3_FINAL_CLOSURE_REPORT.md`

**Untouched (explicitly verified):**
- All `.sql` migration files (`supabase/migrations/*`)
- `src/i18n/en.json` and `src/i18n/bn.json` (1,227/1,227 exact parity preserved)
- `src/data/rmgReference.ts` and `src/components/InfoHubWageBoardTab.tsx`

---

## 12. Remaining Blockers & Next Steps Required to Close Phase 3

1. **Authorized Database Task (D-04):** Review and apply the proposed migration adding `worker_age_category`, `earned_leave_divisor_is_custom`, and `earned_leave_max_cap_is_custom` to `public.leave_policy_settings`, then update `AppContext.tsx` (`updateLeavePolicy`) and policy hydration to persist/load those three columns.
2. **Live Supabase & RLS Verification:** Run against a staging/production-equivalent Supabase project to verify multi-user RLS isolation and cross-device policy sync.
3. **Interactive Browser E2E:** Manually verify Dashboard, History, Salary/PaySlip, Leaves, and Final Settlement flows in EN and BN across light/dark themes and Demo Mode.

---

## 13. Final Closure Verdict

**`PHASE 3 — NOT COMPLETE`**  
Application-layer calculation, owner isolation, parity, build, type-check, and regression test checks all pass (**221/221 tests, 0 TS errors, clean Vite build, 1,227/1,227 EN/BN parity**). However, Phase 3 cannot be truthfully declared `COMPLETE` until **D-04** (missing Supabase columns in `public.leave_policy_settings`) is completed in a separate authorized database task and live Supabase/RLS + browser E2E verification are executed.


---

## Post-Audit Update — D-04 Schema and Persistence Implementation (2026-12-23)

**Status: database schema applied and verified; application wiring committed to review branch; end-to-end persistence verification remains pending.**

### Database change

Applied the additive migration `phase3_leave_policy_persistence` to the connected BetonHisab V1 Supabase project. The migration adds:

- `worker_age_category text NOT NULL DEFAULT 'adult'` with a CHECK constraint allowing only `adult` or `adolescent`.
- `earned_leave_divisor_is_custom boolean NULL`.
- `earned_leave_max_cap_is_custom boolean NULL`.

The two custom flags intentionally remain nullable. A NULL value represents a legacy row whose previous custom/default intent was not recorded; it must not be silently treated as either TRUE or FALSE.

### Verification evidence

- Supabase migration history records `phase3_leave_policy_persistence`.
- `information_schema.columns` confirms all three columns and their expected types/nullability/default.
- The worker-age CHECK constraint exists and restricts values to `adult` / `adolescent`.
- Existing four strict owner-only RLS policies on `leave_policy_settings` remain unchanged.
- The table contained zero rows at verification time; no existing policy data was rewritten.
- No user records were inserted, updated, or deleted by this migration.

### Application wiring

A review branch updates `AppContext.updateLeavePolicy()` to upsert all three fields. Existing hydration already reads `select('*')` and passes the row to `normalizeLoadedLeavePolicy()`, so the newly persisted values are available to the existing normalizer without introducing a second hydration path.

Review branch: `phase3-d04-leave-policy-persistence`.
Pull request: https://github.com/shakill111/BetonHisab-V1/pull/3

### Still pending

- TypeScript, unit tests, and production build against the PR branch have not been independently run in this environment.
- The PR has not been merged into `main`; the production app therefore does not yet contain this AppContext change.
- Authenticated save → refresh → sign-in on another device has not yet been tested.
- Two-user RLS isolation and interactive browser E2E remain pending.

**Phase 3 remains NOT COMPLETE until these checks pass.**
