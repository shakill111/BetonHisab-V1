# BetonHisab V1 — Phase 3 Corrective Audit & Fix Report

**Date:** 2026-12-22  
**Repository / Branch:** `shakill111/BetonHisab-V1` (`main`)  
**Cited Phase 2 Commit:** `f4c0806c33692508b33d5990700d9c1dbad68331` *(Note: `.git` directory is absent in this container, so commit SHA could not be CLI-verified.)*  
**Status:** Implemented & verified against unit tests, TypeScript check, production build, and EN/BN i18n parity. Live Supabase DB writes, live browser E2E, and GitHub push/Vercel deploy were NOT performed.

---

## A. Executive Summary

This corrective pass audited and fixed verified legal, calculation, deduplication, and ownership-isolation defects remaining after the prior Phase 3 pass:

1. **Corrected Adult Factory Earned Leave (EL) Default (`1:14` → `1:18`)**: Adult workers under Bangladesh Labour Act (BLA) Sec. 117(1) default strictly to `1:18` for factory, commercial/industrial, shop, and road transport (`1:22` tea plantation, `1:11` newspaper). The adolescent `1:14` rate (Sec. 117(2)) is now strictly opt-in via explicit `worker_age_category: 'adolescent'` and is never silently applied to adult workers.
2. **Corrected Establishment-Specific Caps & Sec. 117(7) Refused Leave**: Ordinary EL caps remain `40` days for adult factory/road transport and `60` days for adult tea plantation/shop/commercial/industrial (`60` adolescent factory/tea, `80` adolescent shop/commercial). Newspaper and custom establishments explicitly return `isStatutoryEarnedLeaveCapDefined() === false`. Refused leave (Sec. 117(7)) is preserved **beyond** the ordinary cap rather than artificially raising `maxAccumulationCap` to `60`.
3. **Safe Legacy Policy Handling**: Added `earned_leave_divisor_is_custom` and `earned_leave_max_cap_is_custom` flags plus `normalizeLoadedLeavePolicy()` and `hasLegacyAdultFactoryElDivisorMismatch()`. Explicit custom policies (`true`) are never overwritten; system-default policies (`false`) sync to statutory defaults; legacy policies (`undefined`) keep their stored value untouched while showing a non-destructive review banner if an adult factory policy holds `14`.
4. **Unified Authoritative Payroll Core**: Extracted `computeMonthlyPayrollCore()` in `src/utils/calculations.ts`. Both `calculateMonthlyPayroll()` and `calculateMonthSalary()` now delegate directly to this single core with explicit typed mode flags and expose `recordedOtHours` separately from `payableOtHours`.
5. **Strict Ownership Isolation (`belongsToOwner`)**: Fixed ownership gaps where missing/empty `user_id` rows could leak into authenticated calculations across `aggregateMonthlyLeaveMetrics`, `calculateMonthlyPayroll`, `calculateMonthSalary`, `buildPaySlipMonthSummaries`, `enumerateActiveLeaveWeightsInRange`, and `reconcileAppDataForSettlement`.
6. **Deterministic Attendance & OT Deduplication**: Upgraded `dedupeAttendanceByDate()` to deterministic timestamp → specificity → ID resolution (independent of array order) and added `dedupeOvertimeRecords()` to drop duplicate IDs/identical signatures while preserving legitimate split-shift multi-entry days.

---

## B. Legal Findings & Applied Corrections

