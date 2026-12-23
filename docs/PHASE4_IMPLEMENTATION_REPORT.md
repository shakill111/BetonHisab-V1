# BetonHisab V1 — Phase 4 Implementation & Audit Report

**Phase**: 4 of 10 — Attendance, Overtime & Holiday Engine  
**Repository**: `shakill111/BetonHisab-V1`  
**Audit Environment**: Local container workspace (`/app/applet`) — `NO_GIT_REPO` (no `.git` metadata present)  
**Verdict**: **CODE-LEVEL COMPLETE — LIVE SUPABASE, TWO-ACCOUNT RLS, BROWSER E2E & GIT SHA VERIFICATION DEFERRED**

---

## A. Executive Summary

An independent code, domain-rule, and cross-screen consistency audit was performed across all Phase 4 modules (Attendance, Overtime, Weekly Off, General Duty, Alternative Holiday links, Holiday Classification Precedence, Festival Holiday Compensation under Bangladesh Labour Act Sec. 118 & 2026 amendment, atomic RPC/mutex coordination, owner scoping, History grouping, Salary summaries, Yearly Reports, and Final Settlement reconciliation).

- **11 concrete Phase 4 defects (P4-01 through P4-11)** were identified and fixed cleanly in the existing architecture without redesigning UI/UX, breaking Phase 3 closure work, weakening RLS, compromising Demo Mode (`worker-local-01`), or altering locked payslip immutability.
- **No SQL migrations were created, modified, or executed.** The repository remains at the existing 11 migration files (`20261210_001` through `20261223_012`), including Phase 3's additive persistence migration `phase3_leave_policy_persistence` (version `20261223060205`), untouched.
- **Automated Verification Result**:
  - `npx tsx --test src/utils/*.test.ts`: **239 / 239 passed** (0 failed, 0 cancelled, 0 skipped; **15 new Phase 4 tests** added in `src/utils/phase4Audit.test.ts` on top of the 224 Phase 3 baseline).
  - `npx tsc --noEmit` (`lint_applet`): **PASS (0 errors)**.
  - `vite build` / `compile_applet`: **PASS** (`built in 1.23s`, PWA precache `76 entries`).
  - EN/BN i18n parity: **1,227 / 1,227 keys** (0 missing in EN, 0 missing in BN).

---

## B. Defect Register (P4-01 through P4-11)

