# BETONHISAB V1 — PHASE 3 FINAL REMEDIATION, FULL CODE AUDIT & REGRESSION REPORT

**Date**: 2026-12-22
**Project**: BetonHisab V1 (`shakill111/BetonHisab-V1`, branch `main`)
**Scope**: Phase 3 Final Remediation (A–F) only — no Phase 4, no Phase 5, no SQL migrations, no live Supabase data changes, no deployment/push.

---

## A. Executive Summary & Final Status

All six Phase 3 Final Remediation targets (A–F) have been audited against actual source code, fixed across core engines, UI call sites, and localization files, and verified through TypeScript typechecking, production Vite bundling, automated unit/regression tests, and EN/BN translation parity checks.

- **Exact Final Status**: **Implemented and Verified via Code Audit, Typecheck, Production Build, Automated Tests & i18n Parity (Live Supabase DB & Interactive Browser E2E Not Run)**
- **Verification Snapshot**:
  - `tsc --noEmit`: **PASS** (0 errors)
  - `compile_applet` (Vite production build): **PASS** (`Build succeeded`)
  - Unit & Regression Tests (`npx --yes tsx --test src/utils/*.test.ts`): **214 / 214 PASS** (10 suites, 0 fail, 0 cancelled, 0 skipped, `4337.21 ms`)
  - EN/BN Localization Parity: **1227 / 1227 keys** (`missingInEn: []`, `missingInBn: []`)
  - Static permissive owner-filter scan (`!\w+\.user_id\s*\|\|`): **0 matches** in `src/` (excluding `*.test.ts`)

---

## B. Defect-by-Defect Remediation Table

| ID | Defect Identified | Root Cause | Fix Applied | Verification |
|---|---|---|---|---|
| **A** | Historical adolescent factory EL divisor did not switch at `2026-04-10` | `getDefaultAccrualDivisorForEstablishment` returned `14` unconditionally for adolescent factory workers | Added `ADOLESCENT_FACTORY_EL_AMENDMENT_DATE = '2026-04-10'`; returns `15` for valid `referenceDateIso < '2026-04-10'` (BLA 2006 Sec. 117(2)) and `14` on/after `2026-04-10` (editable). Forwarded `referenceDateIso` through `normalizeLoadedLeavePolicy`, `resolveEffectiveLeaveRules`, `getDefaultEarnedLeaveDivisor`, `LeavesPage`, `LeaveSummaryHeroCard`, and `FinalSettlementPage`. | PASS (`Phase 3 Final A`) |
| **B** | Incomplete `ownerUserId` isolation in leave accrual, holiday duties, dashboard summaries, and `SalaryPage` | Missing `ownerUserId` forwarding in leave helpers & UI call sites; permissive `(!x.user_id \|\| x.user_id === activeUserId)` filters in `SalaryPage` and unfiltered `leaveAdjustments` in `LeavesPage` | Moved shared `belongsToOwner()` to `src/utils/fridayDutyEngine.ts` (rejects non-string, blank, and whitespace `user_id` when `expectedUserId` is non-empty); enforced across `countEligibleWorkedDaysForEarnedLeave`, `computeLeaveBalanceForRule`, `computeAllLeaveBalances`, `countFestivalHolidayDutiesInMonth`, `calculatePresentDaysForMonth`, `calculateLifetimeOtHours`, `calculateLifetimeOtSummary`, `countCompletedHolidayAdjustments`, `LeavesPage`, `LeaveSummaryHeroCard`, `DashboardPage`, and `SalaryPage`. | PASS (`Phase 3 Final B` + static grep = 0 permissive matches) |
| **C** | Single-entry `otByDate` Maps dropped split-shift OT entries; OT dedupe could depend on input array order | `new Map<string, OvertimeRecord>()` overwrote earlier entries on the same date; unsorted input arrays broke deterministic dedupe tie-breaking | Sorted `filtered` deterministically (`date → overtime_start_time → overtime_end_time → id`) in `dedupeOvertimeRecords`; added `groupOvertimeByDate()` and `isOvertimeOnlyDutyForDate()`; replaced single-entry `otByDate` Maps in `countEligibleWorkedDaysForEarnedLeave`, `countFestivalHolidayDutiesInMonth`, and `reconcileAppDataForSettlement`. Restored `isOvertimeOnlyDutyRecord` import in `leaveHolidayEngine.ts` for `classifyCalendarDay`. | PASS (`Phase 3 Final C` + existing Friday/Holiday tests) |
| **D** | Unexplained adapter default divergences between `calculateMonthlyPayroll` and `calculateMonthSalary` | Implicit inline defaults diverged on `maxPayableDailyOtHours` and fallback attendance bonus | Exported `MONTHLY_PAYROLL_MODES` (`live_dashboard_estimate` vs `monthly_payslip_settlement`) and shared constants (`DEFAULT_DAILY_WAGE_DIVISOR = 30`, `DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS = 16`, `DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS = 26`, `DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT = 0`) in `calculations.ts`; wired `salaryEngine.ts` directly to `MONTHLY_PAYROLL_MODES.monthly_payslip_settlement`. Documented intentional context differences. | PASS (`Phase 3 Final D` + `calculations.test.ts` + `salaryEngine.test.ts`) |
| **E** | Final Settlement `calculateEarnedLeaveFromAttendance` fell back to generic `60`-day cap | Hardcoded `MAX_EARNED_LEAVE_ACCUMULATION_DAYS = 60` fallback masked adult factory `40`-day statutory ceiling | Delegated `getDefaultEarnedLeaveDivisor` and `getDefaultEarnedLeaveCap` to `leaveHolidayEngine.ts`; deprecated `MAX_EARNED_LEAVE_ACCUMULATION_DAYS` as fallback; added `establishmentType`, `ageCategory`, `referenceDateIso`, and `refusedLeaveDays` parameters returning `statutoryCapDefined`, `refusedLeaveProtectedDays`, and `effectiveCapWithRefused`. Enabled `15` divisor and `80` cap in `FinalSettlementPage` + EN/BN i18n. | PASS (`Phase 3 Final E`) |
| **F** | Cross-module Phase 3 concept & regression integrity | Risk of double-counting holiday/OT/leave deductions or dropping `isOvertimeOnlyDutyRecord` during refactor | Re-verified all 16 business concepts remain distinct and no duplicate deductions occur; `lint_applet` caught missing `isOvertimeOnlyDutyRecord` import in `leaveHolidayEngine.ts`, immediately restored and verified against all 214 tests. | PASS (214/214 tests) |