| Topic | Prior State | Corrected State | Legal Basis & Notes |
| --- | --- | --- | --- |
| Adult factory EL divisor | `14` (incorrectly applied via `rule-annual-2026`) | **`18`** default (`rule-annual-2006`, `effective_to: null`) | BLA Sec. 117(1)(a); `rule-annual-2026` removed |
| Adolescent factory EL divisor | Not separated from adult | **`14`** opt-in via `worker_age_category: 'adolescent'` | BLA Sec. 117(2) *(Note: BLA 2006 text cites 1:15; 2026 amendment refs cite 1:14 — kept editable)* |
| Tea plantation / Newspaper EL | Adult `22` / `11` | Adult `22` / `11`; adolescent tea `18` / newspaper `11` | BLA Sec. 117(1)(b)/(c) & Sec. 117(2)(c) |
| Ordinary EL caps | Factory `40`, others mixed, refused raised cap to `60` | Adult: factory/road transport `40`, tea/shop/commercial `60`. Adolescent: factory/tea `60`, shop/commercial `80`. Newspaper/custom configurable (`isStatutoryEarnedLeaveCapDefined() === false`) | BLA Sec. 117(5) & Sec. 117(6) |
| Refused EL (Sec. 117(7)) | Overwrote `maxAccumulationCap` to `60` | Ordinary balance capped at `safeCap`; refused leave preserved separately beyond cap (`refusedLeaveProtectedDays`, `effectiveCapWithRefused`) | BLA Sec. 117(7) |
| Maternity Leave | `120` days (`60+60`) post `2025-11-17`, `112` legacy | Preserved (`120` / `112` effective-date boundary) | BLA Sec. 46 (amended) |
| Festival Holidays | `13` days post `2025-11-17`, `11` legacy | Preserved (`13` / `11` effective-date boundary) | BLA Sec. 118(1) (amended) |
| Wage Schedules | `OFFICIAL_2023_GRADES` Gazette Dec 20, 2023; `rmg-2026` `board_finalized_sro_pending` | Preserved intact | Verified prior pass |
| Final Settlement Encashment | Sec. 119 wage base toggle (`gross` default, `basic_da` option) | Preserved; default EL divisor corrected to `18` (adult) with `14` selectable (adolescent) | BLA Sec. 119 & Sec. 117 |

---

## C. Architecture & Modified Files

### Modified Files
- `src/types/rmg.ts`: Added `WorkerAgeCategory = 'adult' | 'adolescent'`, optional `created_at?` / `updated_at?` on `AttendanceRecord`, and optional `worker_age_category?`, `earned_leave_divisor_is_custom?`, `earned_leave_max_cap_is_custom?` on `LeavePolicySettings`.
- `src/utils/fridayDutyEngine.ts`: Upgraded `dedupeAttendanceByDate()` (deterministic timestamp → specificity → ID resolution with strict `ownerUserId` filtering); added `dedupeOvertimeRecords()`.
- `src/utils/leaveHolidayEngine.ts`: Set adult factory EL default to `18` / `40`; removed incorrect adult `rule-annual-2026`; added `isStatutoryEarnedLeaveCapDefined()`, `normalizeLoadedLeavePolicy()`, `hasLegacyAdultFactoryElDivisorMismatch()`; updated `resolveEffectiveLeaveRules()` to respect `*_is_custom`; fixed Sec. 117(7) refused leave handling in `calculateAuthoritativeEarnedLeave()`; deduped attendance inside `countEligibleWorkedDaysForEarnedLeave()`.
- `src/utils/calculations.ts`: Exported `belongsToOwner()` and `computeMonthlyPayrollCore()`; tightened `aggregateMonthlyLeaveMetrics()`; refactored `calculateMonthlyPayroll()` as a thin adapter over `computeMonthlyPayrollCore()` exposing `recordedOtHours` and `payableOtHours`.
- `src/utils/salaryEngine.ts`: Refactored `calculateMonthSalary()` as a thin adapter over `computeMonthlyPayrollCore()`; tightened `buildPaySlipMonthSummaries()` ownership checks via `belongsToOwner()`.
- `src/utils/finalSettlementEngine.ts`: Updated `getDefaultEarnedLeaveDivisor(ageCategory = 'adult')` to default to `18` (`14` adolescent); updated `calculateEarnedLeaveFromAttendance()` fallback divisor to `18`; enforced `belongsToOwner()` and deterministic attendance/OT deduplication in `enumerateActiveLeaveWeightsInRange()` and `reconcileAppDataForSettlement()`.
- `src/context/AppContext.tsx`: Wired `normalizeLoadedLeavePolicy()` on `localStorage` restore and Supabase hydration. Did **NOT** modify `supabase.from('leave_policy_settings').upsert(...)` column list so live Supabase schema compatibility is preserved without `PGRST204` errors.
- `src/pages/LeavesPage.tsx`: Updated fallback `|| 14` → `|| 18`; added Worker Age Category selector; tracked `earned_leave_divisor_is_custom` and `earned_leave_max_cap_is_custom`; rendered configurable-cap hint for newspaper/custom and non-destructive legacy 1:14 review notice.
- `src/pages/FinalSettlementPage.tsx`: Updated default EL comment and option button order to `[18, 14]`.
- `src/data/infoHubData.ts`: Corrected `annual-leave` Info Hub entry in both EN and BN.
- `src/i18n/en.json` & `src/i18n/bn.json`: Updated `leaves.quotaInfoBody`, `leaves.annualRuleInfoBody`, `settlement.earnedLeaveInfoBody`, `settlement.leaveDivisor`, `settlement.leaveCap`; added `leaves.workerAgeCategory`, `leaves.age_adult`, `leaves.age_adolescent`, `leaves.legacyElDefaultNotice`, and `leaves.capConfigurableNote`.
- `src/utils/leaveHolidayEngine.test.ts`: Updated `TEST D` to verify Sec. 117(7) refused leave preservation beyond ordinary cap (`40 + 15 = 55`).
- `src/utils/payrollAudit.test.ts`: Updated adult EL assertions (`14` → `18`); added corrective regression tests for establishment caps, adolescent separation, legacy policy safety, `computeMonthlyPayrollCore` parity, OT recorded vs payable separation, deterministic deduplication, strict `belongsToOwner` isolation, and all 4 final settlement separation reasons.

