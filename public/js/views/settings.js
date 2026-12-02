// Settings: the page frame (heading, tab bar, the tab's content) as a Preact screen. Each tab registers in TAB with its
// own loadTab() and component. A tab whose data fails to load, or arrives as something it shouldn't be, says so inside
// the page, under the tab bar. Profile and Server have a rail of sections (#/settings/<tab>/<section>), one shown at a
// time; on a phone the rail is the tab's first screen and a section is a screen of its own with a Back link. A change
// of section (or between a phone's list and a section) stays on this page: the router calls update(), and the tab is
// neither loaded nor mounted again.
import { html, useState, useRef, useMemo, useCallback, useLayoutEffect, useAppState } from '../ui.js';
import { Button, EmptyState, Icon, Spinner, couldnt } from '../ui/basics.js';
import { toast } from '../components.js';
import { visibleTabs, tabGroups, pickTab, tabSections, pickSection, settingsTitle, placeName, loadProblem, loadFailedToast, LoadProblem, WHAT, isNetworkFailure } from '../settings-rules.js';
import { isModuleMismatch } from '../offline/recover.js';
import { motionLevel } from '../motion.js';
import { focusFirst, isKeyboardMode, placedForNow } from '../nav.js';
import * as profileTab from './settings-profile.js';
import * as householdTab from './settings-household.js';
import * as usersTab from './settings-users.js';
import * as liveTab from './settings-live.js';
import * as dashboardTab from './settings-dashboard.js';
import * as librariesTab from './settings-libraries.js';
import * as pluginsTab from './settings-plugins.js';
import * as activityTab from './settings-activity.js';
import * as serverTab from './settings-server.js';
import { setTitle, navigate, refreshView, canAdmin, isKidsProfile, liveAllowed } from '../app.js';

/**
 * Every tab: TAB[id] = { loadTab, Tab }. loadTab() → Promise<data> fetches what must be there when the
 * tab shows; Tab({ data, reload, section }) draws it, and reload() → Promise<void> fetches again and redraws in place.
 * `section` is the section to show on a tab with a rail (null on a phone's list, where the tab stays mounted, hidden).
 */
export const TAB = {
  profile: { loadTab: profileTab.loadTab, Tab: profileTab.Tab },
  profiles: { loadTab: householdTab.loadTab, Tab: householdTab.Tab },
  dashboard: { loadTab: dashboardTab.loadTab, Tab: dashboardTab.Tab },
  libraries: { loadTab: librariesTab.loadTab, Tab: librariesTab.Tab },
  users: { loadTab: usersTab.loadTab, Tab: usersTab.Tab },
  plugins: { loadTab: pluginsTab.loadTab, Tab: pluginsTab.Tab },
  live: { loadTab: liveTab.loadTab, Tab: liveTab.Tab },
  activity: { loadTab: activityTab.loadTab, Tab: activityTab.Tab },
  server: { loadTab: serverTab.loadTab, Tab: serverTab.Tab },
};

// What a tab's sentence names (WHAT knows Household as "household"). The Profile tab has none: it loads nothing of its
// own, so a failure there is a fault in the page, and the router's own page shows it.
const whatOf = (id) => WHAT[id === 'profiles' ? 'household' : id];

/** The sentence for a failed load; a failure that is neither the server's answer nor the network is also logged. */
function problemOf(err, what) {
  if (!(err instanceof LoadProblem) && typeof err?.status !== 'number' && !isNetworkFailure(err)) console.error(err);
  return loadProblem(err, what);
}

const PHONE = '(max-width: 860px)'; // as the Settings layout in app.css

// The remote's way between the tab bar, the rail and the section (nav.js, "Hooks a page declares").
const CURRENT = '.set-rail [aria-current="page"]';
const CURRENT_TAB = '.settings-tab[aria-current="page"]';
const LAST = '.set-rail a:last-child'; // Down from the last item stays on it
// Left from the rail, with the menu across the top: its entry for this page (Orbit's menu and a side menu lie to the left).
const TOP_MENU = 'body[data-layout="top"] #nav .nav-link[aria-current="page"]';

/** What an address means now, for this person and this screen: the tab, its section, the title, where to go instead. */
function placeOf(params) {
  const kids = isKidsProfile();
  const { tab, redirect } = pickTab(visibleTabs({ admin: canAdmin(), kids, live: liveAllowed() }), params.tab);
  const at = pickSection(tab.id, redirect ? undefined : params.section, { phone: matchMedia(PHONE).matches, kids });
  return { tab, title: settingsTitle(tab, at.section, { kids }), go: redirect ? '#/settings' : at.redirect ? `#/settings/${tab.id}` : null };
}

