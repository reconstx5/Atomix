// What the Settings tabs share: save() (a change, then the caller's message or what went wrong, as a toast); useLatest(), the
// guard a card that fetches for itself uses so that an answer arriving after the card has gone, or after a later
// question, is dropped; firstRead() and useFirstRead(), a card's first read started by its tab's loadTab(); and
// focusRowAction(), where focus goes after a list row is deleted.
import { useRef, useCallback, useLayoutEffect } from '../ui.js';
import { toast } from '../components.js';
import { failedToast } from '../toast-text.js';

/**
 * Run `fn`, then say `message` (a success toast: "Server settings saved", "Kitchen removed from cast devices"). When it
 * fails, say `failed` and the server's message ("Couldn't save server settings. The database is busy.") and throw again.
 * There is no default for `message`: the caller names the thing. `failed` (required too) is the caller's own "Couldn't …" sentence (so a
 * name keeps its capitalisation and a removal says "Couldn't remove …", not "Couldn't save … removed").
 */
export async function save(fn, message, failed) {
  failedToast(failed, ''); // throws, before fn runs, when there is no "Couldn't ..." sentence
  try {
    const out = await fn();
    toast(message, { type: 'success' });
    return out;
  } catch (err) {
    toast(failedToast(failed, err), { type: 'error' });
    throw err;
  }
}

/**
 * After a row was deleted and the list read again: focus the first action of row `id` (the one focusAfterRemove chose)
 * as the layout shows it (the wide buttons, or the "…" on a phone); with no such row, the first button in `fallback`
 * (the tab's "Add …"). `list` holds one element per item of `items`, in order (the rows are keyed by id).
 */
export function focusRowAction(list, items, id, fallback) {
  const row = id == null ? null : list?.children[items.findIndex((x) => x.id === id)];
  const shown = (el) => el && [...el.querySelectorAll('button')].find((b) => b.getClientRects().length > 0);
  (shown(row?.querySelector('.row-actions')) || shown(fallback))?.focus();
}

/**
 * A card's first read, started by its tab's loadTab() and not waited for (where the page before the move started it,
 * so the page normally arrives with the card drawn). `settled` is `{ value }` or `{ error }` as soon as the answer is
 * in; `done` resolves then and never rejects, so a failure is never unhandled, whether or not a card ever attaches.
 */
export function firstRead(promise) {
  const read = { settled: null };
  read.done = promise.then(
    (value) => {
      read.settled = { value };
    },
    (error) => {
      read.settled = { error };
    },
  );
  return read;
}

/**
 * A card attaches to its first read (a firstRead()) at its first draw: when it was already in, the card drew it then
 * and nothing more is done; else `show(settled)` once it comes, unless the card has asked again (ask()) or gone.
 */
export function useFirstRead(first, ask, show) {
  useLayoutEffect(() => {
    if (first.settled) return;
    const current = ask();
    first.done.then(() => current() && show(first.settled));
  }, []);
}

/**
 * For a card that fetches: `const ask = useLatest()`, then `const current = ask()` before each fetch and use the answer
 * only `if (current())`: true while the card is on the page and no later ask() has been made.
 */
export function useLatest() {
  const latest = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return useCallback(() => {
    const n = ++latest.current;
    return () => alive.current && n === latest.current;
  }, []);
}
