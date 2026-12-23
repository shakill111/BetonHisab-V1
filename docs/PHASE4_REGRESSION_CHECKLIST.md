# BetonHisab V1 — Phase 4 Regression Checklist

Use this checklist for automated regression tracking and manual live-environment sign-off before promoting Phase 4.

## 1. Automated Code & Calculation Checks (Verified in Container)

- [x] **P4-01**: `resolveOvertimeEntryPurePay` prorates `storedCalculatedAmount` under daily cap without double-counting snack/night allowances; preserves historical stored rate; returns `0` pure OT when `cappedHours === 0`.
- [x] **P4-01**: `calculateMonthlyPayroll` caps cumulative split-shift OT at `DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS` (16h guardrail) even when `calculated_amount` is pre-populated.
- [x] **P4-02**: Absent day with lingering OT yields `0` OT hours, `0` snack/night bills, and `0` OT-only duty days in `calculateMonthlyPayroll`, `calculateMonthSalary`, `buildMonthlyGroupedHistory`, and `reconcileAppDataForSettlement`.
- [x] **P4-02**: `reconcileAppDataForSettlement` enforces cumulative daily 16h payable cap on split-shift OT while preserving recorded lifetime hours.
- [x] **P4-03**: `buildMonthlyGroupedHistory` dedupes attendance by timestamp, aggregates split-shift OT entries, excludes foreign `user_id` rows, suppresses absent-day OT, and exposes `otEntries`, `recordedOtHours`, and `payableOtHours`.
- [x] **P4-03**: `HistoryPage.tsx` uses `dedupeAttendanceByDate` + `groupOvertimeByDate` across `monthRecords`, `monthlyGroups`, `inspectedSummary`, and calendar cells.
- [x] **P4-04**: `AppContext.tsx` `deleteDayLog` shares the `daylog:${date}` mutex key with `markQuickAttendance`, `upsertOvertimeOnly`, and `upsertAttendanceAndOt` (`daylog-delete:` removed).
- [x] **P4-05**: `AppContext.tsx` guards local attendance/overtime lookups, updates, fallback reconciliations, and deletes with `belongsToOwner(row.user_id, userId)`.
- [x] **P4-06**: `isOvertimeOnlyDutyRecord` and `isOvertimeOnlyDutyForDate` return `false` whenever any attendance row exists (including `absent`).
- [x] **P4-06**: `calculateTimeRangeDuration` rejects zero-length ranges (`08:00` → `08:00`) and computes overnight ranges (`22:00` → `02:00`) with break deduction accurately.
- [x] **P4-06**: `buildAlternativeHolidayLinks`, `validateGeneralDutyInput`, and `checkOvertimeDutyConflict` enforce `ownerUserId` scoping and report duplicate alt-holiday `conflicts`.
- [x] **P4-07**: `DailyLogBottomSheet.tsx` scopes lookups/validators with `ownerUserId`, includes `leavePolicy.weekly_off_day` & `ownerUserId` in `hydrateForDate` deps, and sends `dutyType: 'holiday_duty'` when `status === 'holiday_duty'`.
- [x] **P4-08**: `classifyCalendarDay` prioritizes `absent` over lingering OT, `festival_holiday` over overlapping `government_holiday`, excludes `cancelled` holiday events, and honors `weekly_off_override`.
- [x] **P4-09**: `calculations.ts` and `salaryEngine.ts` expose `festivalHolidaySubstituteHolidaysEarned` (1/day), `festivalHolidayCompensatoryWageDays` (2/day), and `festivalHolidayCompensatoryWageEstimate` separately without double-counting legacy `holidayDutyBonus`.
- [x] **P4-10**: Custom `weeklyOffDay` threaded through `salaryEngine.ts` (`buildPaySlipMonthSummaries`), `SalaryPage.tsx`, `yearlyReportEngine.ts`, and `ReportsPage.tsx`.
- [x] **P4-11**: `AppContext.tsx` `savePaySlip` filters `curState.paySlips` by `belongsToOwner(p.user_id, userId)` before calling `canSavePaySlipForMonth`.
- [x] **P4-12 (Tests A–J)**: Historical OT rate + Snack/Night allowance reconciliation fixed for canonical combined storage format (`1140 -> 1000 + 140`, NOT `1280`), daily cap proration, zero-payable-hour guard, invalid-amount fallback, Model A consistency, and 6-engine parity all pass.
- [x] **P4-13 (Snapshot Metadata & Deterministic Precedence)**: Added `hourly_ot_rate`, `allowance_pay`, and `calculated_amount_includes_allowances` across `OvertimeRecord`, `AppContext.tsx` (RPCs, 2-step legacy fallbacks, reconciliation, state, hydration normalization), demo seeds, and all 6 `resolveOvertimeEntryPurePay()` call sites; removed current-rate pure-OT heuristic (`matchesPureCurrent` / `matchesCombinedCurrent`); tagged legacy pure-OT-only fixtures explicitly without changing expected monetary values.
- [x] **P4-13 (Tests 1–17)**: All 17 new unit, integration, profile-rate-change immutability, demo seed, migration 013 static security/ACL (including `service_role` + `authenticated` EXECUTE preservation, `PUBLIC`/`anon` revoke, old/new exact signatures, no RLS/unrelated grant changes), and AppContext write-path checks PASS.
- [x] **P4-13 (Migration 013 ACL Correction)**: Both recreated RPCs explicitly preserve `postgres` owner execution, `authenticated` EXECUTE, and `service_role` EXECUTE while revoking `PUBLIC` and `anon`.
- [x] **Parity**: Shared OT/bill/holiday fields match identically across Dashboard payroll, Salary summary/detail, Yearly Reports, History, and Settlement; locked payslips remain immutable; Demo Mode (`worker-local-01`) stays strictly isolated.
- [x] **Suite**: `npx tsx --test src/utils/*.test.ts` — **266/266 PASS, 0 FAIL, 0 SKIPPED**.
- [x] **Types & Build**: `npx tsc --noEmit` (`lint_applet`) PASS; `compile_applet` PASS.
- [x] **i18n**: EN/BN key parity **1,227 / 1,227** (0 missing keys).
- [x] **SQL Safety**: **1** additive, idempotent SQL migration created (`supabase/migrations/20261223_013_phase4_overtime_rate_allowance_metadata.sql`), **0** modified historical migrations (`12` total), **0** data rewrites, **0** RLS/unrelated grant changes, **0** live SQL executed.