export async function load(params, query) {
  const { tab, title, go } = placeOf(params);
  setTitle(title);
  // Back from Last.fm's sign-in page (the server's redirect names only the tab): the section that says how it went.
  const lastfm = tab.id === 'profile' && !params.section && query?.lastfm ? `#/settings/profile/apps?lastfm=${encodeURIComponent(query.lastfm)}` : null;
  if (go || lastfm) {
    navigate(go || lastfm, { replace: true }); // this draw is dropped: the new address draws the page
    return { tabId: tab.id };
  }
  // Over a second: the page is drawn without it, a spinner in its place (Screen takes the answer when it comes). Until
  // then the router keeps what was on the screen.
  const answer = ask(tab.id);
  answer.catch(() => {}); // waited for below, or in Screen; a draw that is dropped waits for neither
  let timer;
  const slow = new Promise((resolve) => (timer = setTimeout(() => resolve({ pending: answer }), SLOW)));
  try {
    return { tabId: tab.id, ...(await Promise.race([answer, slow])) };
  } finally {
    clearTimeout(timer);
  }
}

const SLOW = 1000;

/** A tab's answer: { data }, or { problem } for a load that failed. Throws what only the router can deal with. */
async function ask(id) {
  try {
    return { data: await TAB[id].loadTab() };
  } catch (err) {
    if (isModuleMismatch(err)) throw err; // two versions of Atomix's files: the router's recovery reloads them
    const what = whatOf(id);
    if (!what) throw err; // a tab with nothing of its own to load: "Couldn't load this page", as before
    // Reloading or closing the page cancels the requests still loading: wait a moment, as the router does, so a page
    // that is going away never shows "The server didn't answer".
    if (isNetworkFailure(err)) await new Promise((resolve) => setTimeout(resolve, 400));
    return { problem: { what, text: problemOf(err, what) } };
  }
}

let wanted = null; // the newest address's params: an older one still waiting is passed over
// The Screens on the page (one drawn and dropped at once may overlap the one that is up): { follow, failed }.
const screens = new Set();

/** The router: the address changed inside this tab (app.js keep). The section changes in place, scrolled to its top. */
export function update(params) {
  const { title, go } = placeOf(params);
  if (go) return navigate(go, { replace: true });
  setTitle(title);
  for (const s of screens) {
    if (s.failed) return void refreshView(); // the tab didn't load: another try, as any address change was
    // In a task of its own: the address change has work of its own, and the new section's draw is the longest there is.
    wanted = params;
    setTimeout(() => wanted === params && screens.has(s) && s.follow(params));
  }
}

/** The router: the address is leaving this page (app.js askFirst). Only the Server tab holds anything unsaved. */
export const beforeLeave = () => serverTab.unsaved();

/**
 * What the change of section needs from the page as laid out now, read before the new section is drawn (read after,
 * the whole new section would be laid out inside the same task): whether the section's top has gone off the screen,
 * and the fade's timing.
 */
function lookAhead(view) {
  const css = getComputedStyle(document.documentElement);
  const sec = view.querySelector('.set-sec:not([hidden])');
  return {
    above: Boolean(sec) && sec.getBoundingClientRect().top < (parseFloat(css.scrollPaddingTop) || 0), // under the header
    fade: { duration: parseFloat(css.getPropertyValue('--dur-fast')) * 1000, easing: css.getPropertyValue('--ease-out').trim() },
  };
}