---

## C. Historical Legal Behavior & `date_of_birth` Transparency

- **Adult vs Adolescent Earned Leave Divisors (BLA 2006 Sec. 117(1)–(2))**:
  - Adult `factory` / `commercial_industrial` / `shop` / `road_transport`: **`1:18`** (unchanged before and after `2026-04-10`).
  - Adult `tea_plantation`: **`1:22`**.
  - Adult `newspaper`: **`1:11`**.
  - Adolescent `factory`: **`1:15`** when `referenceDateIso < '2026-04-10'`; **`1:14`** when `referenceDateIso >= '2026-04-10'` (editable policy option; pending gazette verification flagged in source).
  - Adolescent `commercial_industrial` / `shop`: **`1:14`**.
  - Adolescent `tea_plantation`: **`1:18`**.
- **Explicit Custom Rule Safety**: Policies with `earned_leave_divisor_is_custom: true` or `earned_leave_max_cap_is_custom: true` are never overwritten by statutory defaults. Legacy policies (`undefined` custom flag) preserve stored values and trigger `hasLegacyAdultFactoryElDivisorMismatch()`.
- **`WorkerProfile.date_of_birth` Audit Result**: Confirmed **ABSENT** on `WorkerProfile` (`src/types/rmg.ts`). BetonHisab therefore does **not** fabricate automatic historical age transitions; instead, workers explicitly choose `worker_age_category` (`adult` / `adolescent`), and accrual defaults resolve strictly from `worker_age_category` + `establishment_type` + `referenceDateIso`.

---

## D. Ownership Isolation & Demo Mode Protection