## 2. Manual / Live-Environment Checks (DEFERRED)

- [ ] **Apply Migration 013 on Live Supabase**: Manually run `supabase/migrations/20261223_013_phase4_overtime_rate_allowance_metadata.sql` in Supabase SQL Editor and confirm new columns, CHECK constraints, 15-arg / 20-arg RPC signatures, and final ACLs (`postgres`, `authenticated`, `service_role` EXECUTE; no `PUBLIC`/`anon` EXECUTE) with zero overload ambiguity.

- [ ] **Live Supabase RPCs**: Verify `rpc_mark_quick_attendance`, `rpc_upsert_overtime_only`, `rpc_upsert_attendance_and_ot`, and `rpc_delete_day_log` execute atomically on a real authenticated account (including `absent` deleting OT and `holiday_duty` storing `duty_type = 'holiday_duty'`).
- [ ] **Two-Account RLS Isolation**: Confirm Account A cannot read, edit, delete, or save over Account B's attendance, overtime, holiday events, or payslips.
- [ ] **Browser E2E — Save/Delete Race**: Rapidly save and delete the same date in `DailyLogBottomSheet` / `HistoryPage` and verify no stale ghost row reappears.
- [ ] **Browser E2E — Holiday & Weekly Off UI**: Switch `weekly_off_day` to Thursday (4), verify Dashboard, History calendar, Salary list/detail, Reports, and Final Settlement all reflect Thursday off consistently in both EN/BN and Light/Dark themes.
- [ ] **Browser E2E — Festival Holiday Overlap**: Create overlapping `festival_holiday` and `government_holiday` on the same date; verify History calendar and inspector show `festival_holiday`.
- [ ] **Browser E2E — Demo Mode Persistence**: Enter Demo Mode, log attendance/OT/holiday duty, reload browser, confirm zero network calls to Supabase and local state persists cleanly.
- [ ] **Git Promotion**: Commit/merge on target branch in GitHub and record final commit SHA.
