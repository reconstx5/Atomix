// v0.32: whether this screen is a TV. A TV's browser, or the WebView inside a TV launcher, runs on a slow chip with a
// slow GPU: the glass blur, the page morph (a view transition snapshots the whole screen) and a 1920-wide backdrop
// decoded on every remote press make it lag there while a computer doesn't notice. Pure (tested in
// test/device-rules.test.js); app.js reads the browser and paints html[data-device="tv"].

// TV platforms and boxes by what their browsers say about themselves (Google TV and Chromecast, Android TV sets and
// boxes, Fire TV's AFT… models, Samsung Tizen, LG webOS, Hisense VIDAA, HbbTV sets and other "Smart TV" browsers), and
// the Atomix TV launcher's own web view (AtomixLauncher/…), whose TV model name says nothing about being a TV.
const TV_UA = /AtomixLauncher\/|Android TV|Google ?TV|Chromecast|CrKey|SMART-?TV|SmartTV|Tizen|Web0S|webOS\.TV|NetCast|HbbTV|BRAVIA|\bAFT[A-Z0-9]{1,6}\b|VIDAA|Opera TV|Roku|AQUOS|Viera|PhilipsTV|MIBOX|Mi ?Box|\bTV Safari\b/i;

/**
 * env: { userAgent, noPointer (matchMedia('(any-pointer: none)')), touchPoints (navigator.maxTouchPoints) }.
 * A TV by its browser's name, or a screen with no mouse and no touch at all (a remote is all there is: an Android box
 * whose name says nothing).
 */
export function isTvDevice({ userAgent = '', noPointer = false, touchPoints = 0 } = {}) {
  if (TV_UA.test(String(userAgent))) return true;
  return Boolean(noPointer) && !(Number(touchPoints) > 0);
}

/** A full-screen backdrop is dimmed behind the page, so a TV is asked for at most a 1280-wide copy (under half the
 * pixels of 1920 to fetch, decode and hold); other screens get their own width in device pixels. */
export const TV_BACKDROP_MAX = 1280;
export function backdropWidth({ width, dpr, tv }) {
  const px = Math.round(Number(width) * (Number(dpr) || 1));
  return tv ? Math.min(px, TV_BACKDROP_MAX) : px;
}
