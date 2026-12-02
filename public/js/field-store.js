// A form's values kept outside its fields (Settings → Server, where only one section's fields are on the page): the
// fields fill from the store when they are drawn and write to it as they change; a save reads the store, never the page.
// Nothing here touches the page itself (it is handed the elements), so test/field-store.test.js runs it in Node.

/**
 * `seed`: every field's value as loaded (text, or true/false for a switch). `payload(values)`: what a save would send, so a
 * change that trimming takes away is none. `sectionOf(key)`: the section a field is in.
 *   ref(key)       an element's ref (one function a field): fills the element, then follows it
 *   get, set       a field's value
 *   values()       every value, for a save
 *   changed()      [{ key, section }] whose saved value would differ from the loaded one, in the seed's order
 *   reset()        every field back to its loaded value (those on the page too)
 *   saved(values)  these are the loaded values now (a save's, so an edit made while it ran still counts)
 *   unread(key)    a number field holds something that is no number, so its value reads as empty
 *   element(key)   the field's element while it is on the page
 *   on(fn)         fn() whenever the number of changes or their sections change; returns the way off
 */
export function createFieldStore(seed, { payload = (v) => v, sectionOf = () => null } = {}) {
  let base = { ...seed };
  let loaded = payload(base);
  const values = { ...seed };
  const keys = Object.keys(seed);
  const bad = new Set();
  const els = new Map();
  const refs = new Map();
  const wired = new WeakSet();
  const listeners = new Set();
  let changes = [];
  let told = '0';

  function look() {
    const now = payload(values);
    changes = keys.filter((k) => bad.has(k) || !Object.is(now[k], loaded[k])).map((key) => ({ key, section: sectionOf(key) }));
    const news = [changes.length, ...new Set(changes.map((c) => c.section))].join();
    if (news === told) return;
    told = news;
    for (const fn of [...listeners]) fn();
  }
  function fill(key, el) {
    if (el.type === 'checkbox') el.checked = values[key];
    else if (el.value !== values[key]) el.value = values[key];
    el.required = bad.has(key); // what couldn't be read can't be shown again: an empty field the browser asks to fill in
  }
  function write(key, value, unread = false) {
    values[key] = value;
    if (unread) bad.add(key);
    else bad.delete(key);
    look();
  }
  function ref(key) {
    if (!refs.has(key)) {
      refs.set(key, (el) => {
        if (!el) return void els.delete(key);
        els.set(key, el);
        if (wired.has(el)) return;
        wired.add(el);
        fill(key, el);
        const follow = () => {
          el.required = false;
          write(key, el.type === 'checkbox' ? el.checked : el.value, Boolean(el.validity?.badInput));
        };
        el.addEventListener('input', follow);
        el.addEventListener('change', follow);
      });
    }
    return refs.get(key);
  }
  return {
    ref,
    get: (key) => values[key],
    set(key, value) {
      write(key, value);
      if (els.has(key)) fill(key, els.get(key));
    },
    values: () => ({ ...values }),
    changed: () => changes,
    reset() {
      Object.assign(values, base);
      bad.clear();
      for (const [key, el] of els) fill(key, el);
      look();
    },
    saved(was) {
      base = { ...was };
      loaded = payload(base);
      look();
    },
    unread: (key) => bad.has(key),
    element: (key) => els.get(key) || null,
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