| ID | Severity | Area | Root Cause | Fix Applied | Status |
|---|---|---|---|---|---|
| **P4-01** | **CRITICAL** | `src/utils/calculations.ts` | `resolveOvertimeEntryPurePay` allowed `storedCalculatedAmount` to bypass the cumulative daily payable-hour cap and risk double-counting snack/night bills on capped split-shift days. | Added optional `recordedHours`; strips embedded snack/night allowances relative to `recordedHours * hourlyOtRate + rowAllowances`; prorates `historicalPureOt * (safeHours / safeRecordedHours)` when capped while preserving historical stored rates; returns `0` pure OT when `safeHours === 0`. | **FIXED (Code + Test)** |
| **P4-02** | **HIGH** | `src/utils/calculations.ts`, `src/utils/finalSettlementEngine.ts` | Absent days with lingering OT records still paid OT hours, snack/night bills, and OT-only counts in `computeMonthlyPayrollCore` and `reconcileAppDataForSettlement`; settlement also lacked the cumulative daily 16h payable-hour cap. | Both engines now skip OT rows when `attForDate?.status === 'absent'` and track cumulative `usedPayableByDate` against `DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS` while passing `recordedHours: rawHours`. | **FIXED (Code + Test)** |
| **P4-03** | **HIGH** | `src/utils/historyGrouping.ts`, `src/pages/HistoryPage.tsx` | `historyGrouping.ts` overwrote duplicate OT rows via `Map<string, OvertimeRecord>` and skipped `dedupeAttendanceByDate`; `HistoryPage.tsx` used raw `Map`/`.find()` without owner scoping or dedupe/aggregation. | Replaced with `dedupeAttendanceByDate` + `groupOvertimeByDate`, added optional `ownerUserId`, `profile`, `maxPayableDailyOtHours`, suppressed absent-day OT, preserved backward-compatible `ot` alongside `otEntries`/`recordedOtHours`/`payableOtHours`, and updated `monthRecords`, `monthlyGroups`, `inspectedSummary`, and calendar grid. | **FIXED (Code + Test)** |
| **P4-04** | **HIGH** | `src/context/AppContext.tsx` | `deleteDayLog` used mutex key `daylog-delete:${date}` while `markQuickAttendance`, `upsertOvertimeOnly`, and `upsertAttendanceAndOt` used `daylog:${date}`, permitting concurrent save+delete races on the same date. | Unified `deleteDayLog` to `runExclusive(\`daylog:${date}\`, ...)`. | **FIXED (Code + Static Test)** |
| **P4-05** | **HIGH** | `src/context/AppContext.tsx` | Local state lookups, updates, and deletes in `markQuickAttendance`, `upsertOvertimeOnly`, `deleteDayLog`, and `upsertAttendanceAndOt` matched `date` without `belongsToOwner(row.user_id, userId)`. | Imported `belongsToOwner` and guarded all attendance/overtime local state lookups, updates, fallback reconciliations, and deletes with `belongsToOwner(row.user_id, userId)`. | **FIXED (Code + Static Test)** |
| **P4-06** | **MEDIUM** | `src/utils/fridayDutyEngine.ts` | `isOvertimeOnlyDutyRecord`/`isOvertimeOnlyDutyForDate` could classify absent days as OT-only; `calculateTimeRangeDuration` accepted zero-length ranges (`startTime === endTime`); `buildAlternativeHolidayLinks` silently overwrote duplicate holiday links and lacked `ownerUserId`; validators lacked `ownerUserId`. | Absent/existing attendance now always returns `false` for OT-only classification; `rawMinutes <= 0` returns `{ isValid: false, hours: 0 }`; `buildAlternativeHolidayLinks` accepts `ownerUserId`, dedupes attendance, and returns `conflicts`; validators pass `ownerUserId` to dedupe helpers. | **FIXED (Code + Test)** |
| **P4-07** | **MEDIUM** | `src/components/DailyLogBottomSheet.tsx` | Unscoped `.find()` lookups, missing `leavePolicy.weekly_off_day`/`ownerUserId` deps in `hydrateForDate`, omitted `ownerUserId` in validator/link calls, and `dutyType: 'normal'` sent when `status === 'holiday_duty'`. | Added `ownerUserId = user?.id ?? profile.id`, used `dedupeAttendanceByDate`/`groupOvertimeByDate`, updated `hydrateForDate` deps, passed `ownerUserId` to link/validator helpers, and sent `dutyType: activeChoiceMeta.status === 'holiday_duty' ? 'holiday_duty' : 'normal'`. | **FIXED (Code + Static Test)** |
| **P4-08** | **MEDIUM** | `src/utils/leaveHolidayEngine.ts` | `classifyCalendarDay` checked `government_holiday` before `festival_holiday` and did not accept `otEntries` or enforce absent precedence ahead of lingering OT. | Accepted optional `otEntries`, switched to `isOvertimeOnlyDutyForDate`, moved `att?.status === 'absent'` above OT-only check, moved `festival_holiday` ahead of `government_holiday`, and removed unused `isOvertimeOnlyDutyRecord` import. | **FIXED (Code + Test)** |
| **P4-09** | **MEDIUM** | `src/utils/calculations.ts`, `src/utils/salaryEngine.ts` | BLA Sec. 118(3) festival holiday entitlements (1 substitute off-day + 2 days compensatory wages) were not explicitly exposed separately from the legacy 1-day `holidayDutyBonus`. | Added separate non-double-counted breakdown fields (`festivalHolidaySubstituteHolidaysEarned`, `festivalHolidayCompensatoryWageDays`, `festivalHolidayCompensatoryWageEstimate`) on `MonthlyPayrollSummary` and `CalculatedMonthSalary` while preserving legacy `holidayDutyBonus` inside `netSalary`/`netPay` untouched. | **FIXED (Code + Test)** |
| **P4-10** | **LOW/MEDIUM** | `src/utils/salaryEngine.ts`, `src/pages/SalaryPage.tsx`, `src/utils/yearlyReportEngine.ts`, `src/pages/ReportsPage.tsx` | Custom `leavePolicy.weekly_off_day` was passed on Dashboard/History/Leaves/Settlement but omitted on Salary list/detail and Yearly Reports. | Threaded optional `weeklyOffDay` through `buildPaySlipMonthSummaries` and `buildYearlyReportData`, and passed `leavePolicy.weekly_off_day` from `SalaryPage.tsx` and `ReportsPage.tsx`. | **FIXED (Code + Test)** |
| **P4-11** | **LOW** | `src/context/AppContext.tsx` | `savePaySlip` passed unfiltered `curState.paySlips` to `canSavePaySlipForMonth`. | Filtered `curState.paySlips` with `belongsToOwner(p.user_id, userId)` prior to the lock check. | **FIXED (Code + Static Test)** |

