// failedToast (C7): "<what failed>. <why>", never an empty or undefined why, never a doubled full stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedToast, failedDownloadText, whyText, isNoAnswer, canRetry, couldntText, couldntProps, NO_ANSWER_TEXT, errorKind, failedFromTitle, submitErrorText, refreshFailedToast } from '../public/js/toast-text.js';

test('what failed, then why', () => {
  assert.equal(failedToast("Couldn't save server settings", 'The database is busy.'), "Couldn't save server settings. The database is busy.");
  assert.equal(failedToast("Couldn't save server settings", 'The database is busy'), "Couldn't save server settings. The database is busy.");
});

test('no empty or undefined why, no doubled stop', () => {
  for (const why of [undefined, null, '', '  ', '.', '...']) assert.equal(failedToast("Couldn't save server settings", why), "Couldn't save server settings.");
  assert.equal(failedToast("Couldn't save server settings.", 'Busy'), "Couldn't save server settings. Busy.");
  assert.equal(failedToast("Couldn't remove Kitchen from cast devices", 'Not found!'), "Couldn't remove Kitchen from cast devices. Not found!");
  assert.equal(failedToast("Couldn't add Bob", 'Name taken?'), "Couldn't add Bob. Name taken?");
});

test('what failed is required to be a "Couldn\'t …" sentence', () => {
  assert.throws(() => failedToast('Server settings', 'x'), /Couldn't/);
  assert.throws(() => failedToast(undefined, 'x'), /Couldn't/);
});

test('a failed download: its kept reason, and "Trying again is safe." only where it can work', () => {
  const likely = 'The connection dropped or the device is full. Trying again is safe.';
  for (const why of [undefined, null, '', "Couldn't download"]) assert.equal(failedDownloadText(why), likely);
  for (const why of ['This device is out of space for downloads', "Couldn't prepare this download. Try again later.", "7-Zip didn't answer in time."]) assert.equal(failedDownloadText(why), `${why.replace(/\.$/, '')}. Trying again is safe.`);
  for (const why of [
    "Downloads aren't switched on for this account.",
    "Downloads aren't switched on for this account. Ask an admin.",
    'Downloads are switched off on this server.',
    "Downloads aren't available for titles from a connected server yet.",
    "This title can't be downloaded any more.",
    'The file is missing on the server — try rescanning the library.',
    "This comic couldn't be read.",
    'Install 7-Zip to read this.',
    'Please sign in.',
    'Request failed (404)',
  ]) assert.equal(failedDownloadText(why), `${why.replace(/\.$/, '')}.`);
});

const api = (status, message) => Object.assign(new Error(message), { status });

test('whyText: the message of the server, or a readable line for a request that got no answer', () => {
  assert.equal(whyText(api(500, 'The database is busy.')), 'The database is busy.');
  assert.equal(whyText(new TypeError('Failed to fetch')), "The server didn't answer.");
  assert.equal(whyText(new TypeError('Load failed')), "The server didn't answer.");
  assert.equal(whyText(new TypeError('NetworkError when attempting to fetch resource.')), "The server didn't answer.");
  assert.equal(whyText(new TypeError("null is not an object (evaluating 'a.map')")), 'Something went wrong on this page.'); // a bug's words are not for people
  assert.equal(whyText(new Error("This isn't on this device yet.")), "This isn't on this device yet."); // the page's own sentence
  assert.equal(whyText(Object.assign(new TypeError('Failed to fetch'), { status: 502 })), 'Failed to fetch'); // an answer
  assert.equal(whyText('Name taken'), 'Name taken');
  assert.equal(whyText(undefined), '');
  assert.ok(isNoAnswer(new TypeError('Failed to fetch')) && !isNoAnswer(new Error('Failed to fetch')) && !isNoAnswer(api(500, 'x')));
});

test('failedToast takes the error itself, and a why that is already a Couldn-sentence is said alone', () => {
  assert.equal(failedToast("Couldn't save server settings", new TypeError('Failed to fetch')), "Couldn't save server settings. The server didn't answer.");
  assert.equal(failedToast("Couldn't save server settings", api(500, 'The database is busy.')), "Couldn't save server settings. The database is busy.");
  assert.equal(failedToast("Couldn't save server settings", new Error('')), "Couldn't save server settings.");
  assert.equal(failedToast("Couldn't play it", "Couldn't reach the tuner."), "Couldn't reach the tuner.");
  assert.equal(failedToast("Couldn't play it", "Couldn't reach the tuner"), "Couldn't reach the tuner.");
  assert.equal(failedToast("Couldn't play it", api(502, "Couldn’t reach the tuner.")), "Couldn’t reach the tuner.");
  assert.equal(failedToast("Couldn't refresh Jelly", `${'The plugin said no.'} Trying again is safe.`), "Couldn't refresh Jelly. The plugin said no. Trying again is safe.");
});

test('couldnt (M17): the title, and the text for no answer, a server error and a refusal', () => {
  assert.equal(NO_ANSWER_TEXT, "The server didn't answer. Check that Atomix is still running, then try again.");
  assert.deepEqual(couldntProps('the recordings', new TypeError('Failed to fetch')), { title: "Couldn't load the recordings", text: NO_ANSWER_TEXT });
  assert.deepEqual(couldntProps('the recordings', api(500, 'The database is busy.')), { title: "Couldn't load the recordings", text: 'The database is busy. Trying again is safe.' });
  assert.equal(couldntText(api(503, 'Busy!')), 'Busy! Trying again is safe.');
  assert.equal(couldntText(api(404, 'No such title')), 'No such title.');
  assert.equal(couldntText(api(403, 'Not allowed.')), 'Not allowed.');
  assert.equal(couldntProps('this page', api(500, 'x'), 'Own text.').text, 'Own text.');
  for (const err of [api(500, ''), api(404, ''), new Error(''), undefined, null, {}]) assert.ok(couldntText(err).length > 10, String(err));
  assert.ok(canRetry(new TypeError('Failed to fetch')) && canRetry(api(500, 'x')) && !canRetry(api(404, 'x')) && !canRetry(api(403, 'x')));
});

test('a dialog\'s error line: the failed sentence from its title, and only a server answer gets it', () => {
  assert.equal(failedFromTitle('Add a device'), "Couldn't add a device");
  assert.equal(failedFromTitle('Edit Jane'), "Couldn't edit Jane");
  assert.equal(failedFromTitle('Connect a server…'), "Couldn't connect a server");
  assert.equal(failedFromTitle('PIN check'), "Couldn't PIN check"); // an acronym keeps its capitals
  assert.equal(submitErrorText(api(409, 'Name taken.'), "Couldn't add a person"), "Couldn't add a person. Name taken.");
  assert.equal(submitErrorText(new TypeError('Failed to fetch'), "Couldn't add a person"), "Couldn't add a person. The server didn't answer.");
  assert.equal(submitErrorText(new Error('Choose a name first'), "Couldn't add a person"), 'Choose a name first');
});

test('M15: Couldn\'t refresh <name>. <why>. Trying again is safe., with no doubled stops', () => {
  assert.equal(refreshFailedToast('Attic TV', 'The playlist is unreachable'), "Couldn't refresh Attic TV. The playlist is unreachable. Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', 'The playlist is unreachable.'), "Couldn't refresh Attic TV. The playlist is unreachable. Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', 'Is it there?'), "Couldn't refresh Attic TV. Is it there? Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', ''), "Couldn't refresh Attic TV. Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', undefined), "Couldn't refresh Attic TV. Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', new TypeError('Failed to fetch')), "Couldn't refresh Attic TV. The server didn't answer. Trying again is safe.");
  assert.equal(refreshFailedToast('Attic TV', api(500, 'Busy...')), "Couldn't refresh Attic TV. Busy. Trying again is safe.");
});

test('the four kinds of failure: no answer, a status, the own sentence of the page, a bug', () => {
  for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'The Internet connection appears to be offline.', 'Error in body stream']) {
    assert.ok(isNoAnswer(new TypeError(m)), m);
    assert.equal(errorKind(new TypeError(m)), 'none');
    assert.equal(couldntText(new TypeError(m)), NO_ANSWER_TEXT);
    assert.equal(whyText(new TypeError(m)), "The server didn't answer.");
  }
  assert.equal(errorKind(api(500, 'x')), 'status');
  assert.equal(errorKind(new Error("This isn't on this device yet.")), 'page');
  for (const bug of [new TypeError("x is not a function"), new ReferenceError('y'), new RangeError('z'), new Error(''), undefined, null, {}, 'text']) assert.equal(errorKind(bug), 'bug', String(bug));
  // text: "Trying again is safe." only after a 5xx; the page's sentence alone; a bug says nothing raw and promises nothing
  assert.equal(couldntText(api(500, 'Busy.')), 'Busy. Trying again is safe.');
  assert.equal(couldntText(api(403, 'Not allowed.')), 'Not allowed.');
  assert.equal(couldntText(new Error("This isn't on this device yet.")), "This isn't on this device yet.");
  assert.equal(couldntText(new TypeError("Cannot read properties of undefined (reading 'x')")), 'Something went wrong on this page.');
  // Try again: where it can work
  assert.ok(canRetry(new TypeError('Failed to fetch')) && canRetry(api(502, 'x')) && canRetry(new TypeError('x is undefined')));
  assert.ok(!canRetry(api(404, 'x')) && !canRetry(new Error("This isn't on this device yet.")));
  assert.equal(failedToast("Couldn't open Sam", new TypeError('x is undefined')), "Couldn't open Sam. Something went wrong on this page.");
});
