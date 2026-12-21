import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDailyOtAmount,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  calculateMonthlyPayroll,
} from './calculations';
import type { AttendanceRecord, OvertimeRecord, WageGrade, WorkerProfile } from '../types/rmg';

const grade4: WageGrade = {
  id: 'g4',
  grade_name: 'Grade 4 (General Helper - Entry)',
  basic_wage: 6700,
  house_rent: 3350,
  medical: 750,
  conveyance: 450,
  food: 1250,
  default_ot_rate: 64.42,
};

const baseProfile: WorkerProfile = {
  id: 'u1',
  full_name: 'Rahima Begum',
  company_id: 'c1',
  branch: 'Gazipur Unit-1',
  worker_id: 'RMG-4021',
  join_date: '2024-01-10',
  grade_id: 'g4',
  base_salary: 12500,
  custom_ot_rate: null,
  attendance_bonus: 300,
  target_bonus: 200,
  festival_bonus: 6700,
};

test('208-hour OT rule excludes house rent, medical, conveyance, and food', () => {
  // (6700 / 208) * 2 = 64.423076... -> 64.42
  assert.equal(calculateHourlyOtRate(6700), 64.42);
  // Grade 1: (8200 / 208) * 2 = 78.84615... -> 78.85
  assert.equal(calculateHourlyOtRate(8200), 78.85);
  // Custom override respected
  assert.equal(calculateHourlyOtRate(6700, 72.5), 72.5);
  // Invalid/zero basic wage returns 0
  assert.equal(calculateHourlyOtRate(0), 0);
});

test('2023 RMG Minimum Wage Grade 4 totals 12,500 BDT', () => {
  assert.equal(calculateGrossFromGrade(grade4), 12500);
});

import {
  calculateDailyEarningBreakdown,
  calculateDailyTotalEarned,
  calculateLifetimeOtHours,
  calculateLifetimeOtSummary,
  calculateOtFromEndTime,
  calculatePresentDaysForMonth,
  countCompletedHolidayAdjustments,
  getSmartAllowancesForOt,
} from './calculations';

test('Daily OT amount includes snack (40 Tk) and night (100 Tk) allowances properly', () => {
  const res = calculateDailyOtAmount({
    hours: 2.5,
    hourlyOtRate: 64.42,
    snackBill: true,
    nightBill: true,
  });
  assert.equal(res.otPay, 161.05);
  assert.equal(res.allowancePay, 140);
  assert.equal(res.total, 301.05);
});

test('Monthly payroll grants attendance bonus when zero absences and deducts when absent', () => {
  const attendanceNoAbsent: AttendanceRecord[] = [
    { id: 'a1', user_id: 'u1', date: '2026-12-01', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'a2', user_id: 'u1', date: '2026-12-04', status: 'friday_duty', note: '', is_holiday_adjustment: false },
  ];
  const overtime: OvertimeRecord[] = [
    { id: 'o1', user_id: 'u1', date: '2026-12-01', hours: 2, snack_bill: true, night_bill: false, calculated_amount: 168.84 },
  ];

  const clean = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: baseProfile,
    grade: grade4,
    attendance: attendanceNoAbsent,
    overtime,
    includeFestivalBonus: false,
  });

  assert.equal(clean.attendanceBonusEarned, 300);
  assert.equal(clean.absenceDeduction, 0);
  assert.equal(clean.otAmount, 128.84);
  assert.equal(clean.holidayDutyBonus, 223.33); // 6700 / 30 = 223.33
  assert.equal(clean.netSalary, 13392.17); // 12500 + 128.84 + 40 + 223.33 + 300 + 200

  const withAbsence = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: baseProfile,
    grade: grade4,
    attendance: [
      ...attendanceNoAbsent,
      { id: 'a3', user_id: 'u1', date: '2026-12-02', status: 'absent', note: 'Sick', is_holiday_adjustment: false },
    ],
    overtime,
    includeFestivalBonus: true,
  });

  assert.equal(withAbsence.attendanceBonusEarned, 0);
  assert.equal(withAbsence.absenceDeduction, 223.33);
  assert.equal(withAbsence.festivalBonus, 6700);
});

