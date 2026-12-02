// The Server form's values outside its fields (public/js/field-store.js) and the rules it uses (settings-rules.js): what
// counts as changed, what a save sends, the save bar's sentence, and which field stops a save. Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFieldStore } from '../public/js/field-store.js';
import { SECTIONS, SERVER_FIELDS, NUMBER_FIELDS, serverSection, serverValues, serverPayload, serverProblem, saveBarText, leaveQuestion, SAVE_BAR_LONGEST } from '../public/js/settings-rules.js';

const recorded = JSON.parse(readFileSync(new URL('../devtools/fixtures/settings-server-payload.json', import.meta.url), 'utf8'));
const saved = { ...recorded };
const THEMES = ['orbit', 'arctic', 'midnight'];
const store = (over = {}) => createFieldStore(serverValues({ ...saved, ...over }, THEMES), { payload: serverPayload, sectionOf: serverSection });
/** An element as the store meets one. */
function field({ type = 'text', value = '', checked = false, badInput = false } = {}) {
  const on = { input: [], change: [] };
  return { type, value, checked, validity: { badInput }, addEventListener: (t, fn) => on[t].push(fn), fire(t = 'input') { on[t].forEach((fn) => fn()); }, count: () => on.input.length };
}
const typed = (el, value) => {
  el.value = value;
  el.fire();
};

test('S03-02: an untouched save sends the recorded body, byte for byte', () => {
  assert.equal(JSON.stringify(serverPayload(store().values())), JSON.stringify(recorded));
  assert.deepEqual(store().changed(), []);
});
test('S03-04: typed in General, seen again and saved after a visit to Downloads; a field never drawn goes unchanged', () => {
  const s = store();
  const name = field();
  s.ref('serverName')(name);
  assert.equal(name.value, 'Attic server');
  typed(name, 'Kitchen server');
  s.ref('serverName')(null); // General goes
  const gb = field({ type: 'number' });
  s.ref('downloadDeviceGb')(gb);
  assert.equal(gb.value, '16');
  s.ref('downloadDeviceGb')(null);
  const again = field();
  s.ref('serverName')(again);
  assert.equal(again.value, 'Kitchen server');
  assert.equal(JSON.stringify(serverPayload(s.values())), JSON.stringify({ ...recorded, serverName: 'Kitchen server' }));
  assert.deepEqual(s.changed(), [{ key: 'serverName', section: 'general' }]);
});
test('a save reads the store: an element changed without an event is not asked', () => {
  const s = store();
  const name = field();
  s.ref('serverName')(name);
  name.value = 'nobody said';
  assert.equal(s.get('serverName'), 'Attic server');
  assert.equal(s.values().serverName, 'Attic server');
});
test('a change is one once trimmed as the save trims; back to the loaded value it is none', () => {
  const s = store();
  const steps = [['serverName', '  Attic server ', 0], ['serverName', 'Attic', 1], ['serverName', 'Attic server', 0], ['scanIntervalMinutes', '120.0', 0], ['scanIntervalMinutes', '', 1], ['scanIntervalMinutes', '120', 0], ['metadataLanguage', '', 1], ['metadataLanguage', 'en-NZ', 0], ['onlineLyrics', true, 1], ['onlineLyrics', false, 0]];
  for (const [key, value, count] of steps) {
    s.set(key, value);
    assert.equal(s.changed().length, count, `${key} = ${JSON.stringify(value)}`);
  }
  const t = store({ serverName: 'Atomix' });
  t.set('serverName', '   '); // an emptied name is saved as "Atomix"
  assert.equal(t.changed().length, 0);
});
test('listeners hear of a new number of changes or sections only', () => {
  const s = store();
  let heard = 0;
  const off = s.on(() => heard++);
  const name = field();
  s.ref('serverName')(name);
  for (const v of ['A', 'Ab', 'Abc']) typed(name, v);
  assert.equal(heard, 1);
  s.set('onlineLyrics', true);
  assert.equal(heard, 2);
  off();
  s.reset();
  assert.equal(heard, 2);
});
test('an element is filled and followed once, however often its ref is called', () => {
  const s = store();
  const el = field({ type: 'checkbox' });
  s.ref('quickConnect')(el);
  s.ref('quickConnect')(null);
  s.ref('quickConnect')(el);
  assert.equal(s.ref('quickConnect'), s.ref('quickConnect'));
  assert.equal(el.count(), 1);
  assert.equal(el.checked, true);
  el.checked = false;
  el.fire('change'); // a password manager, a script: either event will do
  assert.equal(s.get('quickConnect'), false);
});
test('Undo: every field back, those on the page too; nothing changed', () => {
  const s = store();
  const name = field();
  s.ref('serverName')(name);
  typed(name, 'x');
  s.set('downloadDeviceGb', '9');
  s.reset();
  assert.equal(name.value, 'Attic server');
  assert.deepEqual(s.changed(), []);
  assert.equal(JSON.stringify(serverPayload(s.values())), JSON.stringify(recorded));
});
test('saved: what was sent is what is loaded now; an edit made while it was on its way still counts', () => {
  const s = store();
  s.set('serverName', 'One');
  const sent = s.values();
  s.set('serverName', 'Two');
  s.saved(sent);
  assert.deepEqual(s.changed().map((c) => c.key), ['serverName']);
  s.reset();
  assert.equal(s.get('serverName'), 'One');
});
test('a number field holding no number: a change, refused, and asked for when it is drawn again', () => {
  const s = store({ scanIntervalMinutes: 0 });
  const el = field({ type: 'number' });
  s.ref('scanIntervalMinutes')(el);
  el.validity.badInput = true;
  typed(el, ''); // "1e": the browser gives nothing
  assert.deepEqual(s.changed().map((c) => c.key), ['scanIntervalMinutes']);
  assert.equal(serverProblem(s.values(), s.unread), 'scanIntervalMinutes');
  const again = field({ type: 'number' });
  s.ref('scanIntervalMinutes')(again);
  assert.equal(again.required, true);
  typed(again, '5');
  assert.equal(again.required, false);
  assert.equal(serverProblem(s.values(), s.unread), null);
});

