// Joy-Con racket (round 8): a Nintendo Switch Joy-Con paired to the computer over Bluetooth is the
// racket. Chrome and Edge reach it through WebHID: its gyroscope and accelerometer give the swing
// (input/padMotion.js createSwingDetector), and its rumble motor answers when the ball is hit.
//
// The wire format (subcommands, the 0x30 input report, the rumble encoding) follows the community
// documentation of the Joy-Con protocol; encodeRumble is ported from joy-con-webhid
// (https://github.com/tomayac/joy-con-webhid, Apache-2.0).
//
// Round 9: the stick is tracked all the time, not only when it is swung. Its orientation
// (input/racketPose.js) is sent as 'aim' events, so the arm on screen follows the player's; the
// path of a swing aims the ball; the thumb stick moves the player; pressing the thumb stick
// re-centres. A second Joy-Con in the other hand adds its thumb stick.
//
// Pure: parseImu, parseButtons, parseStick, createStickReader, encodeRumble, createHandleFrame
// (tests/joycon.test.mjs). Browser: createJoyConRacket.
import { createSwingDetector, swingEvent } from './padMotion.js';
import { describeSwing } from './swipe.js';
import { createRacketAim } from './racketPose.js';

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
  /** Thumb stick: travel (raw 12-bit units) from its centre to full tilt, and the dead zone (0..1). */
  stickRange: 1300,
  stickDead: 0.18,
  /** A second stick takes the racket over only after the first has not swung for this long (ms). */
  handoverMs: 6000,
  /**
   * Head speed of a swing (swingHeadSpeed). A stick turns about the wrist far more freely than a
   * racket, so how fast it turns says little about how hard it was swung; how fast the hand itself
   * travels does. The hand's speed is the pull along the arc over the turning rate (a = w v), the
   * head adds the turn times the racket beyond the hand (headLen m), of which a 50 g stick's free
   * flick counts for wristShare. armGain makes up for the part of the pull that gravity hides.
   * The accelerometer stops at accelClip g: past it the hand is taken to swing on an arc of at
   * least clipArc m.
   */
  headLen: 0.36, wristShare: 0.55, armGain: 1.1, accelClip: 7.8, clipArc: 0.6,
  /** Head speed (m/s) of the softest and of a full stroke (effort 0.1 .. 1). */
  softHead: 3.5, fullHead: 17,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = (v) => Math.hypot(v[0], v[1], v[2]);

/**
 * The racket head's speed (m/s) in a swing, from the IMU frames around its peak.
 * @param {Array<{ t: number, a: number[], w: number[] }>} frames acceleration (g), angular velocity (deg/s)
 * @param {number} tPeak time of the swing's peak (same clock as frames[].t, ms)
 * @param {{ scale?: number }} [o] scale: the player's own trim of the pace (?pace=)
 * @returns {{ head: number, hand: number, turn: number, clipped: boolean }|null} m/s, m/s, rad/s
 */
export function swingHeadSpeed(frames, tPeak, { scale = 1 } = {}) {
  const near = frames.filter((f) => Math.abs(f.t - tPeak) <= 12);
  if (!near.length) return null;
  let w = 0, a = 0, clipped = false;
  for (const f of near) {
    w += hyp(f.w);
    const g = hyp(f.a);
    a += Math.sqrt(Math.max(0, g * g - 1)); // the pull along the arc, gravity's share taken out
    if (f.a.some((x) => Math.abs(x) >= JOYCON.accelClip)) clipped = true;
  }
  const turn = ((w / near.length) * Math.PI) / 180;
  if (!(turn > 1)) return null;
  let hand = (((a / near.length) * 9.81) / turn) * JOYCON.armGain;
  if (clipped) hand = Math.max(hand, turn * JOYCON.clipArc);
  const head = (hand + turn * JOYCON.headLen * JOYCON.wristShare) * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  return { head: Math.min(32, head), hand, turn, clipped };
}

/** Effort 0.1 .. 1 of a swing's head speed (m/s). */
export function effortOfHead(v) {
  if (!Number.isFinite(v)) return 0.1;
  return clamp(0.1 + 0.9 * ((v - JOYCON.softHead) / (JOYCON.fullHead - JOYCON.softHead)), 0.1, 1);
}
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

/**
 * Buttons of a 0x30 report: { action: any face, shoulder or side button down, pause: plus or minus
 * down, stick: the thumb stick pressed in }.
 */
