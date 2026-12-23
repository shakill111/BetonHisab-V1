import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateEarnedLeaveFromAttendance,
  calculateFinalSettlement,
  estimateWorkedDaysFromTenure,
  formatSettlementShareText,
} from './finalSettlementEngine';

test('Resignation under 1 year yields 0 service benefit but includes leave encashment and pending wages/OT', () => {
  const res = calculateFinalSettlement({
    joinDate: '2026-01-01',
    separationDate: '2026-09-15',
    basicWage: 9180,
    grossSalary: 17000,
    hourlyOtRate: 88.27,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 12,
    pendingWorkedDays: 15,
    pendingOtHours: 10,
    advanceDeduction: 500,
  });

  assert.equal(res.isValidRange, true);
  assert.equal(res.serviceBenefitEligible, false);
  assert.equal(res.statutoryCompletedYears, 0);
  assert.equal(res.serviceBenefitAmount, 0);
  assert.equal(res.resignationNoticeDeduction, 0);
  assert.equal(res.leaveEncashmentAmount, Math.round(((17000 / 30) * 12) * 100) / 100);
  assert.equal(res.pendingWagesAmount, Math.round(((17000 / 30) * 15) * 100) / 100);
  assert.equal(res.pendingOtAmount, 882.7);
  assert.equal(
    res.netSettlement,
    Math.round((res.leaveEncashmentAmount + res.pendingWagesAmount + res.pendingOtAmount - 500) * 100) / 100
  );
});