---

## C. Implementation & Transparency Note on Pre-Existing Test Alignment

- **`src/utils/payrollAudit.test.ts` (line 653)**: A legacy Phase 1/2 test (`finalSettlementEngine defaults to 18-day adult factory divisor...`) paired an attendance row `{ date: '2026-03-06', status: 'absent' }` with an overtime row `{ date: '2026-03-06', hours: 6, duty_type: 'overtime_duty' }` and previously expected `totalOtHours === 10` (counting 6h OT on an absent day + 4h canonical OT-only duty on `2026-03-13` with no attendance row). That contradicted `calculateDailyEarningBreakdown` and Postgres atomic RPCs (`rpc_mark_quick_attendance`, `rpc_upsert_attendance_and_ot`), which suppress/delete OT on absent days. Per P4-02/P4-06, expected `totalOtHours` was updated from `10` to `4` with an inline explanation. `presentDays === 1` and `loggedWorkingDays === 1` remained unchanged.
- **Intentional Live-Projection vs Payslip Bonus Difference**: `DashboardPage` calls `calculateMonthlyPayroll` with default `attendanceBonusMode: 'zero_absence'`, whereas `SalaryPage` / `ReportsPage` call `calculateMonthSalary` with `attendanceBonusMode: 'zero_absence_and_min_present'` (26+ present days). All shared components (`otHours`, `otAmount`, `allowances`, `holidayDutyBonus`, festival breakdown fields) match exactly across screens; on sparse months (<26 present days with 0 absences), the only delta equals `attendanceBonusEarned`.

---

## D. Attendance, Overtime & Holiday Rule Matrix

| Rule / Scenario | Canonical Behavior Verified | Legal / Source Basis |
|---|---|---|
| Daily OT cap (`DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS = 16`) | Application/payability guardrail matching DB `CHECK (hours <= 16)`. **Explicitly NOT a BLA statutory limit.** | BLA Sec. 100/102/108: 8h normal / 10h max daily inclusive of OT; 48h normal / 60h max weekly; 2× basic+DA hourly OT rate. |
| Absent day + lingering OT | Pays `0` OT hours, `0` snack/night bills, `0` OT-only duty days across payroll, salary, history, and settlement. Calendar classifies as `absent`. | Internal integrity + Postgres RPCs `rpc_mark_quick_attendance` & `rpc_upsert_attendance_and_ot`. |
| Split-shift / duplicate OT rows | Read/aggregation engines defensively group via `groupOvertimeByDate`, cap cumulatively at 16h/day, preserve historical stored OT rate proportionally, and never double-count allowances. | Phase 3/4 defensive read integrity. |
| Festival holiday entitlement & duty | 13 paid festival holidays/year; working on a festival holiday yields **1 substitute/alternative holiday + 2 days' compensatory wages**, exposed separately (`festivalHolidaySubstituteHolidaysEarned`, `festivalHolidayCompensatoryWageDays`, `festivalHolidayCompensatoryWageEstimate`) without double-counting legacy `holidayDutyBonus`. | BLA Sec. 118(1) & 118(3) (2025/2026 Amendment); matches `src/data/infoHubData.ts` and EN/BN i18n. |
| Holiday precedence (`classifyCalendarDay`) | `general_duty` → `absent` → `overtime_only_duty` → `present` → `friday_duty_legacy` → `holiday_duty_legacy` → `alternative_holiday` (linked) → `compensatory_weekly_holiday` → `alternative_holiday` (event) → `festival_holiday` → `government_holiday` → `factory_declared_holiday` → active leave → `weekly_off_override` → configured `weeklyOffDay` → `none`. Cancelled holidays excluded. | Internal canonical precedence + BLA Sec. 118 alignment. |
| General Duty / Alt Holiday link | Owner-scoped via `belongsToOwner`, deduped via `dedupeAttendanceByDate`, duplicate alt-holiday collisions surfaced in `conflicts` instead of silently overwritten. | Phase 4 P4-06 / P4-07. |
| Holiday duty `duty_type` | `DailyLogBottomSheet` sends `dutyType: 'holiday_duty'` when `status === 'holiday_duty'`, matching `markQuickAttendance` and DB constraints. | Phase 4 P4-07. |
| Time-range duration | Zero-length range (`startTime === endTime`) rejected (`isValid: false, hours: 0`); overnight shifts (`22:00 → 02:00`) handled with break deduction. | Phase 4 P4-06. |
| Custom `weekly_off_day` | Consistently respected across Dashboard, History, Leaves, Salary list/detail, Yearly Reports, and Final Settlement. | Phase 4 P4-10. |
| Locked payslips | Immutable across summaries, detail, yearly report, and `savePaySlip` (owner-scoped lock check). | Preserved Phase 2/3 invariant. |
| Demo Mode (`worker-local-01`) | Fully isolated locally; zero Supabase mutations; strictly excluded from real owner rows via `belongsToOwner`. | Preserved non-negotiable invariant. |

