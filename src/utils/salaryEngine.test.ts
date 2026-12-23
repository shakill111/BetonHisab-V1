import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_2023_GRADES } from '../data/rmgReference.ts';
import type { AttendanceRecord, OvertimeRecord, PaySlip, WorkerProfile } from '../types/rmg.ts';
import { buildPaySlipMonthSummaries, calculateMonthSalary } from './salaryEngine.ts';

const grade4 = OFFICIAL_2023_GRADES[3];

const sampleProfile: WorkerProfile = {
  id: 'worker-1',
  full_name: 'Rahima Akter',
  company_id: 'comp-1',
  branch: 'Gazipur Unit-1',
  worker_id: 'DKL-2024-4082',
  join_date: '2024-02-01',
  grade_id: grade4.id,
  base_salary: 12500,
  custom_ot_rate: null,
  attendance_bonus: 300,
  target_bonus: 250,
  festival_bonus: 6700,
};

function makeAttendanceDays(userId: string, monthYear: string, count: number): AttendanceRecord[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `att-${idx + 1}`,
    user_id: userId,
    date: `${monthYear}-${String(idx + 1).padStart(2, '0')}`,
    status: 'present' as const,
    note: '',
    is_holiday_adjustment: false,
  }));
}

test('calculateMonthSalary grants 300 Tk attendance bonus only when absent_days == 0 and present_days >= 26', () => {
  const fullMonth = makeAttendanceDays('worker-1', '2026-11', 26);
  const resFull = calculateMonthSalary('worker-1', 11, 2026, {
    profile: sampleProfile,
    grade: grade4,
    attendance: fullMonth,
    overtime: [],
  });
  assert.equal(resFull.presentDays, 26);
  assert.equal(resFull.absentDays, 0);
  assert.equal(resFull.attendanceBonusEligible, true);
  assert.equal(resFull.attendanceBonus, 300);
  assert.equal(resFull.netPay, 12800);

  // 25 present days -> not eligible
  const shortMonth = makeAttendanceDays('worker-1', '2026-11', 25);
  const resShort = calculateMonthSalary('worker-1', 11, 2026, {
    profile: sampleProfile,
    grade: grade4,
    attendance: shortMonth,
    overtime: [],
  });
  assert.equal(resShort.attendanceBonusEligible, false);
  assert.equal(resShort.attendanceBonus, 0);
  assert.equal(resShort.netPay, 12500);

  // 26 present days + 1 absent day -> not eligible
  const withAbsence: AttendanceRecord[] = [
    ...makeAttendanceDays('worker-1', '2026-11', 26),
    {
      id: 'att-abs',
      user_id: 'worker-1',
      date: '2026-11-28',
      status: 'absent',
      note: 'Sick',
      is_holiday_adjustment: false,
    },
  ];
  const resAbsent = calculateMonthSalary('worker-1', 11, 2026, {
    profile: sampleProfile,
    grade: grade4,
    attendance: withAbsence,
    overtime: [],
  });
  assert.equal(resAbsent.attendanceBonusEligible, false);
  assert.equal(resAbsent.attendanceBonus, 0);
});

test('calculateMonthSalary sums OT, 40 Tk snack, 100 Tk night bills, target bonus, and deductions accurately', () => {
  const fullMonth = makeAttendanceDays('worker-1', '2026-11', 26);
  const overtime: OvertimeRecord[] = [
    // Case A: calculated_amount includes snack bill (128.84 + 40 = 168.84)
    {
      id: 'ot-1',
      user_id: 'worker-1',
      date: '2026-11-01',
      hours: 2,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 168.84,
    },
    // Case B: calculated_amount stores pure OT only (8 * 64.42 = 515.36), plus snack 40 + night 100
    {
      id: 'ot-2',
      user_id: 'worker-1',
      date: '2026-11-02',
      hours: 8,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 515.36,
      hourly_ot_rate: 64.42,
      allowance_pay: 0,
      calculated_amount_includes_allowances: false,
    },
    // Different user record should be ignored
    {
      id: 'ot-other',
      user_id: 'worker-99',
      date: '2026-11-03',
      hours: 4,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 297.68,
    },
  ];

  const res = calculateMonthSalary('worker-1', 11, 2026, {
    profile: sampleProfile,
    grade: grade4,
    attendance: fullMonth,
    overtime,
    manualTargetBonus: 500,
    advanceDeduction: 1000,
    otherDeduction: 200,
  });

  // Pure OT = 128.84 + 515.36 = 644.20
  assert.equal(res.otHours, 10);
  assert.equal(res.otAmount, 644.2);
  // Allowances = 2 * 40 + 1 * 100 = 180
  assert.equal(res.snackAllowance, 80);
  assert.equal(res.nightAllowance, 100);
  assert.equal(res.allowances, 180);
  // Deductions = 1000 + 200 = 1200
  assert.equal(res.deductions, 1200);
  // Net = 12500 + 644.20 + 180 + 300 + 500 - 1200 = 12924.20
  assert.equal(res.netPay, 12924.2);
});

test('buildPaySlipMonthSummaries leaves unlogged months empty even with older join_date and populates once attendance/slip is added', () => {
  const newWorker: WorkerProfile = {
    ...sampleProfile,
    id: 'new-worker-1',
    join_date: '2024-01-10',
  };

  // Freshly signed-up user with zero logs and zero slips -> all 12 months show hasData: false and estimatedNet: null
  const emptyYear = buildPaySlipMonthSummaries({
    userId: 'new-worker-1',
    selectedYear: 2026,
    currentMonthYear: '2026-12',
    profile: newWorker,
    grade: grade4,
    attendance: [],
    overtime: [],
    paySlips: [],
  });

  assert.equal(emptyYear.length, 12);
  assert.ok(emptyYear.every((row) => !row.hasData && row.estimatedNet === null && row.otHours === 0));

  // Manually log attendance in October 2026 + lock November 2026 slip
  const octAttendance: AttendanceRecord[] = makeAttendanceDays('new-worker-1', '2026-10', 2);
  const novSlip: PaySlip = {
    id: 'slip-nov',
    user_id: 'new-worker-1',
    month_year: '2026-11',
    basic_salary: 12500,
    ot_amount: 0,
    allowances: 0,
    festival_bonus: 0,
    attendance_bonus: 300,
    target_bonus: 0,
    deductions: 0,
    net_salary: 12800,
    locked: true,
    generated_at: '2026-12-01T00:00:00.000Z',
  };

  const updatedYear = buildPaySlipMonthSummaries({
    userId: 'new-worker-1',
    selectedYear: 2026,
    currentMonthYear: '2026-12',
    profile: newWorker,
    grade: grade4,
    attendance: octAttendance,
    overtime: [],
    paySlips: [novSlip],
  });

  const decRow = updatedYear.find((r) => r.monthYear === '2026-12');
  const novRow = updatedYear.find((r) => r.monthYear === '2026-11');
  const octRow = updatedYear.find((r) => r.monthYear === '2026-10');
  const sepRow = updatedYear.find((r) => r.monthYear === '2026-09');

  assert.equal(decRow?.hasData, false);
  assert.equal(decRow?.estimatedNet, null);
  assert.equal(novRow?.isLocked, true);
  assert.equal(novRow?.estimatedNet, 12800);
  assert.equal(octRow?.hasData, true);
  assert.equal(octRow?.hasLogs, true);
  assert.equal(octRow?.estimatedNet, 12750);
  assert.equal(sepRow?.hasData, false);
  assert.equal(sepRow?.estimatedNet, null);
});
