// Settings → Profile: Apps (app passwords for Subsonic and Jellyfin apps) and Scrobbling (ListenBrainz, Last.fm); and the
// Last.fm fields of Settings → Server. Every profile has its own (Kids included); none of it shows another profile's.
import { html, useState, useRef, useEffect, useLayoutEffect } from '../ui.js';
import { Button, EmptyNote } from '../ui/basics.js';
import { Field, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { timeAgo } from '../dom.js';
import { toast, announce } from '../components.js';
import { appPasswordsAnswer, scrobblersAnswer } from '../settings-rules.js';
import { useLatest } from './settings-save.js';
import { wordLabel } from '../word-rules.js';
import { failedToast } from '../toast-text.js';

const when = (ms) => (ms ? timeAgo(ms) : null);

/**
 * A form's error line: `[error, say, hide]`; `say(text)` shows it, `hide()` hides it and keeps its words (as the
 * element did), so the line is drawn the same in every state.
 */
function useFormError() {
  const [error, setError] = useState({ text: '', hidden: true });
  return [error, (text) => setError({ text, hidden: false }), () => setError((e) => (e.hidden ? e : { ...e, hidden: true }))];
}
const FormError = ({ error }) => html`<p class="form-error" role="alert" hidden=${error.hidden}>${error.text}</p>`;

/** Copy text; when the browser won't, select it so the person can copy it themselves. */
async function copy(text, el, done = 'Password copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    const r = document.createRange();
    r.selectNodeContents(el);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    toast('Press Ctrl+C (or Cmd+C) to copy it');
  }
}

/**
 * Settings → Profile → Apps: make an app password (shown once), and the list of them, each with Revoke (asked inline,
 * Escape cancels). The list loads itself; an answer after the card has gone, or after a later load, is dropped.
 */
export function MusicAppsCard() {
  const [list, setList] = useState(null); // { rows, focus } or { error }; focus: the data-key to focus once drawn
  const [made, setMade] = useState(null); // the password just made: { m, focus }
  const [error, say, hide] = useFormError();
  const name = useRef(null);
  const listEl = useRef(null);
  const madeEl = useRef(null);
  const secret = useRef(null);
  const jellyfin = useRef(null);
  const ask = useLatest();

  async function load(focus = null) {
    const current = ask();
    let rows;
    try {
      rows = await api.get('/api/me/app-passwords');
    } catch (err) {
      if (current()) setList({ error: failedToast("Couldn't load your app passwords", err) });
      return;
    }
    if (current() && appPasswordsAnswer(rows)) setList({ rows, focus }); // a list it can't draw: what shows stays
  }
  useEffect(() => {
    load();
  }, []);
  // After a revoke: the next row's Revoke, else the one before, else the name field.
  useLayoutEffect(() => {
    if (list?.focus) (listEl.current.querySelector(`[data-key="${list.focus}"]`) || name.current).focus();
  }, [list]);
  // After making a password: its first Copy button.
  useLayoutEffect(() => {
    if (made?.focus) madeEl.current.querySelector('button')?.focus();
  }, [made]);

  async function revoked(p, li) {
    toast(`Revoked ${p.name}`);
    announce(`Revoked ${p.name}`);
    const next = li.nextElementSibling?.querySelector('[data-key]')?.dataset.key || li.previousElementSibling?.querySelector('[data-key]')?.dataset.key;
    await load(next || 'none');
  }

  async function makePassword(e) {
    e.preventDefault();
    hide();
    // The field is taken before the request: the card may have gone (the page left) by the time the answer comes.
    const field = name.current;
    try {
      const m = await api.post('/api/me/app-passwords', { name: field.value });
      field.value = '';
      setMade({ m, focus: false });
      await load();
      setMade({ m, focus: true });
    } catch (err) {
      say(failedToast("Couldn't add the app password", err));
      field.focus();
    }
  }

  const m = made?.m;
  return html`<section class="panel music-apps">
    <h2>Apps</h2>
    <p class="muted">Sign in to other apps with an app password. Music apps such as Symfonium, Amperfy or play:Sub use it as a Subsonic server. Infuse uses it as a Jellyfin server. Each app gets its own password, and revoking one signs that app out.</p>
    <form class="app-new" onSubmit=${makePassword}>
      <${FormError} error=${error} />
      <div class="inline-fields">
        <${Field} label="Name"><input type="text" name="appName" maxlength="60" autocomplete="off" placeholder="Symfonium on my phone" ref=${name} /><//>
        <${Button} label="Add an app password" type="submit" variant="primary" icon="plus" />
      </div>
    </form>
    <div class="app-made" ref=${madeEl}>
      ${m
        ? html`<div class="app-secret" role="status">
            <dl>
              <dt>Server</dt><dd><code>${m.server}</code></dd>
              <dt>Jellyfin address</dt><dd><code ref=${jellyfin}>${m.jellyfin}</code></dd>
              <dt>Username</dt><dd><code>${m.username}</code></dd>
              <dt>Password</dt><dd><code class="secret-value" ref=${secret}>${m.secret}</code></dd>
            </dl>
            <p class="muted small">This password is shown once.</p>
            <p class="muted small">${`In Infuse, add a Jellyfin server with the address ${m.jellyfin}, your username ${m.username} and this password. Music apps use the address ${m.server}.`}</p>
            <div class="actions">
              <${Button} label="Copy password" icon="check" variant="secondary" onClick=${() => copy(m.secret, secret.current)} />
              <${Button} label="Copy Jellyfin address" icon="check" variant="secondary" onClick=${() => copy(m.jellyfin, jellyfin.current, 'Address copied')} />
            </div>
          </div>`
        : null}
    </div>
    <ul class="app-list" role="list" ref=${listEl}>
      ${list?.error
        ? html`<li class="muted">${list.error}</li>`
        : list?.rows.length
          ? list.rows.map((p) => html`<${AppRow} key=${p.id} p=${p} onRevoked=${revoked} />`)
          : list
            ? // M07: its action is this card's "Add an app password" button.
              html`<li class="muted app-none"><${EmptyNote} title="No app passwords yet" text="Make one for each music app, such as Infuse or Symfonium, so it never sees your own password." /></li>`
            : null}
    </ul>
  </section>`;
}

