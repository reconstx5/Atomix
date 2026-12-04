// v0.32: which screens are TVs (public/js/device-rules.js, pure). A TV's browser or a launcher's WebView runs on a slow
// chip, so Atomix leaves out its costliest effects there (glass blur, page morphs, the largest backdrops).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTvDevice, backdropWidth } from '../public/js/device-rules.js';

const TVS = {
  'Google TV (Chromecast)': 'Mozilla/5.0 (Linux; Android 12; Chromecast Build/STTE.230319.008; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36',
  'Android TV (Sony)': 'Mozilla/5.0 (Linux; Android 10; BRAVIA 4K UR2 Build/QTG3.200305.006.S292; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Safari/537.36',
  'Android TV (Shield)': 'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.0.0 Safari/537.36',
  'Fire TV': 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.5845.114 Mobile Safari/537.36',
  'Samsung (Tizen)': 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
  'LG (webOS)': 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager',
  'Hisense (VIDAA)': 'Mozilla/5.0 (Linux; VIDAA 6.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/77.0.3865.120 Safari/537.36',
  'Atomix TV launcher (VEON, Android TV 11)': 'Mozilla/5.0 (Linux; Android 11; VEON 4K Build/RTT2.220118.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 AtomixLauncher/1',
  'Xiaomi Mi Box': 'Mozilla/5.0 (Linux; Android 9; MIBOX4 Build/PI; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.0.0 Safari/537.36',
};
const NOT_TVS = {
  'Windows Chrome': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Android phone': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  'iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  'Fire tablet': 'Mozilla/5.0 (Linux; Android 11; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/131.1.1 like Chrome/131.0.0.0 Safari/537.36',
  'Mac Safari': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
};

for (const [name, userAgent] of Object.entries(TVS)) {
  test(`a TV by its browser: ${name}`, () => assert.equal(isTvDevice({ userAgent, noPointer: false, touchPoints: 0 }), true));
}
for (const [name, userAgent] of Object.entries(NOT_TVS)) {
  test(`not a TV: ${name}`, () => assert.equal(isTvDevice({ userAgent, noPointer: false, touchPoints: name === 'Windows Chrome' || name === 'Mac Safari' ? 0 : 5 }), false));
}

test('no mouse and no touch screen: a remote is all there is, so a TV (an unknown box)', () => {
  const box = 'Mozilla/5.0 (Linux; Android 9; X96Max_Plus Build/PPR1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.0.0 Safari/537.36';
  assert.equal(isTvDevice({ userAgent: box, noPointer: true, touchPoints: 0 }), true);
});
test('no pointer but a touch screen is not a TV', () => assert.equal(isTvDevice({ userAgent: NOT_TVS['Android phone'], noPointer: true, touchPoints: 5 }), false));
test('nothing known is not a TV', () => {
  assert.equal(isTvDevice(), false);
  assert.equal(isTvDevice({}), false);
});

test('backdrops: a TV gets at most a 1280-wide copy; other screens their own width', () => {
  assert.equal(backdropWidth({ width: 960, dpr: 2, tv: true }), 1280);
  assert.equal(backdropWidth({ width: 1920, dpr: 1, tv: true }), 1280);
  assert.equal(backdropWidth({ width: 640, dpr: 1, tv: true }), 640);
  assert.equal(backdropWidth({ width: 960, dpr: 2, tv: false }), 1920);
  assert.equal(backdropWidth({ width: 1366, dpr: 1, tv: false }), 1366);
  assert.equal(backdropWidth({ width: 1366, dpr: undefined, tv: false }), 1366);
});
