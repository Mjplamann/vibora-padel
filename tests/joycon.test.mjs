import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOYCON, parseImu, parseButtons, encodeRumble, subcommand, createHandleFrame } from '../src/input/joycon.js';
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
  assert.deepEqual(parseButtons(report()), { action: false, pause: false });
  assert.equal(parseButtons(report({ buttons: [0x08, 0, 0] })).action, true, 'A');
  assert.equal(parseButtons(report({ buttons: [0, 0, 0x80] })).action, true, 'ZL');
  assert.deepEqual(parseButtons(report({ buttons: [0, 0x02, 0] })), { action: false, pause: true });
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
