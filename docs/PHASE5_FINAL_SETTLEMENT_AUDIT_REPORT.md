# BetonHisab V1 — Phase 5 Final Settlement Independent Audit & Implementation Report

## 1. Verdict

**`PHASE 5 — FINAL SETTLEMENT: COMPLETE (CODE-LEVEL)`**

All confirmed code-level defects in the Final Settlement portion of Phase 5 have been resolved within the existing architecture, preserving all earlier Phase 5 Leave & Holiday Balance Engine corrections, Demo Mode isolation, locked payslip immutability, and EN/BN parity. Phase 6 was **not** started.

> **Verification Scope Note:** Unit/regression tests (`279/279` passing), TypeScript strict check (`tsc --noEmit`), production Vite build, EN/BN parity (`1250/1250`), and static caller searches were executed and passed. Live Supabase SQL/RLS execution and interactive browser E2E checks were **not** executed in this workspace.

---

## 2. Baseline & Environment Notes

- **Baseline Commit SHA:** Unavailable in this container workspace (`.git` directory is not present in the imported workspace).
- **Database Migrations:** No historical migration (`001`–`013`) was modified, no new `.sql` migration was created, and no live SQL was executed.

---

## 3. Files Inspected

- `src/utils/finalSettlementEngine.ts`
- `src/pages/FinalSettlementPage.tsx`
- `src/utils/leaveHolidayEngine.ts`
- `src/utils/calculations.ts`
- `src/utils/fridayDutyEngine.ts`
- `src/utils/dateHelpers.ts`
- `src/components/SettlementResultCard.tsx`
- `src/i18n/en.json` & `src/i18n/bn.json`
- `src/utils/finalSettlementEngine.test.ts`
- `src/utils/leaveHolidayEngine.test.ts`
- `src/utils/payrollAudit.test.ts`
- `src/utils/phase4Audit.test.ts`
- `docs/PHASE5_IMPLEMENTATION_REPORT.md`

---

## 4. Call Graph & Source-of-Truth Mapping

| Symbol | Authoritative Owner | Callers After Fix |
|---|---|---|
| `getStatutoryEarnedLeaveCapOrNull()` | `src/utils/leaveHolidayEngine.ts` | `leaveHolidayEngine.ts`, `LeavesPage.tsx`, `finalSettlementEngine.ts` (`getDefaultEarnedLeaveCap`, `resolveSettlementEarnedLeaveCapFromPolicy`, `calculateEarnedLeaveFromAttendance`) |
| `getDefaultEarnedLeaveCapForEstablishment()` | `src/utils/leaveHolidayEngine.ts` (legacy numeric fallback only) | **ZERO production callers** (`payrollAudit.test.ts` backward-compat test only) |
| `getDefaultEarnedLeaveCap()` | `src/utils/finalSettlementEngine.ts` (now delegates to `getStatutoryEarnedLeaveCapOrNull()`, returns `null` when undefined) | `finalSettlementEngine.test.ts`, `payrollAudit.test.ts` (**zero UI callers**) |
| `resolveSettlementEarnedLeaveCapFromPolicy()` | `src/utils/finalSettlementEngine.ts` (single policy-to-settlement cap resolver) | `FinalSettlementPage.tsx`, `finalSettlementEngine.test.ts` |
| `parsePersistedSettlementPrefs()` / `resolveInitialSettlementLeaveCap()` | `src/utils/finalSettlementEngine.ts` | `FinalSettlementPage.tsx`, `finalSettlementEngine.test.ts` |
| `calculateAuthoritativeEarnedLeave()` | `src/utils/leaveHolidayEngine.ts` | `LeavesPage.tsx`, internal `computeLeaveBalanceForRule()`, tests |
| `calculateEarnedLeaveFromAttendance()` | `src/utils/finalSettlementEngine.ts` (delegates cap existence to `getStatutoryEarnedLeaveCapOrNull()`) | `FinalSettlementPage.tsx`, tests |
| `reconcileAppDataForSettlement()` | `src/utils/finalSettlementEngine.ts` (reuses `leaveHolidayEngine` occupancy helpers & `calculations.ts` `resolveOvertimeEntryPurePay`) | `FinalSettlementPage.tsx`, tests |
| `calculateFinalSettlement()` | `src/utils/finalSettlementEngine.ts` | `FinalSettlementPage.tsx`, tests |
| `estimateWorkedDaysFromTenure()` | `src/utils/finalSettlementEngine.ts` (26 working days/mo RMG convention) | `reconcileAppDataForSettlement()`, `finalSettlementEngine.test.ts` |

