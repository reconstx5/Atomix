// Scripts from two versions of Atomix on one phone (an old kept copy next to newer files): a newer script asks an
// older one for something it doesn't have yet, and the browser stops the page with "Importing binding name … is not
// found". This drops the kept copy and the offline helper, then loads the page once more, all from the server. No
// DOM and no browser globals: the caller hands them in, so it is tested in Node.

const MISMATCH = /Importing binding name|does not provide an export named|import not found|ambiguous indirect export|cannot be resolved by star export/i;
const KEY = 'atomix-shell-recovered';
const AGAIN_AFTER_MS = 5 * 60_000; // a second mismatch this soon after a fresh load is not the kept copy: show it

/** The error a browser gives when one script imports a name another (older) script doesn't export. */
export function isModuleMismatch(err) {
  return Boolean(err) && MISMATCH.test(String(err.message ?? err));
}

/**
 * Drop Atomix's kept copy and helper and reload, once. Returns true when the page is reloading. Never while something
 * plays (the app never changes under playback), and never without somewhere to remember the try (it could loop).
 */
export async function recoverShell({ caches, serviceWorker, storage, reload, playing = false, now = Date.now() }) {
  if (playing || !storage) return false;
  try {
    const last = Number(storage.getItem(KEY));
    if (last && now - last < AGAIN_AFTER_MS) return false;
    storage.setItem(KEY, String(now));
  } catch {
    return false;
  }
  try {
    for (const name of (await caches?.keys()) || []) if (name.startsWith('atomix-shell-')) await caches.delete(name);
    for (const reg of (await serviceWorker?.getRegistrations()) || []) await reg.unregister();
  } catch {
    /* the reload below still asks the server; a cache left behind is replaced by the next helper */
  }
  reload();
  return true;
}

/** The browser's own pieces, for the app and the boot guard. */
export function browserDeps(playing = false) {
  let storage = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  return { caches: globalThis.caches, serviceWorker: navigator.serviceWorker, storage, reload: () => location.reload(), playing };
}
