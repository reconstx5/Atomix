// Settings → Live TV: the Recording card (where recordings go, how early they start and how late they end). The fields
// are filled once when the tab is drawn and are the person's from then on: no redraw writes to them. A refused save
// says why under the fields and focuses the field it is about.
import { html, useState, useRef, useLayoutEffect } from '../ui.js';
import { Field, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { asObject, liveFormProblem, liveErrorField, livePayload } from '../settings-rules.js';

export async function loadTab() {
  return asObject(await api.get('/api/admin/settings'));
}

/** A ref for an input that keeps what is typed: `value` goes in once, when it is first drawn (a property, no attribute). */
function useSeeded(value) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.value = value;
  }, []);
  return ref;
}

export function Tab({ data: s }) {
  const dir = useSeeded(s.recordingsDir || '');
  const pre = useSeeded(s.recordPre ?? 1);
  const post = useSeeded(s.recordPost ?? 3);
  const [error, setError] = useState({ text: '', hidden: true }); // hidden keeps its words, as the element did
  async function submit(e) {
    e.preventDefault();
    // Taken before the request: the tab may have gone by the time the answer comes.
    const fields = { dir: dir.current, pre: pre.current, post: post.current };
    setError((x) => (x.hidden ? x : { ...x, hidden: true }));
    const say = (text, field) => {
      setError({ text, hidden: false });
      fields[field].focus();
    };
    const problem = liveFormProblem({ pre: fields.pre.value, post: fields.post.value });
    if (problem) return say(problem.message, problem.field);
    try {
      const out = await api.put('/api/admin/settings', livePayload({ dir: fields.dir.value, pre: fields.pre.value, post: fields.post.value }));
      fields.pre.value = out.recordPre;
      fields.post.value = out.recordPost;
      toast('Recording settings saved', { type: 'success' });
    } catch (err) {
      say(err.message, liveErrorField(err.message));
    }
  }
  return html`<${Panel} title="Recording" class="rec-settings">
    <form class="stack" onSubmit=${submit}>
      <${Field} label="Recordings folder" hint='Any folder on this server. Leave it empty for the default shown. Recordings appear as the "Recordings" TV library.'>
        <input name="recordingsDir" placeholder=${s.recordingsDirDefault || ''} spellcheck=${false} autocomplete="off" ref=${dir} />
      <//>
      <${Field} label="Start early (minutes)" hint="0 to 30. A recording starts this long before its programme.">
        <input name="recordPre" type="number" min="0" max="30" step="1" inputmode="numeric" ref=${pre} />
      <//>
      <${Field} label="End late (minutes)" hint="0 to 60. A recording ends this long after its programme.">
        <input name="recordPost" type="number" min="0" max="60" step="1" inputmode="numeric" ref=${post} />
      <//>
      <p class="muted small">Recordings stop when the folder has less than 5 GB free.</p>
      <p class="form-error" role="alert" hidden=${error.hidden}>${error.text}</p>
      <div class="actions"><button type="submit" class="btn btn-primary">Save</button></div>
    </form>
  <//>`;
}
