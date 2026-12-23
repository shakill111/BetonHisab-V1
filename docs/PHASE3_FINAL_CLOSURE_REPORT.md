# BETONHISAB V1 — PHASE 3 FINAL CLOSURE REPORT

**Status Verdict:** **`PHASE 3 — NOT COMPLETE`**  
**Date:** 2026-12-22  
**Scope:** Complete Phase 3 Final Closure — One-Pass Full Remediation, D-04 Persistence Integration, Tri-State Provenance Hardening, Cross-Screen Consistency, and Automated Verification.

---

## 1. Executive Summary

This final closure pass independently audited the current BetonHisab V1 workspace (without trusting prior `PASS` / `IMPLEMENTED` reports), wired the application-side **D-04** persistence fields into `AppContext.tsx`, verified **D-01 through D-10**, and discovered and fixed **three additional root-cause defects (D-11, D-12, D-13)** affecting tri-state policy provenance, `LeavesPage` hydration/age-category validation, and `FinalSettlementPage` legacy divisor preservation.

- **All 13 code-level defects (D-01 through D-13)** are now resolved in application code.
- **Automated verification passed cleanly:** `224/224` unit & regression tests across `10` suites, `tsc --noEmit` (`0` errors), Vite production build (`PASS`), EN/BN i18n parity (`1,227 / 1,227`), and static ownership/cap grep checks (`clean`).
- **Why the honest verdict remains `PHASE 3 — NOT COMPLETE`:**
  1. Interactive **browser E2E** flows could **not** be executed in this container.
  2. **Live Supabase persistence, logout/login restore, cross-device sync, and 2-account RLS isolation tests** could **not** be executed in this container (no live Supabase credentials).
  3. **Git branch/commit SHA verification and PR merge confirmation** (`phase3-d04-leave-policy-persistence` -> `main`) could **not** be executed in this container (`NO_GIT_REPO` — no `.git` directory).
- **Zero SQL files** were created, modified, or executed in this pass.

---

## 2. Scope & Non-Negotiable Rules Compliance

| Rule | Status | Notes |
| --- | --- | --- |
| Preserve UI, UX, navigation, themes, i18n, Demo Mode | PASS | Zero redesign; Demo Mode remains isolated (`worker-local-01`). |
| No duplicate calculation engines or helpers | PASS | Extended existing engines (`leaveHolidayEngine.ts`, `finalSettlementEngine.ts`, `calculations.ts`, `fridayDutyEngine.ts`). |
| No unsupported legal formulas / invented defaults | PASS | Removed generic `40`-day fallback for `newspaper`, `custom`, and `adolescent` + `road_transport`. |
| Do not silently overwrite custom or legacy policies | PASS | Tri-state `true \| false \| null \| undefined` provenance preserved end-to-end across types, normalizer, resolver, balances, `LeavesPage`, and `FinalSettlementPage`. |
| Preserve locked payslip immutability | PASS | Verified locked slips never recalculated or double-counted on deduction fallback (D-09). |
| Preserve strict per-user data isolation | PASS | Unified `belongsToOwner` across engines and UI callers; `notificationEngine.ts:53` uses strict equality `===`. |
| No SQL migrations created/modified/executed | PASS | Zero `.sql` files touched; no duplicate created for external `phase3_leave_policy_persistence` migration. |
| No live Supabase, RLS, GitHub push, or Vercel deploy | PASS | None executed. |
| No Phase 4 / Phase 5 work | PASS | Strictly scoped to Phase 3 closure. |
| Existing tests never weakened or deleted | PASS | Only appended 10 new tests total across closure passes (214 -> 221 -> 224). |

---

## 3. Environment & Verification Limitations (Honest Disclosure)

1. **No `.git` directory (`NO_GIT_REPO`):** `ls -la .git` returned `ls: cannot access '.git': No such file or directory`. Exact branch name and commit SHA cannot be verified from this container, and no diff against `phase3-d04-leave-policy-persistence` or `main` can be computed locally.
2. **No live Supabase credentials:** `.env.example` holds empty Supabase URL/key placeholders. No live queries, upserts, re-auth reloads, cross-device checks, or 2-account RLS tests were run.
3. **No interactive browser E2E:** Real browser interaction flows were **not** executed in this container. All verification consists of static analysis, TypeScript checking, Vite production build, EN/BN parity checking, and Node.js unit/regression tests.
4. **External migration snapshot gap:** The workspace contains 11 migration files (`20261210_001` through `20261223_012`). The additive migration `phase3_leave_policy_persistence` resides on the external GitHub review branch `phase3-d04-leave-policy-persistence` (already applied to the connected Supabase DB per coordinator context). No duplicate SQL file was created here.

