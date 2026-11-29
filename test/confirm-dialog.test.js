// C6 (Atomix v0.31 polish, P2-3): a Confirm has no default label, and its first focus depends on danger. No browser needed:
// confirmLabel and confirmActions are the pure parts of confirmDialog; the dialog itself is checked by polish-host's confirm leg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmLabel, confirmActions } from '../public/js/components.js';

const quiet = (fn) => {
  const was = console.error;
  const seen = [];
  console.error = (...a) => seen.push(a.join(' '));
  try { return [fn(), seen]; } finally { console.error = was; }
};

test('a label passed in is used as given, with no complaint', () => {
  const [label, seen] = quiet(() => confirmLabel('Delete this playlist?', 'Delete playlist'));
  assert.equal(label, 'Delete playlist');
  assert.deepEqual(seen, []);
});

test('a missing label falls back to the title’s verb and says so on the console, never "OK"', () => {
  for (const [title, verb] of [['Delete this playlist?', 'Delete'], ['Remove Plex?', 'Remove'], ['Refresh all metadata?', 'Refresh'], ['Unsubscribe from Show?', 'Unsubscribe']]) {
    const [label, seen] = quiet(() => confirmLabel(title));
    assert.equal(label, verb);
    assert.equal(seen.length, 1, title);
    assert.ok(seen[0].includes(title));
  }
  assert.equal(quiet(() => confirmLabel('Delete it?', ''))[0], 'Delete'); // blank counts as missing
  assert.equal(quiet(() => confirmLabel('Delete it?', '  '))[0], 'Delete');
  assert.equal(quiet(() => confirmLabel(''))[0], 'Confirm'); // no title either: still not "OK"
  assert.notEqual(quiet(() => confirmLabel(undefined))[0], 'OK');
});

test('danger: solid danger confirm, first focus on Cancel; otherwise the confirm button is primary and has the focus', () => {
  const [danger] = quiet(() => confirmActions('Delete this playlist?', { confirm: 'Delete playlist', danger: true }));
  assert.deepEqual(danger.map((a) => [a.label, a.value, a.variant ?? null, Boolean(a.autofocus)]), [['Cancel', 'cancel', null, true], ['Delete playlist', 'ok', 'danger-solid', false]]);
  const [plain] = quiet(() => confirmActions('Refresh all metadata?', { confirm: 'Refresh metadata' }));
  assert.deepEqual(plain.map((a) => [a.label, a.value, a.variant ?? null, Boolean(a.autofocus)]), [['Cancel', 'cancel', null, false], ['Refresh metadata', 'ok', 'primary', true]]);
});