/** Whether the media query matches, followed live. */
function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useLayoutEffect(() => {
    const m = matchMedia(query);
    const on = () => setMatches(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return matches;
}

export function Screen({ data, params: first, view }) {
  const [params, follow] = useState(first);
  const answer = useAnswer(data, view); // null while the tab's answer is still on its way
  const ahead = useRef(null); // lookAhead's answer, for the draw that follows
  const me = useRef({
    follow: (next) => {
      ahead.current = lookAhead(view);
      follow(next);
    },
  });
  me.current.failed = Boolean(answer?.problem);
  useLayoutEffect(() => {
    screens.add(me.current);
    return () => screens.delete(me.current);
  }, []);
  // Who may see which tab is decided on every draw: a profile turned Kids, or Live TV coming and going, shows at once.
  const admin = useAppState(() => canAdmin());
  const kids = useAppState(() => isKidsProfile());
  const live = useAppState(() => liveAllowed());
  const tabs = visibleTabs({ admin, kids, live });
  const shown = tabs.some((t) => t.id === data.tabId);
  useLayoutEffect(() => {
    if (!shown) navigate('#/settings', { replace: true });
  }, [shown]);
  const phone = useMedia(PHONE);
  const tab = tabs.find((t) => t.id === data.tabId);
  const at = pickSection(data.tabId, params.section, { phone, kids });
  // A failure at once has no rail; one after the frame was drawn shows where the spinner was (a phone's list has no
  // such place).
  const framed = !answer || 'data' in answer || (answer.problem && data.pending && !at.list);
  const sections = tab && framed ? tabSections(tab.id, { kids }) : [];
  const rail = sections.length ? { tab, sections, current: at.section, screen: phone && !at.list } : null;
  const alone = Boolean(rail?.screen); // a phone's section screen: no heading or chips, only the Back link
  const nav = useRef(null);
  useChipInView(nav, alone);
  useInPlace(view, params, ahead, { phone, list: at.list, rail: Boolean(rail), title: tab ? settingsTitle(tab, at.section, { kids }) : null });
  // The bar is the same for every section: not drawn again with each.
  const bar = useMemo(() => tabGroups(tabs).map((g) => html`<${TabGroup} key=${g.tabs[0].group} ...${g} current=${data.tabId} />`), [tabs.map((t) => t.id).join(), data.tabId]);
  const cls = `settings-content${data.tabId === 'activity' ? ' activity-view' : ''}${rail ? ' has-rail' : ''}`;
  return [
    html`<header class=${alone ? 'page-head visually-hidden' : 'page-head settings-head'}><h1>${admin ? 'Settings' : 'Profile'}</h1></header>`,
    html`<div class="settings-layout">
      ${tabs.length > 1 && !alone
        ? html`<nav class="settings-tabs" aria-label="Settings sections" data-nav-down=${!rail ? '.settings-content' : at.list ? '.set-rail' : CURRENT} ref=${nav}>
            ${bar}
          </nav>`
        : null}
      ${shown ? html`<${Content} id=${data.tabId} answer=${answer} cls=${cls} rail=${rail} />` : html`<div class=${cls} />`}
    </div>`,
  ];
}

/** One group of the tab bar, under its name when there are two (an admin's You and Server). */
function TabGroup({ label, tabs, current }) {
  const id = label ? `settings-group-${label}` : null;
  return html`<div class="settings-tab-group" role=${label ? 'group' : null} aria-labelledby=${id}>
    ${label ? html`<span class="settings-tab-label" id=${id}>${label}</span>` : null}
    <div class="settings-tab-row">
      ${tabs.map((t) => html`<a key=${t.id} href=${`#/settings/${t.id}`} class="settings-tab" aria-label=${t.name || null} aria-current=${t.id === current ? 'page' : null}><${Icon} name=${t.icon} size=${18} /><span>${t.label}</span></a>`)}
    </div>
  </div>`;
}

// The tab ids whose slow answer has failed once and been tried again; cleared when an answer comes. A second failure in a
// row is not tried a third time (it would loop): the Screen says so itself.
const retried = new Set();

/**
 * A tab's answer, as load() has it or, for a slow one, when it comes (dropped once the Screen has gone). Then the
 * focus goes to the content if nothing has it, or it is only where it was put until the content came (with the
 * keyboard or a remote; else to <main>, as on any new page).
 */
function useAnswer(data, view) {
  const [answer, setAnswer] = useState(data.pending ? null : data);
  const waited = useRef(false);
  useLayoutEffect(() => {
    let alive = true;
    data.pending?.then(
      (a) => {
        retried.delete(data.tabId);
        if (alive) (waited.current = true), setAnswer(a);
      },
      (err) => {
        if (!alive) return;
        if (!retried.has(data.tabId)) { // what only the router can deal with (load): it meets it on the next try
          retried.add(data.tabId);
          refreshView();
          return;
        }
        retried.delete(data.tabId); // the second in a row: the page's own sentence, with "Try again" for the person to press
        waited.current = true;
        const what = whatOf(data.tabId) || 'settings';
        setAnswer({ problem: { what, text: problemOf(err, what) } });
      },
    );
    return () => (alive = false);
  }, []);
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (!waited.current || (now && !now.matches('body, main') && !placedForNow())) return;
    if (isKeyboardMode()) focusFirst(view.querySelector('.set-sec:not([hidden])') || view.querySelector('.settings-content'));
    else document.querySelector('main').focus({ preventScroll: true });
  }, [answer]);
  return answer;
}

