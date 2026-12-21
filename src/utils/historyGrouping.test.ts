import assert from 'node:assert/strict';
import test from 'node:test';
import { OFFICIAL_2023_GRADES } from '../data/rmgReference.ts';
import { buildMonthlyGroupedHistory } from './historyGrouping.ts';

const grade4 = OFFICIAL_2023_GRADES.find((g) => g.id === 'grade-4') ?? OFFICIAL_2023_GRADES[0];

test('buildMonthlyGroupedHistory groups daily logs by YYYY-MM newest-first with accurate totals', () => {
  const groups = buildMonthlyGroupedHistory({
    grade: grade4,
    attendance: [
      { id: 'a1', user_id: 'u1', date: '2026-12-05', status: 'present', note: '', is_holiday_adjustment: false },
      { id: 'a2', user_id: 'u1', date: '2026-12-03', status: 'absent', note: '', is_holiday_adjustment: false },
      { id: 'a3', user_id: 'u1', date: '2026-11-28', status: 'friday_duty', note: '', is_holiday_adjustment: false },
    ],
    overtime: [
      {
        id: 'o1',
        user_id: 'u1',
        date: '2026-12-05',
        hours: 2.5,
        snack_bill: false,
        night_bill: false,
        calculated_amount: 161.05,
      },
      {
        id: 'o2',
        user_id: 'u1',
        date: '2026-11-28',
        hours: 3,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 233.26,
      },
    ],
  });

  assert.equal(groups.length, 2);
  assert.equal(groups[0].monthYear, '2026-12');
  assert.equal(groups[0].logs.length, 2);
  assert.equal(groups[0].logs[0].date, '2026-12-05');
  assert.equal(groups[0].totalOtHours, 2.5);
  assert.equal(groups[0].presentCount, 1);

  assert.equal(groups[1].monthYear, '2026-11');
  assert.equal(groups[1].logs.length, 1);
  assert.equal(groups[1].totalOtHours, 3);
  assert.equal(groups[1].presentCount, 1);
});