---

## 5. Confirmed Defects & Exact Fixes

| ID | Severity | Defect | Fix Applied | Files |
|---|---|---|---|---|
| **FS-01** | Critical | `getDefaultEarnedLeaveCap()` delegated to `getDefaultEarnedLeaveCapForEstablishment()` and converted undefined statutory caps into `40`. `FinalSettlementPage.tsx` initialized `leaveMaxCap`, `earnedLeaveDaysInput`, and the cap selector from it. | Updated `getDefaultEarnedLeaveCap()` to delegate directly to `getStatutoryEarnedLeaveCapOrNull()` returning `null` for all 5 undefined-cap combinations. Added `resolveSettlementEarnedLeaveCapFromPolicy()` respecting tri-state `earned_leave_max_cap_is_custom` (`true`/`false`/`null`/`undefined`). Removed all `getDefaultEarnedLeaveCap` usage from `FinalSettlementPage.tsx`. | `src/utils/finalSettlementEngine.ts`, `src/pages/FinalSettlementPage.tsx` |
| **FS-02** | High | `PersistedSettlementPrefs` only accepted `40 \| 60 \| 80`, could not store `'uncapped'` or custom positive caps, risked reloading an old auto-saved `40` on undefined-cap policies, and did not guard against cross-user preference leakage on `user?.id` switch. | Extended `PersistedSettlementPrefs` with `number \| 'uncapped'` + `leaveMaxCapIsExplicit`, added `parsePersistedSettlementPrefs()` and `resolveInitialSettlementLeaveCap()`. Added `prefsHydratedUserRef` guard in `FinalSettlementPage.tsx` to re-hydrate before persisting on account switches. Kept Demo Mode strictly in `sessionStorage`. | `src/utils/finalSettlementEngine.ts`, `src/pages/FinalSettlementPage.tsx` |
| **FS-03** | High | `enumerateActiveLeaveWeightsInRange()` clamped `prev + weight` to `1.0`, double-counting duplicate identical half-day leaves (e.g., two `first_half` rows became `1.0` instead of `0.5`). | Replaced with canonical `createLeaveDayOccupancyMap()` / `addLeaveDayOccupancy()` / `getLeaveDayOccupancyWeight()` helpers shared with `leaveHolidayEngine.ts`. | `src/utils/finalSettlementEngine.ts` |
| **FS-04** | High | `reconcileAppDataForSettlement()` dropped historical OT pure-pay snapshots (`resolvedOt.pureOtPay`) in unpaid months, causing `calculateFinalSettlement()` to recalculate unpaid OT at today's rate. | Added `pureOtPay` to `UnpaidMonthReconciliation`, `pendingOtPurePay` + `hasHistoricalOtSnapshot` to `unpaid`, and optional `pendingOtAmountOverride` to `FinalSettlementInput`. Wired cleanly in `FinalSettlementPage.tsx` when unpaid dues are not manually overridden. | `src/utils/finalSettlementEngine.ts`, `src/pages/FinalSettlementPage.tsx` |
| **FS-05** | High | Edge-case hardening in `reconcileAppDataForSettlement()`: (a) `inRange()` returned `true` when `!isValidRange`; (b) blank/whitespace `userId` was coerced to `undefined` matching all rows; (c) unlocked duplicate PaySlip could overwrite a locked PaySlip in `slipByMonth`; (d) `refused_leave_adjustment` summed across all years outside `[joinYear .. sepYear]`; (e) pending annual leave was not surfaced separately. | Hardened `inRange()`, strict `matchesOwner()` rejecting explicit blank/whitespace `userId`, locked PaySlip precedence in `slipByMonth`, tenure-year bounds on `refused_leave_adjustment`, and added `pendingAnnualLeaveDays` via `countIncrementalOccupancyWeight()`. | `src/utils/finalSettlementEngine.ts` |
| **FS-06** | Medium-High | `FinalSettlementPage.tsx` kept `max="120"` on `#settlement-earned-leave`, risking browser blocking of valid uncapped or Sec. 117(7) balances > 120. Line 2039 compared `> leaveMaxCap` without checking `leaveMaxCap !== null`. `currentInputSignature` omitted `leaveDivisor`, `leaveMaxCap`, and `activePendingOtAmountOverride`. | Removed `max="120"`, guarded `leaveMaxCap !== null`, added cap source caption + refused/pending/manual-override notes, and added `leaveDivisor`, `leaveMaxCap`, and `activePendingOtAmountOverride` to `currentInputSignature`. | `src/pages/FinalSettlementPage.tsx`, `src/i18n/en.json`, `src/i18n/bn.json` |
| **FS-07** | Medium | `formatSettlementShareText()` omitted a note when `deductionsExceedEarnings === true`, leaving the raw negative balance invisible in copied/shared summaries. | Added localized EN/BN warning line displaying `result.rawNetSettlement` when deductions exceed earnings. | `src/utils/finalSettlementEngine.ts` |