/** One app password: its name, when it was last used, and Revoke (which asks first, in the row). */
function AppRow({ p, onRevoked }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const li = useRef(null);
  const actions = useRef(null);
  const moveFocus = useRef(false); // after the question opens or closes, not on the first draw
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    actions.current.querySelector('button')?.focus(); // Cancel when asking, Revoke when not
  }, [asking]);
  const toggleAsk = (on) => {
    moveFocus.current = true;
    setAsking(on);
  };
  async function revoke() {
    setBusy(true);
    const row = li.current; // taken before the request: the row may be gone by the time the answer comes
    try {
      await api.del(`/api/me/app-passwords/${p.id}`);
      await onRevoked(p, row);
    } catch (err) {
      setBusy(false);
      toast(failedToast(`Couldn't revoke ${p.name}`, err), { type: 'error' });
    }
  }
  const keyDown = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    toggleAsk(false);
  };
  return html`<li class="app-row" ref=${li}>
    <div><strong>${p.name}</strong><span class="muted small">${p.lastUsedAt ? `Last used ${when(p.lastUsedAt)}` : 'Not used yet'}</span></div>
    <div class="actions" ref=${actions}>
      ${asking
        ? html`<div class="app-confirm" role="group" aria-label=${`Revoke ${p.name}?`} onKeyDown=${keyDown}>
            <p>${`Revoke ${p.name}? That app will be signed out.`}</p>
            <div class="actions">
              <button type="button" class="btn btn-secondary" onClick=${() => toggleAsk(false)}>Cancel</button>
              <button type="button" class="btn btn-danger" disabled=${busy} onClick=${revoke}>Revoke</button>
            </div>
          </div>`
        : html`<${Button} label="Revoke" variant="ghost" attrs=${{ class: 'btn btn-ghost', 'data-key': `revoke:${p.id}`, 'aria-label': `Revoke ${p.name}` }} onClick=${() => toggleAsk(true)} />`}
    </div>
  </li>`;
}

const lastLine = (s) => [s.lastOk ? `Last sent ${when(s.lastOk)}` : null, s.lastError && !s.stopped ? s.lastError : null].filter(Boolean).join(' · ');

/**
 * Settings → Profile → Scrobbling: ListenBrainz (a user token) and Last.fm (its own sign-in page). Loads itself; an
 * answer after the card has gone, or after a later load, is dropped. A failure says so above the services.
 */
