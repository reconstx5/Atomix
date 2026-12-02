// Form pieces (Settings on Preact): the Preact versions of components.js's field(), toggle(), pillChoice(),
// rowActions(), avatar() and rovingRadios(), and the select() and section() of the Settings page before the move. Each draws the same elements,
// classes, attributes and text as its helper for the same inputs (checked in devtools/forms-blocks.mjs), so a screen
// rebuilt on them looks exactly as before. value, checked and selected are set as properties, never as attributes,
// and nothing here puts back what the person typed, flipped or picked when the parent redraws with the same props.
// Inside a SettingRow (below) the same pieces take the row's label and hint.
import { html, h, createContext, useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect, useContext } from '../ui.js';
import { settler } from '../settle.js';
import { rovingRadios } from '../components.js';
import { Button, MoreButton } from './basics.js';

/** One random id per mount, stable across redraws, in today's format: `${prefix}-` and 7 base-36 characters. */
export function useId(prefix) {
  const [id] = useState(() => `${prefix}-${Math.random().toString(36).slice(2, 9)}`);
  return id;
}

// The row a control is in (SettingRow), null outside one: { id, label, labelledby, describedby, locked }.
const RowContext = createContext(null);

/**
 * A setting's row (system.md C2): its label, hint and note beside its one control (a Toggle, PillChoice, Select or
 * Field), which moves under them where there is no room (CSS alone). The label names the control, the hint and the note
 * describe it, and `id` is the control's, so the control needs no label of its own (it draws one unseen). `locked`: the
 * control can't be changed now; the note says why. `wide`: label and hint on top and the children, anything, full width
 * below (no label: the children alone); their own labels stay, and a function gets `{ labelledby, describedby }`.
 */
export function SettingRow({ label, hint, note, wide = false, locked = false, children }) {
  const id = useId('f');
  const labelledby = label ? `${id}-label` : null;
  const describedby = [hint && `${id}-hint`, note && `${id}-note`].filter(Boolean).join(' ') || null;
  const row = useMemo(() => ({ id, label, labelledby, describedby, locked }), [id, label, describedby, locked]);
  // A press on the words is a press on the control, but for pills: no one of them is the control.
  const pressable = !wide && children?.type !== PillChoice;
  const text =
    label || hint || note
      ? html`<div class="set-row-text">
          ${label ? h(pressable ? 'label' : 'span', { class: 'set-row-label', id: labelledby, for: pressable ? id : undefined }, label) : null}
          ${hint ? html`<span class="set-row-hint" id=${`${id}-hint`}>${hint}</span>` : null}
          ${note ? html`<span class="set-row-note" id=${`${id}-note`}>${note}</span>` : null}
        </div>`
      : null;
  const body = typeof children === 'function' ? children({ labelledby, describedby }) : children;
  return html`<div class=${`set-row${wide ? ' is-wide' : ''}${locked ? ' is-locked' : ''}`}>
    ${text}
    <div class=${wide ? 'set-row-body' : 'set-row-control'}><${RowContext.Provider} value=${wide ? null : row}>${body}<//></div>
  </div>`;
}

/**
 * Rows on one surface, under a heading when titled (`level`: the heading's). Groups stack in a section, never inside
 * a panel.
 */
export function SettingGroup({ title, level = 3, class: extra, children, ...attrs }) {
  const id = useId('f');
  return html`<div class=${extra ? `set-block ${extra}` : 'set-block'} role=${title ? 'group' : null} aria-labelledby=${title ? id : null} ...${attrs}>
    ${title ? h(`h${level}`, { class: 'set-block-title', id }, title) : null}
    <div class="set-rows">${children}</div>
  </div>`;
}

/**
 * A control's own label inside a row, whose label is the one seen and read: kept in the page, neither seen nor read
 * again.
 */
const unseen = (row, cls = '') => (row ? { class: `${cls} visually-hidden`.trim(), 'aria-hidden': 'true' } : cls ? { class: cls } : {});
const noChange = (e) => e.preventDefault();

/**
 * A ref for an input that keeps what is typed: `value` goes in once, when it is first drawn (as a property, never an
 * attribute). A redraw, even with another `value`, never writes to the field again.
 */
export function useSeeded(value) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.value = value;
  }, []);
  return ref;
}