---

## 6. Before vs. After Behavior

- **Before:** Undefined-cap establishments (adult `newspaper`/`custom`, adolescent `road_transport`/`newspaper`/`custom`) silently received a `40`-day cap in `FinalSettlementPage.tsx`; custom/legacy caps from `leavePolicy` were ignored; reloading could trap users on `40`; duplicate half-day annual leaves summed to `1.0`; unpaid-month OT dropped historical rate snapshots; `#settlement-earned-leave` blocked values > 120; negative raw net was omitted from share text.
- **After:** Undefined-cap combinations stay `null` (uncapped) with explicit UI source labels; custom (`true`) and legacy (`null`/`undefined`) caps are preserved; Demo Mode uses `sessionStorage`; cross-user pref leakage is guarded; duplicate half-days dedupe cleanly; pending annual leave is shown without deducting from taken leave; refused leave under Sec. 117(7) remains protected beyond the ordinary cap; historical unpaid OT rate snapshots are preserved; share text surfaces negative raw net when deductions exceed earnings.

---

## 7. False Positives & Unchanged Working Areas

- `calculateServiceTenure()` boundary handling (`1y-1d`, `1y`, `5m29d`, `6m`, `9y6m`, `10y`, reversed ranges) — **verified correct, unchanged**.
- `resolveRequiredNoticeDays()` and `resolveDaysPerYear()` across all 4 separation reasons and permanent/temporary worker categories — **unchanged**.
- Phase 4 `resolveOvertimeEntryPurePay()` metadata contract (`hourly_ot_rate`, `allowance_pay`, `calculated_amount_includes_allowances`, NULL legacy fallback) — **preserved unchanged**.
- Fixed divisors (`/26`, `/30`, `/208`):
  - `/208` (monthly basic × 2 ÷ 208): RMG statutory OT convention preserved.
  - `/30` (daily basic/gross for notice, leave encashment, pending wages, service benefit): existing project formula preserved; user can toggle `basic_da` vs `gross` explicitly for leave encashment and employer notice pay.
  - `26 working days/month` (`312/yr`) in `estimateWorkedDaysFromTenure()`: documented explicitly as standard RMG estimate when app attendance logs are unavailable (not claimed as statutory law).

