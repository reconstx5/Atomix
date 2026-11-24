// What the Settings tabs share: save() (a change, then "Saved" or what went wrong, as a toast); useLatest(), the
// guard a card that fetches for itself uses so that an answer arriving after the card has gone, or after a later
// question, is dropped; and focusRowAction(), where focus goes after a list row is deleted.
import { useRef, useCallback, useLayoutEffect } from '../ui.js';
import { toast } from '../components.js';

export async function save(fn, message = 'Saved') {
  try {
    const out = await fn();
    toast(message, { type: 'success' });
    return out;
  } catch (err) {
    toast(err.message, { type: 'error' });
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