export function ScrobblingCard() {
  const [st, setSt] = useState(null);
  const [error, say, hide] = useFormError();
  const token = useRef(null);
  const ask = useLatest();
  const fail = (err, failed) => say(failedToast(failed, err));
  async function load() {
    const current = ask();
    let answer;
    try {
      answer = await api.get('/api/me/scrobblers');
    } catch (err) {
      if (current()) fail(err, "Couldn't load your scrobbling");
      return;
    }
    if (current() && scrobblersAnswer(answer)) setSt(answer); // an answer it can't draw: what shows stays
  }
  useEffect(() => {
    // Back from Last.fm's sign-in page.
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    if (q.get('lastfm') === 'ok') toast('Connected to Last.fm', { type: 'success' });
    if (q.get('lastfm') === 'failed') toast("Last.fm didn't connect. Try again.", { type: 'error' });
    load();
  }, []);
  async function disconnect(service) {
    try {
      await api.del(`/api/me/scrobblers/${service}`);
      toast(service === 'lastfm' ? 'Disconnected from Last.fm' : 'Disconnected from ListenBrainz');
      await load();
    } catch (err) {
      fail(err, `Couldn't disconnect ${service === 'lastfm' ? 'Last.fm' : 'ListenBrainz'}`);
    }
  }
  async function connectListenBrainz(e) {
    e.preventDefault();
    hide();
    try {
      await api.put('/api/me/scrobblers/listenbrainz', { token: token.current.value });
      toast('Connected to ListenBrainz');
      await load();
    } catch (err) {
      fail(err, "Couldn't connect ListenBrainz");
      token.current?.focus();
    }
  }
  async function connectLastfm() {
    try {
      location.href = (await api.post('/api/me/scrobblers/lastfm/start', {})).url;
    } catch (err) {
      fail(err, "Couldn't connect Last.fm");
    }
  }
  const connected = (s) => html`<div class="inline-fields"><p>${`Connected${s.username ? ` as ${s.username}` : ''}`}</p><${Button} label=${wordLabel('disconnectService')} variant="ghost" onClick=${() => disconnect(s.service)} /></div>`;
  const last = (s) => (lastLine(s) ? html`<p class="muted small">${lastLine(s)}</p>` : null);
  const lbs = st?.services.find((x) => x.service === 'listenbrainz');
  const lfs = st?.services.find((x) => x.service === 'lastfm');
  return html`<section class="panel scrobbling">
    <h2>Scrobbling</h2>
    <p class="muted">Send the songs you listen to — here and in music apps — to ListenBrainz or Last.fm.</p>
    <${FormError} error=${error} />
    <div class="stack">
      ${st
        ? [
            html`<div key="lb" class="scrobble-row listenbrainz-row">
              <h3>ListenBrainz</h3>
              ${lbs.connected && !lbs.stopped
                ? connected(lbs)
                : html`<form class="inline-fields" onSubmit=${connectListenBrainz}>
                    ${lbs.stopped ? html`<p class="rec-warn">Connect again</p>` : null}
                    <${Field} label="User token" hint="From listenbrainz.org → Settings → User token.">
                      <input type="password" name="lbToken" autocomplete="off" spellcheck=${false} aria-label="ListenBrainz user token" ref=${token} />
                    <//>
                    <${Button} label="Connect" type="submit" variant="primary" />
                  </form>`}
              ${last(lbs)}
            </div>`,
            html`<div key="lf" class="scrobble-row lastfm-row">
              <h3>Last.fm</h3>
              ${!st.lastfmReady
                ? html`<p class="muted">An admin needs to add a Last.fm API key first (Settings → Server).</p>`
                : lfs.connected && !lfs.stopped
                  ? connected(lfs)
                  : html`<div class="inline-fields">
                      ${lfs.stopped ? html`<p class="rec-warn">Connect again</p>` : null}
                      <${Button} label="Connect to Last.fm" variant="primary" onClick=${connectLastfm} />
                    </div>`}
              ${last(lfs)}
            </div>`,
          ]
        : null}
    </div>
  </section>`;
}

/**
 * Settings → Server: the Last.fm API account (saved with the rest of the server settings). `field(key)` is the Server
 * form's: the input's ref (it is filled once, and read when the form is saved).
 */
export function LastfmFields({ field }) {
  return html`<${Panel} title="Last.fm scrobbling" class="lastfm-card">
    <p class="muted">Lets each profile connect its Last.fm account. <a href="https://www.last.fm/api/account/create" target="_blank" rel="noopener">Make an API account at last.fm</a>, then paste its key and shared secret here.</p>
    <div class="form-grid">
      <${Field} label="API key"><input type="text" name="lastfmApiKey" autocomplete="off" spellcheck=${false} ...${field('lastfmApiKey')} /><//>
      <${Field} label="Shared secret"><input type="password" name="lastfmSecret" autocomplete="off" spellcheck=${false} ...${field('lastfmSecret')} /><//>
    </div>
  <//>`;
}

/** Settings → Profile → Quick Connect: type the code a TV shows to sign it in to this account. */
export function QuickConnectCard() {
  const input = useRef(null);
  const [error, say, hide] = useFormError();
  // Only letters and digits, in capitals, as it is typed (the field keeps what is typed: no value prop).
  const tidy = (e) => (e.currentTarget.value = e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  async function approve(e) {
    e.preventDefault();
    hide();
    const field = input.current; // taken before the request: the card may have gone by the time the answer comes
    try {
      const r = await api.post('/api/quickconnect/approve', { code: field.value });
      field.value = '';
      toast(`Signed in ${r.device}`, { type: 'success' });
      announce(`Signed in ${r.device}`);
    } catch (err) {
      say(failedToast("Couldn't approve that code", err));
      field.select();
    }
  }
  return html`<section class="panel quick-connect">
    <h2>Quick Connect</h2>
    <p class="muted">Sign a TV or another screen in to this account without typing a password.</p>
    <form onSubmit=${approve}>
      <${FormError} error=${error} />
      <div class="inline-fields">
        <${Field} label="Code" hint="The 6 letters and numbers the TV shows after Sign in with a code.">
          <input type="text" name="qcCode" maxlength="7" autocomplete="off" spellcheck=${false} autocapitalize="characters" class="code-input" ref=${input} onInput=${tidy} />
        <//>
        <${Button} label="Approve" type="submit" variant="primary" />
      </div>
    </form>
  </section>`;
}
