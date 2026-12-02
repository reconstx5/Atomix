// v0.32: a pill walk with the arrows shows each pick at once and saves once it settles (public/js/settle.js).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { settler } from '../public/js/settle.js';

test('settler: only the last value of a quick run is passed on, after the pause', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const got = [];
    const s = settler(400, (v) => got.push(v));
    s.later(1); mock.timers.tick(200);
    s.later(2); mock.timers.tick(399);
    assert.deepEqual(got, []);
    mock.timers.tick(1);
    assert.deepEqual(got, [2]);
    mock.timers.tick(1000);
    assert.deepEqual(got, [2], 'once only');
  } finally { mock.timers.reset(); }
});

test('settler: now() passes a value at once and drops a pending one; flush() passes the pending one', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const got = [];
    const s = settler(400, (v) => got.push(v));
    s.later(1);
    s.now(3);
    mock.timers.tick(1000);
    assert.deepEqual(got, [3]);
    s.later(4);
    s.flush();
    s.flush();
    assert.deepEqual(got, [3, 4]);
    mock.timers.tick(1000);
    assert.deepEqual(got, [3, 4]);
  } finally { mock.timers.reset(); }
});