- **Shared Guard (`belongsToOwner`)**: Defined once in `src/utils/fridayDutyEngine.ts` (re-exported by `calculations.ts` to prevent circular imports). Rejects non-string, empty (`""`), and whitespace-only (`"   "`) `user_id` values whenever `expectedUserId` is non-empty.
- **UI Call Sites Enforced**:
  - `src/pages/LeavesPage.tsx`: Uses `ownerUserId = user?.id ?? profile.id` for `computeAllLeaveBalances`, `countEligibleWorkedDaysForEarnedLeave`, and `authoritativeEl` `leaveAdjustments` filtering.
  - `src/components/LeaveSummaryHeroCard.tsx`: Passes `ownerUserId: profile.id` and `referenceDateIso: today`.
  - `src/pages/DashboardPage.tsx`: Passes `profile.id` to `calculatePresentDaysForMonth` and `calculateLifetimeOtSummary`.
  - `src/pages/SalaryPage.tsx`: Replaced permissive `(!a.user_id || a.user_id === activeUserId)` checks with `belongsToOwner()` across `slipByMonth` and `activeMonthHasLogs`.
- **Demo Mode Isolation**: Demo records carry `user_id: DEMO_WORKER_ID` (`'worker-local-01'`). Scoping calculations by `ownerUserId` keeps Demo Mode fully functional and strictly isolated from real accounts. Tested explicitly in `Phase 3 Final B`.

---

## E. Overtime Deduplication & Split-Shift Handling

- `dedupeOvertimeRecords` sorts deterministically by `date → overtime_start_time → overtime_end_time → id` before signature deduplication, making output order-independent.
- Exact duplicate IDs and identical signatures with different IDs are dropped.
- Legitimate split-shift OT entries on the same date (e.g., `09:00–11:00` + `14:00–17:00`) are both preserved (hours summed to `5h`), while the date itself is counted only **once** for earned leave / holiday duty eligibility.
- `isOvertimeOnlyDutyForDate(otEntries, att)` ensures a general-duty attendance record on the same day correctly supersedes OT-only classification.

---

## F. Reconciled Payroll Engine & Adapter Defaults

Defined centrally in `src/utils/calculations.ts` via `MONTHLY_PAYROLL_MODES`:

- **Shared Invariants (identical across both adapters)**:
  - `dailyWageDivisor`: `30`
  - `maxPayableDailyOtHours`: `16` (preserving uncapped `recordedOtHours`)
  - `attendanceBonusMinPresentDays`: `26`
  - `attendanceBonusFallback`: `0` (eliminated unexplained hardcoded fallback bonuses)
- **Documented Intentional Context Differences**:
  - `live_dashboard_estimate` (`calculateMonthlyPayroll`, used by Dashboard & History): `grade_gross`, `zero_absence_only`, `deductAbsence: true`, uses profile `target_bonus`. Verified by existing `calculations.test.ts`.
  - `monthly_payslip_settlement` (`calculateMonthSalary`, used by SalaryPage & YearlyReport): `profile_then_grade`, `zero_absence_and_min_present` (26 days), `deductAbsence: false`, explicit `manualTargetBonus` default `0`. Verified by existing `salaryEngine.test.ts`.
- With identical explicit mode flags, `calculateMonthlyPayroll`, `calculateMonthSalary`, and `computeMonthlyPayrollCore` produce strictly identical `otAmount` and `netPay` / `netSalary`.

---

## G. Final Settlement Earned Leave Caps & Refused Leave Protection

- Adult `factory` / `road_transport` omitted cap: **`40` days** (generic `60`-day fallback removed).
- Adult `tea_plantation` / `shop` / `commercial_industrial` omitted cap: **`60` days**.
- Adolescent `factory` / `tea_plantation` omitted cap: **`60` days**.
- Adolescent `shop` / `commercial_industrial` omitted cap: **`80` days**.
- `newspaper` / `custom`: `statutoryCapDefined === false` (configurable cap).
- Formally refused leave (Sec. 117(7)) is preserved separately beyond the ordinary cap via `refusedLeaveProtectedDays` and `effectiveCapWithRefused = maxCapDays + refusedLeaveDays`.
- `FinalSettlementPage.tsx` persists and supports `leaveDivisor` values `14 | 15 | 18` and `leaveMaxCap` values `40 | 60 | 80`, dynamically showing date- and establishment-appropriate options with full EN/BN labels.

---

## H. Files Created & Modified

**Core Engines**:
- `src/utils/fridayDutyEngine.ts`
- `src/utils/leaveHolidayEngine.ts`
- `src/utils/calculations.ts`
- `src/utils/salaryEngine.ts`
- `src/utils/finalSettlementEngine.ts`

**UI Pages & Components**:
- `src/pages/LeavesPage.tsx`
- `src/components/LeaveSummaryHeroCard.tsx`
- `src/pages/DashboardPage.tsx`
- `src/pages/SalaryPage.tsx`
- `src/pages/FinalSettlementPage.tsx`

