import { swingHeadSpeed, effortOfHead } from '../src/input/joycon.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOYCON, parseImu, parseButtons, parseStick, createStickReader, encodeRumble, subcommand, createHandleFrame } from '../src/input/joycon.js';
import { createSwingDetector } from '../src/input/padMotion.js';
import { isRacketSearch, decideInput } from '../src/app/mobile.js';

function report({ frames = [], buttons = [0, 0, 0] } = {}) {
  const v = new DataView(new ArrayBuffer(48));
  buttons.forEach((b, i) => v.setUint8(2 + i, b));
  frames.forEach((f, i) => {
    const o = 12 + i * 12;
    f.a.forEach((x, k) => v.setInt16(o + k * 2, Math.round(x / JOYCON.accelScale), true));
    f.w.forEach((x, k) => v.setInt16(o + 6 + k * 2, Math.round(x / JOYCON.gyroScale), true));
  });
  return v;
}

test('joy-con: the motion report gives three frames in g and degrees per second', () => {
  const f = { a: [0, 0, 1], w: [100, -200, 300] };
  const out = parseImu(report({ frames: [f, f, { a: [0.5, 0, 0], w: [0, 0, 0] }] }));
  assert.equal(out.length, 3);
  assert.ok(Math.abs(out[0].a[2] - 1) < 0.001 && Math.abs(out[0].w[1] + 200) < 0.1 && Math.abs(out[0].w[2] - 300) < 0.1);
  assert.ok(Math.abs(out[2].a[0] - 0.5) < 0.001);
  assert.deepEqual(parseImu(new DataView(new ArrayBuffer(10))), [], 'a short report has no motion data');
});

test('joy-con: any face or shoulder button serves, plus or minus pauses', () => {
  assert.deepEqual(parseButtons(report()), { action: false, pause: false, stick: false });
  assert.equal(parseButtons(report({ buttons: [0x08, 0, 0] })).action, true, 'A');
  assert.equal(parseButtons(report({ buttons: [0, 0, 0x80] })).action, true, 'ZL');
  assert.deepEqual(parseButtons(report({ buttons: [0, 0x02, 0] })), { action: false, pause: true, stick: false });
  assert.deepEqual(parseButtons(report({ buttons: [0, 0x08, 0] })), { action: false, pause: false, stick: true }, 'the left thumb stick pressed in re-centres, it does not serve');
  assert.equal(parseButtons(report({ buttons: [0, 0x04, 0] })).stick, true, 'the right one too');
});

test('joy-con: the thumb stick is read from the report (left: first stick, right: second) and centred where it rests', () => {
  const rep = (o, x, y) => {
    const v = report();
    v.setUint8(o, x & 0xff);
    v.setUint8(o + 1, ((x >> 8) & 0x0f) | ((y & 0x0f) << 4));
    v.setUint8(o + 2, (y >> 4) & 0xff);
    return v;
  };
  assert.deepEqual(parseStick(rep(5, 2100, 1900), 0x2006), { x: 2100, y: 1900 });
  assert.deepEqual(parseStick(rep(8, 3000, 700), 0x2007), { x: 3000, y: 700 });
  assert.equal(parseStick(rep(5, 2100, 1900), 0x2007), null, 'a right Joy-Con has no first stick');
  assert.equal(parseStick(new DataView(new ArrayBuffer(6))), null);
  const r = createStickReader();
  for (let i = 0; i < 6; i++) assert.deepEqual(r.push({ x: 2100, y: 1900 }), { x: 0, y: 0 });
  assert.deepEqual(r.push({ x: 2150, y: 1880 }), { x: 0, y: 0 }, 'a resting thumb is nothing');
  const f = r.push({ x: 2100, y: 1900 + JOYCON.stickRange });
  assert.ok(f.x === 0 && Math.abs(f.y - 1) < 1e-9, 'toward the shoulder buttons is forward');
  const d = r.push({ x: 2100 - 2000, y: 1900 });
  assert.ok(Math.abs(d.x + 1) < 1e-9 && d.y === 0, 'never past full tilt');
  const h = r.push({ x: 2100 + JOYCON.stickRange * 0.6, y: 1900 });
  assert.ok(h.x > 0.4 && h.x < 0.6);
  assert.deepEqual(r.push(null), { x: 0, y: 0 });
});

