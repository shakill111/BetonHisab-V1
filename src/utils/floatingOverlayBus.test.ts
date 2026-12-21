import test from 'node:test';
import assert from 'node:assert/strict';
import {
  announceFloatingOverlayOpen,
  closeAllFloatingOverlays,
  subscribeFloatingOverlayClose,
} from './floatingOverlayBus';

test('opening one floating overlay synchronously closes all other open overlays', () => {
  let factoryClosed = 0;
  let gradeClosed = 0;
  let hintClosed = 0;

  const unsubFactory = subscribeFloatingOverlayClose('select:edit-factory-listbox', () => {
    factoryClosed += 1;
  });
  const unsubGrade = subscribeFloatingOverlayClose('select:edit-grade-listbox', () => {
    gradeClosed += 1;
  });
  const unsubHint = subscribeFloatingOverlayClose('info-hint:job-info', () => {
    hintClosed += 1;
  });

  announceFloatingOverlayOpen('select:edit-grade-listbox');
  assert.equal(factoryClosed, 1);
  assert.equal(gradeClosed, 0);
  assert.equal(hintClosed, 1);

  announceFloatingOverlayOpen('info-hint:job-info');
  assert.equal(factoryClosed, 2);
  assert.equal(gradeClosed, 1);
  assert.equal(hintClosed, 1);

  closeAllFloatingOverlays();
  assert.equal(factoryClosed, 3);
  assert.equal(gradeClosed, 2);
  assert.equal(hintClosed, 2);

  unsubFactory();
  unsubGrade();
  unsubHint();

  announceFloatingOverlayOpen('select:other');
  assert.equal(factoryClosed, 3);
  assert.equal(gradeClosed, 2);
  assert.equal(hintClosed, 2);
});
