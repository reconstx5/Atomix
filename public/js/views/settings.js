// Settings: the page frame (heading, tab bar, the tab's content) as a Preact screen. A tab that has moved to Preact
// registers in TAB with its own loadTab() and component; a tab that hasn't is still drawn by its older function
// (settings-old.js) into a detached element whose nodes the screen puts on the page, as the title page does for books.
// A tab whose data fails to load, or arrives as something it shouldn't be, says so inside the page, under the tab bar.
import { html, useState, useRef, useCallback, useLayoutEffect, useAppState } from '../ui.js';
import { Button, EmptyState, Icon } from '../ui/basics.js';
import { h } from '../dom.js';
import { toast } from '../components.js';
import { visibleTabs, pickTab, loadProblem, LoadProblem, WHAT } from '../settings-rules.js';
import { isModuleMismatch } from '../offline/recover.js';
import { OLD } from './settings-old.js';
import { setTitle, navigate, refreshView, canAdmin, isKidsProfile, liveAllowed } from '../app.js';

/**
 * The tabs that have moved: TAB[id] = { loadTab, Tab }. loadTab() → Promise<data> fetches what must be there when the
 * tab shows; Tab({ data, reload }) draws it, and reload() → Promise<void> fetches again and redraws in place.
 */
export const TAB = {};

const NO_SERVER = "Can't reach the Atomix server. Check it's still running, then try again.";
// What a tab's sentence names (WHAT knows Household as "household"; the Profile tab loads nothing of its own).
const whatOf = (id) => WHAT[id === 'profiles' ? 'household' : id] ?? 'your profile';

/** The sentence for a failed load; a failure that is neither the server's answer nor the network is also logged. */
function problemOf(err, id) {
  const sentence = loadProblem(err, whatOf(id));
  if (!(err instanceof LoadProblem) && typeof err?.status !== 'number' && sentence !== NO_SERVER) console.error(err);
  return sentence;
}

export async function load(params) {
  const tabs = visibleTabs({ admin: canAdmin(), kids: isKidsProfile(), live: liveAllowed() });
  const { tab, redirect } = pickTab(tabs, params.tab);
  setTitle(tab.label);
  if (redirect) {
    navigate('#/settings', { replace: true }); // this draw is dropped: the plain address draws the page
    return { tabId: tab.id };
  }
  try {
    if (TAB[tab.id]) return { tabId: tab.id, data: await TAB[tab.id].loadTab() };
    const el = h('div', { class: 'settings-content' });
    const leave = await OLD[tab.id](el);
    return { tabId: tab.id, hosted: { el, leave: typeof leave === 'function' ? leave : null } };
  } catch (err) {
    if (isModuleMismatch(err)) throw err; // two versions of Atomix's files: the router's recovery reloads them
    return { tabId: tab.id, problem: problemOf(err, tab.id) };
  }
}

export function Screen({ data }) {
  // Who may see which tab is decided on every draw: a profile turned Kids, or Live TV coming and going, shows at once.
  const admin = useAppState(() => canAdmin());
  const kids = useAppState(() => isKidsProfile());
  const live = useAppState(() => liveAllowed());
  const tabs = visibleTabs({ admin, kids, live });
  const shown = tabs.some((t) => t.id === data.tabId);
  useLayoutEffect(() => {
    if (!shown) navigate('#/settings', { replace: true });
  }, [shown]);
  const nav = useRef(null);
  useChipInView(nav);
  const cls = `settings-content${data.tabId === 'activity' ? ' activity-view' : ''}`;
  return [
    html`<header class="page-head"><h1>${admin ? 'Settings' : 'Profile'}</h1></header>`,
    html`<div class="settings-layout">
      ${tabs.length > 1
        ? html`<nav class="settings-tabs" aria-label="Settings sections" ref=${nav}>
            ${tabs.map((t) => html`<a key=${t.id} href=${`#/settings/${t.id}`} class="settings-tab" aria-current=${t.id === data.tabId ? 'page' : null}><${Icon} name=${t.icon} size=${18} /><span>${t.label}</span></a>`)}
          </nav>`
        : null}
      ${shown ? html`<${Content} data=${data} cls=${cls} />` : html`<div class=${cls} />`}
    </div>`,
  ];
}

/** The tab's content: the sentence of a failed load, a moved tab's component, or an older tab's nodes. */
function Content({ data, cls }) {
  if (data.problem) {
    const retry = html`<${Button} label="Try again" variant="primary" onClick=${() => refreshView()} />`;
    return html`<div class=${cls}><${EmptyState} level=${2} title="Couldn't load this page" text=${data.problem} action=${retry} /></div>`;
  }
  if (data.hosted) return html`<${Hosted} hosted=${data.hosted} cls=${cls} />`;
  const moved = TAB[data.tabId];
  if (moved && 'data' in data) return html`<div class=${cls}><${MovedTab} tab=${moved} id=${data.tabId} first=${data.data} /></div>`;
  return html`<div class=${cls} />`;
}

/** An older tab, drawn by load() into a detached element: its nodes go on the page, and its cleanup runs on leaving. */
function Hosted({ hosted, cls }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    box.current.append(...hosted.el.childNodes);
    return () => hosted.leave?.();
  }, []);
  return html`<div class=${cls} ref=${box} />`;
}

/** A moved tab with its data; reload() fetches again and redraws in place (a failure says so and keeps what shows). */
function MovedTab({ tab, id, first }) {
  const [data, setData] = useState(() => first);
  const latest = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => () => (alive.current = false), []);
  const reload = useCallback(async () => {
    const n = ++latest.current;
    try {
      const next = await tab.loadTab();
      if (alive.current && n === latest.current) setData(() => next);
    } catch (err) {
      if (alive.current && n === latest.current) toast(problemOf(err, id), { type: 'error' });
    }
  }, []);
  return html`<${tab.Tab} data=${data} reload=${reload} />`;
}

/**
 * On phones the tabs are a chip row: keep the chosen chip in view. The screen is drawn before the router puts it on
 * the page (a view transition does that a frame or more later), so this waits, a frame at a time, until the row is on
 * the page and has a width, then centres the chip once, as the older page did a frame after drawing.
 */
function useChipInView(nav) {
  useLayoutEffect(() => {
    let frame = 0;
    let tries = 30;
    const show = () => {
      const row = nav.current;
      const cur = row?.querySelector('.settings-tab[aria-current="page"]');
      if (!cur) return;
      if (!row.isConnected || !row.clientWidth) {
        if (--tries > 0) frame = requestAnimationFrame(show);
        return;
      }
      if (row.scrollWidth <= row.clientWidth) return;
      const c = cur.getBoundingClientRect();
      const n = row.getBoundingClientRect();
      row.scrollLeft += c.left - n.left - (n.width - c.width) / 2;
    };
    frame = requestAnimationFrame(show);
    return () => cancelAnimationFrame(frame);
  }, []);
}