test('Lifetime OT hours and monthly present days out of 26 compute accurately', () => {
  const ot: OvertimeRecord[] = [
    { id: '1', user_id: 'u1', date: '2026-11-29', hours: 4, snack_bill: true, night_bill: false, calculated_amount: 300 },
    { id: '2', user_id: 'u1', date: '2026-12-01', hours: 2.5, snack_bill: true, night_bill: false, calculated_amount: 201 },
  ];
  assert.equal(calculateLifetimeOtHours(ot), 6.5);

  const att: AttendanceRecord[] = [
    { id: 'a1', user_id: 'u1', date: '2026-12-01', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'a2', user_id: 'u1', date: '2026-12-02', status: 'absent', note: '', is_holiday_adjustment: false },
    { id: 'a3', user_id: 'u1', date: '2026-12-04', status: 'friday_duty', note: '', is_holiday_adjustment: false },
  ];
  assert.equal(calculatePresentDaysForMonth(att, '2026-12'), 2);
});

test('End-time OT and smart allowance toggles compute accurately from 5 PM off-time', () => {
  const eightPm = calculateOtFromEndTime('20:00');
  assert.equal(eightPm.hours, 3);
  assert.equal(eightPm.endsAfter8Pm, true);
  assert.equal(eightPm.endsAfterMidnight, false);

  const eightThirty = calculateOtFromEndTime('20:30');
  assert.equal(eightThirty.hours, 3.5);
  assert.equal(eightThirty.endsAfter8Pm, true);
  assert.equal(eightThirty.endsAfterMidnight, false);

  const midnight = calculateOtFromEndTime('00:00');
  assert.equal(midnight.hours, 7);
  assert.equal(midnight.endsAfterMidnight, true);

  const afterMidnight = calculateOtFromEndTime('01:00');
  assert.equal(afterMidnight.hours, 8);
  assert.equal(afterMidnight.endsAfterMidnight, true);

  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'endTime', hours: 3, endTime: '20:00' }),
    { snackBill: true, nightBill: false }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'endTime', hours: 3.5, endTime: '20:30' }),
    { snackBill: true, nightBill: false }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'endTime', hours: 7, endTime: '00:00' }),
    { snackBill: true, nightBill: true }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'endTime', hours: 8, endTime: '01:00' }),
    { snackBill: true, nightBill: true }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'hours', hours: 2 }),
    { snackBill: false, nightBill: false }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'hours', hours: 3 }),
    { snackBill: true, nightBill: false }
  );
  assert.deepEqual(
    getSmartAllowancesForOt({ mode: 'hours', hours: 7 }),
    { snackBill: true, nightBill: true }
  );

  assert.equal(
    calculateDailyTotalEarned({ status: 'present', grade: grade4, otEarned: 168.84 }),
    649.61
  );
  assert.equal(
    calculateDailyTotalEarned({ status: 'absent', grade: grade4, otEarned: 200 }),
    0
  );
});

test('Friday Duty calculates (Basic/30) + OT and Holiday Adjustment counts accurately', () => {
  const fridayBreakdown = calculateDailyEarningBreakdown({
    status: 'friday_duty',
    isHolidayAdjustment: false,
    grade: grade4,
    otEarned: 168.84,
  });
  assert.equal(fridayBreakdown.formulaType, 'friday_or_holiday');
  assert.equal(fridayBreakdown.baseWageComponent, 223.33); // 6700 / 30
  assert.equal(fridayBreakdown.otComponent, 168.84);
  assert.equal(fridayBreakdown.total, 392.17);

  const holidayAdjBreakdown = calculateDailyEarningBreakdown({
    status: 'holiday_duty',
    isHolidayAdjustment: true,
    grade: grade4,
    otEarned: 128.84,
  });
  assert.equal(holidayAdjBreakdown.formulaType, 'holiday_adjustment');
  assert.equal(holidayAdjBreakdown.baseWageComponent, 0);
  assert.equal(holidayAdjBreakdown.total, 128.84);

  const records: AttendanceRecord[] = [
    { id: '1', user_id: 'u1', date: '2026-12-04', status: 'holiday_duty', note: '', is_holiday_adjustment: true },
    { id: '2', user_id: 'u1', date: '2026-12-11', status: 'friday_duty', note: '', is_holiday_adjustment: false },
  ];
  assert.equal(countCompletedHolidayAdjustments(records, '2026-12'), 1);
  assert.equal(countCompletedHolidayAdjustments(records), 1);
});

import {
  RMG_2026_GRADES,
  getDefaultDesignationIdForGrade,
  getGradesForSchedule,
  resolveDesignationLabel,
} from '../data/rmgReference';
import { calculateMonthSalary } from './salaryEngine';

