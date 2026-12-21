import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePasswordStrength,
  getPasswordMatchState,
  isValidEmailAddress,
} from './passwordStrength';

test('evaluatePasswordStrength scores empty, weak, fair, good, and strong passwords accurately', () => {
  assert.equal(evaluatePasswordStrength('').level, 'empty');
  assert.equal(evaluatePasswordStrength('').score, 0);

  // Under 6 chars is always weak regardless of symbols
  assert.equal(evaluatePasswordStrength('A1!b').level, 'weak');
  assert.equal(evaluatePasswordStrength('A1!b').score, 1);

  // Numeric-only 6+ chars -> weak
  assert.equal(evaluatePasswordStrength('123456').level, 'weak');

  // Letters + numbers (6 chars) -> fair
  assert.equal(evaluatePasswordStrength('abc123').level, 'fair');
  assert.equal(evaluatePasswordStrength('abc123').percent, 50);

  // Mixed + numbers + 8+ chars -> good
  assert.equal(evaluatePasswordStrength('Rahima26').level, 'good');
  assert.equal(evaluatePasswordStrength('Rahima26').percent, 75);

  // Mixed + numbers + symbol + 8+ chars -> strong
  assert.equal(evaluatePasswordStrength('Rahima@2026').level, 'strong');
  assert.equal(evaluatePasswordStrength('Rahima@2026').percent, 100);
});

test('getPasswordMatchState detects idle, match, and mismatch accurately', () => {
  assert.equal(getPasswordMatchState('secret1', ''), 'idle');
  assert.equal(getPasswordMatchState('', ''), 'idle');
  assert.equal(getPasswordMatchState('Rahima@2026', 'Rahima@2026'), 'match');
  assert.equal(getPasswordMatchState('Rahima@2026', 'Rahima@2025'), 'mismatch');
  assert.equal(getPasswordMatchState('', 'abc'), 'mismatch');
});

test('isValidEmailAddress validates standard email inputs', () => {
  assert.equal(isValidEmailAddress('worker@factory.bd'), true);
  assert.equal(isValidEmailAddress('  rahima.rmg@gmail.com  '), true);
  assert.equal(isValidEmailAddress('invalid-email'), false);
  assert.equal(isValidEmailAddress('worker@'), false);
});