/** The tab's content: a spinner until it has come, the sentence of a failed load, or the tab's component. */
function Content({ id, answer, cls, rail }) {
  const waiting = answer ? null : html`<${Spinner} label=${id === 'server' ? 'Loading server settings' : 'Loading settings'} />`;
  const problem = answer?.problem && html`<${EmptyState} level=${rail ? 3 : 2} ...${couldnt(answer.problem.what, null, { text: answer.problem.text })} action=${html`<${Button} label="Try again" variant="primary" onClick=${() => refreshView()} />`} />`;
  const entry = TAB[id];
  if (rail) {
    const { tab, sections, current, screen } = rail;
    const s = sections.find((x) => x.id === current);
    // One section wrapper, kept through every switch (the tab inside stays mounted); hidden behind a phone's list.
    return html`<div class=${cls}>
      ${screen ? html`<a class="set-back" href=${`#/settings/${tab.id}`} data-nav-back=${tab.id === 'profile' ? '#/settings' : ''}><span aria-hidden="true">‹</span> ${placeName(tab)}</a>` : html`<${SectionRail} tab=${tab} sections=${sections} current=${current} />`}
      <section class="set-sec" hidden=${!s} aria-labelledby="set-sec-title" data-nav-left=${screen ? null : CURRENT} data-nav-up="" data-nav-down="" data-nav-start=${s && !screen ? CURRENT : null}>
        <h2 id="set-sec-title">${s?.name}</h2>
        ${s?.lede ? html`<p class="set-lede">${s.lede}</p>` : null}
        ${waiting || problem || html`<${LoadedTab} tab=${entry} id=${id} first=${answer.data} section=${current} />`}
      </section>
    </div>`;
  }
  if (waiting || problem) return html`<div class=${cls} data-nav-start=${CURRENT_TAB}>${waiting || problem}</div>`;
  if (entry && 'data' in answer) return html`<div class=${cls} data-nav-start=${CURRENT_TAB}><${LoadedTab} tab=${entry} id=${id} first=${answer.data} /></div>`;
  return html`<div class=${cls} />`;
}

/**
 * The tab's sections as links, one tab stop each (system.md C3; on a phone it is the tab's section list, its rows ending
 * in "›"). A link is named by its section; the line under it, cut to one on a desktop, is its description and tooltip.
 */
function SectionRail({ tab, sections, current }) {
  return html`<nav class="set-rail" aria-label=${placeName(tab)} data-nav-up=${CURRENT_TAB} data-nav-down=${LAST} data-nav-left=${TOP_MENU} data-nav-right=".set-sec" data-nav-remember=${current || ''} data-nav-start=${current ? null : ''}>
    ${sections.map(
      (s, i) => html`<a
        key=${s.id}
        class=${i && s.group !== sections[i - 1].group ? 'set-rail-item starts-group' : 'set-rail-item'}
        href=${`#/settings/${tab.id}/${s.id}`}
        data-section=${s.id}
        aria-current=${s.id === current ? 'page' : null}
        aria-labelledby=${`set-rail-${s.id}`}
        aria-describedby=${s.sub ? `set-rail-${s.id}-sub` : null}
        title=${s.sub || null}
      ><span class="set-rail-name" id=${`set-rail-${s.id}`}>${s.name}</span>${s.sub ? html`<span class="set-rail-sub" id=${`set-rail-${s.id}-sub`}>${s.sub}</span>` : null}<span class="set-rail-go" aria-hidden="true">›</span></a>`,
    )}
  </nav>`;
}

/**
 * After the address moved inside the tab (or the screen crossed phone width): the section is scrolled to its top when
 * its top had gone off the screen, and a focus that went with what left the page, or sat in the menu, goes to the
 * current place: the rail's item, a phone section's Back link, the list's item for the section just left. A focus
 * anywhere else (the rail item pressed) stays; one on <main> (where the router puts it) is no place, as on <body>: a
 * phone's tap doesn't focus the link it presses. A section that comes in fades in, a phone's drill in too; that is all
 * the movement there is, as a page transition here would need a still copy of the page and a redraw inside it. The
 * title follows a resize or a change of profile.
 */
