// A camera on the racket hand (input/touch.js setHand): the swing is judged at the height it was
// really made at. On the ball it is a hit; well under or over it, a miss that says which way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTouchController, attachTouchGame, TOUCH } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';
import { flightKeyOf } from '../src/game/swingAssist.js';
import { RACKET } from '../src/config.js';

const AXIS = { x: 0.6, y: 0.1, z: -0.79 };

/** A forehand drill; `handY(P)` is the height (m) the racket's strings are swung at, or null for no camera. */
function rally({ assist = 'club', handY = null, seconds = 50 }) {
  const settings = resolveSettings({ assist, handed: 'right', height: 1.75 });
  const g = createGame({ spec: { kind: 'drill', drillId: 'fh-drive' }, settings, input: 'touch', startTime: 10, seed: 3 });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  const seen = new Set(), reasons = {};
  let pend = null, hits = 0, balls = 0, quality = 0;
  w.bus.on('ball:hit', ({ shot }) => { if (shot.by === 'player' && !shot.provisional) { hits++; quality += shot.timingHit ? shot.timingHit.quality : 0; } });
  w.bus.on('player:miss', (m) => { reasons[m.reason] = (reasons[m.reason] || 0) + 1; });
  while (w.time < 10 + seconds && !g.isFinished()) {
    const P = w.timing.plan && w.timing.plan.key === flightKeyOf(w) ? w.timing.plan : null;
    ctl.setLive({ axis: AXIS, normal: { x: 0, y: 0, z: -1 }, roll: 0 });
    if (handY) {
      const y = handY(P);
      // The grip that puts the strings at that height, out to the racket side.
      if (y !== null) ctl.setHand({ x: 0.45, y: y - AXIS.y * RACKET.sweetSpotY, z: -0.3 });
    }
    if (P && !seen.has(P.key)) { seen.add(P.key); balls++; pend = { at: P.tStar }; }
    if (pend && w.time >= pend.at + TOUCH.displayLatency - 1 / 120) {
      ctl.onSwipe({ type: 'swing', tSwing: (pend.at + TOUCH.displayLatency) * 1000, effort: 0.6, upness: 0.2, aimX: 0, curve: 0, curved: false, lob: false, x: 0, y: 0, pad: true });
      pend = null;
    }
    g.advanceTo(w.time + 1 / 120);
  }
  return { hits, balls, reasons, quality: quality / Math.max(1, hits), ctl };
}

test('no camera on the hand: as before; a hand swung at the ball\'s height: the same hits', () => {
  const none = rally({});
  const on = rally({ handY: (P) => (P ? P.pStar.y : 1.0) });
  assert.ok(none.hits >= 6 && none.hits >= none.balls - 2, `${none.hits} of ${none.balls} without a camera`);
  assert.ok(on.ctl.handTracked, 'the hand is followed');
  assert.ok(on.hits >= none.hits - 1, `${on.hits} hits with the hand on the ball (${none.hits} without)`);
  assert.ok(on.quality > none.quality - 0.08, `quality ${on.quality.toFixed(2)} against ${none.quality.toFixed(2)}`);
});

test('swung far under the ball: Pro and Club miss it and say the racket was below; Rookie is not judged on it', () => {
  const low = (P) => (P ? P.pStar.y - 0.95 : 0.4);
  const pro = rally({ assist: 'pro', handY: low }), club = rally({ assist: 'club', handY: low }), rookie = rally({ assist: 'rookie', handY: low });
  console.log(`swung 0.95 m under the ball: pro ${pro.hits}/${pro.balls} ${JSON.stringify(pro.reasons)}, club ${club.hits}/${club.balls} ${JSON.stringify(club.reasons)}, rookie ${rookie.hits}/${rookie.balls}`);
  assert.ok(pro.hits <= 1 && (pro.reasons.below || 0) >= pro.balls - 2, 'Pro: under the ball is a miss, called as below');
  assert.ok(rookie.hits >= rookie.balls - 2, 'Rookie hits them all the same');
  assert.ok(club.hits <= rookie.hits, 'Club is between');
});

test('a little off the ball is still a hit, a worse one the further off', () => {
  const on = rally({ assist: 'pro', handY: (P) => (P ? P.pStar.y : 1.0) });
  const off = rally({ assist: 'pro', handY: (P) => (P ? P.pStar.y - 0.4 : 0.6) });
  console.log(`pro: on the ball ${on.hits}/${on.balls} quality ${on.quality.toFixed(2)}; 0.4 m under ${off.hits}/${off.balls} quality ${off.quality.toFixed(2)}`);
  assert.ok(off.hits >= on.hits - 2, 'within reach it is still struck');
  assert.ok(off.quality < on.quality - 0.03, 'but not as cleanly');
});

test('a reading that stops coming is dropped', async () => {
  const c = createTouchController({});
  for (let i = 0; i < 4; i++) c.setHand({ x: 0.4, y: 1, z: -0.3 });
  assert.equal(c.handTracked, true);
  c.clearHand();
  assert.equal(c.handTracked, false);
  c.setHand({ x: NaN, y: 1, z: 0 });
  assert.equal(c.handTracked, false);
});
