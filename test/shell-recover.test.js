// A phone with scripts from two versions of Atomix (an old kept copy next to newer ones): the app notices the
// mismatch, drops the kept copy and loads once more from the server, without looping and never during playback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isModuleMismatch, recoverShell } from '../public/js/offline/recover.js';

test('a missing export between two scripts is a version mismatch, in every browser', () => {
  for (const message of [
    "Importing binding name 'pillChoice' is not found.", // Safari, Chrome on iOS
    "Importing binding name 'default' cannot be resolved by star export entries.",
    "The requested module './components.js' does not provide an export named 'tintStyle'", // Chrome
    'import not found: tintStyle', // Firefox
    'ambiguous indirect export: tintStyle',
  ]) {
    assert.equal(isModuleMismatch(new SyntaxError(message)), true, message);
  }
  for (const other of [new TypeError('Failed to fetch dynamically imported module: /js/views/home.js'), new TypeError("null is not an object (evaluating 'libraries.map')"), new Error('Please sign in.'), null, undefined]) {
    assert.equal(isModuleMismatch(other), false, String(other?.message));
  }
});

function phone({ stamp = null, kept = ['atomix-shell-old', 'atomix-shell-new', 'other-site-cache'] } = {}) {
  const store = new Map(stamp == null ? [] : [['atomix-shell-recovered', String(stamp)]]);
  const caches = new Set(kept);
  const log = [];
  return {
    log,
    caches,
    store,
    deps: {
      caches: { keys: async () => [...caches], delete: async (n) => caches.delete(n) },
      serviceWorker: { getRegistrations: async () => [{ unregister: async () => log.push('unregister') }] },
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
      reload: () => log.push('reload'),
      now: 1_000_000,
    },
  };
}

test('the kept copy is dropped and the page loads once more from the server', async () => {
  const p = phone();
  assert.equal(await recoverShell(p.deps), true);
  assert.deepEqual([...p.caches], ['other-site-cache'], "only Atomix's kept app goes");
  assert.deepEqual(p.log, ['unregister', 'reload']);
  assert.equal(p.store.get('atomix-shell-recovered'), '1000000');
});

test('no second try straight after the first: the error shows instead of a reload loop', async () => {
  const p = phone({ stamp: 1_000_000 - 60_000 });
  assert.equal(await recoverShell(p.deps), false);
  assert.deepEqual(p.log, []);
  assert.equal(p.caches.size, 3);
  const later = phone({ stamp: 1_000_000 - 10 * 60_000 });
  assert.equal(await recoverShell(later.deps), true, 'a later mismatch (another update) may try again');
});

test('the page loads the boot guard first, as a classic script, so it runs even when the app cannot link', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const guard = html.indexOf('<script src="/js/boot-guard.js"></script>');
  assert.ok(guard > 0, 'a classic <script> for the guard');
  assert.ok(guard < html.indexOf('<script type="module" src="/js/app.js">'), 'before the app');
  const src = fs.readFileSync(new URL('../public/js/boot-guard.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^\s*(import|export)\s/m, 'no static import or export: a classic script');
  assert.match(src, /import\('\/js\/offline\/recover\.js'\)/);
});

test('nothing changes under something playing, or where the try cannot be remembered', async () => {
  const playing = phone();
  assert.equal(await recoverShell({ ...playing.deps, playing: true }), false);
  assert.deepEqual(playing.log, []);
  assert.equal(playing.caches.size, 3);
  const noStorage = phone();
  assert.equal(await recoverShell({ ...noStorage.deps, storage: null }), false, 'without a memory of the try it could loop');
  assert.deepEqual(noStorage.log, []);
});
