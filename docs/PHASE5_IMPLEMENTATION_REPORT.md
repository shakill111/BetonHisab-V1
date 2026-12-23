# BetonHisab V1 — Phase 5 Implementation & Independent Audit Report

## 1. Verdict

**`PHASE 5 — COMPLETE (CODE-LEVEL)`**

All confirmed Phase 5 code-level defects in the Leave & Holiday Balance Engine have been resolved inside the existing authoritative architecture, with zero critical or high unresolved code-level defects remaining.

> **Verification scope note:** Static analysis, unit/regression tests (`276/276` passing), TypeScript strict check (`tsc --noEmit`), production Vite build, and EN/BN translation-key parity (`1239/1239`) were executed and passed. Live Supabase SQL execution and interactive browser E2E checks were **not** executed in this workspace.

---

## 2. Executive Summary

- Extended the single authoritative leave engine (`src/utils/leaveHolidayEngine.ts`) without creating any duplicate engine, ledger, or competing calculation helper.
- Preserved all 7 leave statuses (`draft`, `pending`, `approved`, `rejected`, `cancelled`, `taken`, `partially_taken`), existing UI/UX layout, Light/Dark modes, Demo Mode local-only isolation, locked payslip protections, and historical migrations `001`–`013`.
- Added targeted fixes across:
  - `src/types/rmg.ts`
  - `src/utils/leaveHolidayEngine.ts`
  - `src/utils/calculations.ts`
  - `src/utils/authSessionHelpers.ts`
  - `src/context/AppContext.tsx`
  - `src/pages/LeavesPage.tsx`
  - `src/i18n/en.json` & `src/i18n/bn.json`
  - `src/utils/leaveHolidayEngine.test.ts`

---

## 3. Confirmed Defect Register & Fixes

