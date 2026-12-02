// Kodi-style "10-foot" navigation: arrow keys move focus to the nearest
// control in that direction, Enter activates, Backspace goes back.
// Works with keyboards, TV remotes (which send arrow keys) and gamepads
// mapped to arrows.
import { motionLevel } from './motion.js';
import { scrollBehavior } from './motion-rules.js';
import { menuKey, menuStep, leftOnPage, FRAME_QUERY } from './orbit-rules.js';
import { keepsInside } from './nav-rules.js';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let keyboardMode = false;
export const isKeyboardMode = () => keyboardMode;
/** An arrow key or Tab was pressed: focus rings show and pages start with a control focused. */
export function enterKeyboardMode() {
  keyboardMode = true;
  document.documentElement.classList.add('kbd');
}
const KBD_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
export const isKeyboardModeKey = (key) => KBD_KEYS.has(key);

function visible(el) {
  if (el.getAttribute('tabindex') === '-1') return false; // mouse-only helpers (e.g. row scroll arrows)
  if (el.classList.contains('skip-link')) return false; // for Tab users only
  if (el.closest('[inert], [hidden]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function scopeRoot() {
  const dialogs = [...document.querySelectorAll('dialog[open]')];
  return dialogs[dialogs.length - 1] || document.querySelector('[data-nav-scope]') || document;
}

function overlap(a1, a2, b1, b2) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
}

/** The nearest ancestor that scrolls along `axis` ('x' or 'y') and has something to scroll. */
function scroller(el, axis) {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    const o = axis === 'y' ? s.overflowY : s.overflowX;
    if ((o === 'auto' || o === 'scroll') && (axis === 'y' ? p.scrollHeight > p.clientHeight + 1 : p.scrollWidth > p.clientWidth + 1)) return p;
  }
  return null;
}

/** The nearest focusable element from `from` in direction `dir`, inside `root`, leaving out `skip` (Orbit's menu). */
function findNext(from, dir, root, skip = null) {
  const a = from.getBoundingClientRect();
  const horizontal = dir === 'left' || dir === 'right';
  let candidates = [];
  for (const el of root.querySelectorAll(FOCUSABLE)) {
    if (el === from || !visible(el) || skip?.contains(el)) continue;
    const b = el.getBoundingClientRect();
    let primary;
    let ov;
    if (horizontal) {
      primary = dir === 'right' ? b.left - a.right : a.left - b.right;
      if (primary < -a.width / 2) continue;
      ov = overlap(a.top, a.bottom, b.top, b.bottom);
    } else {
      primary = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
      if (primary < -a.height / 2) continue;
      ov = overlap(a.left, a.right, b.left, b.right);
    }
    const cross = horizontal
      ? Math.abs((b.top + b.bottom) / 2 - (a.top + a.bottom) / 2)
      : Math.abs(b.left - a.left); // line up left edges in grids and rows
    candidates.push({ el, primary: Math.max(primary, 0), ov, cross });
  }
  if (!candidates.length) return null;
  // Inside a scrolling area (the home rows, a row of cards) keep going through its own
  // items first — ones scrolled out of sight included — before jumping outside it.
  const box = scroller(from, horizontal ? 'x' : 'y');
  if (box) {
    const inside = candidates.filter((c) => box.contains(c.el));
    if (inside.length) candidates = inside;
  }
  if (horizontal) {
    // Stay on the same line when possible.
    const sameLine = candidates.filter((c) => c.ov > 0);
    const pool = sameLine.length ? sameLine : candidates;
    pool.sort((x, y) => x.primary + x.cross * 2 - (y.primary + y.cross * 2));
    return pool[0].el;
  }
  // Up/down: go to the nearest line first (so short rows aren't skipped),
  // then pick whatever is horizontally closest on that line.
  const nearest = Math.min(...candidates.map((c) => c.primary));
  const band = candidates.filter((c) => c.primary <= nearest + 24);
  band.sort((x, y) => x.cross - y.cross);
  return band[0].el;
}

function isTyping(el) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return !['checkbox', 'radio', 'range', 'button', 'submit', 'color'].includes(el.type);
  return false;
}