test('joy-con: rumble packets are 9 bytes, both motors alike, silent at amplitude 0', () => {
  const on = encodeRumble(160, 320, 0.6, 3), off = encodeRumble(160, 320, 0);
  assert.equal(on.length, 9);
  assert.equal(on[0], 3);
  assert.deepEqual([...on.slice(1, 5)], [...on.slice(5, 9)]);
  assert.deepEqual([...off.slice(1, 5)], [...off.slice(5, 9)]);
  assert.notDeepEqual([...on], [...off]);
  // Reference bytes of the documented neutral packet: amplitude bytes 0x.. 0x40 at rest.
  assert.equal(off[4], 0x40);
  assert.ok(encodeRumble(160, 320, 1)[2] > encodeRumble(160, 320, 0.3)[2], 'stronger is a larger amplitude byte');
  for (const amp of [0.05, 0.15, 0.5, 1, NaN, 7]) assert.equal(encodeRumble(20, 5000, amp).length, 9);
  assert.deepEqual([...subcommand(0x40, 0x01, 2)], [2, 0, 1, 0x40, 0x40, 0, 1, 0x40, 0x40, 0x40, 0x01]);
});

// A stick whose handle is its +y axis, lying level (up = +z), swung about one of its axes: the
// estimator is not told either fact.
function swing(axis, sign, { peak = 900, at = 0.15, width = 0.045 } = {}) {
  const fr = createHandleFrame(), det = createSwingDetector();
  let up = [0, 0, 1];
  const dt = 0.005, out = [];
  for (let i = 0; i < 40; i++) fr.update(up, [0, 0, 0], dt); // at rest first
  for (let t = 0; t < 0.4; t += dt) {
    const rate = sign * peak * Math.exp(-(((t - at) / width) ** 2));
    const w = [0, 0, 0];
    w[axis] = rate;
    // The true up direction in the stick's frame turns against the rotation.
    const k = (Math.PI / 180) * dt, c = [w[1] * up[2] - w[2] * up[1], w[2] * up[0] - w[0] * up[2], w[0] * up[1] - w[1] * up[0]];
    up = [up[0] - c[0] * k, up[1] - c[1] * k, up[2] - c[2] * k];
    const n = Math.hypot(...up); up = up.map((x) => x / n);
    const pull = ((rate * Math.PI) / 180) ** 2 * 0.6 / 9.81; // toward the pivot, in g
    const a = [up[0], up[1] - pull, up[2]];
    const dir = fr.update(a, w, dt);
    const ev = det.push({ t: t * 1000, rx: w[0], ry: w[1], rz: w[2], dir });
    if (ev) out.push(ev);
  }
  return { out, fr };
}

test('joy-con: the grip is worked out from the swing itself (handle and up)', () => {
  const lift = swing(0, 1); // about x: the +y end rises
  assert.equal(lift.out.length, 1);
  assert.ok(lift.fr.handle[1] > 0.9, `handle ${lift.fr.handle}`);
  assert.ok(lift.out[0].upness > 0.5, `lift ${lift.out[0].upness}`);
  const chop = swing(0, -1);
  assert.ok(chop.out[0].upness < -0.5, `chop ${chop.out[0].upness}`);
  const level = swing(2, 1); // about the vertical: a level sweep
  assert.equal(level.out.length, 1);
  assert.ok(Math.abs(level.out[0].upness) < 0.2, `level ${level.out[0].upness}`);
  assert.equal(level.out[0].dirX, 0, 'aim is left to the timing');
  assert.ok(level.out[0].effort > 0.5 && level.out[0].effort < 0.8);
});

test('joy-con: ?joycon=1 and ?pad=1 both boot the racket mode', () => {
  assert.equal(isRacketSearch(new URLSearchParams('?joycon=1')), true);
  assert.equal(isRacketSearch(new URLSearchParams('?pad=1')), true);
  assert.equal(isRacketSearch(new URLSearchParams('?pad=0')), false);
  assert.equal(decideInput({ search: '?joycon=1', device: {} }), 'touch');
  assert.equal(decideInput({ search: '?joycon=1&autopilot=1', device: {} }), null, 'autopilot still wins');
});

// ---- the browser layer against a simulated stick (no browser: navigator.hid and the clock are stand-ins) ----

import { createJoyConRacket } from '../src/input/joycon.js';
import { qmul, qaxis, qrot, qconj, qnorm } from '../src/input/racketPose.js';