### Created Files
- `docs/PHASE3_CORRECTIVE_AUDIT_REPORT.md` (this report)

### Explicit Adapter Mode Inputs (`computeMonthlyPayrollCore`)
| Mode Option | `calculateMonthlyPayroll` Default | `calculateMonthSalary` Default |
| --- | --- | --- |
| `salaryBaseMode` | `'grade_gross'` | `'profile_then_grade'` |
| `attendanceBonusMode` | `'zero_absence_only'` | `'zero_absence_and_min_present'` (min `26`) |
| `attendanceBonusFallback` | `0` | `300` |
| `deductAbsence` | `true` | `false` |
| `dailyWageDivisor` | `30` | `30` |
| `maxPayableDailyOtHours` | `16` | `null` (uncapped unless passed) |
| `manualTargetBonus` | `undefined` (uses `profile.target_bonus`) | `0` (explicitly passed by caller) |

---

## D. Database & Migration Status

- **New SQL migrations created:** **NONE.**
- **Existing migrations (`supabase/migrations/001–012`) modified:** **NONE.**
- **SQL executed against live Supabase:** **NONE.**
- **Optional future schema enhancement (NOT created or executed):** To persist `worker_age_category`, `earned_leave_divisor_is_custom`, and `earned_leave_max_cap_is_custom` across devices in Supabase (currently kept safely in client state / `localStorage`), a future approved migration could add those three columns to `public.leave_policy_settings`. Until authorized, `AppContext.tsx` intentionally omits them from the Supabase `.upsert()` payload to prevent `PGRST204` errors.

---

## E. Exact Verification Table

