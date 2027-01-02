// The player's own set-up picks forehand or backhand (input/touch.js sideIntent, game/swingAssist.js
// computePlan), the shoulders aim the shot, and a real jump lifts the player.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTouchController, TOUCH } from '../src/input/touch.js';
import * as SA from '../src/game/swingAssist.js';

test('the controller has the body pose intake and the side-intent settings', () => {
  const c = createTouchController({});
  assert.equal(typeof c.setBodyPose, 'function');
  assert.ok(TOUCH.sideStep > 0 && TOUCH.sideRacket > 0 && TOUCH.sideTurn > 0);
  assert.ok(TOUCH.turnGain > 0 && TOUCH.turnGain <= 1 && TOUCH.liftMin >= 0.03);
  assert.equal(c.liveAim, null, 'no tracked racket yet');
  assert.equal(typeof SA.planTiming, 'function');
});

import { attachTouchGame } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';
import { flightKeyOf } from '../src/game/swingAssist.js';

const DRILL = 'live-mix';

/** A rally drill with the stroke side left open; `each(ctl, w, P)` plays the player's body every tick. */
function rally({ each = () => {}, seconds = 60, drill = DRILL }) {
  const settings = resolveSettings({ assist: 'club', handed: 'right', height: 1.75 });
  const g = createGame({ spec: { kind: 'drill', drillId: drill }, settings, input: 'touch', startTime: 10, seed: 5 });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  const seen = new Set(), fams = [], vx = [];
  let pend = null, hit = null;
  w.bus.on('ball:hit', ({ shot }) => { if (shot.by === 'player' && !shot.provisional) hit = shot; });
  while (w.time < 10 + seconds && !g.isFinished()) {
    const P = w.timing.plan;
    each(ctl, w, P && P.key === flightKeyOf(w) ? P : null);
    if (P && P.key === flightKeyOf(w) && !seen.has(P.key)) { seen.add(P.key); pend = { at: P.tStar, key: P.key }; }
    if (pend && w.time >= pend.at + TOUCH.displayLatency - 1 / 120) {
      const Q = w.timing.plan;
      if (Q && Q.key === pend.key) fams.push(Q.family);
      ctl.onSwipe({ type: 'swing', tSwing: (pend.at + TOUCH.displayLatency) * 1000, effort: 0.6, upness: 0.2, aimX: 0, curve: 0, curved: false, lob: false, x: 0, y: 0, pad: true });
      pend = null;
    }
    g.advanceTo(w.time + 1 / 120);
    if (hit) { if (w.ball) vx.push(w.ball.vel.x); hit = null; }
  }
  const n = (f) => fams.filter((x) => x === f || x === 'v' + f).length;
  return { fams, fh: n('fh'), bh: n('bh'), hits: vx.length, vx, w, ctl };
}

const BH_RACKET = { axis: { x: -0.8, y: 0.2, z: -0.56 }, normal: { x: 0.56, y: 0, z: -0.8 }, roll: 0 };
const FH_RACKET = { axis: { x: 0.8, y: 0.2, z: -0.56 }, normal: { x: -0.56, y: 0, z: -0.8 }, roll: 0 };

test('the racket taken back on one side makes that side the stroke, and the ball is still hit', () => {
  const base = rally({});
  const bh = rally({ each: (c) => c.setLive(BH_RACKET) });
  const fh = rally({ each: (c) => c.setLive(FH_RACKET) });
  console.log(`sides played: left alone ${base.fh} fh / ${base.bh} bh; racket on the backhand side ${bh.fh} / ${bh.bh}; on the forehand side ${fh.fh} / ${fh.bh}; hits ${base.hits} / ${bh.hits} / ${fh.hits}`);
  assert.ok(base.fh + base.bh >= 8, 'a rally was played');
  assert.ok(bh.bh > base.bh && bh.bh >= 0.7 * (bh.fh + bh.bh), `racket held on the backhand side: ${bh.bh} of ${bh.fh + bh.bh} backhands`);
  assert.ok(fh.fh >= 0.85 * (fh.fh + fh.bh), `racket held on the forehand side: ${fh.fh} of ${fh.fh + fh.bh} forehands`);
  assert.ok(bh.hits >= 0.7 * base.hits && fh.hits >= 0.7 * base.hits, 'choosing a side does not cost the hit');
});

test('a step to the racket-hand side as the ball comes (leaving it on the other side of the body) plays a backhand', () => {
  const base = rally({ each: (c) => c.setBody(0, 0, true) });
  // The step is taken over a quarter of a second once the ball is on its way.
  let since = null, key = null;
  const step = rally({ each: (c, w, P) => {
    if (!P) { since = null; key = null; c.setBody(0, 0, true); return; }
    if (P.key !== key) { key = P.key; since = w.time; }
    c.setBody(Math.min(0.6, (w.time - since) * 2.4), 0, true);
  } });
  console.log(`step: standing still ${base.fh} fh / ${base.bh} bh; stepping right on every ball ${step.fh} / ${step.bh}`);
  assert.ok(step.bh > base.bh && step.bh >= 0.6 * (step.fh + step.bh), `${step.bh} of ${step.fh + step.bh} backhands`);
});

test('shoulders turned further than usual aim the ball that way; the usual turn aims straight', () => {
  const mean = (a) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  const run = (turnAfter) => {
    let n = 0;
    const r = rally({ seconds: 90, each: (c, w, P) => { c.setBody(0, 0, true); c.setLive(FH_RACKET); for (let i = 0; i < 12; i++) c.setBodyPose({ turn: w.time > 40 ? turnAfter : 0 }); n++; } });
    return r;
  };
  const right = run(0.6), left = run(-0.6), straight = run(0);
  const late = (r) => mean(r.vx.slice(Math.floor(r.vx.length / 2) + 1));
  console.log(`ball sideways speed after the hit: turned right ${late(right).toFixed(2)}, usual ${late(straight).toFixed(2)}, turned left ${late(left).toFixed(2)} m/s`);
  assert.ok(late(right) > late(straight) + 0.5, 'turned right goes right');
  assert.ok(late(left) < late(straight) - 0.5, 'turned left goes left');
});

test('a real jump lifts the player and their eye, and small camera noise does not', () => {
  let lift = 0.25, top = 0, eye0 = null, eyeTop = 0;
  const r = rally({ seconds: 6, each: (c, w) => { c.setBody(0, 0, true); c.setBodyPose({ lift }); top = Math.max(top, w.player.lift || 0); eyeTop = Math.max(eyeTop, w.player.eye.y); } });
  assert.ok(top > 0.2 && top <= 0.26, `lift ${top.toFixed(2)} m`);
  lift = 0.03; top = 0;
  const q = rally({ seconds: 4, each: (c, w) => { c.setBody(0, 0, true); c.setBodyPose({ lift }); top = Math.max(top, w.player.lift || 0); eye0 = w.player.eye.y; } });
  assert.equal(top, 0, 'a 3 cm wobble is not a jump');
  assert.ok(eyeTop > eye0 + 0.2, `the eye rises with the jump (${eyeTop.toFixed(2)} against ${eye0.toFixed(2)} m)`);
  assert.equal(r.ctl.selfActor(r.w).lift > 0.2, true, 'the drawn body gets the lift');
});