test('2026 RMG Wage Schedule covers Grades 1–4 with ৳17,000 entry floor and Rule 102 OT rate', () => {
  const grades2026 = getGradesForSchedule('rmg-2026');
  assert.equal(grades2026.length, 4);
  assert.equal(calculateGrossFromGrade(RMG_2026_GRADES[0]), 21500);
  assert.equal(calculateGrossFromGrade(RMG_2026_GRADES[1]), 20000);
  assert.equal(calculateGrossFromGrade(RMG_2026_GRADES[2]), 19200);
  assert.equal(calculateGrossFromGrade(RMG_2026_GRADES[3]), 17000);
  assert.equal(RMG_2026_GRADES[3].basic_wage, 9180);
  assert.equal(calculateHourlyOtRate(9180), 88.27);
  // Sec. 108 / Rule 102: Basic + Dearness Allowance
  assert.equal(calculateHourlyOtRate(9180, null, 1000), 97.88);
});

test('Configurable factory snack/night bill rates override defaults in payroll and salaryEngine', () => {
  const customProfile: WorkerProfile = {
    ...baseProfile,
    wage_schedule_id: 'rmg-2026',
    grade_id: 'grade-4',
    base_salary: 17000,
    snack_bill_rate: 60,
    night_bill_rate: 150,
    dearness_allowance: 500,
  };
  const att: AttendanceRecord[] = [
    { id: 'a1', user_id: 'u1', date: '2026-12-01', status: 'present', note: '', is_holiday_adjustment: false },
  ];
  const ot: OvertimeRecord[] = [
    { id: 'o1', user_id: 'u1', date: '2026-12-01', hours: 4, snack_bill: true, night_bill: true, calculated_amount: 0 },
  ];

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: customProfile,
    grade: RMG_2026_GRADES[3],
    attendance: att,
    overtime: ot,
    includeFestivalBonus: false,
  });
  // Hourly OT = (9180 + 500) / 208 * 2 = 93.08; 4 hrs = 372.32; Snack+Night = 60 + 150 = 210
  // Non-basic allowances in Grade 4 (4590 + 900 + 600 + 1730 = 7820) + 210 = 8030
  assert.equal(payroll.hourlyOtRate, 93.08);
  assert.equal(payroll.otAmount, 372.32);
  assert.equal(payroll.otAllowancePay, 8030);

  const salary = calculateMonthSalary('u1', 12, 2026, {
    profile: customProfile,
    grade: RMG_2026_GRADES[3],
    attendance: att,
    overtime: ot,
  });
  assert.equal(salary.otAmount, 372.32);
  assert.equal(salary.allowances, 210);
});

test('Grade-to-designation default sync maps Grades 1-4 and resolves custom labels', () => {
  assert.equal(getDefaultDesignationIdForGrade('grade-1'), 'senior-operator');
  assert.equal(getDefaultDesignationIdForGrade('grade-2'), 'sewing-operator');
  assert.equal(getDefaultDesignationIdForGrade('grade-3'), 'junior-operator');
  assert.equal(getDefaultDesignationIdForGrade('grade-4'), 'general-helper');
  assert.equal(resolveDesignationLabel('sewing-operator', 'grade-1', 'en'), 'Sewing Operator');
  assert.equal(resolveDesignationLabel('Line Leader', 'grade-2', 'bn'), 'Line Leader');
});

test('calculateLifetimeOtSummary computes lifetime OT, snack count, night count, and combined total', () => {
  const records: OvertimeRecord[] = [
    { id: '1', user_id: 'u1', date: '2026-11-20', hours: 8, snack_bill: true, night_bill: true, calculated_amount: 0 },
    { id: '2', user_id: 'u1', date: '2026-12-01', hours: 4, snack_bill: true, night_bill: false, calculated_amount: 0 },
    { id: '3', user_id: 'u1', date: '2026-12-08', hours: 3, snack_bill: true, night_bill: true, calculated_amount: 0 },
  ];

  const summary = calculateLifetimeOtSummary({
    overtime: records,
    hourlyOtRate: 108,
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(summary.totalHours, 15);
  assert.equal(summary.otPayOnly, 1620); // 108 * 15
  assert.equal(summary.snackCount, 3);
  assert.equal(summary.snackPay, 120); // 40 * 3
  assert.equal(summary.nightCount, 2);
  assert.equal(summary.nightPay, 200); // 100 * 2
  assert.equal(summary.totalCombinedPay, 1940); // 1620 + 120 + 200

  const emptySummary = calculateLifetimeOtSummary({
    overtime: [],
    hourlyOtRate: 88.27,
  });
  assert.equal(emptySummary.totalHours, 0);
  assert.equal(emptySummary.nightCount, 0);
  assert.equal(emptySummary.totalCombinedPay, 0);
});