export function parseButtons(view) {
  if (!view || view.byteLength < 5) return { action: false, pause: false, stick: false };
  const right = view.getUint8(2), shared = view.getUint8(3), left = view.getUint8(4);
  return { action: (right | left) !== 0, pause: (shared & 0x03) !== 0, stick: (shared & 0x0c) !== 0 };
}

/**
 * The thumb stick of a 0x30 report, raw 12-bit { x, y } (x grows to the right, y toward the
 * shoulder buttons), or null. The right Joy-Con's stick is the report's second one.
 */
export function parseStick(view, productId = JOYCON.productIds[0]) {
  const o = productId === 0x2007 ? 8 : 5;
  if (!view || view.byteLength < o + 3) return null;
  const b0 = view.getUint8(o), b1 = view.getUint8(o + 1), b2 = view.getUint8(o + 2);
  const x = b0 | ((b1 & 0x0f) << 8), y = (b1 >> 4) | (b2 << 4);
  return x === 0 && y === 0 ? null : { x, y };
}

/**
 * Raw stick readings -> { x, y } in -1 .. 1 (y + = toward the shoulder buttons = forward). The
 * centre is where the stick rests in its first readings; a dead zone keeps a resting thumb quiet.
 */
export function createStickReader({ range = JOYCON.stickRange, dead = JOYCON.stickDead, settle = 6 } = {}) {
  let n = 0, cx = 0, cy = 0;
  return {
    push(raw) {
      if (!raw) return { x: 0, y: 0 };
      if (n < settle) {
        cx += raw.x; cy += raw.y; n++;
        if (n === settle) { cx /= settle; cy /= settle; }
        return { x: 0, y: 0 };
      }
      const dx = (raw.x - cx) / range, dy = (raw.y - cy) / range, m = Math.hypot(dx, dy);
      if (m < dead) return { x: 0, y: 0 };
      const k = Math.min(1, (m - dead) / (1 - dead)) / m;
      return { x: dx * k, y: dy * k };
    },
    reset() { n = 0; cx = cy = 0; },
  };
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

/**
 * What the hand feels when the ball is struck ('player:hit' { effort, kmh, shot }): pulses for the
 * rumble motor. A ball off the middle of the strings is a short bright crack and a small ring
 * after it, harder with pace; one off the frame is a dull, longer buzz that rattles.
 * @returns {{amp:number, ms:number, lowHz:number, highHz:number, gap?:number}[]}
 */
export function hitRumble(p) {
  const e = p && Number.isFinite(p.effort) ? clamp(p.effort, 0, 1) : 0.6;
  const th = p && p.shot && p.shot.timingHit;
  const q = th && Number.isFinite(th.quality) ? clamp(th.quality, 0, 1) : 0.8;
  const kmh = p && Number.isFinite(p.kmh) ? p.kmh : 40 + 60 * e;
  const power = clamp(Math.max(e * 0.8, (kmh - 25) / 95), 0, 1);
  if (q < 0.45) {
    return [
      { amp: 0.4 + 0.35 * power, ms: 70, lowHz: 70, highHz: 120, gap: 25 },
      { amp: 0.25 + 0.25 * power, ms: 90, lowHz: 55, highHz: 100 },
    ];
  }
  const clean = clamp((q - 0.45) / 0.45, 0, 1);
  return [
    { amp: 0.4 + 0.6 * power, ms: Math.round(28 + 30 * power), lowHz: 170 + 60 * clean, highHz: 340 + 160 * clean, gap: 8 },
    { amp: 0.12 + 0.22 * power, ms: Math.round(40 + 50 * power), lowHz: 120, highHz: 250 },
  ];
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
const vec = (a) => ({ x: a[0], y: a[1], z: a[2] });

/**
 * @param {{ onEvent: (e: object) => void, isServing?: () => boolean, onState?: (s: object) => void,
 *   flipUp?: boolean, flipSide?: boolean }} o
 *   onEvent receives swipe-style events for app/mobile.js inject: swing, tap, pause, stick
 *   ({ x, y, active }), aim ({ axis, normal } in court axes, about 66 times a second) and
 *   recenter (the thumb stick pressed in: main.js re-centres where the player stands too).
 */
export function createJoyConRacket({ onEvent, isServing = () => false, onState = () => {}, flipUp = false, flipSide = false, paceScale = 1 } = {}) {
  const hid = globalThis.navigator && navigator.hid;
  const stats = { connected: false, name: null, swings: 0, lastPeak: 0, reports: 0, sticks: 0, aim: null, stick: { x: 0, y: 0 } };
  const units = []; // one per connected stick
  let racket = null; // the unit that is swung
  let lastSwingAt = -Infinity, rumbleTimer = null;
  const sent = { x: 0, y: 0, active: false };
  const filters = JOYCON.productIds.map((productId) => ({ vendorId: JOYCON.vendorId, productId }));
  const isOurs = (d) => d && d.vendorId === JOYCON.vendorId && JOYCON.productIds.includes(d.productId);

  function sendStick(now) {
    let x = 0, y = 0;
    for (const u of units) { x += u.tilt.x; y += u.tilt.y; }
    x = clamp(x, -1, 1); y = clamp(y, -1, 1);
    const active = x !== 0 || y !== 0;
    if (active === sent.active && Math.abs(x - sent.x) < 0.02 && Math.abs(y - sent.y) < 0.02) return;
    sent.x = x; sent.y = y; sent.active = active;
    stats.stick = { x, y };
    const h = globalThis.innerHeight || 600;
    onEvent({ type: 'stick', id: 'joycon', x, y, active, ox: 96, oy: h - 130, t: now });
  }

  function onReport(u, e) {
    if (e.reportId !== 0x30) return;
    stats.reports++;
    const now = performance.now();
    const frames = parseImu(e.data);
    const dt = u.lastReport ? Math.min(0.05, (now - u.lastReport) / 1000) / Math.max(1, frames.length) : JOYCON.frameMs / 1000;
    u.lastReport = now;
    frames.forEach((f, i) => {
      const t = now - (frames.length - 1 - i) * JOYCON.frameMs;
      u.frame.update(f.a, f.w, dt);
      const dir = u.aim.update(f.a, f.w, dt);
      (u.recent || (u.recent = [])).push({ t, a: f.a, w: f.w });
      if (u.recent.length > 160) u.recent.splice(0, 40);
      const sw = u.det.push({ t, rx: f.w[0], ry: f.w[1], rz: f.w[2], dir });
      if (!sw) return;
      // How hard it was swung: the hand's own travel, not just how fast the stick turned.
      const hs = swingHeadSpeed(u.recent, sw.tPeak, { scale: paceScale });
      if (hs) {
        sw.effort = effortOfHead(hs.head);
        if (sw.real) sw.real.speed = hs.head;
        stats.lastHead = Math.round(hs.head * 10) / 10;
        stats.lastHand = Math.round(hs.hand * 10) / 10;
      }
      // Which end is the head: in a swing the stick's own pull shows it (createHandleFrame).
      const hx = u.frame.handle ? u.frame.handle[0] : 0;
      if (Math.abs(hx) > 0.6) {
        u.vote = clamp(u.vote + Math.sign(hx), -3, 3);
        if (u.vote <= -2) u.aim.setHeadSign(-1);
        else if (u.vote >= 0) u.aim.setHeadSign(1);
      }
      // The stick in the other hand (moving the player) does not swing the racket.
      if (u !== racket && now - lastSwingAt < JOYCON.handoverMs) return;
      racket = u;
      lastSwingAt = now;
      stats.swings++;
      stats.lastPeak = Math.round(sw.peak);
      if (isServing()) onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'joycon' });
      else onEvent(swingEvent(sw, sw.tPeak - JOYCON.latencyMs, describeSwing));
    });
    if (u === racket && u.aim.pose.ready) {
      stats.aim = u.aim.pose;
      onEvent({ type: 'aim', id: 'joycon', t: now, axis: vec(u.aim.pose.axis), normal: vec(u.aim.pose.normal), roll: u.aim.pose.roll });
    }
    const b = parseButtons(e.data);
    if (b.action && !u.buttons.action) onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'joycon' });
    if (b.pause && !u.buttons.pause) onEvent({ type: 'pause', t: now });
    if (b.stick && !u.buttons.stick) {
      u.aim.recenter();
      onEvent({ type: 'recenter', id: 'joycon', t: now });
      rumbleOn(u, 0.25, 50);
    }
    u.buttons = b;
    u.tilt = u.stick.push(parseStick(e.data, u.device.productId));
    sendStick(now);
  }

  async function send(u, id, data) {
    if (!u || !u.device || !u.device.opened) return;
    try { await u.device.sendReport(id, data); } catch { /* the stick went to sleep */ }
  }
  function rumbleOn(u, amp, ms, lowHz = 160, highHz = 320) {
    if (!u) return;
    clearTimeout(rumbleTimer);
    send(u, 0x10, encodeRumble(lowHz, highHz, amp, u.packet++));
    rumbleTimer = setTimeout(() => send(u, 0x10, encodeRumble(lowHz, highHz, 0, u.packet++)), ms);
  }
  const rumble = (amp, ms, lowHz, highHz) => rumbleOn(racket || units[0], amp, ms, lowHz, highHz);
  /** Pulses one after another: [{ amp, ms, lowHz, highHz, gap }] (hitRumble). */
  let seqTimer = null;
  function rumbleSeq(pulses) {
    clearTimeout(seqTimer);
    let i = 0;
    const next = () => {
      const p = pulses[i++];
      if (!p) return;
      rumble(p.amp, p.ms, p.lowHz, p.highHz);
      if (i < pulses.length) seqTimer = setTimeout(next, p.ms + (p.gap || 0));
    };
    next();
  }

  function state(extra = {}) {
    stats.connected = units.length > 0;
    stats.sticks = units.length;
    stats.name = racket ? racket.name : null;
    onState({ connected: stats.connected, name: stats.name, sticks: units.length, ...extra });
  }

  async function open(d) {
    if (!d || units.some((u) => u.device === d)) return false;
    const u = {
      device: d, name: d.productName || 'Joy-Con', packet: 0, lastReport: 0, vote: 0,
      det: createSwingDetector(), frame: createHandleFrame(), aim: createRacketAim({ flipUp, flipSide }), stick: createStickReader(),
      buttons: { action: false, pause: false, stick: false }, tilt: { x: 0, y: 0 }, listener: null,
    };
    try {
      if (!d.opened) await d.open();
      u.listener = (e) => onReport(u, e);
      d.addEventListener('inputreport', u.listener);
      units.push(u);
      if (!racket) racket = u;
      // Gyroscope on, vibration on, then the full 60 Hz report with the motion data.
      await send(u, 0x01, subcommand(0x40, 0x01, u.packet++));
      await wait(60);
      await send(u, 0x01, subcommand(0x48, 0x01, u.packet++));
      await wait(60);
      await send(u, 0x01, subcommand(0x03, 0x30, u.packet++));
      state();
      setTimeout(() => rumbleOn(u, 0.5, 120), 250);
      return true;
    } catch {
      close(d);
      state({ error: 'open' });
      return false;
    }
  }
  function close(d) {
    const i = units.findIndex((u) => u.device === d);
    if (i < 0) return false;
    const [u] = units.splice(i, 1);
    if (u.listener) d.removeEventListener('inputreport', u.listener);
    if (racket === u) { racket = units[0] || null; lastSwingAt = -Infinity; }
    sendStick(performance.now());
    return true;
  }
  if (hid) {
    hid.addEventListener('disconnect', (e) => { if (close(e.device)) state(); });
    hid.addEventListener('connect', (e) => { if (isOurs(e.device)) open(e.device); });
  }

  return {
    supported: !!hid,
    stats,
    get connected() { return stats.connected; },
    /** From a click: the browser's device chooser, then the stick is set up. Again for a second stick. */
    async connect() {
      if (!hid) return false;
      try {
        const list = await hid.requestDevice({ filters });
        let ok = false;
        for (const d of list) ok = (await open(d)) || ok;
        return ok;
      } catch { return false; }
    },
    /** Sticks this page was allowed before (and that are awake) connect without a click. */
    async reconnect() {
      if (!hid) return false;
      try {
        const list = await hid.getDevices();
        let ok = false;
        for (const d of list.filter(isOurs)) ok = (await open(d)) || ok;
        return ok;
      } catch { return false; }
    },
    /** The racket points at the screen now (also: press the thumb stick in). */
    recenter() { if (racket) racket.aim.recenter(); },
    hit(p) { rumbleSeq(hitRumble(p)); },
    miss() { rumble(0.15, 40, 80, 160); },
    point(won) {
      if (!won) { rumble(0.3, 160, 60, 120); return; }
      rumble(0.55, 70);
      setTimeout(() => rumble(0.75, 110, 200, 400), 150);
    },
  };
}
