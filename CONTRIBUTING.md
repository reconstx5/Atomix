# Contributing to Atomix

Atomix runs with no `npm install` and no build step: Node.js ≥ 22.13 and ffmpeg on the server, plain ES modules in the browser. Start it with `npm start` (or `start-windows.bat`) and open http://localhost:8787.

- Tests: `npm test` (Node's own test runner).
- Docs: how the pieces fit together is in `docs/ARCHITECTURE.md`; themes are in `docs/THEMES.md`, plugins in `docs/PLUGINS.md`.

## How to write an Atomix screen

Since v0.26 new screens are **Preact** components, written with **htm** tagged templates (`` html`…` `` instead of JSX), so no compiler is needed. Both libraries are kept in `public/js/vendor/`. Import from `public/js/ui.js`, never from the vendor files directly.

### A screen

A view module exports `Screen`, a component that receives `{ params, query, data, view }` from its route (`view` is the page's own element, for page-wide classes such as `is-compact`). It can also export `load(params, query)`:
- the router waits for it, then draws the `Screen` with what it returned as `data`;
- the page's name is announced, the remote's first focus placed and the page scrolled only once the content is there;
- a `load` that fails shows the app's usual "Something went wrong" or "Nothing here" page (an API 404).

```js
// public/js/views/recent.js
import { html, useAppState } from '../ui.js';
import { Grid } from '../ui/cards.js';
import { EmptyState } from '../ui/basics.js';
import { api } from '../api.js';
import { setTitle } from '../app.js';

export async function load(params) {
  setTitle('Recently added'); // before the page is announced
  return (await api.get(`/api/libraries/${params.id}/items?sort=added&limit=24`)).items;
}

export function Screen({ data: items }) {
  const name = useAppState((s) => s.profile?.name); // re-renders when the profile changes
  return html`
    <header class="page-head"><h1>New for ${name}</h1></header>
    ${items.length ? html`<${Grid} items=${items} />` : html`<${EmptyState} title="Nothing here yet" />`}
  `;
}
```

Later changes (a filter, a refresh) live in the component's own state and effects. Effects' cleanups run when the page is left.

**Anything outside your screen** (a `window` key listener, a document scroll listener, a class on `view` or `body`) goes in `useLayoutEffect`: its cleanup runs as the page is left, while a `useEffect` cleanup runs a frame later, after the next page has started.

A screen whose data takes several requests can keep `load()` in a module of its own (`views/live-data.js` is one) and re-export it from the screen; naming that module in the route (`data: lazyData('views/live-data.js')`) lets the router start fetching while the screen's code is still arriving.

Add its route to the `routes` list in `public/js/app.js`:

```js
{ pattern: /^\/recent\/(\d+)$/, keys: ['id'], view: lazyView('views/recent.js') },
```

The smallest real screen is `public/js/views/genre.js`; Live TV (`views/live.js`), the libraries (`views/library.js`), the title page (`views/item.js`, with `item-show.js` and `item-music.js`), the Live TV guide (`views/guide.js`, its keyboard rules in `guide-rules.js`) and Now Playing (`views/nowplaying.js`, its rules in `nowplaying-rules.js`) are the larger ones. The song rows (`TrackList`) and the queue dialog's list (`QueueList`) live in `ui/music.js`; the music engine (`music.js`) stays plain code and exposes `music.started` and the song's state to them. The title page also shows how to hand a kind of page to an older module that hasn't moved yet: `load()` renders it into a detached element and the screen adopts its nodes.

Settings is the largest, and a good model for a screen made of tabs. `views/settings.js` exports `load()` and `Screen`, the frame: the heading, the tab bar (who may see which tab is decided on every draw) and the block that says a tab couldn't load. Each tab is a module of its own (`settings-server.js`, `settings-plugins.js` …) that exports `loadTab()` and `Tab({ data, reload })`, and is registered in `TAB`. Profile and Server have sections: the address is `#/settings/<tab>/<section>`, a rail (on a phone, a list that opens one section as a screen with Back) picks one, and only that section is shown. A change of section is the router calling the frame's `update()`, so the tab is neither loaded nor mounted again (`tabSections()` in `settings-rules.js` lists them). The Server tab keeps its form's values in a field store (`public/js/field-store.js`, tested in Node by `test/field-store.test.js`): a field fills from the store when it is drawn and writes to it as it changes, a save reads the store and never the page, and the save bar says what changed; the frame's `beforeLeave` asks before the person leaves with changes that aren't saved. The decisions and the sentences (which tabs a person sees, what a count says, what a form sends) live in `public/js/settings-rules.js`, which has no DOM and is tested in Node (`test/settings-rules.test.js`). It also holds the shape checks, `asList`, `asObject` and the `as…` rules built on them: they turn an answer of the wrong shape into a `LoadProblem`, which the frame shows as a sentence with "Try again", instead of an exception while drawing. So `loadTab()` must leave nothing for the draw to dereference unguarded: fetch what must be there, check it, and let the draw read the rest with `??` or `||`. `reload()` reads the tab's data again and redraws in place; it never rejects (a failure toasts and keeps what is shown, and after the tab has gone it does nothing). The Profile tab loads nothing of its own, so it has nothing to read again: a failure there is a fault in the page, logged to the console, not a toast. A card that fetches for itself (Stats, HTTPS …) does it in an effect, with `useLatest()` from `views/settings-save.js`, so an answer arriving after the card has gone, or after a later question, is dropped. `settings-save.js` also has `save(change, done, failed)` (a change, then a toast naming what was saved, such as "Server settings saved", or what went wrong; there is no default "Saved") and `focusRowAction()` (where focus goes after a list row is deleted); `useSeeded()` in `ui/forms.js` fills an uncontrolled input once through a ref; use it rather than writing another. Take an element from a ref before an `await`, not after: the tab may have been redrawn or left by then. The dialogs stay plain function calls in `views/settings-dialogs.js`; a tab awaits `'ok'`, then calls `reload()`.

Older screens still export `render(el, params, query)`. The router mounts both kinds, so a screen can move over on its own.

### Building blocks

`public/js/ui/` has the pieces most screens need:

- `Button`, `Icon`, `EmptyState`, `MoreButton` and `Spinner` (`basics.js`);
- `PosterCard`, `SquareCard`, `LandscapeCard`, `LiveCard`, `Grid` and `Row` (`cards.js`); `Row`'s `card(item, i)` draws one card differently (return a vnode; `undefined` keeps the usual card), as the title page does for the film you're on in its collection;
- `MediaChips`, `DetailMeta`, `TitleArt`, `Genres`, `WatchlistButton`, `DownloadButton` and `RatingControl` (`detail.js`), the title page's pieces;
- `Spotlight` and `MetaLine` (`spotlight.js`);
- `Field`, `Toggle`, `PillChoice`, `Select`, `Panel`, `RowActions`, `Avatar`, `useRovingRadios` and `useId` (`forms.js`), the form pieces Settings is built from. `Field` takes its one input as its child and gives it the id and the hint's `aria-describedby`; `Toggle`, `PillChoice` and `Select` keep what the person flipped or picked when the parent redraws with the same props, and follow a new value from the parent. When the screen reads its data again (after a failed save, say), pass a `rev` that changes only when the data is re-read: a new `rev` puts the parent's value back even when it hasn't changed, on the same element, with the same focus (a redraw for any other reason must keep the same `rev`, or it would undo what the person just did). An input inside a `Field` keeps what is typed if it has no `value` prop (read it through a ref) or keeps its value in state with `onInput`;
- `Island` (`basics.js`): an element whose children come from older DOM-building code (an older helper's cards, say) until that code becomes a component. Preact leaves those children alone.

Each draws exactly what the older helper in `components.js` draws (`field`, `toggle`, `pillChoice`, `rowActions` and `avatar`), and `Select` draws what `select` in `views/settings-dialogs.js` still draws for the dialogs (`Panel` is the settings card, which has no older helper left), so the themes style it the same way. Dialogs, sheets and toasts stay plain function calls: `openDialog`, `openSheet` and `toast` from `components.js`.

### Lists and focus with a remote

- **Give list items a key** (`key=${item.id}`). Preact then keeps each element when the list redraws, so the remote's focus stays on the same card.
- **Spatial navigation (`nav.js`) works on whatever is on the page.** Arrow keys move to the nearest focusable element, so use real buttons and links.
  - `data-autofocus` marks the control that should get focus first.
  - `data-focus-now` marks one that must be focused and scrolled into view when the page opens (a deep link). The
    router does it, also behind the splash (it waits until the page is no longer inert) and never after the person has
    moved the focus themselves (`focus-now-rules.js`).
- **State that comes from the server** (the profile, the theme, the server's status) comes through `useAppState((s) => …)`. Don't keep your own copy.

### Looks

- Use the existing classes (`page-head`, `card`, `btn`…) and theme tokens; colours live in each theme's `theme.css`, layout in `public/css/`.
- **Anything Orbit-only goes under `body[data-layout="orbit"]` or `themes/orbit/theme.css`:** the older themes must stay pixel-identical.

### Checks

- Pure rules (no page) go in their own module with a Node test in `test/`.
- Browser behaviour is checked with the maintainers' Playwright scripts (`vNNN-ui.mjs`, kept outside this repo). They cover the remote, sizes from 400 px phones to 1080p TVs, contrast, screen-reader names and no console errors; describe what a change should be checked for in its pull request.
- The older themes are compared pixel by pixel before and after a change.

### The libraries

The only libraries are Preact and htm, kept in `public/js/vendor/` with `LICENSES.md` and `checksums.json`. Update them with `node scripts/vendor-update.mjs <preact> <htm>` (it needs the system `tar`); that script rewrites their imports to relative paths. Adding any other library means changing the rule in `docs/ARCHITECTURE.md` first.