| Check | Command / Evidence | Status |
| --- | --- | --- |
| TypeScript type check | `tsc --noEmit` (`lint_applet`) — exit code 0, zero errors | **PASS** |
| Production Vite build | `compile_applet` — `Build succeeded - the applet is compiled` | **PASS** |
| Unit & regression tests | `npx --yes tsx --test src/utils/*.test.ts` — `209/209` pass, `0` fail (`4865ms`) | **PASS** |
| EN / BN i18n key parity | Node key-flattening check — `enKeys: 1225`, `bnKeys: 1225`, `missBn: []`, `missEn: []` | **PASS** |
| Adult EL default `1:18` & adolescent `1:14` separation | `payrollAudit.test.ts` corrective suite | **PASS** |
| Establishment caps (`40/60/80`) & undefined cap detection | `payrollAudit.test.ts` corrective suite | **PASS** |
| Sec. 117(7) refused leave beyond ordinary cap | `leaveHolidayEngine.test.ts` (`TEST D`: `40+15=55`) & `payrollAudit.test.ts` (`tea`: `60+10=70`) | **PASS** |
| Legacy policy safety (`is_custom`: `true` / `false` / `undefined`) | `payrollAudit.test.ts` corrective suite | **PASS** |
| Single payroll core parity + recorded vs payable OT | `payrollAudit.test.ts` corrective suite | **PASS** |
| Deterministic attendance/OT deduplication & split-shift preservation | `payrollAudit.test.ts` corrective suite | **PASS** |
| Strict `belongsToOwner` (excludes foreign + missing `user_id`) | `payrollAudit.test.ts` corrective suite | **PASS** |
| Final settlement (4 separation reasons, tenure rounding, notices) | `payrollAudit.test.ts` + `finalSettlementEngine.test.ts` | **PASS** |
| Live Supabase RLS / policy persistence E2E | Not run (no live DB mutation allowed in this phase) | **NOT TESTED** |
| Interactive browser E2E (desktop/mobile, Light/Dark, Demo Mode click-through) | Not run in this turn | **NOT TESTED** |
| Git commit SHA verification | `.git` directory absent in container | **NOT VERIFIED** |

---

## F. Preserved Safeguards & Scope Boundaries

- Permanent Demo Mode preserved (local-only, isolated from Supabase).
- Phase 1 & Phase 2 protections preserved; locked payslip immutability untouched.
- All 7 leave statuses preserved: `draft`, `pending`, `approved`, `rejected`, `cancelled`, `taken`, `partially_taken`.
- BetonHisab brand colors (`#0B0D0E`, `#39FF14`, `#FFFFFF`), Light/Dark theme support, mobile-first layout, and EN/BN parity preserved.
- **No Phase 4 or Phase 5 work started.**
- **No GitHub push or Vercel deploy performed.**

---

## G. Remaining Risks & Open Items

1. **Cross-device persistence of age category & custom flags**: Currently held in client state / `localStorage` so the live `leave_policy_settings` table never fails with unknown-column errors. Requires an approved future SQL migration to sync across devices.
2. **Adolescent factory EL divisor (`1:14` vs `1:15`)**: BLA 2006 printed text cites `1:15` while 2026 amendment references cite `1:14`; UI explicitly documents this and keeps the field editable pending official Gazette PDF verification.
3. **Browser E2E & Live Supabase QA**: Should be verified interactively before production release.
4. **Repository commit sync**: Changes exist in the current workspace only; commit/push must be done explicitly by the user when ready.

---

## H. User Action Required

- **No SQL action required now.** Do not run any new migration for this corrective pass.
- When you are ready for cross-device sync of `worker_age_category` and `*_is_custom` flags, explicitly approve a future SQL migration before adding those columns to `supabase.from('leave_policy_settings').upsert(...)`.
- Review and verify UI behavior (Leaves Policy Settings + Final Settlement calculator) in Preview before pushing or deploying.

---

## I. Final Status

**IMPLEMENTED AND VERIFIED (code, types, build, 209/209 unit tests, 1225/1225 i18n parity).**  
Partially tested regarding live Supabase writes and interactive browser E2E (`NOT TESTED`, intentionally skipped per scope). Ready for ChatGPT review before proceeding to Phase 4.