/**
 * A value the person can change that also follows its prop: starts as `prop`, `set(v)` changes it (and redraws), and
 * a new `prop` from the parent replaces it. A redraw with the same prop keeps the person's change, unless `rev`
 * changed: then `prop` comes back even when it is the same (the data was read again, say after a failed save).
 */
function useFollowed(prop, rev) {
  const box = useRef(null);
  const [, redraw] = useState(0);
  if (!box.current || !Object.is(box.current.prop, prop) || !Object.is(box.current.rev, rev)) box.current = { prop, rev, value: prop };
  const set = useCallback((v) => {
    box.current.value = v;
    redraw((n) => n + 1);
  }, []);
  return [box.current.value, set];
}

/**
 * field(label, input, hint): `div.field > label[for], p.hint?, the input`. `children` is the one input (an
 * `<input>`, `<textarea>`, a `<${Select}>`…); it gets its own `id` if it has one, else this field's `f-…`, and
 * `aria-describedby` pointing at the hint when there is one. In a row: named and described by the row.
 */
export function Field({ label, hint, children }) {
  const own = useId('f');
  const row = useContext(RowContext);
  const input = [children].flat().find((c) => c && typeof c === 'object');
  const id = input?.props?.id || row?.id || own;
  const hintId = row ? row.describedby : hint ? `${id}-hint` : null;
  // As field() does: an id the input lacks comes after its other attributes; one it has stays where it is.
  const props = { ...input?.props };
  if (!props.id) delete props.id;
  props.id = id;
  if (hintId) {
    if (props['aria-describedby'] == null) delete props['aria-describedby'];
    props['aria-describedby'] = hintId;
  }
  if (row) props['aria-labelledby'] = row.labelledby;
  const extra = { key: input?.key };
  if (input?.ref != null) extra.ref = input.ref; // a DOM input's ref lives on the vnode; a component's in its props
  return html`<div class="field">
    <label for=${id} ...${unseen(row)}>${label ?? row?.label}</label>
    ${hint && !row ? html`<p class="hint" id=${hintId}>${hint}</p>` : null}
    ${input ? h(input.type, { ...props, ...extra }) : null}
  </div>`;
}

/**
 * toggle(label, checked, onChange, { hint }): a switch. `onChange(checked)` after the person flips it. Without
 * `onChange` it works uncontrolled: read it through `inputRef` (`name` for a form); a redraw keeps the flip, and a new
 * `checked` from the parent replaces it. `rev`: pass the screen's reload counter; when it changes (the data was read
 * again, say after a failed save) the switch shows `checked` again even if that is unchanged. Same element and focus.
 * In a row: named and described by the row.
 */
export function Toggle({ label, checked, onChange, hint, name, inputRef, rev }) {
  const row = useContext(RowContext);
  const own = useId('t');
  const id = row?.id || own;
  const [on, setOn] = useFollowed(Boolean(checked), rev);
  const change = (e) => {
    setOn(e.target.checked);
    onChange?.(e.target.checked);
  };
  return html`<label class="toggle" for=${id}>
    <input
      type="checkbox"
      id=${id}
      role="switch"
      checked=${on}
      aria-labelledby=${row ? row.labelledby : null}
      aria-describedby=${row ? row.describedby : hint ? `${id}-hint` : null}
      aria-disabled=${row?.locked ? 'true' : null}
      name=${name || undefined}
      ref=${inputRef}
      onClick=${row?.locked ? noChange : undefined}
      onChange=${change}
    />
    <span class="toggle-track" aria-hidden="true"></span>
    ${row
      ? html`<span ...${unseen(row)}>${label ?? row.label}</span>`
      : hint
        ? html`<span class="toggle-text"><span>${label}</span><span class="toggle-hint" id=${`${id}-hint`}>${hint}</span></span>`
        : html`<span>${label}</span>`}
  </label>`;
}

/**
 * pillChoice(label, options, value, onPick, { hint }): a few options as pills, one tab stop; Left/Right move and
 * choose (the key goes no further), at the ends the arrow leaves the group. `options` [[value, text], …];
 * `onPick(value)` only when the choice changes. A value not in the options shows the first one chosen. A redraw with
 * the same `value` keeps the person's pick; a new `value`, or a new `rev` (the screen's reload counter: the data was
 * read again), shows `value` again. Same elements and focus. In a row: named and described by the row, and locked with it
 * (the pills keep the focus, nothing is chosen). v0.32: an arrow walk shows each pick at once but calls `onPick` once,
 * 400 ms after the last arrow (a click at once; leaving the group or the screen passes a waiting pick at once).
 */
