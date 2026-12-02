// Rules for the remote's keys that need no page: public/js/nav-rules.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsInside, backStep } from '../public/js/nav-rules.js';

const box = (left, top, width = 100, height = 40) => ({ left, top, right: left + width, bottom: top + height });

test('Left and Right stay in the container only for a control on the same line', () => {
  for (const dir of ['left', 'right']) {
    assert.equal(keepsInside(dir, box(400, 100), box(100, 110)), true, 'they overlap vertically');
    assert.equal(keepsInside(dir, box(400, 100), box(100, 160)), false, 'another row');
    assert.equal(keepsInside(dir, box(400, 100), box(100, 140)), false, 'touching is not overlapping');
    assert.equal(keepsInside(dir, box(400, 100), null), false, 'nothing found');
  }
});

test('Up and Down stay in the container for anything above or below', () => {
  for (const dir of ['up', 'down']) {
    assert.equal(keepsInside(dir, box(400, 100), box(100, 160)), true);
    assert.equal(keepsInside(dir, box(400, 100), null), false);
  }
});

test("Back to a list goes through the history when the page before is that list, else takes this address's place", () => {
  const profile = ['#/settings/profile', '#/settings'];
  assert.equal(backStep(profile, '#/settings/profile'), 'back');
  assert.equal(backStep(profile, '#/settings'), 'back', 'the list under its other address');
  assert.equal(backStep(profile, '#/settings/profile?lastfm=ok'), 'back', 'a query aside');
  assert.equal(backStep(profile, '#/'), 'replace', 'from elsewhere');
  assert.equal(backStep(profile, '#/settings/server'), 'replace', "another tab's list");
  assert.equal(backStep(['#/settings/server', ''], '#/settings'), 'replace');
  assert.equal(backStep(profile, undefined), 'replace', 'opened by its address');
});
