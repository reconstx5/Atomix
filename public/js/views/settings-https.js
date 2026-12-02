// Settings → Server → Secure address (HTTPS) (v0.27): phones need a secure page to play encrypted channels and to
// install Atomix. Tailscale (a real certificate, nothing to install on phones beyond the Tailscale app) or Atomix's
// own home certificate (each phone installs it once), or off. The plain address is never affected.
// A card that loads and saves on its own: while the secure address is starting it asks again every 2 seconds, and
// stops when it has started or the Server tab has gone. A look while it is starting never writes over a typed port.
// What it knows (useSecureAddress) is the tab's, so it goes on while another section shows; HttpsCard draws it.
import { html, useState, useRef, useEffect, useLayoutEffect } from '../ui.js';
import { Button, Icon } from '../ui/basics.js';
import { Field, SettingGroup, SettingRow } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { state } from '../app.js';
import { useLatest, useFirstRead } from './settings-save.js';
import { failedToast } from '../toast-text.js';

const MODES = [
  ['tailscale', 'Use Tailscale (recommended)'],
  ['own', 'Use Atomix’s own certificate'],
  ['off', 'Off'],
];

/** Copy `text`; without the clipboard, select it in `target` instead (an element taken before the wait). */
async function copy(text, target) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(target);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
}

const Steps = ({ items }) => html`<ol class="https-steps">${items.map((t) => html`<li>${t}</li>`)}</ol>`;

const isAnswer = (a) => a !== null && typeof a === 'object' && !Array.isArray(a);
/** What the card shows for its first read when that is already in as it is first drawn (see `first` below). */
const firstShown = (settled) => {
  if (settled?.error) return { view: null, error: failedToast("Couldn't load the secure address", settled.error), busy: null };
  if (settled && isAnswer(settled.value)) return { view: { st: settled.value, poll: false }, error: null, busy: Boolean(settled.value.busy) };
  return { view: null, error: null, busy: null };
};

/** `first`: the card's first read (a firstRead() that the Server tab's loadTab() started). */
export function useSecureAddress(first) {
  // The latest answer, and whether it came from a look while starting (`poll`); a failed look's message replaces the
  // card's body. `busy` is null until the card first says (no aria-busy before then), as today.
  const [start] = useState(() => firstShown(first.settled));
  const [view, setView] = useState(start.view);
  const [error, setError] = useState(start.error);
  const [busy, setBusy] = useState(start.busy);
  const [focus, setFocus] = useState(null);
  const port = useRef(null); // its field, while the card is on the page
  const draft = useRef(''); // what the field holds
  const written = useRef(null); // the port last written into it
  const ask = useLatest();
  const st = view?.st;

  /** Show a look's answer (`{ value }` or `{ error }`). */
  function show(settled, poll = false) {
    if (settled.error) return setError(failedToast("Couldn't load the secure address", settled.error));
    const answer = settled.value;
    // An answer that isn't one: what is shown stays (and "Starting…" goes).
    if (!isAnswer(answer)) return setBusy((b) => (b ? false : b));
    if (state.status) state.status.secureUrl = answer.listening ? answer.secureUrl : null;
    setError(null);
    setView({ st: answer, poll });
    setBusy(Boolean(answer.busy));
  }
  async function load(poll = false) {
    const current = ask();
    const settled = await api.get('/api/admin/https').then((value) => ({ value }), (error) => ({ error }));
    if (current()) show(settled, poll);
  }
  // The first answer: drawn with the card when it was already in (the address it gives is noted now), else when it comes.
  useLayoutEffect(() => {
    if (start.view && state.status) state.status.secureUrl = start.view.st.listening ? start.view.st.secureUrl : null;
  }, []);
  useFirstRead(first, ask, (settled) => show(settled));
  // Still starting (Atomix just started, or another admin chose a mode): look again shortly, while the tab is up.
  useEffect(() => {
    if (!view?.st.busy) return;
    const timer = setTimeout(() => load(true), 2000);
    return () => clearTimeout(timer);
  }, [view]);
  // The port from the server goes in its field; a look while starting writes it only when it has changed.
  useLayoutEffect(() => {
    if (!view) return;
    const text = String(view.st.port);
    if (!view.poll || text !== written.current) {
      draft.current = text;
      if (port.current) port.current.value = text;
    }
    written.current = text;
  }, [view]);

  /** Ask the server to apply `change` (a mode or a port), with "Starting…" until it answers; then focus `what`. */
  async function send(change, what) {
    setBusy(true);
    try {
      await api.put('/api/admin/settings', change);
    } catch (err) {
      toast(failedToast("Couldn't change the secure address", err), { type: 'error' });
    }
    await load();
    setFocus((f) => ({ what, n: (f?.n || 0) + 1 }));
  }
  function savePort() {
    const n = Number(draft.current);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return toast('Pick a port from 1 to 65535', { type: 'error' });
    if (n === st?.port) return;
    send({ httpsPort: n }, 'port');
  }
  return { st, error, busy, focus, port, draft, send, savePort };
}