| ID | Severity | Confirmed Finding | Fix Applied | Files |
|---|---|---|---|---|
| **P5-01** | High | `LeavesPage.tsx` filtered `yearLeaves` and `yearOptions` by start year only (`getLeaveRecordYear(lv)`), hiding cross-year leaves in the second calendar year and displaying total span instead of days attributed to `selectedYear`. | Added `getLeaveRecordYears()`, `doesLeaveOverlapYear()`, and `countLeaveDaysInYear()` reusing `countLeaveDaysInRange()`. Updated `yearLeaves`, `yearOptions` (including `leaveAdjustments` years), and cross-year row display without duplicating records in storage. | `src/utils/leaveHolidayEngine.ts`, `src/pages/LeavesPage.tsx`, `src/i18n/en.json`, `src/i18n/bn.json` |
| **P5-02** | High | `computeLeaveBalanceForRule()` summed `pending` record totals directly without per-date deduplication, double-reserving overlapping/identical pending requests and dates already occupied by active leaves. | Added shared `LeaveDayOccupancy` helpers (`createLeaveDayOccupancyMap`, `addLeaveDayOccupancy`, `sumLeaveDayOccupancy`, `countIncrementalOccupancyWeight`). Deduplicated `pending` occupancy and deducted only incremental `reserved_pending_leave` not already occupied by active leaves when `reservePendingBalance === true`. | `src/utils/leaveHolidayEngine.ts`, `src/types/rmg.ts` |
| **P5-03 / P5-04** | High | `computeCarryForwardToNextYear()` clamped total `remaining_balance` to `rule.max_accumulation`, discarding BLA Sec. 117(7) protected refused leave; `per_service_period` also clamped refused leave; carry-forward had zero production call sites or idempotent plan. | Extended `LeaveBalanceSnapshot` with optional `refused_leave_protected`, `raw_manual_adjustment`, `ordinary_remaining_balance`, `ordinary_cap`, `effective_cap_with_refused`, `reserved_pending_leave` (keeping `manual_adjustment` backward-compatible). Fixed `per_service_period` and `computeCarryForwardToNextYear()` to cap only ordinary balance and preserve refused leave beyond the cap. Added `computeCarryForwardPlan()` and an explicit manual, idempotent Carry-Forward Preview & Apply section inside Tab 3 Balance Ledger (`LeavesPage.tsx`) with zero automatic DB writes. | `src/types/rmg.ts`, `src/utils/leaveHolidayEngine.ts`, `src/pages/LeavesPage.tsx`, `src/i18n/en.json`, `src/i18n/bn.json` |
| **P5-05** | High | Both `leaveHolidayEngine.ts` and `calculations.ts` summed half-day weights with `prev + weight` clamped to `1.0` (so duplicate identical `first_half` records summed to `1.0` instead of `0.5`). `getLeaveRecordDayCount()` trusted contradictory `total_days`. `LeavesPage.tsx` could retain stale `dayPortion` on multi-day date change; `AppContext.updateLeaveRecord()` kept stale `day_portion`. | Reused shared occupancy helpers in both `leaveHolidayEngine.ts` and `calculations.ts` (`aggregateMonthlyLeaveMetrics`). Hardened `getLeaveRecordDayCount()` to reconcile `day_portion`, date span, and `total_days`. Coerced `dayPortion` to `'full_day'` on multi-day transitions in both `LeavesPage.tsx` and `AppContext.tsx`. | `src/utils/leaveHolidayEngine.ts`, `src/utils/calculations.ts`, `src/pages/LeavesPage.tsx`, `src/context/AppContext.tsx` |
| **P5-06** | Medium | `validateLeaveApplication()` `priorCredit` ignored `custom_category_id`, was not year-scoped to `bal.year`, and ignored `pending` when `reservePendingBalance === true`. `LeavesPage.tsx` closed the bottom sheet immediately after setting `warningNotice`, hiding warnings. | Added optional `reservePendingBalance?: boolean` to `validateLeaveApplication()`, fixed category- and year-scoped `priorCredit`, checked balance sufficiency for `pending` when reserved, passed `reservePendingBalance` from `LeavesPage.tsx`, and surfaced warnings via toast on save. | `src/utils/leaveHolidayEngine.ts`, `src/pages/LeavesPage.tsx` |
| **P5-07** | Medium | `LeavesPage.tsx` passed `${selectedYear}-12-31` for future years, allowing future attendance to count. `computeAllLeaveBalances()` applied statutory `segmentedAccrual` and cap override even to `company_policy` custom `annual` rules. `authoritativeEl` did not pass `reserved_pending_leave` or show protected refused leave badge. | Split `ruleReferenceDateForYear` from `attendanceAsOfDateForYear` (clamped to `todayIso` for future years). Scoped policy-level `segmentedAccrual` / `annualMaxCapOverride` to `rule.source_type === 'statutory'`. Reconciled `authoritativeEl` `usedDays` with `reserved_pending_leave` and displayed Sec. 117(7) / pending-reservation badges when non-zero. | `src/pages/LeavesPage.tsx`, `src/utils/leaveHolidayEngine.ts` |
| **P5-09** | Low-Med | Reactivating a `cancelled` leave retained stale `cancelled_at` / `cancelled_reason` fields on the active record (even though history already captured the cancellation). | Updated `applyLeaveStatusTransition()` to clear active `cancelled_at` (`null`) and `cancelled_reason` (`''`) when transitioning away from `'cancelled'`, while preserving the historical cancellation inside `status_history`. Preserved exact `status_history` length behavior required by existing `TEST B`. | `src/utils/leaveHolidayEngine.ts` |
| **P5-10** | High | Several `AppContext.tsx` leave/holiday/rule/adjustment/policy mutations did not reject blank `userId` or verify `belongsToOwner()` on local edits/deletes. Hydration did not defensively filter by `belongsToOwner(row.user_id, uid)`. `sanitizeDemoSnapshot()` spread `leavePolicy` without calling `normalizeLoadedLeavePolicy()`. `LeavesPage.tsx` `deleteLeaveAdjustment` catch handler displayed raw `err.message`. | Enforced non-blank `userId` and strict `belongsToOwner()` checks across hydration and all 10 leave/holiday/rule/adjustment/policy mutation handlers in `AppContext.tsx`. Routed Demo Mode `leavePolicy` hydration through `normalizeLoadedLeavePolicy()`. Switched `deleteLeaveAdjustment` error display to `classifySupabaseError()`. | `src/context/AppContext.tsx`, `src/utils/authSessionHelpers.ts`, `src/pages/LeavesPage.tsx` |