test('every field is in one section, the sections in the rail\'s order', () => {
  const listed = SERVER_FIELDS.flatMap(([, keys]) => keys);
  assert.deepEqual([...listed].sort(), Object.keys(serverValues(saved, THEMES)).sort());
  assert.equal(new Set(listed).size, listed.length);
  const rail = SECTIONS.server.map((x) => x.id);
  assert.deepEqual(SERVER_FIELDS.map(([id]) => id), rail.filter((id) => SERVER_FIELDS.some(([x]) => x === id)));
  assert.equal(serverSection('thumbCacheMB'), 'tasks');
  assert.equal(serverSection('lastfmSecret'), 'extras');
  assert.equal(serverSection('requestUrl'), null);
});
test('the first field a save is refused for: the inputs\' own min, max and whole numbers; an empty number is today\'s 0', () => {
  const v = (over = {}) => ({ ...serverValues(saved, THEMES), ...over });
  assert.equal(serverProblem(v()), null);
  for (const [key, { min, max }] of Object.entries(NUMBER_FIELDS)) {
    for (const bad of [min - 1, max + 1, min + 0.5]) assert.equal(serverProblem(v({ [key]: String(bad) })), key, `${key} = ${bad}`);
    for (const good of [min, max, '']) assert.equal(serverProblem(v({ [key]: String(good) })), null, `${key} = "${good}"`);
  }
  assert.equal(serverProblem(v({ downloadDeviceGb: '9999', scanIntervalMinutes: '99999' })), 'scanIntervalMinutes'); // the rail's order
  assert.equal(serverProblem(v({ maxTranscodes: '1e1' })), null);
  assert.equal(serverProblem(v({ serverName: '', castBaseUrl: 'not an address' })), null); // no field is required, none has a pattern
});

const at = (...sections) => sections.map((section, i) => ({ key: `k${i}`, section }));
test('the save bar\'s sentence', () => {
  const said = [
    [[], ''],
    [at('general'), 'You changed 1 setting in General.'],
    [at('general', 'general'), 'You changed 2 settings in General.'],
    [at('downloads', 'general', 'general'), 'You changed 3 settings in General and Downloads.'],
    [at('downloads', 'extras', 'playback'), 'You changed 3 settings in Playback and transcoding, Online extras and Downloads.'],
    [at('downloads', 'extras', 'playback', 'general'), 'You changed 4 settings in General, Playback and transcoding and 2 more.'],
    [at('downloads', 'extras', 'playback', 'general', 'signin', 'signin'), 'You changed 6 settings in General, Playback and transcoding and 3 more.'],
  ];
  for (const [changes, text] of said) assert.equal(saveBarText(changes), text);
});
test('the longest sentence, whose room is kept', () => {
  assert.equal(SAVE_BAR_LONGEST, 'You changed 19 settings in Playback and transcoding, Background tasks and Online extras.');
});
test('what leaving asks', () => {
  assert.deepEqual(leaveQuestion(1), { title: 'Discard 1 unsaved change?', confirm: 'Discard changes', cancel: 'Keep editing' });
  assert.equal(leaveQuestion(3).title, 'Discard 3 unsaved changes?');
});