/** `card`: useSecureAddress()'s. */
export function HttpsCard({ card }) {
  const { st, error, busy, focus, send, savePort } = card;
  const body = useRef(null);
  const address = useRef(null);
  const command = useRef(null);
  const seen = useRef(focus); // a change made while this was not on the page moves no focus
  useLayoutEffect(() => {
    if (card.port.current) card.port.current.value = card.draft.current;
  }, [Boolean(st), error]);
  // After a change: the control used (when it is still there and can take focus).
  useLayoutEffect(() => {
    if (focus === seen.current) return;
    seen.current = focus;
    const el = focus.what === 'port' ? card.port.current : focus.what === 'retry' ? body.current?.querySelector('[data-retry]') : body.current?.querySelector(`[role=radio][data-v="${focus.what}"]`);
    el?.focus();
  }, [focus]);
  // The card sits inside the Server tab's form: Enter here saves the port, not the whole form.
  const portKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      savePort();
    }
  };
  const choose = (v) => st?.mode !== v && send({ httpsMode: v }, v);
  // After a refusal (Tailscale not signed in, the admin command not run yet): ask again with the same mode.
  const tryAgain = () => send({ httpsMode: st.mode }, 'retry');

  return html`<${SettingGroup} title="Secure address (HTTPS)" class="https-card" aria-busy=${busy == null ? undefined : String(busy)}>
    <${SettingRow} wide hint="Phones need it to play encrypted channels and to install Atomix. The plain address keeps working as it is. Saves on its own.">
      ${({ describedby }) => html`<div class="stack" ref=${body}>${error ? html`<p class="form-error">${error}</p>` : st ? parts(describedby) : null}</div>`}
    <//>
  <//>`;

  function parts(describedby) {
    const secureHere = window.isSecureContext && location.protocol === 'https:';
    const on = MODES.some(([v]) => v === st.mode) ? st.mode : MODES[0][0]; // the one tab stop, as rovingRadios() picks it
    return [
      busy ? html`<p class="https-busy muted" role="status">Starting…</p>` : null,
      html`<p>${secureHere ? 'This page is secure.' : 'This page isn’t secure (http://).'}</p>`,
      html`<div role="radiogroup" class="smart-media" aria-label="Secure address" aria-describedby=${describedby}>
        ${MODES.map(([v, label]) => html`<button key=${v} type="button" role="radio" class="chip-radio" aria-checked=${String(v === st.mode)} data-v=${v} tabindex=${v === on ? 0 : -1} disabled=${Boolean(busy)} onClick=${() => choose(v)}>${label}</button>`)}
      </div>`,
      st.listening && st.secureUrl
        ? html`<div class="https-line"><span>Secure address: </span><code class="https-address" ref=${address}>${st.secureUrl}</code><${Button} label="Copy" variant="ghost" onClick=${() => copy(st.secureUrl, address.current)} /></div>`
        : null,
      st.sentence ? html`<p class="notice" role="status"><${Icon} name="info" />${` ${st.sentence}`}</p>` : null,
      st.sentence && st.command ? html`<div class="https-line"><code class="https-command" ref=${command}>${st.command}</code><${Button} label="Copy" variant="ghost" onClick=${() => copy(st.command, command.current)} /></div>` : null,
      st.sentence && st.mode !== 'off' ? html`<div><${Button} label="Try again" variant="secondary" onClick=${tryAgain} attrs=${{ 'data-retry': '' }} /></div>` : null,
      html`<div class="https-line is-form">
        <${Field} label="HTTPS port" hint=${st.portFixed ? 'Set by ATOMIX_HTTPS_PORT where Atomix is started.' : 'Phones add it to the address. The plain address keeps its own port. Saves on its own.'}>
          <input type="number" name="httpsPort" min="1" max="65535" step="1" class="input-year" inputmode="numeric" style="width: 11ch; max-width: none" readOnly=${Boolean(st.portFixed)} ref=${card.port} onInput=${(e) => (card.draft.current = e.currentTarget.value)} onKeyDown=${portKey} />
        <//>
        ${st.portFixed ? null : html`<${Button} label="Save port" variant="ghost" onClick=${savePort} />`}
      </div>`,
      st.mode === 'tailscale'
        ? [
            html`<h3 aria-level="4">Tailscale</h3>`,
            html`<${Steps}
              items=${['Install Tailscale on this computer and on each phone, signed in to the same account.', 'In Tailscale’s admin page, turn on HTTPS certificates (DNS → HTTPS Certificates).', 'Choose “Use Tailscale” here. Phones then open the secure address above, at home or away.']}
            />`,
          ]
        : null,
      st.mode === 'own'
        ? [
            html`<h3 aria-level="4">Atomix’s own certificate</h3>`,
            html`<p class="muted">Each phone installs Atomix’s home certificate once, then opens the secure address above while it’s at home.</p>`,
            html`<p><strong>Android: </strong><a href=${st.own?.caDownload || '/tls/atomix-home-ca.crt'}>Download the certificate</a></p>`,
            // The phone's own menu name is "Encryption & credentials"; the ampersand is written as an escape so the lint sees it is quoted, not ours.
            html`<${Steps} items=${['Settings → Security → Encryption \u0026 credentials → Install a certificate → CA certificate.', 'Pick the downloaded atomix-home-ca.crt.']} />`,
            html`<p><strong>iPhone: </strong><a href=${st.own?.profileDownload || '/tls/atomix-home-ca.mobileconfig'}>Download the profile</a> (open this link in Safari)</p>`,
            html`<${Steps} items=${['Settings → Profile Downloaded → Install.', 'Settings → General → About → Certificate Trust Settings → turn on “Atomix home CA”.']} />`,
          ]
        : null,
    ];
  }
}