export function PillChoice({ label, options, value, onPick, hint, rev }) {
  const row = useContext(RowContext);
  const id = useId('c');
  const group = useRef(null);
  const [picked, setPicked] = useFollowed(value, rev);
  const current = options.some(([v]) => v === picked) ? picked : options[0][0];
  const latest = useRef(onPick);
  latest.current = onPick;
  const saved = useRef(current); // the value onPick last heard of (or was drawn with)
  const settle = useMemo(() => settler(400, (v) => {
    if (v === saved.current) return; // walked away and back: nothing changed
    saved.current = v;
    latest.current?.(v);
  }), []);
  useEffect(() => () => settle.flush(), [settle]);
  useLayoutEffect(() => {
    saved.current = options.some(([v]) => v === value) ? value : options[0][0]; // new data from the screen
  }, [value, rev]);
  const pick = (v, focus = false) => {
    if (row?.locked) return;
    setPicked(v);
    if (focus) {
      group.current?.children[options.findIndex(([o]) => o === v)]?.focus();
      settle.later(v);
    } else settle.now(v);
  };
  const focusOut = (e) => {
    if (!group.current?.contains(e.relatedTarget)) settle.flush();
  };
  const keyDown = (e) => {
    if (row?.locked || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const i = options.findIndex(([v]) => v === current);
    const j = i + (e.key === 'ArrowRight' ? 1 : -1);
    if (j < 0 || j >= options.length) return; // at the ends the arrow leaves the group (spatial navigation)
    e.preventDefault();
    e.stopPropagation();
    pick(options[j][0], true);
  };
  return html`<div class="choice">
    <span ...${unseen(row, 'field-label')} id=${`${id}-label`}>${label ?? row?.label}</span>
    ${hint && !row ? html`<p class="hint" id=${`${id}-hint`}>${hint}</p>` : null}
    <div
      class="kind-pills"
      role="radiogroup"
      aria-label=${row ? null : label}
      aria-labelledby=${row ? row.labelledby : null}
      aria-describedby=${row ? row.describedby : hint ? `${id}-hint` : null}
      aria-disabled=${row?.locked ? 'true' : null}
      ref=${group}
      onKeyDown=${keyDown}
      onFocusOut=${focusOut}
    >
      ${options.map(
        ([v, text]) =>
          html`<button key=${String(v)} type="button" role="radio" class="pill" data-value=${String(v)} aria-checked=${String(v === current)} tabindex=${v === current ? 0 : -1} onClick=${() => pick(v)}>${text}</button>`,
      )}
    </div>
  </div>`;
}

// option.value set from script writes the value attribute, as h() does; Preact would leave it out when the value
// is the same as the option's text.
const optionValue = (v) => (el) => {
  if (el) el.value = v;
};

/**
 * The old Settings page's select(options, value, attrs): `options` [[value, text], …]; the option whose value matches (as
 * text) is chosen through the `selected` property. `onChange(value)` with the chosen value (a string). A redraw with
 * the same `value` keeps the person's choice; a new `value` chooses that option, and so does a new `rev` (the
 * screen's reload counter: the data was read again) even when `value` is unchanged. Same element and focus. In a row:
 * named and described by the row.
 */
export function Select({ options, value, onChange, rev, ...own }) {
  const row = useContext(RowContext);
  const attrs = row ? { id: row.id, 'aria-labelledby': row.labelledby, 'aria-describedby': row.describedby, ...own } : own;
  const el = useRef(null);
  const seenRev = useRef(rev);
  // Preact sets `selected` only when the prop changes, so a re-read with the same value is put back here.
  useLayoutEffect(() => {
    if (Object.is(seenRev.current, rev)) return;
    seenRev.current = rev;
    for (const o of el.current?.options || []) o.selected = o.value === String(value);
  }, [rev]);
  const change = onChange ? (e) => onChange(e.currentTarget.value) : undefined;
  const callerRef = attrs.ref;
  const ref = (node) => {
    el.current = node;
    if (typeof callerRef === 'function') callerRef(node);
    else if (callerRef) callerRef.current = node;
  };
  return h(
    'select',
    { ...attrs, ref, onChange: change },
    options.map(([v, text]) => html`<option key=${String(v)} ref=${optionValue(v)} selected=${String(value) === String(v)}>${text}</option>`),
  );
}

/** The old Settings page's section(title, ...children): `section.panel` (and `class`), with an `h2` when titled. */
export function Panel({ title, class: extra, children, ...attrs }) {
  return html`<section class=${extra ? `panel ${extra}` : 'panel'} ...${attrs}>${title ? html`<h2>${title}</h2>` : null}${children}</section>`;
}

/**
 * rowActions(title, items): a row's actions as labelled ghost buttons (wide) and a "…" sheet (compact), both drawn;
 * CSS shows one. `items` { label, icon, danger, title, onSelect }; falsy ones are skipped.
 */
export function RowActions({ title, items }) {
  const list = items.filter(Boolean);
  const sheet = list.map((it) => ({ label: it.label, icon: it.icon, danger: it.danger, onSelect: it.onSelect }));
  return html`<div class="row-actions">
    <span class="row-actions-wide">
      ${list.map(
        (it, i) =>
          html`<${Button}
            key=${i}
            label=${it.label}
            icon=${it.icon}
            variant=${it.danger ? 'danger' : 'ghost'}
            onClick=${it.onSelect}
            title=${it.title || undefined}
            attrs=${title ? { 'aria-label': `${it.label} ${title}` } : {}}
          />`,
      )}
    </span>
    <span class="row-actions-compact"><${MoreButton} title=${title} items=${sheet} /></span>
  </div>`;
}

// components.js's avatar colours (not exported there; forms-blocks.mjs compares every one with avatar()).
const AVATAR_COLORS = { ember: '#ff6b3d', teal: '#14b8a6', violet: '#8b5cf6', gold: '#f5b942', rose: '#f43f5e', sky: '#38bdf8', lime: '#84cc16', slate: '#64748b' };

/** avatar(profile, size): a round profile picture, the first letter on the profile's colour. */
export function Avatar({ profile, size = 40 }) {
  const color = AVATAR_COLORS[profile?.avatar] || AVATAR_COLORS.slate;
  const letter = (profile?.name || '?').trim().charAt(0).toUpperCase() || '?';
  return html`<span class="avatar" style=${{ '--avatar': color, '--size': `${size}px` }} aria-hidden="true">${letter}</span>`;
}

/** rovingRadios(group) on `ref.current`, once, after the first draw (the stats range). */
export function useRovingRadios(ref) {
  useLayoutEffect(() => {
    if (ref.current) rovingRadios(ref.current);
  }, []);
}

/**
 * A grid of radios (`ref.current`, the theme grid): one tab stop from outside, the radio last focused, else the chosen
 * one. While the focus is in the grid every radio can take it, so the remote's arrows (nav.js) go from one to the next
 * by where they are and leave at the edges, with nothing measured here; Tab leaves the grid. The focus chooses nothing.
 */
export function useRovingGrid(ref) {
  useLayoutEffect(() => {
    const group = ref.current;
    const radios = () => [...group.querySelectorAll('[role=radio]')];
    let stop = null;
    const inside = (el) => Boolean(el) && group.contains(el);
    const set = (index) => {
      for (const r of radios()) r.tabIndex = index(r);
    };
    const rest = () => {
      if (!inside(stop)) stop = radios().find((r) => r.getAttribute('aria-checked') === 'true') || radios()[0];
      set((r) => (r === stop ? 0 : -1));
    };
    const open = () => set(() => 0);
    const on = (type, fn) => group.addEventListener(type, fn);
    on('focusin', (e) => {
      stop = e.target.closest('[role=radio]') || stop;
      if (!inside(e.relatedTarget)) open();
    });
    on('focusout', (e) => {
      if (!inside(e.relatedTarget)) rest();
    });
    on('keydown', (e) => {
      if (e.key === 'Tab') set(() => -1); // for this key alone: the focus leaves, and rest() has its one stop again
    });
    const seen = new MutationObserver(() => {
      if (inside(document.activeElement)) return open();
      stop = null;
      rest();
    });
    seen.observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked'] });
    rest();
    return () => seen.disconnect();
  }, []);
}