---

## 4. Call-Site Trace Summary

- `computeAllLeaveBalances`: `LeavesPage.tsx` (now receives clamped `attendanceAsOfDateForYear` and preserves custom `annual` rules).
- `computeLeaveBalanceForRule`: called internally by `computeAllLeaveBalances` and directly in tests (now deduplicates pending occupancy and computes incremental `reserved_pending_leave` and Sec. 117(7) breakdown).
- `calculateAuthoritativeEarnedLeave`: `LeavesPage.tsx` and `finalSettlementEngine.ts` (unchanged authoritative formula; `LeavesPage.tsx` now reconciles `reserved_pending_leave`).
- `calculateSegmentedEarnedLeaveAccrual` & `collectEligibleWorkedDatesForEarnedLeave`: `leaveHolidayEngine.ts` and `LeavesPage.tsx` (now clamped to `todayIso` for future years).
- `computeCarryForwardToNextYear`: updated to preserve Sec. 117(7) refused leave beyond ordinary cap; return type remains `number` for backward compatibility.
- `computeCarryForwardPlan`: wired to `LeavesPage.tsx` Tab 3 Balance Ledger for manual, idempotent year-end transfer.
- `validateLeaveApplication`: `LeavesPage.tsx` (now passes `reservePendingBalance`, effective `dayPortion`, and surfaces warnings via toast).
- `applyLeaveStatusTransition`: `AppContext.tsx` `updateLeaveRecord` (clears stale cancellation metadata on reactivation).
- `countLeaveDaysInRange` / `countLeaveDaysInYear`: shared across balance engine and `LeavesPage.tsx` cross-year row display.
- `getLeaveRecordDayCount`: `AppContext.tsx` and `LeavesPage.tsx` (now rejects contradictory `total_days` / `day_portion`).
- `getLeaveRecordYear` / `getLeaveRecordYears` / `doesLeaveOverlapYear`: `LeavesPage.tsx` cross-year filtering and year options.

---

## 5. Bangladesh Labour Act Legal Source Notes

| Topic | Statutory Reference | Code Baseline | Status / Caution |
|---|---|---|---|
| Casual Leave (CL) | BLA 2006 Sec. 115 | 10 days/year, no carry-forward | Preserved. |
| Sick Leave (SL) | BLA 2006 Sec. 116 | 14 days/year, no carry-forward | Preserved. |
| Festival Holidays (FH) | BLA 2006 Sec. 118(1) (amended) | 13 days/year | Preserved. |
| Maternity Leave (ML) | BLA 2006 Sec. 46 (amended) | 120 days, 6-month service note | Preserved. |
| Earned Leave (EL) Accrual & Caps | BLA 2006 Sec. 117(1)/(2)/(5)/(6) | Adult factory 1:18 (cap 40); commercial/shop 1:18 (cap 60); adolescent / post-amendment segmented handling | Secondary summaries diverge on Amendment Act 2026 (Act No. 43 of 2026) adult vs adolescent factory divisor (1:14 vs 1:15). Preserved `secondary_verified_pending_gazette` labeling and user-editable policy overrides; **did not** falsely mark gazette-verified or alter baseline `payrollAudit.test.ts`. |
| Refused Leave Protection | BLA 2006 Sec. 117(7) | Preserved separately beyond ordinary accumulation cap and across carry-forward | Enforced in `calculateAuthoritativeEarnedLeave()`, `computeLeaveBalanceForRule()` (`per_workday` & `per_service_period`), `computeCarryForwardToNextYear()`, and `computeCarryForwardPlan()`. |

---

## 6. Database Schema & RLS Audit Note (No Live SQL Executed)

