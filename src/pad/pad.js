// The phone side of the phone racket (pad.html): asks for motion access, pairs with the game on
// the Mac over a WebRTC data channel (PeerJS; its public broker only introduces the two devices),
// streams swings (input/padMotion.js) and buzzes when the game says the ball was hit.
import { createSwingDetector, orientationMatrix } from '../input/padMotion.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const say = (html) => { statusEl.innerHTML = html; };
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const PAD_PREFIX = 'vibora-pad-';

const codeEl = $('code');
const fromUrl = (location.hash.replace(/^#/, '') || new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
if (fromUrl) {
  codeEl.value = fromUrl;
  say('Point the top of the phone at your Mac, then tap <b>START</b>.');
}

// ---- haptics -------------------------------------------------------------------------------
// Android: the Vibration API. iPhone: Safari has none; toggling a hidden switch control ticks the
// Taptic Engine on the iOS versions that allow it, and a low thump from the speaker stands in
// where it does not.
let actx = null;
function thump(strength = 0.6) {
  if (!actx) return;
  try {
    const t = actx.currentTime;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.min(1, 0.35 + strength * 0.65), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(actx.destination);
    o.start(t);
    o.stop(t + 0.16);
  } catch { /* no audio: the buzz still runs */ }
}
function tick(times = 1) {
  const label = $('hz');
  let n = 0;
  const go = () => {
    try { label.click(); } catch { /* ignore */ }
    if (++n < times) setTimeout(go, 38);
  };
  go();
}
function buzz(strength = 0.6, pattern = null) {
  if (typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(pattern || Math.round(18 + strength * 42)); } catch { /* ignore */ }
  } else tick(strength > 0.75 ? 3 : strength > 0.4 ? 2 : 1);
  thump(strength);
}

// ---- motion --------------------------------------------------------------------------------
const det = createSwingDetector();
let matrix = null;
let rateScale = 1; // some browsers report rad/s
let scaleVotes = 0;
let conn = null;
let peer = null;
let wake = null;

function onOrientation(e) {
  if (e.beta === null || e.gamma === null) return;
  matrix = orientationMatrix(e.alpha || 0, e.beta, e.gamma);
}
function onMotion(e) {
  const r = e.rotationRate;
  if (!r) return;
  let rx = (r.beta || 0) * rateScale, ry = (r.gamma || 0) * rateScale, rz = (r.alpha || 0) * rateScale;
  // Units: a hard shake with a "slow" rotation means the browser reports radians per second.
  const a = e.acceleration;
  if (rateScale === 1 && a && Math.hypot(a.x || 0, a.y || 0, a.z || 0) > 18 && Math.hypot(rx, ry, rz) < 25) {
    if (++scaleVotes >= 3) rateScale = 180 / Math.PI;
  }
  const t = performance.now();
  const sw = det.push({ t, rx, ry, rz, m: matrix });
  if (!sw) return;
  showSwing(sw);
  if (conn && conn.open) conn.send({ t: 'swing', effort: sw.effort, upness: sw.upness, dirX: sw.dirX, peak: Math.round(sw.peak), ago: performance.now() - sw.tPeak });
}

const meter = $('meter'), mtext = $('mtext');
function showSwing(sw) {
  meter.classList.add('flash');
  meter.firstElementChild.style.height = `${Math.round(sw.effort * 100)}%`;
  mtext.innerHTML = `${Math.round(sw.effort * 100)}%<small>${sw.upness > 0.33 ? 'TOPSPIN' : sw.upness < -0.33 ? 'SLICE' : 'FLAT'} · ${Math.round(sw.peak)}°/s</small>`;
  requestAnimationFrame(() => {
    meter.classList.remove('flash');
    meter.firstElementChild.style.height = '0%';
  });
}

function askMotion() {
  // Both requests start inside the tap itself (iPhone only grants them from a user gesture).
  const start = (E) => { try { return E && typeof E.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted'); } catch (err) { return Promise.reject(err); } };
  const pa = start(globalThis.DeviceMotionEvent);
  const pb = start(globalThis.DeviceOrientationEvent).catch(() => 'denied');
  return Promise.all([pa, pb]).then(([a, b]) => granted(a, b));
}
function granted(a, b) {
  if (a !== 'granted') throw new Error('motion');
  addEventListener('devicemotion', onMotion);
  if (b === 'granted') {
    addEventListener('deviceorientation', onOrientation);
  }
}

function recenter() {
  const ok = det.setForward(matrix);
  say(ok ? 'Centered. <b>Swing when the circle closes on the ball.</b>' : 'Connected. Aim follows your timing (no compass reading yet); tap RE-CENTER while pointing at the Mac.');
  if (ok) buzz(0.3);
}

function enterPlay() {
  $('join').classList.add('hide');
  $('play').style.display = 'flex';
  meter.style.display = 'block';
  setTimeout(recenter, 250);
  if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
}
function leavePlay(msg) {
  $('join').classList.remove('hide');
  $('play').style.display = 'none';
  meter.style.display = 'none';
  if (wake) { wake.release().catch(() => {}); wake = null; }
  say(msg);
}

function connect(code) {
  say('Connecting to your Mac…');
  if (peer) { try { peer.destroy(); } catch { /* ignore */ } }
  peer = new globalThis.Peer();
  let opened = false;
  const fail = (why) => { if (!opened) leavePlay(why); };
  peer.on('error', (err) => fail(err && err.type === 'peer-unavailable' ? 'No game with that code. Check the code on your Mac and try again.' : 'Could not connect. Both devices need internet; try again.'));
  peer.on('open', () => {
    conn = peer.connect(PAD_PREFIX + code, { reliable: false, serialization: 'json' });
    const timer = setTimeout(() => fail('No answer from your Mac. Is the QR page still open there?'), 12000);
    conn.on('open', () => {
      opened = true;
      clearTimeout(timer);
      conn.send({ t: 'hello', ios: isIOS, vibrate: typeof navigator.vibrate === 'function' });
      enterPlay();
    });
    conn.on('data', (d) => {
      if (!d || typeof d !== 'object') return;
      if (d.t === 'ping') conn.send({ t: 'pong', id: d.id });
      else if (d.t === 'hit') buzz(Number.isFinite(d.effort) ? 0.35 + d.effort * 0.65 : 0.6);
      else if (d.t === 'miss') buzz(0.15);
      else if (d.t === 'point') buzz(0.8, d.won ? [30, 60, 30, 60, 60] : [120]);
      else if (d.t === 'say' && typeof d.text === 'string') say(d.text.replace(/[<>&]/g, ''));
    });
    conn.on('close', () => { opened = false; leavePlay('Disconnected. Tap START to pair again.'); });
  });
}

$('start').addEventListener('click', async () => {
  const code = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) { say('Type the code shown on your Mac.'); return; }
  const motion = askMotion(); // first, while the tap still counts as a user gesture
  motion.catch(() => {});
  try {
    actx = actx || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume().catch(() => {});
  } catch { actx = null; }
  try {
    await motion;
  } catch {
    say('Motion access is needed to swing. On iPhone: allow <b>Motion &amp; Orientation</b> when asked (Settings › Safari if it was denied).');
    return;
  }
  connect(code);
});
$('serve').addEventListener('click', () => { if (conn && conn.open) conn.send({ t: 'tap' }); buzz(0.2); });
$('pause').addEventListener('click', () => { if (conn && conn.open) conn.send({ t: 'pause' }); });
$('recenter').addEventListener('click', recenter);
$('buzz').addEventListener('click', () => buzz(0.9));
$('quit').addEventListener('click', () => { try { conn && conn.close(); } catch { /* ignore */ } leavePlay('Disconnected. Tap START to pair again.'); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('play').style.display === 'flex' && navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
});