test('Amended 2026 Sec. 27(4) resignation tiers: 1–3 yrs = 7d/yr, >3–9 yrs = 15d/yr, 10+ yrs = 30d/yr', () => {
  const threeYears = calculateFinalSettlement({
    joinDate: '2023-06-01',
    separationDate: '2026-06-10',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(threeYears.statutoryCompletedYears, 3);
  assert.equal(threeYears.serviceBenefitDaysPerYear, 7);
  // (9000/30) * 7 * 3 = 6300
  assert.equal(threeYears.serviceBenefitAmount, 6300);

  const sixYears = calculateFinalSettlement({
    joinDate: '2020-01-01',
    separationDate: '2025-08-10',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(sixYears.roundedUpBySixMonthRule, true);
  assert.equal(sixYears.statutoryCompletedYears, 6);
  assert.equal(sixYears.serviceBenefitDaysPerYear, 15);
  // (9000/30) * 15 * 6 = 27000
  assert.equal(sixYears.serviceBenefitAmount, 27000);
});

test('Auto Gratuity (Sec. 2(10)) gives 30 days/yr under 10 yrs and automatically steps up to 45 days/yr at 10+ yrs', () => {
  const sevenYears = calculateFinalSettlement({
    joinDate: '2019-01-01',
    separationDate: '2026-01-15',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'gratuity_auto',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(sevenYears.statutoryCompletedYears, 7);
  assert.equal(sevenYears.serviceBenefitDaysPerYear, 30);
  // (9000/30) * 30 * 7 = 63,000
  assert.equal(sevenYears.serviceBenefitAmount, 63000);

  const tenYears = calculateFinalSettlement({
    joinDate: '2016-01-01',
    separationDate: '2026-02-01',
    basicWage: 12000,
    grossSalary: 21500,
    hourlyOtRate: 115.38,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'gratuity_auto',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(tenYears.statutoryCompletedYears, 10);
  assert.equal(tenYears.serviceBenefitDaysPerYear, 45);
  // (12000/30) * 45 * 10 = 180,000
  assert.equal(tenYears.serviceBenefitAmount, 180000);
});

test('Resignation at 10+ years deducts 60 days basic if notice not served', () => {
  const withoutNotice = calculateFinalSettlement({
    joinDate: '2016-01-01',
    separationDate: '2026-02-01',
    basicWage: 12000,
    grossSalary: 21500,
    hourlyOtRate: 115.38,
    separationReason: 'resignation',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });

  assert.equal(withoutNotice.serviceBenefitDaysPerYear, 30);
  assert.equal(withoutNotice.serviceBenefitAmount, 120000);
  assert.equal(withoutNotice.resignationNoticeDeductionDays, 60);
  assert.equal(withoutNotice.resignationNoticeDeduction, 24000);
  assert.equal(withoutNotice.netSettlement, 96000);
});

test('Retrenchment (Sec 20) and Termination (Sec 26) grant notice pay and 30d/yr compensation', () => {
  const retrenched = calculateFinalSettlement({
    joinDate: '2023-05-01',
    separationDate: '2026-05-01',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'retrenchment',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(retrenched.statutoryCompletedYears, 3);
  assert.equal(retrenched.serviceBenefitAmount, 27000);
  assert.equal(retrenched.noticePayDays, 30);
  // Statutory Notice Pay default is Basic + DA: 9000/30 * 30 = 9000
  assert.equal(retrenched.noticePayAmount, 9000);
  assert.equal(retrenched.netSettlement, 36000);

  const retrenchedGrossPolicy = calculateFinalSettlement({
    joinDate: '2023-05-01',
    separationDate: '2026-05-01',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'retrenchment',
    noticeServedOrGiven: false,
    noticePayWageBase: 'gross',
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(retrenchedGrossPolicy.noticePayAmount, 17000);
  assert.equal(retrenchedGrossPolicy.netSettlement, 44000);

  const terminated = calculateFinalSettlement({
    joinDate: '2024-01-01',
    separationDate: '2026-01-10',
    basicWage: 9000,
    grossSalary: 18000,
    hourlyOtRate: 86.54,
    separationReason: 'termination',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(terminated.noticePayDays, 120);
  // 9000/30 * 120 = 36000
  assert.equal(terminated.noticePayAmount, 36000);
  assert.equal(terminated.netSettlement, 54000);
});

test('Earned Leave calculator computes 1 day per 18 or 14 worked days with 40d factory & 60d extended caps', () => {
  const std18 = calculateEarnedLeaveFromAttendance({
    presentDays: 360,
    takenAnnualLeaveDays: 5,
    divisor: 18,
  });
  assert.equal(std18.grossEarnedDays, 20);
  assert.equal(std18.remainingDays, 15);
  assert.equal(std18.cappedAtLimit, false);

  const amended14FactoryCap = calculateEarnedLeaveFromAttendance({
    presentDays: 1120,
    takenAnnualLeaveDays: 5,
    divisor: 14,
    maxCapDays: 40,
  });
  // 1120 / 14 = 80; 80 - 5 = 75 -> capped at 40 days (Sec. 117(5)(a) factory ceiling)
  assert.equal(amended14FactoryCap.grossEarnedDays, 80);
  assert.equal(amended14FactoryCap.uncappedRemainingDays, 75);
  assert.equal(amended14FactoryCap.cappedAtLimit, true);
  assert.equal(amended14FactoryCap.remainingDays, 40);

  const amended14CommercialCap = calculateEarnedLeaveFromAttendance({
    presentDays: 1120,
    takenAnnualLeaveDays: 5,
    divisor: 14,
    maxCapDays: 60,
  });
  assert.equal(amended14CommercialCap.remainingDays, 60);

  const estimatedDays = estimateWorkedDaysFromTenure('2025-01-01', '2026-01-01');
  assert.equal(estimatedDays, 312);
});

test('Localized Bengali share summary formats cleanly with 2026 Sec. 30 & Sec. 123(2) deadlines', () => {
  const res = calculateFinalSettlement({
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'retirement',
    noticeServedOrGiven: true,
    gratuityPolicy: 'gratuity_auto',
    unavailedEarnedLeaveDays: 10,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
    festivalBonusDue: 4500,
    providentFundDue: 12000,
  });

  const textBn = formatSettlementShareText({
    workerName: 'রহিমা আক্তার',
    workerId: 'DKL-4082',
    companyName: 'Desh Knitwear',
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    reasonLabel: 'অবসর',
    result: res,
    language: 'bn',
  });
  assert.ok(textBn.includes('২০২৬'));
  assert.ok(textBn.includes('ধারা ১২৩(২)'));
  assert.ok(textBn.includes('ধারা ১২৩(১)'));
  assert.ok(textBn.includes('ধারা ৩০'));
  assert.ok(textBn.includes('উৎসব বোনাস'));
  assert.ok(textBn.includes('প্রভিডেন্ট ফান্ড'));
  assert.equal(res.paymentDeadlineWorkingDays, 30);
  assert.equal(res.wagesPaymentDeadlineWorkingDays, 30);
});

test('Sec. 2(65) 6-month rounding at 9 yrs 6 mos steps up Auto Gratuity to 45d/yr and invalid range safely zeros severance', () => {
  const nineHalf = calculateFinalSettlement({
    joinDate: '2016-01-01',
    separationDate: '2025-07-10',
    basicWage: 12000,
    grossSalary: 21500,
    hourlyOtRate: 115.38,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'gratuity_auto',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(nineHalf.roundedUpBySixMonthRule, true);
  assert.equal(nineHalf.statutoryCompletedYears, 10);
  assert.equal(nineHalf.serviceBenefitDaysPerYear, 45);
  assert.equal(nineHalf.serviceBenefitAmount, 180000);

  const invalid = calculateFinalSettlement({
    joinDate: '2026-06-01',
    separationDate: '2026-01-01',
    basicWage: 9180,
    grossSalary: 17000,
    hourlyOtRate: 88.27,
    separationReason: 'resignation',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(invalid.isValidRange, false);
  assert.equal(invalid.serviceBenefitAmount, 0);
  assert.equal(invalid.resignationNoticeDeduction, 0);
});

test('Dearness Allowance, partial notice shortfall, workerCategory, Sec. 119 EL base & multi-month arrears calculate accurately', () => {
  const partialResign = calculateFinalSettlement({
    joinDate: '2023-01-01',
    separationDate: '2026-01-10',
    basicWage: 9000,
    dearnessAllowance: 3000, // statutoryBasicBase = 12000 -> 400/day
    grossSalary: 18000, // 600/day
    hourlyOtRate: 115.38,
    separationReason: 'resignation',
    workerCategory: 'permanent_monthly',
    noticeServedOrGiven: false,
    noticeServedDays: 20, // 60 - 20 = 40 days shortfall -> 40 * 400 = 16000 deduction
    leaveEncashmentWageBase: 'basic_da', // factory policy: 400/day
    gratuityPolicy: 'statutory', // 3 yrs -> 7d/yr -> 400 * 7 * 3 = 8400
    unavailedEarnedLeaveDays: 10, // 400 * 10 = 4000
    pendingWorkedDays: 45, // multi-month arrears -> 600 * 45 = 27000
    pendingOtHours: 0,
    festivalBonusDue: 6000,
    providentFundDue: 10000,
    advanceDeduction: 1000,
    otherDeduction: 500,
  });

  assert.equal(partialResign.statutoryBasicBase, 12000);
  assert.equal(partialResign.serviceBenefitAmount, 8400);
  assert.equal(partialResign.noticeShortfallDays, 40);
  assert.equal(partialResign.resignationNoticeDeduction, 16000);
  assert.equal(partialResign.leaveEncashmentAmount, 4000);
  assert.equal(partialResign.pendingWagesAmount, 27000);
  assert.equal(partialResign.totalEarnings, 8400 + 4000 + 27000 + 6000 + 10000);
  assert.equal(partialResign.totalDeductions, 16000 + 1000 + 500);
  assert.equal(partialResign.netSettlement, 55400 - 17500);

  const nonMonthlyTerm = calculateFinalSettlement({
    joinDate: '2024-01-01',
    separationDate: '2026-01-10',
    basicWage: 9000,
    grossSalary: 18000,
    hourlyOtRate: 86.54,
    separationReason: 'termination',
    workerCategory: 'permanent_other', // 60 days notice
    noticeServedOrGiven: false,
    noticeServedDays: 15, // shortfall 45d
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(nonMonthlyTerm.requiredNoticeDays, 60);
  assert.equal(nonMonthlyTerm.noticePayDays, 45);
  assert.equal(nonMonthlyTerm.noticePayAmount, 13500);

  const tempWorker = calculateFinalSettlement({
    joinDate: '2024-01-01',
    separationDate: '2026-01-10',
    basicWage: 9000,
    grossSalary: 18000,
    hourlyOtRate: 86.54,
    separationReason: 'termination',
    workerCategory: 'temporary',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 5,
    pendingWorkedDays: 10,
    pendingOtHours: 0,
  });
  assert.equal(tempWorker.serviceBenefitEligible, false);
  assert.equal(tempWorker.serviceBenefitAmount, 0);
  assert.equal(tempWorker.requiredNoticeDays, 30);
  assert.equal(tempWorker.noticePayDays, 30);

  const tempOtherWorker = calculateFinalSettlement({
    joinDate: '2024-01-01',
    separationDate: '2026-01-10',
    basicWage: 9000,
    grossSalary: 18000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation',
    workerCategory: 'temporary_other', // Sec. 27(2)(b): 14 days notice
    noticeServedOrGiven: false,
    noticeServedDays: 4, // shortfall 10d -> 10 * 300 = 3000
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(tempOtherWorker.serviceBenefitEligible, false);
  assert.equal(tempOtherWorker.requiredNoticeDays, 14);
  assert.equal(tempOtherWorker.resignationNoticeDeductionDays, 10);
  assert.equal(tempOtherWorker.resignationNoticeDeduction, 3000);
});

test('reconcileAppDataForSettlement enforces tenure bounds, excludes holiday adjustments & paid slips, and aggregates multi-month arrears', async () => {
  const { reconcileAppDataForSettlement } = await import('./finalSettlementEngine');

  const profile = {
    id: 'u1',
    full_name: 'Karim',
    worker_id: 'K-10',
    company_id: 'c1',
    branch: '',
    designation: 'op',
    grade_id: 'g4',
    base_salary: 17000,
    dearness_allowance: 1000,
    custom_ot_rate: null,
    attendance_bonus: 1000,
    target_bonus: 500,
    festival_bonus: 0,
    snack_bill_rate: 50,
    night_bill_rate: 120,
    join_date: '2025-01-01',
  };
  const grade = {
    basic_wage: 9000,
    house_rent: 4500,
    medical: 900,
    conveyance: 600,
    food: 1000,
  };

  const recon = reconcileAppDataForSettlement({
    userId: 'u1',
    joinDate: '2026-10-01',
    separationDate: '2026-12-10',
    profile,
    grade,
    attendance: [
      // Out of range (before joinDate) -> MUST be excluded
      { id: 'a0', user_id: 'u1', date: '2026-09-25', status: 'present', note: '', is_holiday_adjustment: false },
      // Paid month (Oct 2026 locked PaySlip) -> present for lifetime/EL, excluded from unpaid wages
      { id: 'a1', user_id: 'u1', date: '2026-10-05', status: 'present', note: '', is_holiday_adjustment: false },
      // Unpaid Nov 2026: 1 present + 1 compensatory holiday adjustment (must NOT double count!)
      { id: 'a2', user_id: 'u1', date: '2026-11-02', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a3', user_id: 'u1', date: '2026-11-05', status: 'holiday_duty', note: '', is_holiday_adjustment: true },
      // Unpaid Dec 2026: 2 present days + 1 paid Friday inside [Dec 1..10] (Dec 4 is Friday!)
      { id: 'a4', user_id: 'u1', date: '2026-12-01', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a5', user_id: 'u1', date: '2026-12-02', status: 'present', note: '', is_holiday_adjustment: false },
    ],
    overtime: [
      { id: 'o0', user_id: 'u1', date: '2026-09-25', hours: 5, snack_bill: true, night_bill: true, calculated_amount: 0 },
      { id: 'o1', user_id: 'u1', date: '2026-10-05', hours: 3, snack_bill: true, night_bill: false, calculated_amount: 0 },
      { id: 'o2', user_id: 'u1', date: '2026-11-02', hours: 2, snack_bill: true, night_bill: true, calculated_amount: 0 },
      { id: 'o3', user_id: 'u1', date: '2026-12-02', hours: 4, snack_bill: false, night_bill: true, calculated_amount: 0 },
    ],
    leaves: [
      {
        id: 'l1',
        user_id: 'u1',
        leave_type: 'annual',
        start_date: '2026-11-10',
        end_date: '2026-11-11',
        reason: 'Personal',
        status: 'approved',
      },
    ],
    paySlips: [
      {
        id: 's1',
        user_id: 'u1',
        month_year: '2026-10',
        basic_salary: 9000,
        ot_amount: 288,
        allowances: 50,
        festival_bonus: 0,
        attendance_bonus: 1000,
        deductions: 0,
        net_salary: 18338,
        present_days: 26,
        ot_hours: 3,
        locked: true,
      },
    ],
  });

  // Lifetime present within tenure: a1 (1), a2 (1), a4 (1), a5 (1) = 4 (a3 holiday adjustment & a0 pre-tenure excluded)
  assert.equal(recon.lifetimeStats.presentDays, 4);
  assert.equal(recon.lifetimeStats.totalOtHours, 6 + 3); // o1 (3) + o2 (2) + o3 (4) = 9
  assert.equal(recon.lifetimeStats.nightCount, 2); // o2 + o3
  // Oct 2026 is locked so excluded from unpaid arrears
  assert.equal(recon.unpaid.paidMonthsExcludedCount, 1);
  assert.equal(recon.unpaid.unpaidMonthCount, 2); // Nov & Dec
  assert.equal(recon.unpaid.pendingOtHours, 6); // o2 (2) + o3 (4)
  assert.equal(recon.earnedLeave.approvedAnnualLeaveTakenDays, 2);
  // Nov has 1 logged work + 2 approved annual leave + 4 paid Fridays + Dec has 2 logged + 1 paid Friday -> >0
  assert.ok(recon.unpaid.pendingWorkedDays >= 10);
});

test('reconcileAppDataForSettlement separates advance vs other deductions and preserves historical OT calculated_amount', async () => {
  const { reconcileAppDataForSettlement } = await import('./finalSettlementEngine');

  const profile = {
    id: 'u2',
    full_name: 'Nusrat',
    worker_id: 'N-20',
    company_id: 'c1',
    branch: '',
    designation: 'op',
    grade_id: 'g4',
    base_salary: 18000,
    dearness_allowance: 1000,
    custom_ot_rate: null,
    attendance_bonus: 500,
    target_bonus: 0,
    festival_bonus: 0,
    snack_bill_rate: 40,
    night_bill_rate: 100,
    join_date: '2026-01-01',
  };
  const grade = {
    basic_wage: 9500,
    house_rent: 4750,
    medical: 950,
    conveyance: 800,
    food: 1000,
  };

  const recon = reconcileAppDataForSettlement({
    userId: 'u2',
    joinDate: '2026-10-01',
    separationDate: '2026-11-30',
    profile,
    grade,
    attendance: [
      { id: 'a1', user_id: 'u2', date: '2026-11-02', status: 'present', note: '', is_holiday_adjustment: false },
    ],
    overtime: [
      // Historical OT saved at older rate: 2h * 75 = 150 pure OT only (lower than current ~100.96/h * 2 = 201.92)
      {
        id: 'o1',
        user_id: 'u2',
        date: '2026-11-02',
        hours: 2,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 150,
        hourly_ot_rate: 75,
        allowance_pay: 0,
        calculated_amount_includes_allowances: false,
      },
    ],
    leaves: [],
    paySlips: [
      {
        id: 's1',
        user_id: 'u2',
        month_year: '2026-10',
        basic_salary: 9500,
        ot_amount: 0,
        allowances: 0,
        festival_bonus: 0,
        attendance_bonus: 0,
        advance_deduction: 1200,
        other_deduction: 300,
        deductions: 1500,
        net_salary: 16500,
        present_days: 22,
        ot_hours: 0,
        locked: false,
      },
    ],
  });

  // Historical pure OT 150 + snack bill 40 = 190 (NOT recalculated at higher current rate)
  assert.equal(recon.lifetimeStats.totalOtAndBillPay, 190);
  // Advance and Other Deductions stay cleanly separated
  assert.equal(recon.unpaid.pendingAdvanceDeduction, 1200);
  assert.equal(recon.unpaid.pendingOtherDeduction, 300);
  assert.equal(recon.unpaid.pendingDeductions, 1500);
});

test('Phase 5 Final Settlement: Statutory & undefined EL caps never fabricate 40, preserve custom & legacy tri-state flags, and handle transitions', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const {
    getDefaultEarnedLeaveCap,
    resolveSettlementEarnedLeaveCapFromPolicy,
    parsePersistedSettlementPrefs,
    resolveInitialSettlementLeaveCap,
  } = await import('./finalSettlementEngine');
  const { calculateAuthoritativeEarnedLeave } = await import('./leaveHolidayEngine');

  // 1–5. Established statutory caps preserved
  assert.equal(getDefaultEarnedLeaveCap('factory', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCap('road_transport', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCap('tea_plantation', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('shop', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('commercial_industrial', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('factory', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCap('tea_plantation', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCap('shop', 'adolescent'), 80);
  assert.equal(getDefaultEarnedLeaveCap('commercial_industrial', 'adolescent'), 80);

  // 6–10. Undefined statutory caps return null (NO fabricated 40/60/80)
  const undefinedCombos = [
    ['newspaper', 'adult'],
    ['custom', 'adult'],
    ['road_transport', 'adolescent'],
    ['newspaper', 'adolescent'],
    ['custom', 'adolescent'],
  ] as const;
  for (const [est, age] of undefinedCombos) {
    assert.equal(getDefaultEarnedLeaveCap(est, age), null, `Expected null for ${est}/${age}`);
    const pol = resolveSettlementEarnedLeaveCapFromPolicy({
      establishment_type: est,
      worker_age_category: age,
      earned_leave_max_cap: 40, // DB NOT NULL placeholder
      earned_leave_max_cap_is_custom: false,
    });
    assert.equal(pol.capDays, null);
    assert.equal(pol.source, 'undefined');
    assert.equal(pol.statutoryCap, null);

    // Final Settlement calculation and authoritative EL engine produce identical uncapped balance
    const fsCalc = calculateEarnedLeaveFromAttendance({
      presentDays: 1200,
      takenAnnualLeaveDays: 5,
      divisor: 18,
      maxCapDays: pol.capDays,
      establishmentType: est,
      ageCategory: age,
      refusedLeaveDays: 8,
    });
    const authCalc = calculateAuthoritativeEarnedLeave({
      joinDate: '2020-01-01',
      asOfDate: '2026-06-01',
      eligibleWorkedDays: 1200,
      divisor: 18,
      maxAccumulationCap: pol.capDays,
      usedDays: 5,
      refusedLeaveAdjustments: 8,
    });
    assert.equal(fsCalc.maxCapDays, null);
    assert.equal(fsCalc.cappedAtLimit, false);
    assert.equal(fsCalc.remainingDays, authCalc.remainingDays);
  }

  // 11. Explicit custom cap preserved even on undefined statutory establishment
  const explicitCustom = resolveSettlementEarnedLeaveCapFromPolicy({
    establishment_type: 'newspaper',
    worker_age_category: 'adult',
    earned_leave_max_cap: 55,
    earned_leave_max_cap_is_custom: true,
  });
  assert.equal(explicitCustom.capDays, 55);
  assert.equal(explicitCustom.source, 'custom');
  assert.equal(explicitCustom.statutoryCap, null);

  // 12. Legacy null and undefined custom flags preserved safely
  const legacyNull = resolveSettlementEarnedLeaveCapFromPolicy({
    establishment_type: 'custom',
    worker_age_category: 'adult',
    earned_leave_max_cap: 50,
    earned_leave_max_cap_is_custom: null,
  });
  assert.equal(legacyNull.capDays, 50);
  assert.equal(legacyNull.source, 'legacy');
  const legacyUndef = resolveSettlementEarnedLeaveCapFromPolicy({
    establishment_type: 'factory',
    worker_age_category: 'adult',
    earned_leave_max_cap: 48,
    earned_leave_max_cap_is_custom: undefined,
  });
  assert.equal(legacyUndef.capDays, 48);
  assert.equal(legacyUndef.source, 'legacy');

  // 13–15. Reload & preference round-trip, legacy auto-40 NOT overriding undefined cap
  const oldAuto40 = parsePersistedSettlementPrefs({ leaveMaxCap: 40 });
  const resolvedNewspaper = resolveInitialSettlementLeaveCap(oldAuto40, {
    establishment_type: 'newspaper',
    worker_age_category: 'adult',
    earned_leave_max_cap: 40,
    earned_leave_max_cap_is_custom: false,
  });
  assert.equal(resolvedNewspaper.capDays, null);
  assert.equal(resolvedNewspaper.isExplicitUiOverride, false);

  const explicitUncapped = parsePersistedSettlementPrefs({
    leaveMaxCap: 'uncapped',
    leaveMaxCapIsExplicit: true,
  });
  const resolvedFactoryUncapped = resolveInitialSettlementLeaveCap(explicitUncapped, {
    establishment_type: 'factory',
    worker_age_category: 'adult',
    earned_leave_max_cap: 40,
    earned_leave_max_cap_is_custom: false,
  });
  assert.equal(resolvedFactoryUncapped.capDays, null);
  assert.equal(resolvedFactoryUncapped.isExplicitUiOverride, true);

  const customPref = parsePersistedSettlementPrefs({
    leaveMaxCap: 75,
    leaveMaxCapIsExplicit: true,
  });
  assert.equal(customPref.leaveMaxCap, 75);
  assert.equal(
    resolveInitialSettlementLeaveCap(customPref, {
      establishment_type: 'custom',
      worker_age_category: 'adult',
      earned_leave_max_cap: 40,
      earned_leave_max_cap_is_custom: false,
    }).capDays,
    75
  );

  // Invalid pref values safely ignored
  const invalidPrefs = parsePersistedSettlementPrefs({
    leaveMaxCap: -10,
    leaveDivisor: 99,
    workerCategory: 'unknown',
  });
  assert.equal(invalidPrefs.leaveMaxCap, undefined);
  assert.equal(invalidPrefs.leaveDivisor, undefined);
  assert.equal(invalidPrefs.workerCategory, undefined);

  // 13–14. Capped -> undefined and undefined -> capped transitions follow policy when not explicit
  const emptyPrefs = parsePersistedSettlementPrefs({});
  assert.equal(
    resolveInitialSettlementLeaveCap(emptyPrefs, {
      establishment_type: 'factory',
      worker_age_category: 'adult',
      earned_leave_max_cap: 40,
      earned_leave_max_cap_is_custom: false,
    }).capDays,
    40
  );
  assert.equal(
    resolveInitialSettlementLeaveCap(emptyPrefs, {
      establishment_type: 'newspaper',
      worker_age_category: 'adult',
      earned_leave_max_cap: 40,
      earned_leave_max_cap_is_custom: false,
    }).capDays,
    null
  );
  assert.equal(
    resolveInitialSettlementLeaveCap(emptyPrefs, {
      establishment_type: 'shop',
      worker_age_category: 'adolescent',
      earned_leave_max_cap: 80,
      earned_leave_max_cap_is_custom: false,
    }).capDays,
    80
  );

  // 16. Static safety check: FinalSettlementPage must never import/call legacy fallback helpers or cap input at max="120"
  const pageSrc = readFileSync(resolve(process.cwd(), 'src/pages/FinalSettlementPage.tsx'), 'utf8');
  assert.equal(pageSrc.includes('getDefaultEarnedLeaveCap'), false);
  assert.equal(pageSrc.includes('getDefaultEarnedLeaveCapForEstablishment'), false);
  assert.equal(pageSrc.includes('max="120"'), false);
  assert.match(pageSrc, /isDemoUserId\(userId\)\s*\?\s*window\.sessionStorage\s*:\s*window\.localStorage/);
});

test('Phase 5 Final Settlement: Occupancy deduplication, pending leave isolation, refused leave year bounds, historical unpaid OT snapshot, blank owner & invalid range safety', async () => {
  const { reconcileAppDataForSettlement } = await import('./finalSettlementEngine');

  const profile = {
    id: 'owner-1',
    full_name: 'Salma',
    worker_id: 'S-100',
    company_id: 'c1',
    branch: '',
    designation: 'op',
    grade_id: 'g4',
    base_salary: 18000,
    dearness_allowance: 0,
    custom_ot_rate: null,
    attendance_bonus: 500,
    target_bonus: 0,
    festival_bonus: 0,
    snack_bill_rate: 40,
    night_bill_rate: 100,
    join_date: '2025-01-01',
  };
  const grade = {
    basic_wage: 10400, // Current OT rate: 10400 * 2 / 208 = 100/h
    house_rent: 5200,
    medical: 800,
    conveyance: 600,
    food: 1000,
  };

  // Duplicate identical first_half annual leave MUST count as 0.5, NOT 1.0
  // Pending annual leave MUST NOT be counted as approvedAnnualLeaveTakenDays
  // Rejected & cancelled leave MUST NOT reduce balance
  // Refused leave outside [joinYear .. sepYear] MUST be excluded
  // Locked PaySlip MUST win over an unlocked duplicate for the same month
  // Historical unpaid OT snapshot MUST preserve pureOtPay (2h * 70 = 140, NOT 2h * 100 = 200)
  const recon = reconcileAppDataForSettlement({
    userId: 'owner-1',
    joinDate: '2026-01-01',
    separationDate: '2026-12-31',
    profile,
    grade,
    attendance: [
      { id: 'a1', user_id: 'owner-1', date: '2026-11-02', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a2', user_id: 'owner-1', date: '2026-11-02', status: 'present', note: 'dup', is_holiday_adjustment: false },
      { id: 'a3', user_id: 'other-user', date: '2026-11-03', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a4', user_id: '   ', date: '2026-11-04', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a5', user_id: 'owner-1', date: '2027-01-05', status: 'present', note: 'future', is_holiday_adjustment: false },
    ],
    overtime: [
      {
        id: 'o1',
        user_id: 'owner-1',
        date: '2026-11-02',
        hours: 2,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 180, // 140 pure OT + 40 snack (combined)
        hourly_ot_rate: 70,
        allowance_pay: 40,
        calculated_amount_includes_allowances: true,
      },
      { id: 'o-foreign', user_id: 'other-user', date: '2026-11-02', hours: 5, snack_bill: true, night_bill: true, calculated_amount: 640 },
    ],
    leaves: [
      { id: 'l1', user_id: 'owner-1', leave_type: 'annual', start_date: '2026-10-10', end_date: '2026-10-10', day_portion: 'first_half', reason: '', status: 'taken' },
      { id: 'l2', user_id: 'owner-1', leave_type: 'annual', start_date: '2026-10-10', end_date: '2026-10-10', day_portion: 'first_half', reason: 'dup', status: 'approved' },
      { id: 'l3', user_id: 'owner-1', leave_type: 'annual', start_date: '2026-10-15', end_date: '2026-10-16', reason: 'pending', status: 'pending' },
      { id: 'l4', user_id: 'owner-1', leave_type: 'annual', start_date: '2026-10-20', end_date: '2026-10-22', reason: 'rej', status: 'rejected' },
      { id: 'l5', user_id: 'owner-1', leave_type: 'annual', start_date: '2026-10-25', end_date: '2026-10-26', reason: 'can', status: 'cancelled' },
    ],
    leaveAdjustments: [
      { id: 'adj-in', user_id: 'owner-1', leave_type: 'annual', leave_year: 2026, adjustment_type: 'refused_leave_adjustment', days: 6, reason: 'refused 2026', effective_date: '2026-12-01' },
      { id: 'adj-old', user_id: 'owner-1', leave_type: 'annual', leave_year: 2024, adjustment_type: 'refused_leave_adjustment', days: 9, reason: 'outside tenure', effective_date: '2024-12-01' },
      { id: 'adj-other', user_id: 'other-user', leave_type: 'annual', leave_year: 2026, adjustment_type: 'refused_leave_adjustment', days: 10, reason: 'foreign', effective_date: '2026-12-01' },
    ],
    paySlips: [
      {
        id: 'slip-locked',
        user_id: 'owner-1',
        month_year: '2026-10',
        basic_salary: 10400,
        ot_amount: 0,
        allowances: 0,
        festival_bonus: 0,
        attendance_bonus: 0,
        deductions: 0,
        net_salary: 18000,
        present_days: 26,
        ot_hours: 0,
        locked: true,
      },
      {
        id: 'slip-unlocked-dup',
        user_id: 'owner-1',
        month_year: '2026-10',
        basic_salary: 10400,
        ot_amount: 500,
        allowances: 0,
        festival_bonus: 0,
        attendance_bonus: 0,
        deductions: 0,
        net_salary: 18500,
        present_days: 26,
        ot_hours: 5,
        locked: false,
      },
    ],
  });

  // Duplicate attendance, foreign user, blank userId, future date all excluded
  assert.equal(recon.earnedLeave.approvedAnnualLeaveTakenDays, 0.5);
  assert.equal(recon.earnedLeave.pendingAnnualLeaveDays, 2);
  assert.equal(recon.earnedLeave.refusedLeaveDays, 6);
  assert.equal(recon.unpaid.paidMonthsExcludedCount, 1);
  assert.equal(recon.unpaid.unpaidMonthCount, 1); // Only Nov 2026
  assert.equal(recon.unpaid.pendingOtHours, 2);
  assert.equal(recon.unpaid.pendingOtPurePay, 140);
  assert.equal(recon.unpaid.hasHistoricalOtSnapshot, true);
  assert.equal(recon.unpaid.pendingAllowances, 40);

  // Final Settlement preserves pendingOtAmountOverride verbatim
  const fs = calculateFinalSettlement({
    joinDate: '2026-01-01',
    separationDate: '2026-12-31',
    basicWage: 10400,
    grossSalary: 18000,
    hourlyOtRate: 100,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 10,
    pendingWorkedDays: 5,
    pendingOtHours: recon.unpaid.pendingOtHours,
    pendingOtAmountOverride: recon.unpaid.pendingOtPurePay,
    pendingAllowances: recon.unpaid.pendingAllowances,
  });
  assert.equal(fs.pendingOtAmount, 140);

  // Whitespace userId rejects all rows
  const blankRecon = reconcileAppDataForSettlement({
    userId: '   ',
    joinDate: '2026-01-01',
    separationDate: '2026-12-31',
    profile,
    grade,
    attendance: [{ id: 'a1', user_id: 'owner-1', date: '2026-11-02', status: 'present', note: '', is_holiday_adjustment: false }],
    overtime: [],
    leaves: [],
    paySlips: [],
  });
  assert.equal(blankRecon.lifetimeStats.presentDays, 0);

  // Invalid/reversed date range excludes attendance/OT from lifetimeStats
  const invalidRangeRecon = reconcileAppDataForSettlement({
    userId: 'owner-1',
    joinDate: '2026-12-31',
    separationDate: '2026-01-01',
    profile,
    grade,
    attendance: [{ id: 'a1', user_id: 'owner-1', date: '2026-06-01', status: 'present', note: '', is_holiday_adjustment: false }],
    overtime: [],
    leaves: [],
    paySlips: [],
  });
  assert.equal(invalidRangeRecon.isValidRange, false);
  assert.equal(invalidRangeRecon.lifetimeStats.presentDays, 0);
});

test('Phase 5 Final Settlement: Boundary tenures (1y-1d, 1y, 5m29d, 9y6m, 10y) and negative net share transparency', () => {
  const base = {
    basicWage: 9000,
    grossSalary: 15000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation' as const,
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory' as const,
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  };

  // 1 year minus 1 day -> NOT eligible
  const under1y = calculateFinalSettlement({ ...base, joinDate: '2025-01-01', separationDate: '2025-12-31' });
  assert.equal(under1y.serviceBenefitEligible, false);
  assert.equal(under1y.statutoryCompletedYears, 0);

  // Exactly 1 year -> eligible, 1 year
  const exact1y = calculateFinalSettlement({ ...base, joinDate: '2025-01-01', separationDate: '2026-01-01' });
  assert.equal(exact1y.serviceBenefitEligible, true);
  assert.equal(exact1y.statutoryCompletedYears, 1);

  // 1 year + 5 months + 29 days -> does NOT round up
  const noRound = calculateFinalSettlement({ ...base, joinDate: '2025-01-01', separationDate: '2026-06-30' });
  assert.equal(noRound.roundedUpBySixMonthRule, false);
  assert.equal(noRound.statutoryCompletedYears, 1);

  // Deductions exceeding earnings -> transparently flagged in result & share text
  const neg = calculateFinalSettlement({
    ...base,
    joinDate: '2025-01-01',
    separationDate: '2026-01-01',
    advanceDeduction: 50000,
  });
  assert.equal(neg.deductionsExceedEarnings, true);
  assert.ok(neg.rawNetSettlement < 0);
  assert.equal(neg.netSettlement, 0);
  const shareEn = formatSettlementShareText({
    workerName: 'Test',
    workerId: 'T-1',
    companyName: 'Factory',
    joinDate: '2025-01-01',
    separationDate: '2026-01-01',
    reasonLabel: 'Resignation',
    result: neg,
    language: 'en',
  });
  const shareBn = formatSettlementShareText({
    workerName: 'টেস্ট',
    workerId: 'T-1',
    companyName: 'কারখানা',
    joinDate: '2025-01-01',
    separationDate: '2026-01-01',
    reasonLabel: 'পদত্যাগ',
    result: neg,
    language: 'bn',
  });
  assert.match(shareEn, /Deductions exceed earnings/);
  assert.match(shareBn, /মোট কর্তন মোট পাওনার চেয়ে বেশি/);
});