---

## 4. Complete Defect Register (D-01 to D-13)

| ID | Severity | Status | Root Cause | Affected Files / Key Lines | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| **D-01** | CRITICAL | **FIXED** | Earned Leave did not segment worked dates across the `2026-04-10` adolescent factory amendment boundary (`1:15` pre vs `1:14` on/after). | `src/utils/leaveHolidayEngine.ts`, `src/utils/finalSettlementEngine.ts`, `src/pages/LeavesPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Added `collectEligibleWorkedDatesForEarnedLeave` and `calculateSegmentedEarnedLeaveAccrual` combining fractional accruals before flooring (`Math.floor(pre + post + 1e-9)`). Wired across leave balances, `LeavesPage`, `reconcileAppDataForSettlement`, and `FinalSettlementPage`. |
| **D-02** | HIGH | **FIXED** | Undefined statutory EL caps (`newspaper`, `custom`, `adolescent` + `road_transport`) silently fell back to an invented `40`-day cap; `finalSettlementEngine.ts` omitted `ageCategory`. | `src/utils/leaveHolidayEngine.ts:378,417-421,460`, `src/utils/finalSettlementEngine.ts`, `src/pages/LeavesPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Added `getStatutoryEarnedLeaveCapOrNull` returning `null` when undefined. Propagated nullable caps through authoritative EL, balance engine, settlement engine, `LeavesPage` (`∞` display), and `FinalSettlementPage`. |
| **D-03** | HIGH | **FIXED** | `calculateFinalSettlement` hard-clamped `unavailedEarnedLeaveDays` with `Math.min(120, ...)`, truncating valid cap + formally refused leave balances above 120 days. | `src/utils/finalSettlementEngine.ts` (`calculateFinalSettlement`) | Removed `Math.min(120, ...)` hard clamp while preserving finite non-negative sanitization. |
| **D-04** | HIGH | **CODE COMPLETE** *(Live DB/Merge/E2E Pending)* | `AppContext.tsx` `updateLeavePolicy()` did not persist `worker_age_category`, `earned_leave_divisor_is_custom`, or `earned_leave_max_cap_is_custom` to `public.leave_policy_settings`. | `src/context/AppContext.tsx:771,927,3809-3838+` | Persisted all three fields in `.upsert(..., { onConflict: 'user_id' })` using tri-state `normalizeTriState` (`true \| false \| null`), clamping `earned_leave_divisor` (`1..60`) and `earned_leave_max_cap` (`1..366`) to satisfy Postgres `CHECK` constraints. Confirmed `loadSessionData` uses `select('*')` -> `normalizeLoadedLeavePolicy`. Demo Mode (`worker-local-01`) skips Supabase writes via `canMutateSupabaseForUser`. |
| **D-05** | HIGH | **FIXED** | `mergeHydratedProfile` hardcoded `wage_schedule_id: 'rmg-2026'`, overwriting persisted `'rmg-2023'`. | `src/utils/profileHydrationHelpers.ts` | Resolved `'rmg-2023' \| 'rmg-2026'` from layers honoring `dbIsStaleOrUnsynced`. |
| **D-06** | HIGH | **FIXED** | Owner-isolation gaps allowed empty/whitespace or foreign `user_id` rows into calculations/views/validators. | `src/utils/fridayDutyEngine.ts`, `src/utils/leaveHolidayEngine.ts`, `src/utils/calculations.ts`, `src/utils/yearlyReportEngine.ts`, `src/utils/finalSettlementEngine.ts`, `src/pages/DashboardPage.tsx`, `src/components/LeaveSummaryHeroCard.tsx`, `src/pages/LeavesPage.tsx`, `src/pages/HistoryPage.tsx`, `src/pages/FinalSettlementPage.tsx` | Unified strict `belongsToOwner(record.user_id, ownerUserId)` across all verified engines and UI callers; restored missing `belongsToOwner` import in `yearlyReportEngine.ts`. |
| **D-07** | HIGH | **FIXED** | `computeMonthlyPayrollCore` applied `maxPayableDailyOtHours` (`16h`) per OT record instead of cumulatively per calendar date across split-shift entries. | `src/utils/calculations.ts` | Tracked `usedPayableHoursByDate` per ISO date while preserving full `recordedOtHours` (`totalOtHours`) and snack/night bills. |
| **D-08** | MEDIUM/HIGH | **FIXED** | `DashboardPage` `salaryNetAdjustments` omitted `- payroll.unpaidLeaveDeduction`, breaking Card 3 net reconciliation when LWP > 0. | `src/pages/DashboardPage.tsx` | Subtracted `payroll.unpaidLeaveDeduction` from `salaryNetAdjustments`; breakdown sums to `payroll.netSalary`. |
| **D-09** | MEDIUM | **FIXED** | `SalaryPage` locked payslip fallback ignored `saved.other_deduction` when `advance_deduction` was undefined. | `src/pages/SalaryPage.tsx` | Updated fallback to `adv = saved.advance_deduction ?? Math.max(0, roundCurrency((saved.deductions ?? 0) - oth))`. |
| **D-10** | MEDIUM | **FIXED** | `FinalSettlementPage` did not pass `leaveAdjustments` (`refused_leave_adjustment`) or policy metadata into `reconcileAppDataForSettlement` / Step 3 EL calculations. | `src/utils/finalSettlementEngine.ts`, `src/pages/FinalSettlementPage.tsx` | Extended `reconcileAppDataForSettlement` with owner-isolated `refusedLeaveDays` and `segmentedAccrual`, wired into init, auto-sync, preview, and manual sync handlers. |
| **D-11** | HIGH | **FIXED** *(New in final pass)* | Tri-state `boolean \| null` provenance was missing in `LeavePolicySettings`, `normalizeLoadedLeavePolicy` overwrote cap with `40` for undefined statutory caps when `is_custom === false`, `resolveEffectiveLeaveRules` used numeric fallback instead of nullable cap, and `computeAllLeaveBalances` dropped legacy `null`/`undefined` divisors. | `src/types/rmg.ts:294-310`, `src/utils/leaveHolidayEngine.ts:478-505,629-650,1371-1391` | Widened `earned_leave_divisor_is_custom` and `earned_leave_max_cap_is_custom` to `boolean \| null`. Preserved `true \| false \| null \| undefined` in `normalizeLoadedLeavePolicy` (only overwrites cap when `getStatutoryEarnedLeaveCapOrNull !== null`). Updated `resolveEffectiveLeaveRules` to use `statutoryCapOrNull ?? 0` (`0` = uncapped). Preserved legacy `null`/`undefined` divisors in `computeAllLeaveBalances`. |
| **D-12** | MEDIUM/HIGH | **FIXED** *(New in final pass)* | `LeavesPage.tsx` never re-synced policy draft form state when `leavePolicy` hydrated from Supabase (stale defaults risk overwriting DB on Save), omitted `policyAgeCategory` in `isStatutoryEarnedLeaveCapDefined(policyEst)` check, and only treated `undefined` (not `null`) as legacy divisor provenance. | `src/pages/LeavesPage.tsx:256-290,389-413,450-454,770-775,1633` | Widened draft flag types to `boolean \| null \| undefined`, added `React.useEffect` syncing policy draft state on `leavePolicy` updates, checked `=== null \|\| === undefined` for legacy divisor detection, and passed `policyAgeCategory` at line `1633`. |
| **D-13** | MEDIUM | **FIXED** *(New in final pass)* | `FinalSettlementPage.tsx` treated legacy `earned_leave_divisor_is_custom === null \| undefined` as statutory default rather than preserving stored legacy divisors. | `src/pages/FinalSettlementPage.tsx:280-298,438-476,521-556,570-588` | Updated `customElDivisor` guard to `!== false && > 0` and segmented override guard to `=== false`, preserving legacy stored divisors when provenance is `null` or `undefined`. |