---

## 8. Bangladesh Labour Act Legal Verification Status

| Section | Topic | Code Behavior | Verification Status |
|---|---|---|---|
| Sec. 20 | Retrenchment | 30d notice (permanent), 30d/yr compensation (min 1y) | Preserved; **secondary verified, official Gazette pending for 2026 amendments** |
| Sec. 26 | Termination | 120d (monthly perm) / 60d (other perm) / 30d (temp monthly) / 14d (temp other); 30d/yr benefit | Preserved; **secondary verified, official Gazette pending** |
| Sec. 27 | Resignation | 60d (perm) / 30d (temp monthly) / 14d (temp other); 7/15/30d/yr tiers | Preserved; **secondary verified, official Gazette pending** |
| Sec. 28 | Retirement | 0d notice, 30d/yr benefit (min 1y) | Preserved; **secondary verified, official Gazette pending** |
| Sec. 30 & 123(2) | Final settlement & exit wages deadline | 30 working days (regular cycle 7 working days Sec. 123(1)) | Preserved; **secondary verified, official Gazette pending** |
| Sec. 117(1)/(2)/(5)/(6)/(7) | Earned Leave accrual, caps & refused leave | Established caps 40/60/80 preserved; 5 undefined combinations stay `null`; refused leave protected beyond ordinary cap | Fixed & verified; **secondary verified, Act No. 43 of 2026 official Gazette text pending** |
| Sec. 119 | Wages during leave | Default `gross` (toggleable `basic_da` factory policy) | Preserved; **secondary verified, official Gazette pending** |

> **Honesty note:** No secondary web summary was upgraded to official Gazette confirmation. Official Gazette verification of Act No. 43 of 2026 remains pending.

---

## 9. Verification Results

| Check | Command / Tool | Result |
|---|---|---|
| Full Unit & Regression Tests | `npx tsx --test src/utils/*.test.ts` | **PASS** (`tests 279, suites 10, pass 279, fail 0, duration_ms 5296.75`) |
| TypeScript Strict Check | `lint_applet` (`tsc --noEmit`) | **PASS** (`0` errors — re-run after fixture fix) |
| Production Build | `compile_applet` (Vite build) | **PASS** |
| EN/BN Translation Parity | Node key-diff script | **PASS** (`enCount: 1250, bnCount: 1250, missingBn: [], missingEn: []`) |
| Legacy Cap Helper Caller Scan | `grep -rnIE` | **PASS** (`0` production callers of `getDefaultEarnedLeaveCap` or `getDefaultEarnedLeaveCapForEstablishment`) |
| Live Supabase SQL / RLS | Not executed | **NOT RUN (code-level scope)** |
| Interactive Browser E2E | Not executed | **NOT RUN (code-level scope)** |

---

## 10. Remaining Risks & Deferred Checks

1. **Interactive browser smoke test** across EN/BN, Light/Dark, Demo Mode `sessionStorage` reload, undefined-cap policy switching, and committed snapshot invalidation.
2. **Live Supabase verification** of RLS and fresh-DB `leave_policy_settings` columns (`worker_age_category`, `earned_leave_divisor_is_custom`, `earned_leave_max_cap_is_custom`) noted in earlier Phase 5 reports.
3. **Official Gazette review** of Bangladesh Labour (Amendment) Act, 2026 (Act No. 43 of 2026) before removing pending-verification tags.

---

## 11. Exact Files Changed

- `src/utils/finalSettlementEngine.ts`
- `src/pages/FinalSettlementPage.tsx`
- `src/i18n/en.json`
- `src/i18n/bn.json`
- `src/utils/finalSettlementEngine.test.ts`
- `docs/PHASE5_FINAL_SETTLEMENT_AUDIT_REPORT.md`
- `docs/PHASE5_FINAL_SETTLEMENT_REGRESSION_CHECKLIST.md`