- Historical migrations `001`–`013` were **not** modified, and no SQL was executed against live Supabase.
- **Documentation flag (external branch schema drift):** `AppContext.tsx` upserts `worker_age_category`, `earned_leave_divisor_is_custom`, and `earned_leave_max_cap_is_custom` on `public.leave_policy_settings`. These three columns are absent from repo migrations `001`–`013` (as previously noted in `docs/PHASE3_FINAL_CLOSURE_REPORT.md` line 97, citing an external `phase3_leave_policy_persistence` migration). Because the live DB may already have that branch migration applied, no conflicting migration file was invented here. Verify live `leave_policy_settings` columns before deploying to a fresh Supabase project.
- `public.leave_category_rules` has `user_id NOT NULL` with strict owner-only RLS in `20261223_012_phase2_public_user_id_and_strict_owner_rls.sql`, matching the defensive `belongsToOwner(row.user_id, uid)` hydration filter added in `AppContext.tsx`.

---

## 7. Non-Negotiable Constraints Verification

- UI/UX, colors, typography, layout, navigation, animations preserved: **Yes** (only minimal additive badges and a compact manual carry-forward section inside existing Tab 3 Balance Ledger card).
- EN/BN localization & exact key parity: **Yes** (`1239` EN / `1239` BN keys, `0` missing).
- Light & Dark modes preserved: **Yes** (uses existing theme CSS variables and dark-mode utilities).
- Permanent Demo Mode local-only & isolated from Supabase: **Yes** (`canMutateSupabaseForUser` unchanged; `sanitizeDemoSnapshot` now normalizes `leavePolicy`).
- All 7 leave statuses preserved: **Yes**.
- No employer/admin approval workflow added: **Yes**.
- No locked payslip mutations or double payroll deductions: **Yes** (`aggregateMonthlyLeaveMetrics` tightened to prevent duplicate identical half-days).
- No Phase 6 / Final Settlement feature expansion: **Yes**.
- No historical record rewriting or silent carry-forward execution: **Yes** (carry-forward is strictly manual and idempotent).

---

## 8. Verification Results

| Check | Command / Tool | Result |
|---|---|---|
| Unit & Regression Tests | `npx tsx --test src/utils/*.test.ts` | **PASS** (`tests 276, suites 10, pass 276, fail 0`) |
| TypeScript Strict Check | `lint_applet` (`tsc --noEmit`) | **PASS** (`0` errors) |
| Production Build | `compile_applet` (Vite build) | **PASS** |
| EN/BN Translation Parity | Node key-diff script | **PASS** (`enCount: 1239, bnCount: 1239, missingBn: [], missingEn: []`) |
| Live Supabase SQL / RPC | Not executed | **NOT RUN (code-level scope)** |
| Interactive Browser E2E | Not executed | **NOT RUN (code-level scope)** |

---

## 9. Phase 5 Final Correction — Statutory Earned Leave Cap (Undefined-Cap Fallback Bug)

