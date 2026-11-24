// The form pieces (public/js/ui/forms.js) draw what their older helpers draw: each is rendered next to its helper
// (components.js's field, toggle, pillChoice, rowActions, avatar; the old Settings page's select and section, written
// out here as they were) on a loaded Settings page, and the markup compared with the random ids (f-…, t-…, c-…) renumbered.
// outerHTML doesn't show properties, so checked, the select's value and the chosen option are compared too. Then
// behaviour: the pills' arrows, the switch's onChange, and a redraw that leaves what the person typed or flipped alone.
//   $env:BASE='http://localhost:8800'; node devtools/forms-blocks.mjs      (exit 1 on any difference)
import { open, check, failed, go } from './lib.mjs';
import { guardBase, routeSettings } from './settings-fixtures.mjs';

guardBase();

const { browser, page, errors } = await open({ serviceWorkers: 'block' });
await routeSettings(page);
await go(page, '#/settings/profile');

const results = await page.evaluate(async () => {
  const [{ html, render, useRef }, forms, comp, { h }] = await Promise.all([import('/js/ui.js'), import('/js/ui/forms.js'), import('/js/components.js'), import('/js/dom.js')]);
  // The splash swallows keys (in the capture phase) until it has gone.
  await (await import('/js/splash.js')).splashDone();
  const out = [];
  const tick =() => new Promise((r) => setTimeout(r, 30));
  // The select() and section() of the Settings page before the move, as they were (they were not exported).
  const select = (options, value, attrs = {}) => h('select', attrs, options.map(([v, label]) => h('option', { value: v, selected: String(value) === String(v) }, label)));
  const section = (title, ...children) => h('section', { class: 'panel' }, title ? h('h2', {}, title) : null, children);

  // compare.mjs's SETTINGS rule: random ids renumbered in order of appearance, suffixes kept; style spacing evened.
  const norm = (root) => {
    const m = root.cloneNode(true);
    const seen = new Map();
    const renumber = (token) => token.replace(/^((?:f|t|c|accent)-[a-z0-9]+)/, (base) => {
      if (!seen.has(base)) seen.set(base, `${base.split('-')[0]}-${seen.size + 1}`);
      return seen.get(base);
    });
    for (const el of m.querySelectorAll('*')) {
      for (const attr of ['id', 'for', 'aria-describedby', 'aria-labelledby']) {
        const v = el.getAttribute(attr);
        if (v) el.setAttribute(attr, v.split(/\s+/).map(renumber).join(' '));
      }
    }
    return m.innerHTML.replace(/ style="([^"]*)"/g, (s, v) => ` style="${v.replace(/\s*([:;])\s*/g, '$1').replace(/;$/, '').trim()}"`).replace(/ style=""/g, '');
  };
  // The properties outerHTML leaves out.
  const props = (root) => JSON.stringify({
    checked: [...root.querySelectorAll('input')].map((i) => i.checked),
    values: [...root.querySelectorAll('input, select, textarea')].map((i) => i.value),
    selected: [...root.querySelectorAll('option')].map((o) => o.selected),
    tabIndex: [...root.querySelectorAll('[role=radio]')].map((b) => b.tabIndex),
  });
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;left:-9999px;top:0;width:1200px';
  document.body.append(stage);
  const box = () => stage.appendChild(document.createElement('div'));

  /** Draw `vnode` and the helper's `make()`; compare markup and properties. */
  const same = async (name, vnode, make) => {
    const a = box();
    render(vnode, a);
    const b = box();
    b.append(make());
    await tick();
    const [na, nb, pa, pb] = [norm(a), norm(b), props(a), props(b)];
    out.push({ name, ok: na === nb && pa === pb, a: `${na.slice(0, 900)} ${pa}`, b: `${nb.slice(0, 900)} ${pb}` });
    render(null, a);
    a.remove();
    b.remove();
  };
  const ok = (name, cond, detail = '') => out.push({ name, ok: Boolean(cond), a: detail, b: '' });

  const input = (extra = {}) => h('input', { type: 'text', autocomplete: 'off', ...extra });
  const LEVELS = [[5, 'Little kids — G only'], [10, 'Kids — up to PG'], [13, 'Pre-teens — up to 13 (PG-13, R13, 12A)']];
  const QUALITY = [['', 'Any'], ['original', 'original'], ['720', '720p'], ['480', '480p']];

  // ---- Field ----
  await same('Field without hint', html`<${forms.Field} label="Display name"><input type="text" autocomplete="off" /><//>`, () => comp.field('Display name', input()));
  await same('Field with hint', html`<${forms.Field} label="7-Zip or unrar path" hint="Leave empty to look for 7z, 7za, 7zz or unrar"><input type="text" autocomplete="off" placeholder="/usr/bin/7z" /><//>`, () => comp.field('7-Zip or unrar path', input({ placeholder: '/usr/bin/7z' }), 'Leave empty to look for 7z, 7za, 7zz or unrar'));
  await same('Field with the input\'s own id and a hint', html`<${forms.Field} label="Server name" hint="Shown on the sign-in page"><input id="server-name" type="text" name="serverName" /><//>`, () => comp.field('Server name', h('input', { id: 'server-name', type: 'text', name: 'serverName' }), 'Shown on the sign-in page'));
  await same('Field around a Select', html`<${forms.Field} label="Default quality" hint="For new devices"><${forms.Select} options=${QUALITY} value="720" name="defaultQuality" /><//>`, () => comp.field('Default quality', select(QUALITY, '720', { name: 'defaultQuality' }), 'For new devices'));

  // ---- Toggle ----
  await same('Toggle on', html`<${forms.Toggle} label="Skip intros automatically" checked=${true} />`, () => comp.toggle('Skip intros automatically', true));
  await same('Toggle off', html`<${forms.Toggle} label="Skip intros automatically" checked=${false} />`, () => comp.toggle('Skip intros automatically', false));
  await same('Toggle with hint', html`<${forms.Toggle} label="Reduce motion" checked=${true} hint="Nothing grows, slides or zooms." />`, () => comp.toggle('Reduce motion', true, null, { hint: 'Nothing grows, slides or zooms.' }));
  await same('Toggle with name', html`<${forms.Toggle} label="Quick Connect" checked=${true} hint="TVs can sign in by showing a code." name="quickConnect" />`, () => {
    const t = comp.toggle('Quick Connect', true, null, { hint: 'TVs can sign in by showing a code.' });
    t.querySelector('input').name = 'quickConnect';
    return t;
  });
  await same('Toggle off with name, no hint', html`<${forms.Toggle} label="Can download" checked=${false} name="canDownload" />`, () => {
    const t = comp.toggle('Can download', false, null);
    t.querySelector('input').name = 'canDownload';
    return t;
  });

  // ---- PillChoice ----
  const SIZES = [[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large']];
  await same('PillChoice number value with hint', html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${1} hint="Bigger text everywhere." />`, () => comp.pillChoice('Text size', SIZES, 1, null, { hint: 'Bigger text everywhere.' }));
  await same('PillChoice value not in the options (first chosen)', html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${7} />`, () => comp.pillChoice('Text size', SIZES, 7, null));

  // ---- Select ----
  await same('Select (number values)', html`<${forms.Select} options=${LEVELS} value=${10} name="maxAge" />`, () => select(LEVELS, 10, { name: 'maxAge' }));
  await same('Select (an empty value, a value the same as its text)', html`<${forms.Select} options=${QUALITY} value="original" aria-label="Quality" />`, () => select(QUALITY, 'original', { 'aria-label': 'Quality' }));
  await same('Select (no option chosen)', html`<${forms.Select} options=${QUALITY} value="1080" />`, () => select(QUALITY, '1080'));

  // ---- Panel ----
  await same('Panel titled', html`<${forms.Panel} title="Comics"><p class="muted">Text</p><//>`, () => section('Comics', h('p', { class: 'muted' }, 'Text')));
  await same('Panel untitled', html`<${forms.Panel}><p>One</p><p>Two</p><//>`, () => section(null, h('p', {}, 'One'), h('p', {}, 'Two')));
  await same('Panel with a class and an id', html`<${forms.Panel} title="Home screen" class="home-card" id="home-screen"><p>x</p><//>`, () => h('section', { class: 'panel home-card', id: 'home-screen' }, h('h2', {}, 'Home screen'), h('p', {}, 'x')));

  // ---- RowActions ----
  const noop = () => {};
  const ITEMS = [{ label: 'Edit', icon: 'edit', onSelect: noop }, null, { label: 'Delete', icon: 'trash', danger: true, title: 'Delete this profile', onSelect: noop }];
  await same('RowActions with a null item and a danger item', html`<${forms.RowActions} title="Mia" items=${ITEMS} />`, () => comp.rowActions('Mia', ITEMS));
  await same('RowActions without a title', html`<${forms.RowActions} items=${ITEMS} />`, () => comp.rowActions(undefined, ITEMS));

  // ---- Avatar ----
  await same('Avatar', html`<${forms.Avatar} profile=${{ name: 'mia', avatar: 'teal' }} />`, () => comp.avatar({ name: 'mia', avatar: 'teal' }));
  await same('Avatar sized, unknown colour', html`<${forms.Avatar} profile=${{ name: ' rowan', avatar: 'nope' }} size=${64} />`, () => comp.avatar({ name: ' rowan', avatar: 'nope' }, 64));
  await same('Avatar no profile', html`<${forms.Avatar} profile=${null} />`, () => comp.avatar(null));
  // forms.js keeps its own copy of the colours: every one against avatar().
  const strip = (n) => n.replace(/ style="[^"]*"/, (s) => s.replace(/\s+/g, ''));
  const colours = comp.AVATAR_NAMES.filter((name) => {
    const a = box();
    render(html`<${forms.Avatar} profile=${{ name: 'X', avatar: name }} />`, a);
    const b = box();
    b.append(comp.avatar({ name: 'X', avatar: name }));
    const same = strip(a.innerHTML) === strip(b.innerHTML);
    render(null, a);
    a.remove();
    b.remove();
    return !same;
  });
  ok(`Avatar every colour (${comp.AVATAR_NAMES.length})`, comp.AVATAR_NAMES.length === 8 && !colours.length, colours.join(' '));

  // ---- Behaviour: PillChoice arrows ----
  {
    // Keys go to the focused pill; the box notes whether the group took the key (defaultPrevented, and whether it
    // got past the group at all) and stops it there, so the app's spatial navigation doesn't move the focus.
    const keyed = (a) => {
      const log = [];
      a.addEventListener('keydown', (e) => {
        log.push(e.defaultPrevented ? 'taken' : 'left alone');
        e.stopPropagation();
      });
      const pills = () => [...a.querySelectorAll('[role=radio]')];
      const state = () => pills().map((b) => `${b.getAttribute('aria-checked')}/${b.getAttribute('tabindex')}${document.activeElement === b ? '*' : ''}`).join(' ');
      const key = async (k) => {
        const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
        const before = log.length;
        document.activeElement.dispatchEvent(e);
        await tick();
        return `${k}: ${e.defaultPrevented ? 'prevented' : 'not prevented'}, ${log.length > before ? log.at(-1) : 'stopped in the group'} → ${state()}`;
      };
      return { pills, state, key };
    };
    // The same presses on pillChoice() and on PillChoice.
    const run = async (a, picks) => {
      const { pills, key } = keyed(a);
      pills()[1].focus();
      return [await key('ArrowRight'), await key('ArrowRight'), await key('ArrowLeft'), await key('ArrowLeft'), await key('ArrowLeft'), JSON.stringify(picks)];
    };
    const oldPicks = [];
    const b = box();
    b.append(comp.pillChoice('Text size', SIZES, 1, (v) => oldPicks.push(v)));
    const oldRun = await run(b, oldPicks);
    b.remove();
    const a = box();
    const picks = [];
    render(html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${1} onPick=${(v) => picks.push(v)} />`, a);
    await tick();
    const newRun = await run(a, picks);
    out.push({ name: 'PillChoice arrows do what pillChoice() does', ok: JSON.stringify(newRun) === JSON.stringify(oldRun), a: newRun.join(' | '), b: oldRun.join(' | ') });
    const pills = () => [...a.querySelectorAll('[role=radio]')];
    const state = () => pills().map((p) => `${p.getAttribute('aria-checked')}/${p.getAttribute('tabindex')}`).join(' ');
    ok('PillChoice Right picks the next pill (focus, aria-checked, tabindex), the key goes no further', newRun[0] === 'ArrowRight: prevented, stopped in the group → false/-1 false/-1 true/0*', newRun[0]);
    ok('PillChoice Right on the last pill leaves the key alone', newRun[1] === 'ArrowRight: not prevented, left alone → false/-1 false/-1 true/0*', newRun[1]);
    ok('PillChoice Left picks the one before', newRun[2] === 'ArrowLeft: prevented, stopped in the group → false/-1 true/0* false/-1', newRun[2]);
    ok('PillChoice Left on the first pill leaves the key alone', newRun[4] === 'ArrowLeft: not prevented, left alone → true/0* false/-1 false/-1', newRun[4]);
    ok('PillChoice onPick once per change', newRun[5] === '[1.15,1,0.9]', newRun[5]);
    pills()[0].click();
    await tick();
    ok('PillChoice clicking the chosen pill calls nothing', picks.length === 3, JSON.stringify(picks));
    pills()[2].click();
    await tick();
    ok('PillChoice clicking another pill picks it', state() === 'false/-1 false/-1 true/0' && JSON.stringify(picks) === '[1.15,1,0.9,1.15]', `${state()} ${JSON.stringify(picks)}`);
    // Redraw with the same props: the person's pick stays, and so do the ids.
    const ids = [...a.querySelectorAll('[id]')].map((e) => e.id).join(' ');
    render(html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${1} onPick=${(v) => picks.push(v)} />`, a);
    await tick();
    ok('PillChoice a redraw keeps the pick and the id', state() === 'false/-1 false/-1 true/0' && ids === [...a.querySelectorAll('[id]')].map((e) => e.id).join(' ') && /^c-[a-z0-9]+-label$/.test(ids), `${state()} ${ids}`);
    render(html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${0.9} onPick=${(v) => picks.push(v)} />`, a);
    await tick();
    ok('PillChoice follows a new value from its parent', state() === 'true/0 false/-1 false/-1' && picks.length === 4, state());
    render(null, a);
    a.remove();
  }

  // ---- Behaviour: Toggle ----
  {
    const a = box();
    const calls = [];
    const draw = (checked) => render(html`<${forms.Toggle} label="Skip intros automatically" checked=${checked} onChange=${(v) => calls.push(v)} hint="You can still choose Watch it." />`, a);
    draw(false);
    await tick();
    const el = () => a.querySelector('input');
    el().click();
    await tick();
    ok('Toggle calls onChange(true)', JSON.stringify(calls) === '[true]' && el().checked, JSON.stringify(calls));
    el().click();
    await tick();
    ok('Toggle calls onChange(false)', JSON.stringify(calls) === '[true,false]' && !el().checked, JSON.stringify(calls));
    render(null, a);
    // Uncontrolled (no onChange, read through inputRef): a redraw with the same props keeps the flip and the id.
    let ref;
    const Host = () => {
      ref = useRef(null);
      return html`<${forms.Toggle} label="Quick Connect" checked=${false} name="quickConnect" inputRef=${ref} />`;
    };
    render(html`<${Host} />`, a);
    await tick();
    const id = el().id;
    el().click();
    render(html`<${Host} />`, a);
    await tick();
    ok('Toggle a redraw keeps the flip and the id (uncontrolled)', el().checked && el().id === id && /^t-[a-z0-9]+$/.test(id) && ref.current === el(), `${el().checked} ${id} ${el().id}`);
    render(null, a);
    draw(false);
    await tick();
    draw(true);
    await tick();
    ok('Toggle follows a new checked from its parent', el().checked && !el().hasAttribute('checked'), String(el().checked));
    render(null, a);
    a.remove();
  }

  // ---- Behaviour: a redraw leaves typing alone ----
  {
    const a = box();
    const draw = () => render(html`<${forms.Field} label="Display name" hint="Shown on Home"><input type="text" autocomplete="off" /><//>`, a);
    draw();
    await tick();
    const el = () => a.querySelector('input');
    const id = el().id;
    el().focus();
    el().value = 'Mia is typ';
    el().dispatchEvent(new Event('input', { bubbles: true }));
    draw();
    await tick();
    ok('Field a redraw keeps the typing and the id', el().value === 'Mia is typ' && el().id === id && /^f-[a-z0-9]+$/.test(id) && el().getAttribute('aria-describedby') === `${id}-hint` && a.querySelector('label').getAttribute('for') === id && !el().hasAttribute('value'), `${el().value} ${id} ${el().id}`);
    render(null, a);
    a.remove();
  }
  {
    const a = box();
    const picked = [];
    const draw = () => render(html`<${forms.Select} options=${QUALITY} value="720" onChange=${(v) => picked.push(v)} />`, a);
    draw();
    await tick();
    const el = () => a.querySelector('select');
    el().value = '480';
    el().dispatchEvent(new Event('change', { bubbles: true }));
    draw();
    await tick();
    ok('Select calls onChange with the value and a redraw keeps the choice', el().value === '480' && JSON.stringify(picked) === '["480"]' && ![...el().options].some((o) => o.hasAttribute('selected')), `${el().value} ${JSON.stringify(picked)}`);
    const selectRef = { current: null };
    render(html`<${forms.Select} options=${QUALITY} value="original" ref=${selectRef} />`, a);
    await tick();
    ok('Select follows a new value from its parent', el().value === 'original', el().value);
    ok('Select passes a ref to the select', selectRef.current === el());
    render(null, a);
    a.remove();
  }

  // ---- A re-read (`rev`): the parent's value again, even when it is the same; same element, id and focus ----
  {
    // `draw(rev)` draws the piece with the parent's (unchanged) value; `change()` is the person's flip or pick;
    // `shown()` what the piece shows; `node()` the control that has the focus.
    const reread = async (name, { draw, change, shown, node, parent, picked }) => {
      const a = box();
      draw(a, 1);
      await tick();
      const el = node(a);
      const id = el.id || el.closest('[id]')?.id || a.querySelector('[id]')?.id;
      el.focus();
      await change(a);
      await tick();
      const focused = document.activeElement; // where the person's change left the focus
      draw(a, 1);
      await tick();
      const kept = shown(a);
      draw(a, 2);
      await tick();
      const back = shown(a);
      const idNow = node(a).id || node(a).closest('[id]')?.id || a.querySelector('[id]')?.id;
      const rev = Boolean(a.querySelector('[rev]'));
      ok(`${name}: the same rev keeps the person's change`, kept === picked, `${kept}`);
      ok(`${name}: a new rev shows the parent's value again (same element, id and focus)`, back === parent && node(a) === el && idNow === id && a.contains(focused) && document.activeElement === focused && !rev, `${back} same=${node(a) === el} id=${id}/${idNow} focus=${document.activeElement === focused} revAttr=${rev}`);
      render(null, a);
      a.remove();
    };
    await reread('Toggle', {
      draw: (a, rev) => render(html`<${forms.Toggle} label="On" checked=${false} onChange=${() => {}} rev=${rev} />`, a),
      change: async (a) => a.querySelector('input').click(),
      shown: (a) => String(a.querySelector('input').checked),
      node: (a) => a.querySelector('input'),
      parent: 'false',
      picked: 'true',
    });
    await reread('PillChoice', {
      draw: (a, rev) => render(html`<${forms.PillChoice} label="Text size" options=${SIZES} value=${1} onPick=${() => {}} rev=${rev} />`, a),
      change: async (a) => {
        a.addEventListener('keydown', (e) => e.stopPropagation(), { once: true });
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      },
      shown: (a) => [...a.querySelectorAll('[role=radio]')].map((b) => `${b.getAttribute('aria-checked')}/${b.getAttribute('tabindex')}`).join(' '),
      node: (a) => a.querySelector('[role=radio]:nth-child(2)'),
      parent: 'false/-1 true/0 false/-1',
      picked: 'false/-1 false/-1 true/0',
    });
    await reread('Select', {
      draw: (a, rev) => render(html`<${forms.Select} options=${QUALITY} value="720" onChange=${() => {}} rev=${rev} />`, a),
      change: async (a) => {
        const s = a.querySelector('select');
        s.value = '480';
        s.dispatchEvent(new Event('change', { bubbles: true }));
      },
      shown: (a) => `${a.querySelector('select').value} ${[...a.querySelectorAll('option')].map((o) => o.selected).join(',')} ${[...a.querySelectorAll('option')].some((o) => o.hasAttribute('selected'))}`,
      node: (a) => a.querySelector('select'),
      parent: '720 false,false,true,false false',
      picked: '480 false,false,false,true false',
    });
  }

  // ---- useSeeded: filled once, as a property; typing survives a redraw, and so does a new seed ----
  {
    const a = box();
    const Seeded = ({ value, n }) => {
      const ref = forms.useSeeded(value);
      return html`<input type="text" data-n=${n} ref=${ref} />`;
    };
    render(html`<${Seeded} value="Mia" n=${1} />`, a);
    await tick();
    const input = a.querySelector('input');
    const first = `${input.value} ${input.hasAttribute('value')}`;
    input.value = 'Mia typed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    render(html`<${Seeded} value="Mia" n=${2} />`, a);
    await tick();
    const same = `${input.value} ${a.querySelector('input') === input}`;
    render(html`<${Seeded} value="Rowan" n=${3} />`, a);
    await tick();
    const seeded = `${input.value} ${input.hasAttribute('value')}`;
    ok('useSeeded fills the field once, with no value attribute; a redraw, even with a new seed, leaves the typing', first === 'Mia false' && same === 'Mia typed true' && seeded === 'Mia typed false', `${first} | ${same} | ${seeded}`);
    render(null, a);
    a.remove();
  }

  // ---- useRovingRadios ----
  {
    const a = box();
    const Group = () => {
      const ref = useRef(null);
      forms.useRovingRadios(ref);
      return html`<div role="radiogroup" ref=${ref}><button role="radio" aria-checked="false">A</button><button role="radio" aria-checked="true">B</button><button role="radio" aria-checked="false">C</button></div>`;
    };
    render(html`<${Group} />`, a);
    await tick();
    const tabs = [...a.querySelectorAll('[role=radio]')].map((b) => b.tabIndex).join(' ');
    ok('useRovingRadios makes the checked radio the one tab stop', tabs === '-1 0 -1', tabs);
    render(null, a);
    a.remove();
  }

  // ---- RowActions: the compact "…" opens the sheet with the items ----
  {
    const a = box();
    const chosen = [];
    render(html`<${forms.RowActions} title="Mia" items=${[{ label: 'Edit', icon: 'edit', onSelect: () => chosen.push('Edit') }, null, { label: 'Delete', icon: 'trash', danger: true, onSelect: () => chosen.push('Delete') }]} />`, a);
    await tick();
    a.querySelector('.row-actions-compact button').click();
    await tick();
    const dialog = [...document.querySelectorAll('dialog[open]')].pop();
    const items = dialog ? [...dialog.querySelectorAll('.sheet-item')].map((b) => b.textContent.trim()).join(',') : '';
    dialog?.querySelector('.sheet-item.danger')?.click();
    await tick();
    a.querySelector('.row-actions-wide button').click();
    ok('RowActions: the "…" opens a sheet of the items, the wide buttons call onSelect', items === 'Edit,Delete' && JSON.stringify(chosen) === '["Delete","Edit"]', `${items} ${JSON.stringify(chosen)}`);
    render(null, a);
    a.remove();
  }

  stage.remove();
  return out;
}).catch((e) => [{ name: 'the form pieces load', ok: false, a: String(e).slice(0, 300), b: '' }]);

for (const r of results) check(r.name, r.ok, r.ok ? '' : `\n  new: ${r.a}\n  old: ${r.b}`);
check('no page errors', !errors.filter((e) => !/404/.test(e)).length, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