/** A Joy-Con lying level, pointing at the screen, that can be turned, swung and have its stick pushed. */
function fakeStick(productId, clock) {
  const D = Math.PI / 180;
  let q = qaxis([0, 1, 0], Math.PI / 2);
  const z = qrot(q, [0, 0, 1]);
  q = qmul(qaxis([0, 0, -1], -Math.atan2(z[0], z[1])), q);
  const right = productId === 0x2007;
  const fix = (v) => (right ? [v[0], -v[1], -v[2]] : v);
  const listeners = [];
  const dev = {
    vendorId: 0x057e, productId, productName: right ? 'Joy-Con (R)' : 'Joy-Con (L)', opened: false, sent: [], tilt: [0, 0], buttons: [0, 0, 0],
    async open() { this.opened = true; },
    async sendReport(id, data) { this.sent.push([id, Array.from(data)]); },
    addEventListener(k, f) { if (k === 'inputreport') listeners.push(f); },
    removeEventListener(k, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    /** Turns with the world angular velocity w (deg/s) for T seconds, a report every 15 ms. */
    turn(w, T) {
      for (let t = 0; t < T - 1e-9; t += 0.015) {
        const v = report({ buttons: this.buttons });
        for (let i = 0; i < 3; i++) {
          const wb = qrot(qconj(q), w), n = Math.hypot(...wb);
          if (n > 1e-9) q = qnorm(qmul(q, qaxis(wb.map((x) => x / n), n * D * 0.005)));
          const g = qrot(qconj(q), [0, 1, 0]);
          // In a swing the stick is pulled toward the hand: along -x here.
          // (the accelerometer reads up to 8 g)
          const a = fix([g[0] - Math.min(8, (n * D) ** 2 * 0.6 / 9.81), g[1], g[2]]), ww = fix(wb), o = 12 + i * 12;
          a.forEach((x, k) => v.setInt16(o + k * 2, Math.round(x / JOYCON.accelScale), true));
          ww.forEach((x, k) => v.setInt16(o + 6 + k * 2, Math.round(x / JOYCON.gyroScale), true));
        }
        const sx = Math.round(2000 + this.tilt[0] * JOYCON.stickRange), sy = Math.round(2100 + this.tilt[1] * JOYCON.stickRange), o = right ? 8 : 5;
        v.setUint8(o, sx & 0xff);
        v.setUint8(o + 1, ((sx >> 8) & 0x0f) | ((sy & 0x0f) << 4));
        v.setUint8(o + 2, (sy >> 4) & 0xff);
        clock.t += 15;
        for (const f of listeners.slice()) f({ reportId: 0x30, data: v, device: dev });
      }
    },
    /** A stroke: the racket sweeps about the vertical at up to `peak` deg/s (+ = to the left). */
    swing(peak = 950) {
      for (let t = 0; t < 0.4; t += 0.015) this.turn([0, peak * Math.exp(-(((t - 0.2) / 0.045) ** 2)), 0], 0.015);
    },
  };
  return dev;
}

test('joy-con racket: the stick is followed all the time, its swing aims, its thumb stick moves, a second stick only moves', async () => {
  const clock = { t: 1000 };
  const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const realNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const hidListeners = {};
  const R = fakeStick(0x2007, clock), L = fakeStick(0x2006, clock);
  const granted = [R];
  Object.defineProperty(globalThis, 'performance', { value: { now: () => clock.t }, configurable: true });
  Object.defineProperty(globalThis, 'navigator', {
    value: { hid: { getDevices: async () => granted, requestDevice: async () => [L], addEventListener: (k, f) => { hidListeners[k] = f; } } }, configurable: true,
  });
  try {
    const ev = [], states = [];
    const of = (type) => ev.filter((e) => e.type === type);
    const joy = createJoyConRacket({ onEvent: (e) => ev.push(e), onState: (s) => states.push(s) });
    assert.equal(joy.supported, true);
    assert.equal(await joy.reconnect(), true);
    assert.deepEqual(R.sent.filter((x) => x[0] === 1).map((x) => x[1].slice(9)), [[0x40, 1], [0x48, 1], [0x03, 0x30]], 'motion on, rumble on, full reports');
    assert.equal(states.at(-1).connected && states.at(-1).sticks, 1);

    // Held still, then raised: the aim rises with it.
    R.turn([0, 0, 0], 1);
    let a = of('aim').at(-1);
    assert.ok(a && Math.abs(a.axis.z + 1) < 0.1 && Math.abs(a.axis.y) < 0.1, 'level, at the screen');
    R.turn([70, 0, 0], 1);
    a = of('aim').at(-1);
    assert.ok(a.axis.y > 0.9, `raised (${a.axis.y.toFixed(2)})`);
    assert.ok(Math.abs(Math.hypot(a.normal.x, a.normal.y, a.normal.z) - 1) < 1e-6);
    R.turn([-140, 0, 0], 1);
    assert.ok(of('aim').at(-1).axis.y < -0.9, 'lowered');
    R.turn([70, 0, 0], 1);
    assert.equal(of('swing').length, 0, 'carrying it around is not a swing');
    assert.ok(of('aim').length > 200, 'an aim with every report');

    // The thumb stick: forward, then let go.
    R.tilt = [0, 1];
    R.turn([0, 0, 0], 0.3);
    let s = of('stick').at(-1);
    assert.ok(s && s.active && s.y > 0.95 && Math.abs(s.x) < 0.05, 'stick forward');
    R.tilt = [0, 0];
    R.turn([0, 0, 0], 0.3);
    assert.equal(of('stick').at(-1).active, false);
    assert.ok(of('stick').length < 6, 'only changes are sent');

    // A forehand pulled hard across to the left, from the racket out to the right.
    R.turn([0, -90, 0], 1);
    R.swing(950);
    R.turn([0, 0, 0], 0.3);
    const sw = of('swing');
    assert.equal(sw.length, 1);
    assert.ok(sw[0].effort > 0.5 && sw[0].pad === true);
    // The measured racket goes with it, for the strike (game/realSwing.js).
    assert.ok(sw[0].real && sw[0].real.rate > 700 && sw[0].real.head[2] < -0.5 && sw[0].real.normal.length === 3 && sw[0].real.axis.length === 3, JSON.stringify(sw[0].real));
    assert.ok(sw[0].aimX < -0.2 && Math.abs(sw[0].upness) < 0.2, `pulled across: the ball goes left (${sw[0].aimX})`);
    const rumbles = () => R.sent.filter((x) => x[0] === 0x10).length;
    const r0 = rumbles();
    joy.hit({ effort: 0.8 });
    assert.ok(rumbles() > r0, 'the racket stick buzzes on the hit');

    // Pressing the thumb stick in: wherever it points is forward again.
    R.buttons = [0, 0x04, 0];
    R.turn([0, 0, 0], 0.1);
    R.buttons = [0, 0, 0];
    R.turn([0, 0, 0], 0.1);
    a = of('aim').at(-1);
    assert.ok(Math.abs(a.axis.x) < 0.1 && a.axis.z < -0.9, `re-centred (${a.axis.x.toFixed(2)})`);
    assert.equal(of('tap').length, 0, 'and it did not serve');
    assert.equal(of('recenter').length, 1, 'the game is told (where the player stands re-centres too)');

    // A second Joy-Con (chosen in the browser's list) moves the player; it does not take the racket over.
    assert.equal(await joy.connect(), true);
    assert.equal(states.at(-1).sticks, 2);
    L.turn([0, 0, 0], 0.3);
    const aims = of('aim').length;
    L.tilt = [-1, 0];
    L.turn([0, 0, 0], 0.3);
    s = of('stick').at(-1);
    assert.ok(s.active && s.x < -0.95, 'the other hand\'s stick moves');
    assert.equal(of('aim').length, aims, 'only the racket is followed');
    L.swing(900);
    L.turn([0, 0, 0], 0.2);
    assert.equal(of('swing').length, 1, 'an arm pumping while running is not a stroke');
    // The racket stick leaves: the other one becomes the racket.
    hidListeners.disconnect({ device: R });
    assert.equal(states.at(-1).sticks, 1);
    L.tilt = [0, 0];
    L.turn([0, 0, 0], 0.5);
    L.swing(900);
    L.turn([0, 0, 0], 0.2);
    assert.equal(of('swing').length, 2);
    assert.ok(of('aim').length > aims);
    hidListeners.disconnect({ device: L });
    assert.equal(states.at(-1).connected, false);
  } finally {
    Object.defineProperty(globalThis, 'performance', realPerf);
    if (realNav) Object.defineProperty(globalThis, 'navigator', realNav); else delete globalThis.navigator;
  }
});

test('joy-con: how hard a swing was is how far the hand travelled, not how fast the stick turned', () => {
  // The same turning rate on a wrist (8 cm arc) and on the arm (60 cm arc).
  const at = (degs, r) => {
    const w = (degs * Math.PI) / 180, g = Math.min(8, (w * w * r) / 9.81);
    return swingHeadSpeed([-10, -5, 0, 5, 10].map((t) => ({ t, w: [0, 0, degs], a: [g, 1, 0] })), 0);
  };
  const flick = at(900, 0.08), arm = at(900, 0.6), easy = at(500, 0.6), fastFlick = at(1500, 0.09);
  assert.ok(flick.head < 5.5 && arm.head > 11, `a flick ${flick.head.toFixed(1)} m/s, an arm swing ${arm.head.toFixed(1)} m/s at the same 900 deg/s`);
  assert.ok(easy.head > flick.head * 1.4, 'an easy arm swing is more than a sharp flick');
  assert.ok(fastFlick.head < arm.head, 'the fastest flick is less than a firm arm swing');
  assert.ok(arm.clipped && !flick.clipped);
  assert.ok(effortOfHead(flick.head) < 0.25 && effortOfHead(arm.head) > 0.55);
  assert.ok(swingHeadSpeed([{ t: 0, w: [0, 0, 900], a: [2, 1, 0] }], 0, { scale: 1.5 }).head > swingHeadSpeed([{ t: 0, w: [0, 0, 900], a: [2, 1, 0] }], 0).head * 1.45, 'the pace trim scales it');
  assert.equal(swingHeadSpeed([], 0), null);
});
