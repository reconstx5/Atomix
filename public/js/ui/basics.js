// Building blocks (v0.26): the Preact versions of components.js's button(), emptyState(), moreButton(), spinner()
// and dom.js's icon(). Each draws the same elements, classes, attributes and text as the helper for the same inputs
// (checked in devtools/v026-ui.mjs `blocks`), so a converted screen looks exactly as before.
import { html, h, useRef, useLayoutEffect } from '../ui.js';
import { PATHS } from '../dom.js';
import { openSheet, LOADER, buttonClass, blockPress } from '../components.js';
import { couldntProps, canRetry } from '../toast-text.js';

// h() leaves out null/false and writes true as an empty attribute; Preact would write "true" for data-/aria- ones.
const attr = (v) => (v === true ? '' : v === false || v == null ? null : v);

/** An icon from Atomix's set (dom.js PATHS). `label`: spoken as a picture; otherwise hidden from screen readers. */
export function Icon({ name, size = 20, label }) {
  return html`<svg
    viewBox="0 0 24 24"
    width=${size}
    height=${size}
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="icon"
    role=${label ? 'img' : null}
    aria-label=${label || null}
    aria-hidden=${label ? null : 'true'}
    dangerouslySetInnerHTML=${{ __html: PATHS[name] || '' }}
  />`;
}

/**
 * button(label, { icon, variant, size, busy, onClick, href, autofocus, title, type, attrs }) as a component.
 * `size`: 'sm' | 'md' | 'lg'. `busy`: the label stays, a ring stands in for the icon and presses do nothing.
 */
export function Button({ label, icon, variant = 'secondary', size = 'md', busy = false, onClick, href, autofocus, title, type = 'button', attrs = {} }) {
  const cls = buttonClass(label, variant, size);
  const extra = Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, /^(data|aria)-/.test(k) ? attr(v) : v]));
  if (busy) {
    extra.onClick = blockPress; // after the attrs, so none of them lets a press through
    extra['aria-busy'] = 'true';
    extra['aria-disabled'] = 'true';
  }
  const mark = busy ? html`<span class=${`spinner btn-spinner${icon ? '' : ' is-over'}`} aria-hidden="true" />` : icon ? html`<${Icon} name=${icon} />` : null;
  const content = [mark, label ? html`<span>${label}</span>` : null];
  if (href) return html`<a class=${cls} href=${href} data-autofocus=${attr(autofocus || null)} title=${title} aria-label=${label ? null : title} ...${extra}>${content}</a>`;
  return html`<button class=${cls} type=${type} onClick=${onClick} data-autofocus=${attr(autofocus || null)} title=${title} aria-label=${label ? null : title} ...${extra}>${content}</button>`;
}

/** emptyState({ title, text, action, icon, level }); `action` is a vnode (a Button). */
export function EmptyState({ title, text, action, icon = 'film', level = 2 }) {
  const H = `h${level}`;
  return html`<div class="empty-state">
    <div class="empty-icon"><${Icon} name=${icon} size=${40} /></div>
    <${H}>${title}<//>
    ${text ? html`<p>${text}</p>` : null}
    ${action ? html`<div class="actions">${action}</div>` : null}
  </div>`;
}

/**
 * couldnt(thing, err, { retry, text }): the C5 props of a block whose content failed to load (M17), for EmptyState / emptyState / EmptyNote:
 * { title: "Couldn't load <thing>", text } (the text: toast-text.js's couldntText), and a "Try again" Button that calls `retry` when it is
 * given and trying again can work (no answer, a 5xx). `text` replaces the derived text (Settings' own loadProblem sentence).
 */
export function couldnt(thing, err, { retry, text } = {}) {
  const props = couldntProps(thing, err, text);
  if (retry && canRetry(err)) props.action = html`<${Button} label="Try again" variant="primary" onClick=${retry} />`;
  return props;
}

/** emptyNote({ title, text, action }): the C5 words where the empty state is a line in a panel or a list, not a block of its own. */
export function EmptyNote({ title, text, action, class: extra }) {
  return html`<div class=${extra ? `empty-note ${extra}` : 'empty-note'}><strong>${title}</strong>${text ? html`<span class="muted">${text}</span>` : null}${action ? html`<div class="actions">${action}</div>` : null}</div>`;
}

/** moreButton(title, items): a round "…" that opens the items in a sheet. */
export function MoreButton({ title, items }) {
  return html`<${Button}
    label=""
    icon="more"
    title="More"
    onClick=${() => openSheet(title, items)}
    attrs=${{ 'aria-haspopup': 'dialog', 'aria-label': title ? `More options for ${title}` : 'More options' }}
  />`;
}

/** spinner(label, { inline, size, note }). The label names what it waits for (C8); a missing one is an error and reads "Loading". */
export function Spinner({ label, inline = false, size = 18, note = '' }) {
  if (!label) { console.error('Spinner needs a label that names what it waits for'); label = 'Loading'; }
  if (inline) return html`<span class="spinner" role="status" aria-label=${label} style=${{ '--spinner-size': `${size}px` }} />`;
  const text = note ? [html`<span>${label}</span>`, html`<span class="muted">${note}</span>`] : html`<span class="visually-hidden">${label}</span>`;
  return html`<div class="spinner-wrap" role="status"><span class="loader" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: LOADER }} />${text}</div>`;
}

/** An element whose children come from DOM-building code that isn't a component yet (an engine's track list, an
 * older helper's cards). `make()` runs when `deps` change; Preact never touches what it returns. */
export function Island({ tag = 'div', make, deps = [], ...attrs }) {
  const el = useRef(null);
  useLayoutEffect(() => {
    el.current.replaceChildren(...[make()].flat().filter(Boolean));
  }, deps);
  return h(tag, { ...attrs, ref: el });
}
