// #/together/<code>: a Watch together link. Joins the room and opens its title in the player; a room that has
// ended, is full, or holds a title this profile may not see says so here.
import { h } from '../dom.js';
import { button, emptyState } from '../components.js';
import { navigate, setTitle, thisDraw } from '../app.js';
import { joinRoom } from '../together.js';
import { couldntText } from '../toast-text.js';

export async function render(el, params) {
  setTitle('Watch together');
  const wanted = thisDraw();
  try {
    const r = await joinRoom(params.code);
    if (!wanted()) return; // left while joining: the server drops a member who never connects
    navigate(`#/play/${r.itemId}?together=${r.code}&member=${encodeURIComponent(r.member)}`, { replace: true });
  } catch (err) {
    el.append(h('div', { class: 'together-refused' }, emptyState({ title: "Couldn't join this room", text: couldntText(err), icon: 'users', action: button('Go home', { href: '#/', variant: 'primary' }), level: 1 })));
  }
}