---

## E. OT Data-Model Decision (Section 4C)

- **Selected Model**: **Model A — Canonical 1 persisted OT record per `(user_id, date)`**.
- **Rationale**:
  1. Matches live Postgres `UNIQUE (user_id, date)` in `supabase/migrations/20261210_004_attendance_overtime_and_payslips.sql:28` and `CHECK (hours >= 0 and hours <= 16)`.
  2. Matches all atomic RPCs in `supabase/migrations/20261221_011_phase2_atomic_mutation_rpcs.sql`.
  3. Matches `AppContext.tsx` `onConflict: 'user_id,date'` and `DailyLogBottomSheet.tsx` UX.
  4. Read/aggregation engines defensively handle legacy/multi-entry/in-memory split-shift rows via `groupOvertimeByDate` and cumulative daily capping without requiring destructive schema changes.
- **No `DROP CONSTRAINT` or schema migration needed.**

---

## F. Database & SQL Changes

- **New SQL files created**: **0 (NONE)**
- **Existing SQL migrations modified**: **0 (NONE)**
- **Live SQL executed**: **0 (NONE)**
- **Migration count verified**: `11` files in `supabase/migrations/`.
- **Phase 3 baseline preserved**: `phase3_leave_policy_persistence` (version `20261223060205`) untouched.

---

## G. Exact Automated Verification Evidence

| Check | Command / Tool | Exact Result |
|---|---|---|
| Full Unit & Regression Tests | `npx tsx --test src/utils/*.test.ts` | **PASS — 239 tests, 10 suites, 239 pass, 0 fail, 0 cancelled, 0 skipped** (`duration_ms 4067.47`) |
| TypeScript Check | `npx tsc --noEmit` (`lint_applet`) | **PASS — exit 0, 0 errors** |
| Production Vite Build | `npm run build` / `compile_applet` | **PASS — built in 1.23s, PWA precache 76 entries (3810.26 KiB)** |
| EN/BN i18n Parity | Node key-flattening diff on `src/i18n/{en,bn}.json` | **PASS — 1,227 EN / 1,227 BN, 0 missing in EN, 0 missing in BN** |
| Static Migration & Mutex Checks | `ls -1 supabase/migrations/*.sql \| wc -l` + `grep daylog-delete:` | **PASS — 11 migrations, 0 `daylog-delete:` in `AppContext.tsx`, 0 `DROP CONSTRAINT` in `src/` or migrations** |

---

## H. Deferred Verification (Cannot Be Executed in Local Container)

The following items are honestly marked **DEFERRED** (not claimed as `PASS`):

1. **Live Supabase persistence & RPC round-trips** (no live Supabase credentials in container).
2. **Two-account live RLS isolation verification** across `attendance`, `overtime`, `pay_slips`, `holiday_events`, and `leave_requests`.
3. **Interactive browser E2E testing** (light/dark mode, Bangla/English switching, swipe/hold-to-unlock History calendar, concurrent save+delete UI flow, DailyLogBottomSheet holiday duty saving, Demo Mode local persistence across reload).
4. **Git branch / commit SHA / PR verification** (`NO_GIT_REPO` — no `.git` directory exists in `/app/applet`).

---

## I. Phase Boundary Confirmation

- **Phase 4 scope only**: Attendance, Overtime, Weekly Off, General Duty, Alternative Holidays, Holiday Precedence, BLA Sec. 118 festival holiday breakdown, mutex/owner scoping, and cross-screen parity.
- **No Phase 5–10 features started.**
- **No production deploys, GitHub pushes, or live database changes performed.**