function useInPlace(view, params, ahead, { phone, list, rail, title }) {
  const was = useRef(null); // { params, phone, title, section, list } as last drawn
  useLayoutEffect(() => {
    const before = was.current;
    const section = params.section || (list ? before?.section : view.querySelector('.set-rail [aria-current]')?.dataset.section);
    was.current = { params, phone, title, section, list };
    if (!before) return; // just drawn: the router titles, focuses and scrolls
    if (title && title !== before.title) setTitle(title);
    if (!rail || (before.params === params && before.phone === phone)) return;
    const back = view.querySelector('.set-back');
    if (before.params !== params && !list) {
      // A phone's screen is another layout than the list it came from: its place is read once it is there.
      const top = view.querySelector(back ? '.settings-content' : '.set-sec');
      const above = back ? top.getBoundingClientRect().top < (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) : ahead.current.above;
      if (above) top.scrollIntoView({ block: 'start', behavior: 'instant' });
      if (before.list || section !== before.section) fadeIn(view.querySelector('.set-sec'), ahead.current.fade);
    }
    const now = document.activeElement;
    // Back to a phone's list: its item, wherever the focus was (the mini player, say).
    const toList = list && !before.list && before.phone === phone;
    if (!toList && now && !now.matches('body, main') && now.isConnected && !now.closest('[hidden], #nav')) return;
    const to = back || view.querySelector(list ? `.set-rail [data-section="${section}"]` : '.set-rail [aria-current]') || view.querySelector('.set-rail a');
    to?.focus({ preventScroll: !list });
  });
}

/** A section's content comes in (full motion only); at once when the focus is in it, or goes there: its ring never fades. */
function fadeIn(sec, timing) {
  if (motionLevel() !== 'full' || sec.contains(document.activeElement)) return;
  // The save bar stays as it is (Server): the rest of the section fades round it.
  const parts = sec.querySelector('.save-bar') ? sec.querySelectorAll(':scope > h2, :scope > .set-lede, .server-rows') : [sec];
  const fades = [...parts].map((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], timing));
  const show = () => fades.forEach((f) => f.finish());
  sec.addEventListener('focusin', show);
  Promise.allSettled(fades.map((f) => f.finished)).then(() => sec.removeEventListener('focusin', show));
}

/**
 * A tab with its data; reload() fetches again and redraws in place (a failure says so and keeps what shows).
 * Once the tab has gone, reload() asks for nothing and an answer still on its way is dropped.
 */
function LoadedTab({ tab, id, first, section }) {
  const [data, setData] = useState(() => first);
  const latest = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => () => (alive.current = false), []);
  const reload = useCallback(async () => {
    if (!alive.current) return; // the tab has gone (left while a delete was on its way, say): ask nothing
    const n = ++latest.current;
    try {
      const next = await tab.loadTab();
      if (alive.current && n === latest.current) setData(() => next);
    } catch (err) {
      const what = whatOf(id);
      if (!what) console.error(err); // a tab with nothing of its own to load has nothing to say here
      else if (alive.current && n === latest.current) toast(loadFailedToast((problemOf(err, what), err), what), { type: 'error' }); // problemOf logs a stranger's error
    }
  }, []);
  return html`<${tab.Tab} data=${data} reload=${reload} section=${section} />`;
}

/**
 * The tabs are one row that scrolls when it must (a phone's chip row always): keep the chosen one in view. The screen
 * is drawn before the router puts it on the page (a view transition does that a frame or more later), so this waits,
 * a frame at a time, until the row is on the page and has a width, then centres the chip, as the older page did a frame
 * after drawing; again when the row comes back (`alone`: a phone's section screen has none). Once the fonts are in, or
 * after a resize, a chip that is no longer all in view is centred again.
 */
function useChipInView(nav, alone) {
  useLayoutEffect(() => {
    let frame = 0;
    let tries = 30;
    const show = (onlyIfOut) => {
      const row = nav.current;
      const cur = row?.querySelector('.settings-tab[aria-current="page"]');
      if (!cur) return;
      if (!row.isConnected || !row.clientWidth) {
        if (--tries > 0) frame = requestAnimationFrame(() => show(onlyIfOut));
        return;
      }
      if (row.scrollWidth <= row.clientWidth) return;
      const c = cur.getBoundingClientRect();
      const n = row.getBoundingClientRect();
      if (onlyIfOut && c.left >= n.left && c.right <= n.right) return;
      row.scrollLeft += c.left - n.left - (n.width - c.width) / 2;
    };
    let alive = true;
    const again = () => {
      if (!alive) return;
      cancelAnimationFrame(frame);
      tries = 30;
      frame = requestAnimationFrame(() => show(moved));
    };
    let moved = false; // once the first centring has run
    frame = requestAnimationFrame(() => {
      show(false);
      moved = true;
    });
    document.fonts?.ready.then(again);
    document.fonts?.addEventListener?.('loadingdone', again); // a theme's font may be asked for after that
    addEventListener('resize', again);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      document.fonts?.removeEventListener?.('loadingdone', again);
      removeEventListener('resize', again);
    };
  }, [alone]);
}