/** Can take the focus from an arrow key now (a field of a disabled set can't, though its own tag says nothing of it). */
const usable = (el) => Boolean(el?.isConnected) && el.matches(FOCUSABLE) && !el.matches(':disabled') && visible(el);
const firstIn = (el) => [...(el?.querySelectorAll(FOCUSABLE) || [])].find(usable) || null;

// What focusFirst chose while the page's start was still empty, until the person presses or focuses anything.
let placed = null;
/** The focus is only where focusFirst put it while the start was empty: the page may move it once the start has come. */
export const placedForNow = () => Boolean(placed) && placed === document.activeElement;

/**
 * The page's first control: the one marked data-autofocus, else the first in the part marked data-nav-start, else (that
 * part has none yet) what its value names, else the first.
 */
export function focusFirst(root = document) {
  const start = root.querySelector('[data-nav-start]');
  let target = root.querySelector('[data-autofocus]') || firstIn(start);
  const until = !target && start?.getAttribute('data-nav-start');
  const wait = until ? root.querySelector(until) : null;
  placed = usable(wait) ? wait : null;
  target = target || placed || [...root.querySelectorAll(FOCUSABLE)].find(visible);
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

// ---- Hooks a page declares ----
// data-nav-left="<selector>" on a container (up, right and down likewise): an arrow that finds nothing that way inside
// the container goes to what the selector names (the element, or the first control in it) rather than to the nearest
// control (an empty selector: the container's own controls come first, beyond them it is as ever).
// data-nav-remember="<key>" on a container with data-nav-right: Right goes to the control last focused inside that target
// while the key was the same, as long as it can still take the focus. data-nav-back on a link: the remote's Back and
// Escape go where it does (app.js). data-nav-start: where a new page starts (focusFirst).
// A page without hooks is as it was, and pays one closest() a press.
const remembered = new WeakMap(); // target -> Map(key -> control)

/** A control focused in a container beside a rail (data-nav-left names an item of it): the rail's Right comes back to it. */
function remember(el) {
  const box = el.closest?.('[data-nav-left]');
  const rail = box && document.querySelector(box.getAttribute('data-nav-left'))?.closest('[data-nav-remember]');
  const target = rail && document.querySelector(rail.getAttribute('data-nav-right'));
  if (!target?.contains(el)) return;
  let kept = remembered.get(target);
  if (!kept) remembered.set(target, (kept = new Map()));
  for (const [key, old] of kept) if (!old.isConnected) kept.delete(key);
  kept.set(rail.getAttribute('data-nav-remember'), el);
}

/** Where a hook sends this arrow; null when there is none, or nothing there can take the focus (then: as ever). */
function hooked(active, dir, root) {
  const box = active?.closest?.(`[data-nav-${dir}]`);
  if (!box || !root.contains(box)) return null;
  const next = findNext(active, dir, box);
  if (keepsInside(dir, active.getBoundingClientRect(), next?.getBoundingClientRect())) return next;
  const to = box.getAttribute(`data-nav-${dir}`);
  const target = to ? root.querySelector(to) : null;
  if (!target) return null;
  if (dir === 'right') {
    const last = remembered.get(target)?.get(box.getAttribute('data-nav-remember'));
    if (last && target.contains(last) && usable(last)) return last;
  }
  return usable(target) ? target : firstIn(target);
}

/** An arrow's move: the focus, and the page scrolled to keep it in view. */
function moveTo(next, dir, repeat) {
  next.focus({ preventScroll: true });
  // Orbit: moving along a row scrolls it so the selected card stays at the left.
  const inline = rowInline === 'start' && (dir === 'left' || dir === 'right') && next.closest('.row-scroller') ? 'start' : 'nearest';
  // One press glides; a held key jumps, so smooth scrolls never queue up behind the remote (v0.28).
  next.scrollIntoView({ block: 'nearest', inline, behavior: scrollBehavior({ tier: motionLevel(), repeat }) });
}

// ---- A list of choices (select) beside a rail ----
// In a container with data-nav-left a closed list is a button to the remote: the arrows move on (the browser's own would
// change its value and keep the focus), Enter opens it. Open, its keys are its own. Only where the page can open it
// (showPicker); everywhere else a list keeps its arrows.
const PICKER = typeof HTMLSelectElement !== 'undefined' && 'showPicker' in HTMLSelectElement.prototype;
const HAS_OPEN = PICKER && Boolean(window.CSS?.supports?.('selector(:open)'));
let listOpen = null; // { el, at }: the open list, where the browser has no :open
const noteOpen = (el) => (listOpen = el ? { el, at: performance.now() } : null);
const closedList = (el) => PICKER && el?.tagName === 'SELECT' && !el.multiple && el.size <= 1 && Boolean(el.closest('[data-nav-left]')) && !(HAS_OPEN ? el.matches(':open') : listOpen?.el === el);

function openList(el) {
  try {
    el.showPicker();
    if (!HAS_OPEN) noteOpen(el);
  } catch {
    /* not from a key of the person's: it stays closed */
  }
}

/** Keeps listOpen: what opens a list, what closes it (most browsers send the page none of the keys of an open one). */
function watchLists() {
  const on = (type, fn) => document.addEventListener(type, fn, { capture: true });
  on('pointerdown', (e) => noteOpen(e.target.tagName === 'SELECT' && listOpen?.el !== e.target ? e.target : null));
  on('change', () => noteOpen(null));
  on('focusout', () => noteOpen(null));
  on('keydown', (e) => {
    const el = e.target;
    if (el.tagName !== 'SELECT') return;
    if (listOpen) {
      if (['Enter', 'Escape', 'Tab'].includes(e.key)) setTimeout(noteOpen); // after nav's own turn
    } else if (e.key === ' ' || (e.altKey && e.key.startsWith('Arrow'))) noteOpen(el);
  });
  // The key that closed it comes up here; the one that opened it may too, at once.
  on('keyup', (e) => {
    if (listOpen && ['Enter', 'Escape', 'Tab'].includes(e.key) && performance.now() - listOpen.at > 300) noteOpen(null);
  });
}

// ---- Orbit's floating menu ----
// Left from the leftmost control enters it (it grows to show names), Up/Down move, OK opens,
// Right or Back leave and put the remote back where it was. Phones use it as a dock instead.
const BACK_KEYS = ['BrowserBack', 'GoBack', 'Backspace'];
const framed = matchMedia(FRAME_QUERY);
let menuEl = null;
let rowInline = 'nearest';
let returnTo = null;

/** Layout-specific behaviour: Orbit's menu list (null for layouts without one) and how rows follow the selection. */
export function configureNavigation({ menu = null, rowAlign = 'nearest' } = {}) {
  if (menuEl && menuEl !== menu) document.documentElement.classList.remove('menu-open');
  menuEl = menu;
  rowInline = rowAlign;
}
const floatingMenu = () => (menuEl?.isConnected && framed.matches ? menuEl : null);
const menuItems = () => [...(floatingMenu()?.querySelectorAll(FOCUSABLE) || [])].filter(visible);
export const menuIsOpen = () => document.documentElement.classList.contains('menu-open');

/** Put the remote in the menu, on the page you're on. Remembers where it came from. */
export function openMenu(from = document.activeElement) {
  const items = menuItems();
  if (!items.length) return false;
  if (from && from !== document.body && !menuEl.contains(from)) returnTo = from;
  document.documentElement.classList.add('menu-open');
  const target = items.find((a) => a.getAttribute('aria-current') === 'page') || items[0];
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' }); // the page's entry may be scrolled out of the list's view (v0.24 review fix)
  return true;
}

/** Leave the menu and put the remote back where it was. */
export function closeMenu() {
  document.documentElement.classList.remove('menu-open');
  const target = returnTo;
  returnTo = null;
  if (target?.isConnected && visible(target)) target.focus({ preventScroll: true });
  else focusFirst(document.querySelector('main') || document);
}

/** An arrow or Back press that involves the menu. Returns true when it was used. */
function menuKeys(e, key, active) {
  const menu = floatingMenu();
  if (!menu || scopeRoot() !== document) return false;
  const inMenu = menu.contains(active);
  let leftTarget = 'none';
  if (!inMenu) {
    if (key !== 'left' || !active?.matches?.(FOCUSABLE)) return false;
    // Where Left would go on the page (the menu left out): on the same line, or wholly to the left like a column of
    // section tabs, it is an ordinary move; anything else means the remote has reached the edge.
    const next = findNext(active, 'left', document, menu);
    leftTarget = leftOnPage(active.getBoundingClientRect(), next?.getBoundingClientRect()) ? 'page' : 'none';
  }
  const action = menuKey({ key, inMenu, leftTarget });
  if (!action || (action === 'enter' && !openMenu(active))) return false;
  if (action === 'move') {
    const items = menuItems();
    const next = items[menuStep(items.length, items.indexOf(active), key)];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: 'nearest' });
  }
  if (action === 'leave') closeMenu();
  e.preventDefault();
  return true;
}