- **Root Cause:** `getStatutoryEarnedLeaveCapOrNull()` is the sole authority returning `null` for undefined-cap combinations (`newspaper`/`adult`, `custom`/`adult`, `road_transport`/`adolescent`, `newspaper`/`adolescent`, `custom`/`adolescent`), while `getDefaultEarnedLeaveCapForEstablishment()` returns `40` as a legacy numeric fallback. `LeavesPage.tsx` called `getDefaultEarnedLeaveCapForEstablishment()` in both establishment and age-category change handlers and set `policyCapIsCustom = false`, risking an invented `40` being shown and saved as a statutory default. Additionally, initial state and `useEffect` hydration rendered raw DB placeholder integers (e.g., `40`) for undefined-cap policies with `earned_leave_max_cap_is_custom === false`.
- **Exact Files & Functions Changed:**
  - `src/utils/leaveHolidayEngine.ts`:
    - Clarified JSDoc on `getDefaultEarnedLeaveCapForEstablishment()` (explicitly non-authoritative for statutory cap existence).
    - Added `resolveEarnedLeaveCapDraftForPolicy()` (hydrates/transitions UI draft input and `earned_leave_max_cap_is_custom` solely from `getStatutoryEarnedLeaveCapOrNull()`, preserving explicit custom `true` and legacy `null`/`undefined` values).
    - Added `resolveEarnedLeaveCapForSave()` (separates DB `NOT NULL CHECK (1..366)` integer compatibility from domain `effectiveCapOrNull: null`, never overwriting an existing valid stored cap with `40` when saving an empty undefined-cap input).
  - `src/pages/LeavesPage.tsx`:
    - Removed `getDefaultEarnedLeaveCapForEstablishment` import and usage completely.
    - Updated initial policy draft state, `useEffect([leavePolicy])` sync, establishment-change handler, and age-category-change handler to use `resolveEarnedLeaveCapDraftForPolicy()`.
    - Updated `handleSavePolicy()` to use `resolveEarnedLeaveCapForSave()`.
    - Updated cap `<input>` placeholder to show statutory cap or `∞` (when undefined) and reset `policyCapIsCustom` to `false` when cleared to `''`.
  - `src/utils/leaveHolidayEngine.test.ts`:
    - Added 2 comprehensive regression tests covering all 9 established statutory combinations, all 5 undefined-cap combinations, capped→undefined and undefined→capped transitions, adult↔adolescent transitions, custom cap preservation, legacy `null`/`undefined` preservation, save/hydrate/balance round-trip, Demo Mode normalization (`sanitizeDemoSnapshot`), and a static assertion confirming `LeavesPage.tsx` never references `getDefaultEarnedLeaveCapForEstablishment`.
- **Before vs. After Behavior:**
  - **Before:** Switching to `newspaper`, `custom`, or adolescent `road_transport` set `policyCap = '40'` and `policyCapIsCustom = false`; clearing/hydrating undefined-cap policies displayed `'40'` instead of empty/configurable.
  - **After:** Undefined-cap combinations clear `policyCap` to `''` with placeholder `∞` and `policyCapIsCustom = false` (`effectiveCapOrNull = null`, `annualRule.max_accumulation = 0`, uncapped balance). Explicit custom caps (`true`) and legacy values (`null`/`undefined`) are preserved untouched across switches and saves. Established statutory caps (`40`/`60`/`80`) remain unchanged.
- **Note on Existing DB Constraint:** Postgres `public.leave_policy_settings.earned_leave_max_cap` remains `integer not null check (1..366)` because migrations `001`–`013` were NOT modified and no new SQL migration was created. In undefined-cap non-custom mode, the DB integer column only retains a valid positive constraint value while domain logic and UI treat the cap strictly as `null` / uncapped.

---

## 10. Residual Risks & Follow-Ups

1. **Fresh DB provisioning parity:** Ensure the external `phase3_leave_policy_persistence` columns (`worker_age_category`, `earned_leave_divisor_is_custom`, `earned_leave_max_cap_is_custom`) are included in any new Supabase environment.
2. **Official Gazette verification:** Confirm the final Bangladesh Gazette text of Amendment Act 2026 (Act No. 43 of 2026) before changing `secondary_verified_pending_gazette` status on adult/adolescent factory EL divisors.
3. **Interactive smoke test:** Run a manual browser verification pass across EN/BN, Light/Dark, Demo Mode, cross-year leave display, undefined-cap policy transitions, and Tab 3 Carry-Forward button against staging/live Supabase.

---

## 11. Changed Files

- `/src/types/rmg.ts`
- `/src/utils/leaveHolidayEngine.ts`
- `/src/utils/calculations.ts`
- `/src/utils/authSessionHelpers.ts`
- `/src/context/AppContext.tsx`
- `/src/pages/LeavesPage.tsx`
- `/src/i18n/en.json`
- `/src/i18n/bn.json`
- `/src/utils/leaveHolidayEngine.test.ts`
- `/docs/PHASE5_IMPLEMENTATION_REPORT.md`
- `/docs/PHASE5_REGRESSION_CHECKLIST.md`
