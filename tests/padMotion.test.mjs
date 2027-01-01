import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAD, effortOfRate, orientationMatrix, forwardOf, headDirection, createSwingDetector, swingEvent } from '../src/input/padMotion.js';
import { describeSwing } from '../src/input/swipe.js';
import { makeCode, swingTime, PAD_PREFIX } from '../src/app/padHost.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const ID = orientationMatrix(0, 0, 0);

test('phone racket: effort rises with the swing and stays in 0.1 .. 1', () => {
  assert.equal(effortOfRate(0), 0.1);
  assert.equal(effortOfRate(PAD.softRate), 0.1);
  assert.equal(effortOfRate(PAD.fullRate), 1);
  assert.equal(effortOfRate(5000), 1);
  assert.equal(effortOfRate(NaN), 0.1);
  assert.ok(effortOfRate(900) > effortOfRate(600) && effortOfRate(600) > effortOfRate(400));
});

test('phone racket: orientation gives up and forward', () => {
  assert.deepEqual(ID.map((v) => Math.round(v * 1e6) / 1e6 + 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const upright = orientationMatrix(0, 90, 0); // the top of the phone points at the sky
  assert.ok(near(upright[7], 1), 'device y maps to earth up');
  assert.deepEqual(forwardOf(ID).map((v) => Math.round(v)), [0, 1], 'flat: the top points forward');
  assert.deepEqual(forwardOf(upright).map((v) => Math.round(v) + 0), [0, 1], 'upright: the back of the phone faces forward');
  assert.equal(forwardOf(null), null);
});

test('phone racket: the head goes where the swing takes it', () => {
  const fwd = forwardOf(ID);
  const lift = headDirection({ rx: 600, ry: 0, rz: 0 }, ID, fwd); // the top tips up
  assert.ok(lift.upness > 0.99);
  const chop = headDirection({ rx: -600, ry: 0, rz: 0 }, ID, fwd);
  assert.ok(chop.upness < -0.99);
  const sweepLeft = headDirection({ rx: 0, ry: 0, rz: 600 }, ID, fwd); // counter-clockwise from above
  assert.ok(near(sweepLeft.upness, 0) && sweepLeft.dirX === -1);
  const sweepRight = headDirection({ rx: 0, ry: 0, rz: -600 }, ID, fwd);
  assert.equal(sweepRight.dirX, 1);
  // Rolling the wrist (about the phone's long axis) moves the head nowhere.
  assert.deepEqual(headDirection({ rx: 0, ry: 900, rz: 0 }, ID, fwd), { upness: 0, dirX: 0 });
  // Without a calibration the aim is left to the timing; without orientation, everything is.
  assert.equal(headDirection({ rx: 0, ry: 0, rz: 600 }, ID, null).dirX, 0);
  assert.deepEqual(headDirection({ rx: 600, ry: 0, rz: 0 }, null, null), { upness: 0, dirX: 0 });
  // A neutral stroke (the natural share of sweep across the body) aims straight.
  const k = PAD.neutralAcross, up = Math.sqrt(1 - k * k);
  const neutral = headDirection({ rx: up * 600, ry: 0, rz: k * 600 }, ID, fwd);
  assert.ok(Math.abs(neutral.dirX) < 1e-6, `${neutral.dirX}`);
});

function feed(det, peak, at, { from = 0, to = 400, width = 45, m = ID, axis = 'rz' } = {}) {
  const out = [];
  for (let t = from; t <= to; t += 1000 / 60) {
    const r = peak * Math.exp(-(((t - at) / width) ** 2));
    const ev = det.push({ t, rx: 0, ry: 0, rz: 0, [axis]: r, m });
    if (ev) out.push(ev);
  }
  return out;
}

test('phone racket: one swing in, one swing out, timed at its peak', () => {
  const det = createSwingDetector();
  det.setForward(ID);
  const evs = feed(det, 900, 150);
  assert.equal(evs.length, 1);
  const s = evs[0];
  assert.ok(Math.abs(s.tPeak - 150) < 17, `peak at ${s.tPeak}`);
  assert.ok(s.peak > 850 && s.peak <= 900);
  assert.ok(near(s.effort, effortOfRate(s.peak)));
  assert.ok(s.ms < 250, 'reported soon after the peak');
});

test('phone racket: carrying the phone is not a swing, and the follow-through is not a second one', () => {
  const det = createSwingDetector();
  assert.equal(feed(det, 200, 150).length, 0, 'slow');
  assert.equal(feed(det, 320, 150).length, 0, 'opens but never reaches a stroke');
  det.reset();
  const a = feed(det, 1000, 100, { to: 200 });
  const b = feed(det, 700, 330, { from: 200, to: 420 }); // inside the refractory window after the first ended
  assert.equal(a.length, 1);
  assert.equal(b.length, 0);
  const c = feed(det, 800, 900, { from: 700, to: 1100 });
  assert.equal(c.length, 1, 'the next stroke counts again');
});

test('phone racket: a swing becomes a swipe-style event the touch controller takes', () => {
  const e = swingEvent({ effort: 0.8, upness: 0.6, dirX: -0.4 }, 1234, describeSwing);
  assert.equal(e.type, 'swing');
  assert.equal(e.tSwing, 1234);
  assert.equal(e.path, 'up');
  assert.ok(e.aimX < 0 && e.upness > 0.5);
  assert.equal(e.lob, false, 'a hard swing up is topspin, not a lob');
  const flat = swingEvent({ effort: 0.5, upness: 0, dirX: 0 }, 10, describeSwing);
  assert.equal(flat.path, 'flat');
  assert.equal(flat.aimX, 0);
  const junk = swingEvent({ effort: NaN, upness: NaN, dirX: 9 }, 10, describeSwing);
  for (const k of ['effort', 'aimX', 'upness', 'speed', 'length']) assert.ok(Number.isFinite(junk[k]), k);
  assert.ok(junk.aimX <= 1);
});

test('phone racket: pairing codes read unambiguously and swing times are bounded', () => {
  for (let i = 0; i < 50; i++) assert.match(makeCode(), /^[A-HJKMNP-Z2-9]{5}$/);
  assert.equal(PAD_PREFIX, 'vibora-pad-');
  assert.equal(swingTime(1000, 60, 40), 920);
  assert.equal(swingTime(1000, 5000, 40), 1000 - 400 - 20, 'a stale report is not trusted past 400 ms');
  assert.equal(swingTime(1000, NaN, NaN), 985);
});
