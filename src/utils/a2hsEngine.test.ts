import assert from 'node:assert/strict';
import test from 'node:test';
import { A2HS_SNOOZE_MS, shouldShowA2HSPrompt } from './a2hsEngine.ts';

test('shouldShowA2HSPrompt waits until 2nd visit and requires installable/iOS capability', () => {
  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 1,
      isInstalled: false,
      isInstallable: true,
      isIOS: false,
      dismissedAt: null,
    }),
    false
  );

  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 2,
      isInstalled: false,
      isInstallable: true,
      isIOS: false,
      dismissedAt: null,
    }),
    true
  );

  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 2,
      isInstalled: false,
      isInstallable: false,
      isIOS: true,
      dismissedAt: null,
    }),
    true
  );
});

test('shouldShowA2HSPrompt suppresses when already installed or recently dismissed ("Not Now")', () => {
  const now = 1_700_000_000_000;

  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 4,
      isInstalled: true,
      isInstallable: true,
      isIOS: false,
      dismissedAt: null,
      nowMs: now,
    }),
    false
  );

  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 3,
      isInstalled: false,
      isInstallable: true,
      isIOS: false,
      dismissedAt: now - 60_000,
      nowMs: now,
    }),
    false
  );

  assert.equal(
    shouldShowA2HSPrompt({
      visitCount: 3,
      isInstalled: false,
      isInstallable: true,
      isIOS: false,
      dismissedAt: now - A2HS_SNOOZE_MS - 1000,
      nowMs: now,
    }),
    true
  );
});
