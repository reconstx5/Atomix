// v0.32: pass on only the last of a quick run of values (a pill walk with the arrows saves once it settles).
// settler(ms, fn): later(v) waits ms after the last call; now(v) passes v at once and drops what was waiting;
// flush() passes what is waiting at once (leaving the control, unmounting). Tested in test/settle.test.js.
export function settler(ms, fn) {
  let timer = null;
  let pending;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    later(v) {
      cancel();
      pending = v;
      timer = setTimeout(() => {
        timer = null;
        fn(pending);
      }, ms);
    },
    now(v) {
      cancel();
      fn(v);
    },
    flush() {
      if (timer === null) return;
      cancel();
      fn(pending);
    },
  };
}
