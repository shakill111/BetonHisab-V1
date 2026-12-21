import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSettlementQrSvgData,
  generateSettlementQrDataUrl,
  maskCardValue,
  resolveSettlementShareAppUrl,
} from './settlementCardExport';
import { calculateFinalSettlement, formatSettlementShareText } from './finalSettlementEngine';

test('maskCardValue returns "---" when hidden and preserves original value when visible', () => {
  assert.equal(maskCardValue('Operator', false), 'Operator');
  assert.equal(maskCardValue('Operator', undefined), 'Operator');
  assert.equal(maskCardValue('Operator', true), '---');
  assert.equal(maskCardValue('৳42,060', true), '---');
});

test('resolveSettlementShareAppUrl formats canonical share/install URL cleanly', () => {
  assert.equal(
    resolveSettlementShareAppUrl('https://betonhisab.web.app/'),
    'https://betonhisab.web.app/?source=settlement-card'
  );
  assert.equal(
    resolveSettlementShareAppUrl(''),
    'https://betonhisab.app/?source=settlement-card'
  );
});

test('generateSettlementQrDataUrl and buildSettlementQrSvgData produce valid QR representations', async () => {
  const url = 'https://betonhisab.app/?source=settlement-card';
  const dataUrl = await generateSettlementQrDataUrl(url);
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  assert.ok(dataUrl.length > 500);

  const svgQr = buildSettlementQrSvgData(url);
  assert.ok(svgQr.size >= 21);
  assert.equal(svgQr.matrix.length, svgQr.size);
  assert.equal(svgQr.matrix[0].length, svgQr.size);
  assert.ok(svgQr.pathData.startsWith('M0 0h1v1h-1z'));
  assert.ok(svgQr.pathData.length > 500);
});

test('formatSettlementShareText masks hidden fields as "---" while keeping labels visible', () => {
  const res = calculateFinalSettlement({
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    basicWage: 9000,
    grossSalary: 17000,
    hourlyOtRate: 86.54,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 5,
    pendingWorkedDays: 10,
    pendingOtHours: 8,
  });

  const masked = formatSettlementShareText({
    workerName: 'রহিমা আক্তার',
    workerId: 'DKL-4082',
    companyName: 'Desh Knitwear',
    roleLabel: 'Operator',
    genderLabel: 'Female',
    bloodGroup: 'O+',
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    reasonLabel: 'Voluntary Resignation',
    result: res,
    language: 'en',
    hiddenFields: {
      role: true,
      netSettlement: true,
      bloodGroup: true,
    },
    lifetimeStats: {
      presentDays: 110,
      totalOtHours: 140.5,
      nightCount: 12,
      totalOtAndBillPay: 14500,
    },
  });

  assert.ok(masked.includes('Role: ---'));
  assert.ok(!masked.includes('Operator'));
  assert.ok(masked.includes('Blood Group: ---'));
  assert.ok(!masked.includes('O+'));
  assert.ok(masked.includes('Net Payable Settlement: ---'));
  assert.ok(masked.includes('Present 110d | OT 140.5h | Nights 12'));
});