**Localization**:
- `src/i18n/en.json` (`settlement.leaveDivisor.15`, `settlement.leaveCap.80`)
- `src/i18n/bn.json` (`settlement.leaveDivisor.15`, `settlement.leaveCap.80`)

**Tests & Documentation**:
- `src/utils/payrollAudit.test.ts` (added `Phase 3 Final A` through `Phase 3 Final E` regression tests)
- `docs/PHASE3_FINAL_REMEDIATION_REPORT.md` (this report)

**Database / SQL Migrations**: **None created, none modified, none executed** (`001–012` untouched).

---

## I. Verification Results (Actual Executed Runs)

| Check | Command / Tool | Result | Notes |
|---|---|---|---|
| TypeScript Typecheck | `lint_applet` (`tsc --noEmit`) | **PASS** | Exit code 0, 0 errors |
| Production Build | `compile_applet` (Vite build) | **PASS** | `Build succeeded - the applet is compiled` |
| Unit & Regression Tests | `npx --yes tsx --test src/utils/*.test.ts` | **PASS** | `tests 214`, `suites 10`, `pass 214`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 4337.21` |
| i18n Key Parity | Node JSON key-flatten script | **PASS** | `enCount: 1227`, `bnCount: 1227`, `missingInEn: []`, `missingInBn: []` |
| Permissive Owner-Filter Scan | `grep -rnE "!\w+\.user_id\s*\|\|" src/ --exclude="*.test.ts"` | **PASS** | 0 matches |
| Live Supabase DB / RLS Test | Not executed | **NOT TESTED** | Out of scope / no live SQL run requested |
| Interactive Browser E2E | Not executed | **NOT TESTED** | Requires live browser walkthrough of edited screens |

---

## J. Bugs Found & Fixed During Final Verification

1. **Production import omission caught by `tsc --noEmit` & unit tests #92/#93**: `src/utils/leaveHolidayEngine.ts` line 1501 still referenced `isOvertimeOnlyDutyRecord` inside `classifyCalendarDay` after replacing single-entry OT maps with `isOvertimeOnlyDutyForDate`. Restored the import cleanly; both `tsc` and tests #92/#93 passed immediately.
2. **Test fixture/assertion corrections in new Phase 3 Final tests**: Fixed `HolidayEvent` property name (`event_type` + `effective_year`), corrected `countEligibleWorkedDaysForEarnedLeave` expected day count to exclude festival holiday/alt holiday/OT-only/leave-only days per BLA Sec. 117, passed positional arguments to `countCompletedHolidayAdjustments` and `countFestivalHolidayDutiesInMonth`, set `duty_type: 'general_duty'` on the Friday general-duty fixture, and asserted `attendanceBonusEarned` on `MonthlyPayrollSummary`.

---

## K. Remaining Risks & Honest Limitations

- **Gazette Verification Pending**: Bangladesh Labour Amendment `2026-04-10` adolescent factory divisor (`1:14` vs pre-amendment `1:15`) and `rmg-2026` wage schedule SRO status remain flagged pending final official gazette verification.
- **No `date_of_birth` Field**: Historical age-bracket transitions (adolescent → adult) cannot be computed automatically unless a future schema phase adds DOB explicitly.
- **Legacy `leavePolicy` Rows**: Existing rows with `earned_leave_divisor_is_custom === undefined` preserve their stored value and show a review notice rather than silently rewriting history.
- **Runtime Verification Gap**: Interactive browser testing across mobile/desktop, Light/Dark themes, and live Supabase RLS verification were not executed in this turn.

---

## L. Strict Scope & Preservation Confirmation

- ✅ No SQL created, modified, or executed (`migrations 001–012` untouched).
- ✅ No live Supabase data or RLS policies modified; locked payslip immutability preserved.
- ✅ No GitHub push or Vercel deployment executed.
- ✅ Phase 4 and Phase 5 were NOT started.
- ✅ Existing UI/UX, brand identity (`#0B0D0E`, `#39FF14`, `#FFFFFF`), Light/Dark Mode, EN/BN localization, permanent Demo Mode, and all 7 leave statuses (`draft`, `pending`, `approved`, `rejected`, `cancelled`, `taken`, `partially_taken`) preserved.