export function initNavigation({ onBack }) {
  if (PICKER && !HAS_OPEN) watchLists();
  window.addEventListener('pointerdown', () => {
    placed = null;
    keyboardMode = false;
    document.documentElement.classList.remove('kbd');
  }, { passive: true });
  // Clicking or tabbing somewhere else closes the menu.
  document.addEventListener('focusin', (e) => {
    if (menuIsOpen() && !menuEl?.contains(e.target)) {
      document.documentElement.classList.remove('menu-open');
      returnTo = null;
    }
    if (e.target !== placed) placed = null;
    remember(e.target);
  });

  // While an arrow is held down nothing tweens (html.nav-held): the focus ring jumps from card to card and keeps up.
  const held = (on) => document.documentElement.classList.toggle('nav-held', on);
  window.addEventListener('keyup', (e) => {
    if (e.key.startsWith('Arrow')) held(false);
  });
  window.addEventListener('blur', () => held(false));

  window.addEventListener('keydown', (e) => {
    placed = null;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
    if (dir && e.repeat) held(true);
    if (isKeyboardModeKey(e.key)) enterKeyboardMode();
    // The player handles its own keys, except in a dialog over it (the cast picker).
    if (document.body.dataset.view === 'player' && !document.activeElement?.closest?.('dialog[open]')) return;
    const active = document.activeElement;
    const list = closedList(active);
    if (list && e.key === 'Enter') {
      e.preventDefault(); // nor does it send the form
      if (!e.repeat) openList(active);
      return;
    }
    const typing = isTyping(active) && !list;

    if (dir) {
      if (list) e.preventDefault(); // its value stays, wherever the arrow goes
      if (typing && (dir === 'left' || dir === 'right' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA')) return;
      if (active?.type === 'range' && (dir === 'left' || dir === 'right')) return; // sliders use left/right; up/down leaves them
      const root = scopeRoot();
      const hook = hooked(active, dir, root);
      if (hook) {
        e.preventDefault();
        moveTo(hook, dir, e.repeat);
        return;
      }
      if (menuKeys(e, dir, active)) return;
      if (!active || active === document.body || active.id === 'main' || !active.matches(FOCUSABLE) || !root.contains(active)) {
        e.preventDefault();
        focusFirst(root === document ? document.querySelector('main') || document : root);
        return;
      }
      // The floating menu is entered with Left only (menuKeys); other moves stay on the page.
      const menu = floatingMenu();
      const next = findNext(active, dir, root, menu && !menu.contains(active) ? menu : null);
      if (next) {
        e.preventDefault();
        moveTo(next, dir, e.repeat);
      }
      return;
    }

    const back = BACK_KEYS.includes(e.key);
    if ((back || e.key === 'Escape') && menuIsOpen() && !typing && menuKeys(e, 'back', active)) return;
    // A screen with a way back of its own: Escape takes it too, and both do from a text field (Backspace deletes there).
    const way = (back || e.key === 'Escape') && e.key !== 'Backspace' && !e.isComposing && usable(document.querySelector('[data-nav-back]'));
    if (back ? way || !typing : way && scopeRoot() === document) {
      e.preventDefault();
      // The remote's Back closes a dialog first, as Esc does.
      const dialogs = document.querySelectorAll('dialog[open]');
      if (dialogs.length) dialogs[dialogs.length - 1].close('cancel');
      else {
        // Leaving from inside a text field: it loses the focus first, so its change event fires and what was typed is saved.
        if (typing && active && typeof active.blur === 'function') active.blur();
        onBack();
      }
    }
  });
}
