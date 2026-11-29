// The sentence an error toast says (C7: what failed, then why). Pure (no DOM), so test/toast-text.test.js sees what the page shows.
// `failed` names the thing in the caller's own words ("Couldn't save server settings", "Couldn't remove Kitchen from cast devices"),
// so names keep their capitalisation and an action that is not a save says its own verb; `why` is the server's message.

const END = /[.…\s]+$/;

/** The M17 text for a load that got no answer at all. */
export const NO_ANSWER_TEXT = "The server didn't answer. Check that Atomix is still running, then try again.";
const NO_ANSWER_WHY = "The server didn't answer.";

/** Whether a failure is the network's: the request never got an answer (a fetch TypeError with no status; Chrome, Firefox and Safari word it differently). */
export function isNoAnswer(err) {
  return typeof err?.status !== 'number' && err instanceof TypeError && /fetch|network|load failed|internet connection|body stream/i.test(err.message);
}

const NATIVE_BUG = [TypeError, ReferenceError, RangeError, SyntaxError, EvalError, URIError];
export const PAGE_BUG_TEXT = 'Something went wrong on this page.';

/**
 * What kind of failure this is: 'none' (no answer), 'status' (the server answered with an error), 'page' (an error the page wrote itself,
 * with its own sentence: "This isn't on this device yet.") or 'bug' (a TypeError or the like, or no error at all: its words are not for people).
 */
export function errorKind(err) {
  if (isNoAnswer(err)) return 'none';
  if (typeof err?.status === 'number') return 'status';
  if (err instanceof Error && !NATIVE_BUG.some((k) => err instanceof k) && String(err.message ?? '').trim()) return 'page'; // message: only read to see that there is one
  return 'bug';
}

/** The reason an error gives, readable: "The server didn't answer." for a request that got none (not the browser's "Failed to fetch"), the page's own sentence, never a bug's raw words. */
export function whyText(err) {
  if (typeof err === 'string') return err.trim();
  if (err == null || (err instanceof Error && !String(err.message ?? '').trim())) return ''; // message: only read to see that there is nothing to say
  const kind = errorKind(err);
  if (kind === 'none') return NO_ANSWER_WHY;
  if (kind === 'bug') return PAGE_BUG_TEXT;
  return String(err?.message ?? '').trim(); // message: the one place that reads it
}

/**
 * "<failed>. <why>": the why gets a full stop unless it ends with ! or ?; a missing or empty why leaves just "<failed>.".
 * `why` is a sentence or the error itself (whyText reads it). A why that is already a "Couldn't …" sentence is said alone.
 */
export function failedToast(failed, why) {
  if (typeof failed !== 'string' || !/^Couldn['’]t /.test(failed)) throw new Error(`failedToast: "${failed}" is not a "Couldn't …" sentence`);
  const head = failed.replace(END, '');
  const tail = (typeof why === 'string' || why == null ? String(why ?? '') : whyText(why)).trim();
  if (!tail.replace(END, '')) return `${head}.`;
  const said = /[!?]$/.test(tail) ? tail : `${tail.replace(END, '')}.`;
  return /^Couldn['’]t /.test(tail) ? said : `${head}. ${said}`;
}

/** M15: "Couldn't refresh <name>. <why>. Trying again is safe." `why` is a sentence or the error itself; no doubled stop, none missing. */
export function refreshFailedToast(name, why) {
  const w = (typeof why === 'string' || why == null ? String(why ?? '') : whyText(why)).trim().replace(END, '');
  return failedToast(`Couldn't refresh ${name}`, `${w ? (/[!?]$/.test(w) ? w : `${w}.`) + ' ' : ''}Trying again is safe.`);
}

/** "Couldn't <what a dialog's title says to do>": "Add a device" → "Couldn't add a device". A caller whose title is no verb passes its own sentence. */
export function failedFromTitle(title) {
  const t = String(title ?? '').replace(/[.…\s]+$/, '').trim();
  return `Couldn't ${/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t}`;
}

/**
 * What a dialog says under its field when its submit threw: an answer from the server (or none) gets "<failed>. <why>"; a sentence the page threw
 * itself ("Choose a name first") is an instruction and stays as it is.
 */
export function submitErrorText(err, failed) {
  return typeof err?.status === 'number' || isNoAnswer(err) ? failedToast(failed, err) : whyText(err);
}

/** Whether a Try again can work: no answer, the server failing (5xx) or a bug of the page; not a refusal (4xx) and not the page's own sentence. */
export function canRetry(err) {
  const kind = errorKind(err);
  return kind === 'none' || kind === 'bug' || (kind === 'status' && err.status >= 500);
}

/** What a block says when its content failed to load (M17): the text under "Couldn't load <thing>". "Trying again is safe." only after a 5xx. */
export function couldntText(err) {
  const kind = errorKind(err);
  if (kind === 'none') return NO_ANSWER_TEXT;
  if (kind === 'bug') return PAGE_BUG_TEXT;
  const why = whyText(err).replace(END, '');
  const sentence = why ? (/[!?]$/.test(why) ? why : `${why}.`) : kind === 'status' ? (err.status >= 500 ? 'The server had a problem.' : "The server didn't accept that.") : PAGE_BUG_TEXT;
  return kind === 'status' && err.status >= 500 ? `${sentence} Trying again is safe.` : sentence;
}

/** The C5 props for a block whose content failed to load: { title: "Couldn't load <thing>", text }. `text` replaces the derived one. */
export function couldntProps(thing, err, text) {
  return { title: `Couldn't load ${thing}`, text: text || couldntText(err) };
}

// The kept reasons a new try can get past: no space (once some is freed), a copy that couldn't be prepared this time, a tool too
// slow to answer. The others (downloads switched off, not allowed, not signed in, the file missing or unreadable, a title from a
// connected server) come back the same, so they don't promise anything.
const CAN_RETRY = /^This device is out of space|^Couldn['’]t prepare this download|didn['’]t answer in time/;

/** Why a download failed (M14): the reason kept with it, else the likely causes. `why`: the stored reason. */
export function failedDownloadText(why) {
  const kept = String(why ?? '').trim().replace(END, '');
  // "Couldn't download" was kept as a reason by older versions: it says nothing more than the title.
  if (!kept || /^Couldn['’]t download$/.test(kept)) return 'The connection dropped or the device is full. Trying again is safe.';
  return `${kept}.${CAN_RETRY.test(kept) ? ' Trying again is safe.' : ''}`;
}
