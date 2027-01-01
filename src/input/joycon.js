// Joy-Con racket (round 8): a Nintendo Switch Joy-Con paired to the computer over Bluetooth is the
// racket. Chrome and Edge reach it through WebHID: its gyroscope and accelerometer give the swing
// (input/padMotion.js createSwingDetector), and its rumble motor answers when the ball is hit.
//
// The wire format (subcommands, the 0x30 input report, the rumble encoding) follows the community
// documentation of the Joy-Con protocol; encodeRumble is ported from joy-con-webhid
// (https://github.com/tomayac/joy-con-webhid, Apache-2.0).
//
// Pure: parseImu, parseButtons, encodeRumble, createHandleFrame (tests/joycon.test.mjs).
// Browser: createJoyConRacket.
import { createSwingDetector, swingEvent } from './padMotion.js';
import { describeSwing } from './swipe.js';

export const JOYCON = Object.freeze({
  vendorId: 0x057e,
  /** Joy-Con (L), Joy-Con (R), Pro Controller. */
  productIds: [0x2006, 0x2007, 0x2009],
  /** Scales of the raw 16-bit IMU values: g per LSB, degrees per second per LSB. */
  accelScale: 0.000244,
  gyroScale: 0.06103,
  /** Spacing (ms) of the three IMU frames in one input report. */
  frameMs: 5,
  /** Latency (ms) assumed between the stick and the page (Bluetooth and the browser). */
  latencyMs: 24,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = (v) => Math.hypot(v[0], v[1], v[2]);
const unit = (v) => { const n = hyp(v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The three IMU frames of a 0x30 input report (DataView without the report id).
 * @returns {Array<{ a: number[], w: number[] }>} acceleration (g) and angular velocity (deg/s), device axes
 */
export function parseImu(view) {
  const out = [];
  if (!view || view.byteLength < 48) return out;
  for (let f = 0; f < 3; f++) {
    const o = 12 + f * 12;
    out.push({
      a: [0, 2, 4].map((k) => view.getInt16(o + k, true) * JOYCON.accelScale),
      w: [6, 8, 10].map((k) => view.getInt16(o + k, true) * JOYCON.gyroScale),
    });
  }
  return out;
}

/** Buttons of a 0x30 report: { action: any face, shoulder or side button down, pause: plus or minus down }. */
export function parseButtons(view) {
  if (!view || view.byteLength < 5) return { action: false, pause: false };
  const right = view.getUint8(2), shared = view.getUint8(3), left = view.getUint8(4);
  return { action: (right | left) !== 0, pause: (shared & 0x03) !== 0 };
}

/**
 * The 9 bytes of a rumble output report (id 0x10): packet number, then the same four bytes for the
 * left and the right motor. amplitude 0 is silence.
 */
export function encodeRumble(lowHz, highHz, amplitude, packet = 0) {
  const s = new Uint8Array(9);
  s[0] = packet & 0x0f;
  let lf = clamp(lowHz, 40.875885, 626.286133), hf = clamp(highHz, 81.75177, 1252.572266);
  hf = (Math.round(32 * Math.log2(hf * 0.1)) - 0x60) * 4;
  lf = Math.round(32 * Math.log2(lf * 0.1)) - 0x40;
  const amp = clamp(Number.isFinite(amplitude) ? amplitude : 0, 0, 1);
  let hfAmp;
  if (amp === 0) hfAmp = 0;
  else if (amp < 0.117) hfAmp = (Math.log2(amp * 1000) * 32 - 0x60) / (5 - amp ** 2) - 1;
  else if (amp < 0.23) hfAmp = Math.log2(amp * 1000) * 32 - 0x60 - 0x5c;
  else hfAmp = (Math.log2(amp * 1000) * 32 - 0x60) * 2 - 0xf6;
  let lfAmp = Math.round(hfAmp) * 0.5;
  const parity = lfAmp % 2;
  if (parity > 0) --lfAmp;
  lfAmp >>= 1;
  lfAmp += 0x40;
  if (parity > 0) lfAmp |= 0x8000;
  s[1] = hf & 0xff;
  s[2] = hfAmp + ((hf >>> 8) & 0xff);
  s[3] = lf + ((lfAmp >>> 8) & 0xff);
  s[4] += lfAmp & 0xff;
  for (let i = 0; i < 4; i++) s[5 + i] = s[1 + i];
  return s;
}

/** An output report 0x01 (rumble kept neutral) carrying a subcommand. */
export function subcommand(id, arg, packet = 0) {
  return new Uint8Array([packet & 0x0f, 0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40, id, arg]);
}

/**
 * Which way is up and which way the handle points, in the stick's own axes, whatever the grip.
 * - Up: the accelerometer at rest reads gravity's reaction; between rests the gyroscope carries
 *   that direction along.
 * - Handle: in a swing the accelerometer is dominated by the pull toward the pivot (wrist, elbow,
 *   shoulder), so the stick lies opposite that pull, away from the pivot.
 * update(a, w, dt) -> { upness, dirX: 0 }: how much of the head's motion (w x handle) goes up.
 */
export function createHandleFrame() {
  let up = null, handle = null;
  return {
    get up() { return up; },
    get handle() { return handle; },
    update(a, w, dt) {
      const rate = hyp(w), g = hyp(a);
      if (up && dt > 0) {
        const c = cross(w, up), k = (Math.PI / 180) * dt;
        up = unit([up[0] - c[0] * k, up[1] - c[1] * k, up[2] - c[2] * k]);
      }
      if (rate < 50 && Math.abs(g - 1) < 0.12) {
        const n = unit(a);
        up = up ? unit([up[0] + (n[0] - up[0]) * 0.1, up[1] + (n[1] - up[1]) * 0.1, up[2] + (n[2] - up[2]) * 0.1]) : n;
      }
      if (rate > 240 && g > 2.2) {
        const n = unit([-a[0], -a[1], -a[2]]);
        handle = handle ? unit([handle[0] + (n[0] - handle[0]) * 0.5, handle[1] + (n[1] - handle[1]) * 0.5, handle[2] + (n[2] - handle[2]) * 0.5]) : n;
      }
      if (!up || !handle) return { upness: 0, dirX: 0 };
      const v = cross(w, handle), sp = hyp(v);
      return { upness: sp > 1e-6 ? clamp(dot(v, up) / sp, -1, 1) : 0, dirX: 0 };
    },
    reset() { up = null; handle = null; },
  };
}

// ---------------------------------------------------------------------------------------------
// Browser

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ onEvent: (e: object) => void, isServing?: () => boolean, onState?: (s: object) => void }} o
 *   onEvent receives swipe-style events (swing, tap, pause) for app/mobile.js inject.
 */
export function createJoyConRacket({ onEvent, isServing = () => false, onState = () => {} } = {}) {
  const hid = globalThis.navigator && navigator.hid;
  const det = createSwingDetector();
  const frame = createHandleFrame();
  const stats = { connected: false, name: null, swings: 0, lastPeak: 0, reports: 0 };
  let device = null, packet = 0, lastButtons = { action: false, pause: false }, lastReport = 0, rumbleTimer = null;
  const filters = JOYCON.productIds.map((productId) => ({ vendorId: JOYCON.vendorId, productId }));

  function onReport(e) {
    if (e.reportId !== 0x30) return;
    stats.reports++;
    const now = performance.now();
    const frames = parseImu(e.data);
    const dt = lastReport ? Math.min(0.05, (now - lastReport) / 1000) / Math.max(1, frames.length) : JOYCON.frameMs / 1000;
    lastReport = now;
    frames.forEach((f, i) => {
      const t = now - (frames.length - 1 - i) * JOYCON.frameMs;
      const dir = frame.update(f.a, f.w, dt);
      const sw = det.push({ t, rx: f.w[0], ry: f.w[1], rz: f.w[2], dir });
      if (!sw) return;
      stats.swings++;
      stats.lastPeak = Math.round(sw.peak);
      if (isServing()) onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'joycon' });
      else onEvent(swingEvent(sw, sw.tPeak - JOYCON.latencyMs, describeSwing));
    });
    const b = parseButtons(e.data);
    if (b.action && !lastButtons.action) onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'joycon' });
    if (b.pause && !lastButtons.pause) onEvent({ type: 'pause', t: now });
    lastButtons = b;
  }

  async function send(id, data) {
    if (!device || !device.opened) return;
    try { await device.sendReport(id, data); } catch { /* the stick went to sleep */ }
  }
  function rumble(amp, ms, lowHz = 160, highHz = 320) {
    clearTimeout(rumbleTimer);
    send(0x10, encodeRumble(lowHz, highHz, amp, packet++));
    rumbleTimer = setTimeout(() => send(0x10, encodeRumble(lowHz, highHz, 0, packet++)), ms);
  }

  async function open(d) {
    if (!d) return false;
    try {
      if (!d.opened) await d.open();
      device = d;
      d.addEventListener('inputreport', onReport);
      // Gyroscope on, vibration on, then the full 60 Hz report with the motion data.
      await send(0x01, subcommand(0x40, 0x01, packet++));
      await wait(60);
      await send(0x01, subcommand(0x48, 0x01, packet++));
      await wait(60);
      await send(0x01, subcommand(0x03, 0x30, packet++));
      stats.connected = true;
      stats.name = d.productName || 'Joy-Con';
      det.reset();
      frame.reset();
      onState({ connected: true, name: stats.name });
      setTimeout(() => rumble(0.5, 120), 250);
      return true;
    } catch {
      onState({ connected: false, error: 'open' });
      return false;
    }
  }
  if (hid) {
    hid.addEventListener('disconnect', (e) => {
      if (e.device !== device) return;
      stats.connected = false;
      device = null;
      onState({ connected: false });
    });
    hid.addEventListener('connect', (e) => { if (!device) open(e.device); });
  }

  return {
    supported: !!hid,
    stats,
    get connected() { return stats.connected; },
    /** From a click: the browser's device chooser, then the stick is set up. */
    async connect() {
      if (!hid) return false;
      try {
        const [d] = await hid.requestDevice({ filters });
        return open(d);
      } catch { return false; }
    },
    /** A stick this page was allowed before (and that is awake) connects without a click. */
    async reconnect() {
      if (!hid) return false;
      try {
        const list = await hid.getDevices();
        const d = list.find((x) => x.vendorId === JOYCON.vendorId && JOYCON.productIds.includes(x.productId));
        return d ? open(d) : false;
      } catch { return false; }
    },
    hit(p) { const e = p && Number.isFinite(p.effort) ? clamp(p.effort, 0, 1) : 0.6; rumble(0.35 + 0.6 * e, 60 + 70 * e); },
    miss() { rumble(0.15, 40, 80, 160); },
    point(won) {
      if (!won) { rumble(0.3, 160, 60, 120); return; }
      rumble(0.55, 70);
      setTimeout(() => rumble(0.75, 110, 200, 400), 150);
    },
  };
}
