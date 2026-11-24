// Stats: Settings → Profile's card (this profile's hours, top lists and the day × hour grid, a component) and
// Dashboard → Household (every profile's hours, for admins; still built as elements for the Dashboard tab).
import { html, useState, useRef, useEffect } from '../ui.js';
import { useRovingRadios } from '../ui/forms.js';
import { api } from '../api.js';
import { h, clear } from '../dom.js';
import { useLatest } from './settings-save.js';

const RANGES = [['week', 'This week'], ['month', 'This month'], ['year', 'This year']];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourName = (hr) => `${hr % 12 || 12} ${hr < 12 ? 'AM' : 'PM'}`;
const hoursText = (n) => `${n} ${n === 1 ? 'hour' : 'hours'}`;

/**
 * This profile's stats for a range. Each pick asks again; until the answer comes the last one stays, and an answer
 * for an earlier pick (or after the card has gone) is dropped.
 */
export function StatsCard() {
  const [range, setRange] = useState('week');
  const [shown, setShown] = useState(null); // { range, stats } or { error }
  const group = useRef(null);
  useRovingRadios(group);
  const ask = useLatest();
  function load(r) {
    const current = ask();
    // The zone by name, so each play is placed at its own date's offset (summer time); the offset as a fallback.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    api
      .get(`/api/me/stats?range=${r}&tz=${new Date().getTimezoneOffset()}&zone=${encodeURIComponent(zone)}`)
      .then((stats) => current() && setShown({ range: r, stats }))
      .catch((err) => current() && setShown({ error: err.message }));
  }
  useEffect(() => load('week'), []);
  const pick = (v) => {
    setRange(v);
    load(v);
  };
  return html`<section class="panel stats-card">
    <h2>Stats</h2>
    <div role="radiogroup" class="smart-media" aria-label="Stats for" ref=${group}>
      ${RANGES.map(([v, label]) => html`<button key=${v} type="button" role="radio" class="chip-radio" aria-checked=${String(v === range)} data-v=${v} onClick=${() => pick(v)}>${label}</button>`)}
    </div>
    <div class="stack">${shown?.error ? html`<p class="form-error">${shown.error}</p>` : shown ? html`<${Stats} range=${shown.range} s=${shown.stats} />` : null}</div>
  </section>`;
}

function TopList({ title, items }) {
  return html`<div class="stats-top">
    <h3>${title}</h3>
    ${items.length
      ? html`<ol>${items.map((t) => html`<li><a href=${`#/item/${t.id}`}>${t.title}</a><span class="muted">${` · ${t.plays} ${t.plays === 1 ? 'play' : 'plays'}`}</span></li>`)}</ol>`
      : html`<p class="muted">Nothing yet.</p>`}
  </div>`;
}

function Stats({ range, s }) {
  const label = RANGES.find((r) => r[0] === range)[1].toLowerCase();
  const max = Math.max(0.0001, ...s.grid.flat());
  const nothing = !s.watchedHours && !s.listenedHours;
  return [
    html`<div class="stats-numbers">
      <p><strong>${String(s.watchedHours)}</strong>${` ${s.watchedHours === 1 ? 'hour' : 'hours'} watched`}</p>
      <p><strong>${String(s.listenedHours)}</strong>${` ${s.listenedHours === 1 ? 'hour' : 'hours'} listened`}</p>
    </div>`,
    nothing ? html`<p class="muted">${`Nothing played yet ${label}.`}</p>` : null,
    html`<div class="stats-lists">
      <${TopList} title="Films" items=${s.topFilms} />
      <${TopList} title="Shows" items=${s.topShows} />
      <${TopList} title="Artists" items=${s.topArtists} />
      <${TopList} title="Songs" items=${s.topSongs} />
    </div>`,
    html`<div class="table-wrap stats-grid-wrap">
      <table class="stats-grid">
        <caption class="visually-hidden">${`When you watched and listened, ${label}`}</caption>
        <tbody>
          ${s.grid.map(
            (day, d) =>
              html`<tr><th scope="row">${DAYS[d]}</th>${day.map((v, hr) => html`<td style=${{ '--level': String(v / max) }}><span class="visually-hidden">${`${DAYS[d]} ${hourName(hr)}: ${hoursText(v)}`}</span></td>`)}</tr>`,
          )}
        </tbody>
      </table>
    </div>`,
  ];
}

export function householdSection() {
  const body = h('div', { class: 'table-wrap' }, h('p', { class: 'muted' }, 'Loading…'));
  api
    .get('/api/admin/stats')
    .then((rows) =>
      clear(body).append(
        h(
          'table',
          { class: 'table' },
          h('thead', {}, h('tr', {}, ['Profile', 'This week', 'This month', 'This year'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, hoursText(r.week)), h('td', {}, hoursText(r.month)), h('td', {}, hoursText(r.year))))),
        ),
      ),
    )
    .catch((err) => clear(body).append(h('p', { class: 'form-error' }, err.message)));
  return h('section', { class: 'panel household' }, h('h2', {}, 'Household'), h('p', { class: 'muted' }, 'Hours watched and listened by each profile.'), body);
}
