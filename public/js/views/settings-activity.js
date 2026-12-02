// Settings → Activity (admins): what happened on the server, newest first — filter by kind, profile and day, 50 at
// a time. The profiles and the first page come with the tab; each filter change asks again, and "Load more" asks for
// the next 50. Only the latest question's answer is shown: one for an earlier filter, or after leaving, is dropped.
import { html, useState, useRef } from '../ui.js';
import { Button } from '../ui/basics.js';
import { Field, Select } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { asActivityPage, profileChoices, loadFailedToast, WHAT } from '../settings-rules.js';
import { useLatest } from './settings-save.js';

const TYPES = [
  ['', 'Everything'],
  ['sign-in', 'Sign-ins'],
  ['sign-in-failed', 'Failed sign-ins'],
  ['quick-connect', 'Quick Connect'],
  ['app-password', 'App passwords'],
  ['play', 'Playing'],
  ['download', 'Downloads'],
  ['together', 'Watch together'],
  ['recording', 'Recordings'],
  ['scan', 'Scans'],
  ['settings', 'Settings'],
  ['users', 'Users and profiles'],
];

// The last row's id (Array.prototype.at is too new for Chromium 88 / Safari 14).
const lastId = (rows) => (rows.length ? rows[rows.length - 1].id : undefined);
const when = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export async function loadTab() {
  // Every account's profiles (whose, when the name doesn't say); without them the filter offers only "Every profile".
  const profiles = profileChoices(await api.get('/api/admin/profiles').catch(() => api.get('/api/profiles').catch(() => [])));
  const page = asActivityPage(await api.get(`/api/admin/activity?${new URLSearchParams()}`));
  return { profiles, page };
}

export function Tab({ data: { profiles, page } }) {
  const filters = useRef(null);
  // n counts the answers shown: each one draws a new "Load more" (a used one stays disabled until then, as before).
  const [shown, setShown] = useState(() => ({ rows: page.entries, more: page.more, onDay: false, n: 0 }));
  const last = useRef(lastId(page.entries) ?? null);
  const ask = useLatest();
  const filtering = useRef(null); // the question of a filter change still on its way (Load more waits for it)

  async function load({ more = false } = {}) {
    // Taken before the request: the tab may have gone by the time the answer comes.
    const box = filters.current;
    const [type, profile, day] = ['type', 'profile', 'day'].map((n) => box.querySelector(`[name="${n}"]`));
    const q = new URLSearchParams();
    if (type.value) q.set('type', type.value);
    if (profile.value) q.set('profile', profile.value);
    if (day.value) q.set('day', day.value);
    if (more && last.current) q.set('before', String(last.current));
    const current = ask();
    if (!more) filtering.current = current;
    let next;
    try {
      next = asActivityPage(await api.get(`/api/admin/activity?${q}`));
    } catch (err) {
      if (filtering.current === current) filtering.current = null;
      if (current()) toast(loadFailedToast(err, WHAT.activity), { type: 'error' });
      return;
    }
    if (filtering.current === current) filtering.current = null;
    if (!current()) return; // an earlier filter's answer, or the tab has gone
    last.current = lastId(next.entries) ?? last.current;
    const onDay = Boolean(day.value);
    setShown((x) => ({ rows: more ? [...x.rows, ...next.entries] : next.entries, more: next.more, onDay, n: x.n + 1 }));
  }
  const changed = () => {
    last.current = null;
    load();
  };
  const loadMore = async (e) => {
    if (filtering.current) return; // the next 50 of which filter? The filter's own answer comes first
    e.currentTarget.disabled = true;
    await load({ more: true });
  };

  const { rows } = shown;
  const choices = [['', 'Every profile'], ...profiles.map((p) => [String(p.id), p.owner && p.owner !== p.name ? `${p.name} (${p.owner})` : p.name])];
  return html`<section class="panel">
    <h2>Activity</h2>
    <p class="muted">Sign-ins, plays, changes and recordings from the last 30 days, newest first.</p>
    <div class="inline-fields" ref=${filters}>
      <${Field} label="Show"><${Select} name="type" options=${TYPES} value="" onChange=${changed} /><//>
      <${Field} label="Profile"><${Select} name="profile" options=${choices} value="" onChange=${changed} /><//>
      <${Field} label="Day"><input type="date" name="day" onChange=${changed} /><//>
    </div>
    <p class="muted activity-empty" hidden=${rows.length > 0}>${shown.onDay ? 'Nothing happened on that day.' : 'Nothing here yet.'}</p>
    <div class="table-wrap" hidden=${!rows.length}>
      <table class="table activity-table">
        <thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Who</th><th scope="col">Address</th></tr></thead>
        <tbody>
          ${rows.map(
            (e) =>
              html`<tr><td class="nowrap">${when(e.at)}</td><td>${e.text}</td><td>${[e.user, e.profile && e.profile !== e.user ? e.profile : null].filter(Boolean).join(' · ') || '—'}</td><td class="muted">${e.ip || '—'}</td></tr>`,
          )}
        </tbody>
      </table>
    </div>
    <div class="actions">${shown.more ? html`<${Button} key=${shown.n} label="Load more" variant="secondary" onClick=${loadMore} />` : null}</div>
  </section>`;
}