---

## 5. Phase 3 Persistence Field Matrix (`LeavePolicySettings`)

| Field | TS Type (`src/types/rmg.ts`) | Default (`leaveHolidayEngine.ts`) | Local / Session State | Supabase Save (`AppContext.tsx`) | Supabase Hydration (`loadSessionData`) | Refresh / Logout-Login / Cross-Device (Live) | Demo Mode (`worker-local-01`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `establishment_type` | `EstablishmentType` | `'factory'` | Yes (`leavePolicy` + `LeavesPage` draft) | Yes (`.upsert`) | Yes (`select('*')` -> `normalizeLoadedLeavePolicy`) | **NOT RUN** (no live DB) | Local-only (Supabase skipped) |
| `worker_age_category` | `WorkerAgeCategory \| undefined` | `'adult'` | Yes | **Yes (D-04)** | Yes (`'adolescent'` or `'adult'`) | **NOT RUN** (no live DB) | Local-only |
| `weekly_off_day` | `number` (`0..6`) | `5` (Friday) | Yes | Yes | Yes | **NOT RUN** (no live DB) | Local-only |
| `earned_leave_divisor` | `number` | `18` | Yes | Yes (clamped `1..60`) | Yes | **NOT RUN** (no live DB) | Local-only |
| `earned_leave_max_cap` | `number` | `40` | Yes | Yes (clamped `1..366`) | Yes | **NOT RUN** (no live DB) | Local-only |
| `earned_leave_divisor_is_custom` | `boolean \| null \| undefined` | `false` | Yes (tri-state preserved) | **Yes (D-04, `true \| false \| null`)** | Yes (`normalizeTriState`) | **NOT RUN** (no live DB) | Local-only |
| `earned_leave_max_cap_is_custom` | `boolean \| null \| undefined` | `false` | Yes (tri-state preserved) | **Yes (D-04, `true \| false \| null`)** | Yes (`normalizeTriState`) | **NOT RUN** (no live DB) | Local-only |
| `maternity_entitlement_days` | `number` | `120` | Yes | Yes | Yes | **NOT RUN** (no live DB) | Local-only |
| `festival_holiday_entitlement_days` | `number` | `13` | Yes | Yes | Yes | **NOT RUN** (no live DB) | Local-only |
| `reserve_pending_balance` | `boolean` | `false` | Yes | Yes | Yes | **NOT RUN** (no live DB) | Local-only |
| `allow_intentional_overlap` | `boolean` | `false` | Yes | Yes | Yes | **NOT RUN** (no live DB) | Local-only |
| `updated_at` | `string \| undefined` | omitted / trigger | Yes | DB trigger `trg_leave_policy_settings_updated_at` | Yes | **NOT RUN** (no live DB) | Local-only |

---

## 6. Supabase Schema Compatibility

Verified against `supabase/migrations/20261218_009_leave_and_holiday_management.sql:290-304`:
- `earned_leave_divisor integer not null default 18 check (earned_leave_divisor >= 1 and earned_leave_divisor <= 60)`
- `earned_leave_max_cap integer not null default 40 check (earned_leave_max_cap >= 1 and earned_leave_max_cap <= 366)`
- Because `earned_leave_max_cap` is `integer not null` with `CHECK (1..366)` in Postgres, `updateLeavePolicy` always persists a valid clamped integer in `1..366`. When `earned_leave_max_cap_is_custom === false` and `getStatutoryEarnedLeaveCapOrNull(est, ageCategory) === null`, calculation engines interpret the policy as **uncapped** (`null` / `0` in `LeaveCategoryRule.max_accumulation`) rather than inventing a `40`-day cap.
- Tri-state flags preserve exact provenance: `true` = explicit user custom override, `false` = follow statutory defaults, `null`/`undefined` = legacy/unknown (never coerced to `false`).
- **Migrations present in this workspace snapshot (11 files):**
  `20261210_001` through `20261210_005`, `20261210_007`, `20261212_008`, `20261218_009`, `20261221_010`, `20261221_011`, `20261223_012`.
  - Additive migration `phase3_leave_policy_persistence` (adding `worker_age_category`, `earned_leave_divisor_is_custom`, `earned_leave_max_cap_is_custom`) resides on external GitHub branch `phase3-d04-leave-policy-persistence`. **No duplicate SQL file was created or executed in this workspace.**

---

## 7. Earned Leave — Legal & Segmented Accrual Matrix

| Establishment | Age Category | Statutory Divisor | Pre-`2026-04-10` | On/After `2026-04-10` | Ordinary Cap (`getStatutoryEarnedLeaveCapOrNull`) | `isStatutoryEarnedLeaveCapDefined` |
| --- | --- | --- | --- | --- | --- | --- |
| `factory` | `adult` | `1:18` | `1:18` | `1:18` | `40` | `true` |
| `road_transport` | `adult` | `1:18` | `1:18` | `1:18` | `40` | `true` |
| `shop` / `commercial_industrial` | `adult` | `1:18` | `1:18` | `1:18` | `60` | `true` |
| `tea_plantation` | `adult` | `1:22` | `1:22` | `1:22` | `60` | `true` |
| `newspaper` | `adult` | `1:11` | `1:11` | `1:11` | `null` (configurable) | `false` |
| `custom` | `adult` | `1:18` | `1:18` | `1:18` | `null` (configurable) | `false` |
| `factory` | `adolescent` | segmented | **`1:15`** | **`1:14`** | `60` | `true` |
| `tea_plantation` | `adolescent` | `1:18` | `1:18` | `1:18` | `60` | `true` |
| `shop` / `commercial_industrial` | `adolescent` | `1:14` | `1:14` | `1:14` | `80` | `true` |
| `road_transport` | `adolescent` | `1:18` | `1:18` | `1:18` | `null` (configurable) | `false` |

- Fractional accrual across the `2026-04-10` boundary is combined before flooring: `Math.floor(preDays / preDivisor + postDays / postDivisor + 1e-9)`.
- Formally refused leave (`refused_leave_adjustment`, BLA Sec. 117(7)) is preserved separately beyond ordinary caps and never clamped at `120` days.
- Explicit custom divisors (`earned_leave_divisor_is_custom === true`) and legacy divisors (`null`/`undefined` with value `> 0`) are preserved.

---

## 8. Cross-Screen Payroll Calculation Mapping

| Screen / Engine | Calculation Source | Owner Isolation | Intentional Differences / Notes |
| --- | --- | --- | --- |
| `DashboardPage.tsx` | `calculateMonthlyPayroll` (`computeMonthlyPayrollCore`) | `ownerUserId = user?.id ?? profile.id` | Live estimate; Card 3 `grossBaseSalary + monthOtTotalTaka + salaryNetAdjustments === netSalary` (includes `- unpaidLeaveDeduction`, D-08). |
| `SalaryPage.tsx` | `calculateMonthlyPayroll` (unlocked) / persisted `PaySlip` (locked) | `belongsToOwner` | **Intentional:** locked payslips are immutable snapshots (`saved.*`), never recomputed; fallback deduction split subtracts `other_deduction` (D-09). |
| `PaySlipView.tsx` | Receives resolved `PaySlip` / live breakdown | Inherits caller | Read-only display of finalized or preview slip. |
| `LeavesPage.tsx` | `computeAllLeaveBalances` + `calculateSegmentedEarnedLeaveAccrual` | `ownedAttendance`, `yearLeaves`, `yearHolidays`, `yearAdjustments`, validators | Displays `∞` when `maxCapDays === null`; syncs draft form on `leavePolicy` hydration (D-12). |
| `LeaveSummaryHeroCard.tsx` | `computeAllLeaveBalances` | `ownerUserId` prop (defaults to `profile.id`) | Mirrors `LeavesPage` balance engine directly. |
| `FinalSettlementPage.tsx` | `reconcileAppDataForSettlement` + `calculateFinalSettlement` | `ownerUserId = user?.id ?? profile.id` | Includes `refusedLeaveDays` (D-10), segmented EL accrual (D-01), no `120`-day clamp (D-03), preserves legacy divisors (D-13). |
| `HistoryPage.tsx` | `calculatePresentDaysForMonth` + `computeMonthlyPayrollCore` | Memoized `owned*` collections | Matches Dashboard Card 2 (`presentDays + fridayDutyDays + holidayDutyDays`). |
| `yearlyReportEngine.ts` | `buildYearlyReportData` | Strict `belongsToOwner` import restored (D-06) | Aggregates strictly owner-scoped records. |
| `notificationEngine.ts` | Direct `a.user_id === userId` (line `53`) | Strict equality | Excludes empty/whitespace and foreign `user_id` rows. |

---

## 9. Actual Automated Verification Results

| Check | Command / Tool | Result | Details |
| --- | --- | --- | --- |
| Full unit & regression suite | `npx tsx --test src/utils/*.test.ts` | **PASS (exit 0)** | **224 tests, 10 suites, 224 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo (`3169.217227ms`)** (baseline `214` -> `221` -> `224`). |
| TypeScript type check | `lint_applet` (`tsc --noEmit`) | **PASS** | `0` errors. |
| Production build | `compile_applet` (`vite build`) | **PASS** | Build succeeded. |
| EN/BN i18n parity | `node -e ...` | **PASS** | `{"enCount":1227,"bnCount":1227,"onlyEn":[],"onlyBn":[]}`. |
| Static cap/ownership grep | `grep` on `isStatutoryEarnedLeaveCapDefined\([^,)]+\)\|!\w+\.user_id\s*\|\|\|dedupeAttendanceByDate\([^,)]+\)` | **PASS (clean)** | Zero 1-arg `isStatutoryEarnedLeaveCapDefined` calls, zero permissive `user_id` filters; only matched `finalSettlementEngine.ts:901` which already passes `{ ownerUserId }`. |

**New tests appended in final closure pass (on top of prior 7 tests, 10 new total, 0 existing modified):**
- `Phase 3 Final D-04/D-11: Tri-state custom flags (true/false/null/undefined) preserved without inventing statutory caps`
- `Phase 3 Final D-04/D-12: AppContext persists all 3 D-04 fields with tri-state null & LeavesPage passes ageCategory`
- `Phase 3 Final Parity: Dashboard payroll & Salary engine match exactly on identical live mode inputs`

---

## 10. Browser E2E & Live Supabase Verification (NOT RUN)

The following release gates **could not be executed inside this container** and must be completed externally before changing the verdict to `PHASE 3 — COMPLETE`:

| Gate | Status | Required External Action |
| --- | --- | --- |
| Merge `phase3-d04-leave-policy-persistence` PR into `main` & record exact commit SHA | **NOT RUN** | Coordinator merges PR / commits closure changes and confirms final SHA on `main`. |
| Live Supabase save/read of `worker_age_category`, `earned_leave_divisor_is_custom`, `earned_leave_max_cap_is_custom` (`true`, `false`, `null`) | **NOT RUN** | Verify in authenticated account against production/staging Supabase. |
| Logout/login & hard refresh persistence of leave policy settings | **NOT RUN** | Sign out, sign back in, reload `/leaves` and confirm draft inputs match DB values. |
| Cross-device sync check (second browser/device session) | **NOT RUN** | Confirm policy edits appear cleanly on a second session with same account. |
| 2-account RLS isolation test | **NOT RUN** | Confirm User B cannot read/write User A's `leave_policy_settings`, attendance, leaves, or payslips. |
| Interactive browser E2E (EN/BN toggle, light/dark themes, Demo Mode isolation, split-shift OT, LWP Card 3 math, locked payslip display, Final Settlement Step 3 EL + refused leave) | **NOT RUN** | Execute manual/Playwright E2E pass on deployed preview URL. |

---

## 11. All Files Modified Across Phase 3 Closure

- `src/types/rmg.ts` (D-11: widened tri-state flags to `boolean | null`)
- `src/utils/leaveHolidayEngine.ts` (D-01, D-02, D-06, D-11)
- `src/context/AppContext.tsx` (D-04: persisted 3 fields with tri-state `normalizeTriState` and `CHECK` clamping)
- `src/pages/LeavesPage.tsx` (D-01, D-02, D-06, D-12)
- `src/pages/FinalSettlementPage.tsx` (D-01, D-02, D-06, D-10, D-13)
- `src/utils/finalSettlementEngine.ts` (D-01, D-02, D-03, D-06, D-10)
- `src/utils/fridayDutyEngine.ts` (D-06)
- `src/utils/calculations.ts` (D-06, D-07)
- `src/utils/profileHydrationHelpers.ts` (D-05)
- `src/utils/yearlyReportEngine.ts` (D-06)
- `src/pages/DashboardPage.tsx` (D-06, D-08)
- `src/components/LeaveSummaryHeroCard.tsx` (D-06)
- `src/pages/SalaryPage.tsx` (D-09)
- `src/pages/HistoryPage.tsx` (D-06)
- `src/utils/payrollAudit.test.ts` (10 new regression tests; 214 -> 224)
- `docs/PHASE3_FINAL_CLOSURE_REPORT.md` (this report)

**SQL files created/modified/executed:** `NONE`.
