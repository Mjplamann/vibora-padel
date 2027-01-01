// A tracked racket (Joy-Con) is drawn onto the ball at contact: the hand stays the player's own,
// the strings find the contact point within the arm's reach (input/touch.js meetWeight).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouchController, attachTouchGame, TOUCH } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';
import { flightKeyOf } from '../src/game/swingAssist.js';
import { RACKET } from '../src/config.js';
import { hitRumble } from '../src/input/joycon.js';
import { VITURE_MODELS } from '../src/xr/protocol.js';

function play({ live, seconds = 45, drill = 'fh-drive' }) {
  const settings = resolveSettings({ assist: 'club', handed: 'right', height: 1.75 });
  const g = createGame({ spec: { kind: 'drill', drillId: drill }, settings, input: 'touch', startTime: 10, seed: 3 });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  const seen = new Set();
  const gaps = [];
  let lastHit = null, pend = null, maxMeet = 0, after = [];
  w.bus.on('ball:hit', ({ shot }) => { if (shot.by === 'player' && !shot.provisional) lastHit = shot; });
  const sweetOf = (r) => ({ x: r.grip.x + r.axis.x * RACKET.sweetSpotY, y: r.grip.y + r.axis.y * RACKET.sweetSpotY, z: r.grip.z + r.axis.z * RACKET.sweetSpotY });
  let hitT = null;
  while (w.time < 10 + seconds && !g.isFinished()) {
    if (live) ctl.setLive({ axis: { x: 0.75, y: 0.2, z: -0.63 }, normal: { x: 0, y: 0, z: -1 }, roll: 0 });
    const P = w.timing.plan;
    if (P && P.key === flightKeyOf(w) && !seen.has(P.key)) { seen.add(P.key); pend = { at: P.tStar }; }
    if (pend && w.time >= pend.at + TOUCH.displayLatency - 1 / 120) {
      ctl.onSwipe({ type: 'swing', tSwing: (pend.at + TOUCH.displayLatency) * 1000, effort: 0.6, upness: 0.2, aimX: 0, curve: 0, curved: false, lob: false, x: 0, y: 0, pad: true });
      pend = null;
    }
    g.advanceTo(w.time + 1 / 120);
    const r = w.player.renderRacket;
    maxMeet = Math.max(maxMeet, ctl.stats.meet || 0);
    if (lastHit && r) {
      const q = sweetOf(r), c = lastHit.contact;
      gaps.push(Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z));
      lastHit = null;
      hitT = w.time;
    }
    if (hitT !== null && w.time > hitT + 0.6) { after.push(ctl.stats.meet || 0); hitT = null; }
  }
  const avg = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
  return { hits: gaps.length, avg, max: Math.max(...gaps), maxMeet, after };
}

test('a tracked racket is drawn onto the ball at contact and let go after it', () => {
  const r = play({ live: true });
  assert.ok(r.hits >= 6, `hits ${r.hits}`);
  assert.ok(r.maxMeet > 0.99, `the draw engages (${r.maxMeet})`);
  assert.ok(r.avg < 0.16, `strings to contact at the hit: ${r.avg.toFixed(3)} m on average`);
  assert.ok(r.max < 0.45, `worst ${r.max.toFixed(3)} m (a ball past the arm's stretch)`);
  assert.ok(r.after.length >= 3 && r.after.every((m) => m === 0), 'the hand is the player\'s own again 0.6 s after the hit');
});

test('a swipe (no tracked racket) is not drawn anywhere: its own swing already meets the ball', () => {
  const r = play({ live: false, seconds: 25 });
  assert.ok(r.hits >= 3);
  assert.equal(r.maxMeet, 0);
});

test('the rumble of a strike: a clean hit cracks, harder with pace; a frame hit is a dull longer buzz', () => {
  const shot = (quality) => ({ timingHit: { quality } });
  const soft = hitRumble({ effort: 0.3, kmh: 45, shot: shot(0.9) });
  const hard = hitRumble({ effort: 0.9, kmh: 115, shot: shot(0.9) });
  const frame = hitRumble({ effort: 0.9, kmh: 115, shot: shot(0.2) });
  assert.ok(hard[0].amp > soft[0].amp + 0.2 && hard[0].amp <= 1);
  assert.ok(soft[0].ms <= 40 && hard[0].ms <= 60, 'a crack is short');
  assert.ok(hard[0].lowHz > 180 && frame[0].lowHz < 100, 'clean is bright, the frame is dull');
  assert.ok(frame[0].ms + frame[1].ms > hard[0].ms + hard[1].ms, 'the frame buzzes longer');
  for (const p of [...soft, ...hard, ...frame, ...hitRumble(null)]) assert.ok(p.amp > 0 && p.amp <= 1 && p.ms > 0 && p.lowHz >= 41 && p.highHz <= 1252);
});

test('the Beast is a known pair of glasses (VITURE SDK hardware table)', () => {
  assert.equal(VITURE_MODELS[0x1201], 'VITURE Beast');
  assert.equal(VITURE_MODELS[0x1211], 'VITURE Beast');
  assert.equal(VITURE_MODELS[0x1221], 'VITURE Phantom Beast');
});
