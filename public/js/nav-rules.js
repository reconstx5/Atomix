// Rules for the remote's keys that need no page, so they are tested in Node (test/nav-rules.test.js). nav.js applies
// keepsInside() to the hooks a page declares (data-nav-left and the others), app.js applies backStep() to Back.
import { sameLine } from './orbit-rules.js';

/**
 * An arrow pressed inside a container that declares a hook for that direction: does the move stay in it? `next` is what
 * spatial navigation found inside the container (a box, or null). Left and Right stay only on the same line (a control
 * further left in another row is not to the left of this one: that press leaves the container); Up and Down stay
 * whenever there is something above or below.
 */
export function keepsInside(dir, from, next) {
  if (!next) return false;
  return dir === 'up' || dir === 'down' || sameLine(from, next);
}

/**
 * Back on a screen that belongs to a list (a phone's Settings section): 'back' in the history when the page before it
 * is that list (by one of its addresses, queries aside), so a later Back doesn't come here again; else 'replace'.
 */
export function backStep(list, prev) {
  return prev && list.includes(prev.split('?')[0]) ? 'back' : 'replace';
}
