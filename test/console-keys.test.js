// v0.32: keys in the window Atomix runs in. R restarts the server in place (the start script starts it again when it
// exits with RESTART_EXIT_CODE), Ctrl+C still stops it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { keyAction, listenForKeys, RESTART_EXIT_CODE } from '../src/console-keys.js';

test('R restarts, Ctrl+C stops, other keys do nothing', () => {
  assert.equal(keyAction('r'), 'restart');
  assert.equal(keyAction('R'), 'restart');
  assert.equal(keyAction('\u0003'), 'stop');
  for (const k of ['q', 'x', '\r', ' ', '\u001b[A', 'rr']) assert.equal(keyAction(k), null, JSON.stringify(k));
});

test('the restart code is one no other exit uses', () => {
  assert.equal(RESTART_EXIT_CODE, 75);
});

const fakeStdin = (isTTY = true) => {
  const s = new EventEmitter();
  Object.assign(s, { isTTY, raw: false, setRawMode(v) { s.raw = v; }, setEncoding() {}, resume() {}, unref() {} });
  return s;
};

test('in a console started by the start script: R restarts, Ctrl+C stops', () => {
  const stdin = fakeStdin();
  const calls = [];
  const on = listenForKeys({ stdin, restartable: true, onStop: () => calls.push('stop'), onRestart: () => calls.push('restart') });
  assert.equal(on, true);
  assert.equal(stdin.raw, true, 'keys arrive one at a time, without Enter');
  stdin.emit('data', 'r');
  stdin.emit('data', '\u0003');
  stdin.emit('data', 'z');
  assert.deepEqual(calls, ['restart', 'stop']);
});

test('started some other way (npm start), R does nothing: nothing would start it again', () => {
  const stdin = fakeStdin();
  const calls = [];
  listenForKeys({ stdin, restartable: false, onStop: () => calls.push('stop'), onRestart: () => calls.push('restart') });
  stdin.emit('data', 'r');
  stdin.emit('data', '\u0003');
  assert.deepEqual(calls, ['stop']);
});

test('no console (a service, a pipe): keys are left alone', () => {
  const stdin = fakeStdin(false);
  assert.equal(listenForKeys({ stdin, restartable: true, onStop() {}, onRestart() {} }), false);
  assert.equal(stdin.raw, false);
});
