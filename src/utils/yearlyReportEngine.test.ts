import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYearlyReportData,
  generateYearlyReportCsv,
} from './yearlyReportEngine';
import type {
  AttendanceRecord,
  OvertimeRecord,
  PaySlip,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';

const GRADE_4: WageGrade = {
  id: 'grade-4',
  grade_name: 'Grade 4 — General Helper',
  basic_wage: 6700,
  house_rent: 3350,
  medical: 750,
  conveyance: 450,
  food: 1250,
  default_ot_rate: 64.42,
};

const PROFILE: WorkerProfile = {
  id: 'worker-1',
  full_name: 'Rahima Akter',
  company_id: 'comp-1',
  branch: 'Gazipur Unit-1',
  worker_id: 'DKL-2024-4082',
  join_date: '2024-02-01',
  grade_id: 'grade-4',
  base_salary: 12500,
  custom_ot_rate: null,
  attendance_bonus: 300,
  target_bonus: 250,
  festival_bonus: 6700,
};

test('buildYearlyReportData aggregates locked slips + live month logs and skips unlogged months', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'att-dec-1',
      user_id: 'worker-1',
      date: '2026-12-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-dec-1',
      user_id: 'worker-1',
      date: '2026-12-01',
      hours: 5,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 362.1, // 5 * 64.42 + 40
    },
  ];
  const paySlips: PaySlip[] = [
    {
      id: 'ps-nov',
      user_id: 'worker-1',
      month_year: '2026-11',
      basic_salary: 12500,
      ot_amount: 1000,
      allowances: 200,
      festival_bonus: 0,
      attendance_bonus: 300,
      target_bonus: 250,
      deductions: 0,
      net_salary: 14250,
      ot_hours: 15,
      present_days: 26,
      absent_days: 0,
      locked: true,
    },
  ];

  const report = buildYearlyReportData({
    userId: 'worker-1',
    year: 2026,
    profile: PROFILE,
    grade: GRADE_4,
    attendance,
    overtime,
    paySlips,
    language: 'en',
  });

  assert.equal(report.activeMonthsCount, 2);
  assert.equal(report.hasAnyData, true);
  assert.equal(report.hasOtData, true);
  assert.equal(report.months.length, 12);

  // Oct has no data
  assert.equal(report.months[9].hasData, false);
  assert.equal(report.months[9].netSalary, 0);

  // Nov uses locked pay slip
  assert.equal(report.months[10].isLocked, true);
  assert.equal(report.months[10].netSalary, 14250);

  // Dec calculates live: Base 12500 + OT 322.10 + Snack 40 + TargetBonus 250 = 13112.10
  assert.equal(report.months[11].isLocked, false);
  assert.equal(report.months[11].netSalary, 13112.1);

  assert.equal(report.totalEarned, 27362.1);
  assert.equal(report.totalOtHours, 20);
  // Nov bonuses (300 + 250) + Dec bonuses (0 + 250) = 800
  assert.equal(report.totalBonuses, 800);

  const pctSum = report.breakdown.reduce((acc, s) => acc + s.percentage, 0);
  assert.ok(Math.abs(pctSum - 100) <= 0.05);
});

test('buildYearlyReportData returns clean empty state for year with zero logs', () => {
  const report = buildYearlyReportData({
    userId: 'worker-1',
    year: 2024,
    profile: PROFILE,
    grade: GRADE_4,
    attendance: [],
    overtime: [],
    paySlips: [],
    language: 'bn',
  });

  assert.equal(report.hasAnyData, false);
  assert.equal(report.hasOtData, false);
  assert.equal(report.totalEarned, 0);
  assert.equal(report.totalOtHours, 0);
  assert.equal(report.totalBonuses, 0);
  assert.ok(report.breakdown.every((b) => b.value === 0 && b.percentage === 0));
});

test('generateYearlyReportCsv escapes fields safely and outputs 12 months plus summary total', () => {
  const report = buildYearlyReportData({
    userId: 'worker-1',
    year: 2026,
    profile: PROFILE,
    grade: GRADE_4,
    attendance: [],
    overtime: [],
    paySlips: [
      {
        id: 'ps-nov',
        user_id: 'worker-1',
        month_year: '2026-11',
        basic_salary: 12500,
        ot_amount: 1000,
        allowances: 200,
        festival_bonus: 0,
        attendance_bonus: 300,
        target_bonus: 250,
        deductions: 0,
        net_salary: 14250,
        ot_hours: 15,
        present_days: 26,
        absent_days: 0,
        locked: true,
      },
    ],
    language: 'en',
  });

  const csv = generateYearlyReportCsv(report, {
    workerName: 'Rahima Akter',
    workerId: 'DKL-2024-4082',
    companyName: 'Desh Knitwear, Ltd.',
    branch: 'Gazipur Unit-1',
  });

  assert.ok(csv.includes('"Desh Knitwear, Ltd."'));
  assert.ok(csv.includes('Nov 2026,Locked Pay Slip,26,0,15.0,12500.00'));
  assert.ok(csv.includes('TOTAL (2026),1 active months,26,0,15.0,12500.00'));
});

test('generateYearlyReportCsv neutralizes spreadsheet formula prefixes', () => {
  const report = buildYearlyReportData({
    userId: 'worker-1',
    year: 2026,
    profile: PROFILE,
    grade: GRADE_4,
    attendance: [],
    overtime: [],
    paySlips: [],
    language: 'en',
  });

  const csv = generateYearlyReportCsv(report, {
    workerName: '=CMD("calc")',
    workerId: '+SUM(1,2)',
    companyName: '@Factory',
    branch: '-Unit1',
  });

  assert.ok(csv.includes('Worker Name,"\'=CMD(""calc"")"'));
  assert.ok(csv.includes('Worker ID,"\'+SUM(1,2)"'));
  assert.ok(csv.includes('Factory,\'@Factory'));
  assert.ok(csv.includes('Branch / Unit,\'-Unit1'));
});
