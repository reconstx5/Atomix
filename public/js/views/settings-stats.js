// Stats: Settings → Profile's card (this profile's hours, top lists and the day × hour grid, a component) and
// Dashboard → Household (every profile's hours, for admins, a component too).
import { html, useState, useRef, useEffect } from '../ui.js';
import { useRovingRadios, SettingGroup, SettingRow } from '../ui/forms.js';
import { api } from '../api.js';
import { statsAnswer, householdStatsAnswer } from '../settings-rules.js';
import { Spinner, EmptyNote, couldnt } from '../ui/basics.js';
import { useLatest } from './settings-save.js';

const RANGES = [['week', 'This week'], ['month', 'This month'], ['year', 'This year']];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourName = (hr) => `${hr % 12 || 12} ${hr < 12 ? 'AM' : 'PM'}`;
const hoursText = (n) => `${n} ${n === 1 ? 'hour' : 'hours'}`;

/**
 * This profile's stats for a range. Each pick asks again; until the answer comes the last one stays, and an answer
 * for an earlier pick (or after the card has gone) is dropped. An answer the card can't draw changes nothing.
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
      .then((stats) => current() && statsAnswer(stats) && setShown({ range: r, stats }))
      .catch((err) => current() && setShown({ error: err, range: r }));
  }
  useEffect(() => load('week'), []);
  // After Try again brings the stats back, focus goes to the range control (the button it pressed has gone).
  const refocus = useRef(false);
  useEffect(() => {
    if (refocus.current && shown && !shown.error) {
      refocus.current = false;
      group.current?.querySelector('[aria-checked=true]')?.focus();
    }
  }, [shown]);
  const pick = (v) => {
    refocus.current = false;
    setRange(v);
    load(v);
  };
  return html`<${SettingGroup} class="stats-card"><${SettingRow} wide>
    <div role="radiogroup" class="smart-media" aria-label="Stats for" ref=${group}>
      ${RANGES.map(([v, label]) => html`<button key=${v} type="button" role="radio" class="chip-radio" aria-checked=${String(v === range)} data-v=${v} onClick=${() => pick(v)}>${label}</button>`)}
    </div>
    <div class="stack">${shown?.error ? html`<${EmptyNote} ...${couldnt('your stats', shown.error, { retry: () => ((refocus.current = true), load(shown.range)) })} />` : shown ? html`<${Stats} range=${shown.range} s=${shown.stats} />` : null}</div>
  <//><//>`;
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

/**
 * Dashboard → Household: every profile's hours this week, month and year, loaded once when the card is drawn. An
 * answer that isn't a list of rows leaves the "Loading stats" spinner as it is.
 */
export function HouseholdStats() {
  const [shown, setShown] = useState(null); // { rows } or { error }
  const ask = useLatest();
  function load() {
    const current = ask();
    setShown(null); // the spinner, while Try again waits
    api
      .get('/api/admin/stats')
      .then((rows) => current() && householdStatsAnswer(rows) && setShown({ rows }))
      .catch((err) => current() && setShown({ error: err }));
  }
  useEffect(() => load(), []);
  // After Try again brings the table back, focus goes to the card's heading (the button it pressed has gone).
  const refocus = useRef(false);
  const head = useRef(null);
  useEffect(() => {
    if (refocus.current && shown && !shown.error) {
      refocus.current = false;
      head.current?.focus();
    }
  }, [shown]);
  return html`<section class="panel household">
    <h2 ref=${head} tabindex="-1">Household</h2>
    <p class="muted">Hours watched and listened by each profile.</p>
    <div class="table-wrap">
      ${shown?.error
        ? html`<${EmptyNote} ...${couldnt('the household stats', shown.error, { retry: () => ((refocus.current = true), load()) })} />`
        : shown
        ? html`<table class="table">
            <thead><tr>${['Profile', 'This week', 'This month', 'This year'].map((t) => html`<th scope="col">${t}</th>`)}</tr></thead>
            <tbody>
              ${shown.rows.map((r) => html`<tr><td>${r.name}</td><td>${hoursText(r.week)}</td><td>${hoursText(r.month)}</td><td>${hoursText(r.year)}</td></tr>`)}
            </tbody>
          </table>`
        : html`<${Spinner} label="Loading stats" />`}
    </div>
  </section>`;
}
