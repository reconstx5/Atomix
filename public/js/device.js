// v0.32: this screen is a TV (device-rules.js has the rule). Read once: a TV doesn't stop being one.
import { isTvDevice } from './device-rules.js';

let tv = null;
export function tvDevice() {
  if (tv === null) {
    const nav = typeof navigator === 'undefined' ? {} : navigator;
    tv = isTvDevice({
      userAgent: nav.userAgent || '',
      noPointer: typeof matchMedia === 'function' && matchMedia('(any-pointer: none)').matches,
      touchPoints: nav.maxTouchPoints || 0,
    });
  }
  return tv;
}
