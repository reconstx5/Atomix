// What the Settings tabs share: save() (a change, then "Saved" or what went wrong, as a toast) and useLatest(), the
// guard a card that fetches for itself uses so that an answer arriving after the card has gone, or after a later
// question, is dropped.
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
