import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBodyMove, BODY_MOVE } from '../src/input/bodyMove.js';
import { createBodyTracker } from '../src/tracking/body.js';
import { createSyntheticCamera, standingBody } from '../src/tracking/synthetic.js';
import { createTouchController, attachTouchGame, TOUCH } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';

const DT = 1000 / 30;

test('body move: the spot is where tracking began; a step tilts, standing still is nothing, lost lets go', () => {
  const m = createBodyMove();
  const at = (x, d, t) => m.update({ valid: true, room: { x, d } }, t);
  let r = null, t = 0;
  for (; t < 700; t += DT) r = at(0.1, 0.95, t);
  assert.ok(r.tracking && r.settling && !r.active, 'settling');
  for (; t < 1200; t += DT) r = at(0.1, 0.95, t);
  assert.ok(r.active && r.x === 0 && r.y === 0 && Math.abs(m.home.x - 0.1) < 1e-9 && Math.abs(m.home.d - 0.95) < 1e-9);
  r = at(0.12, 0.96, t += DT);
  assert.ok(r.x === 0 && r.y === 0, 'swaying on the spot');
  r = at(0.1 + BODY_MOVE.rangeX, 0.95, t += DT);
  assert.ok(Math.abs(r.x - 1) < 1e-9 && r.y === 0, 'a step to the right is right');
  r = at(0.1 - 0.2, 0.95, t += DT);
  assert.ok(r.x < -0.3 && r.x > -0.7);
  r = at(0.1, 0.95 - BODY_MOVE.rangeD, t += DT);
  assert.ok(Math.abs(r.y - 1) < 1e-9 && r.x === 0, 'a step toward the camera is forward');
  r = at(0.1, 0.95 + 1, t += DT);
  assert.equal(r.y, -1, 'never past full tilt');
  // Out of the picture: held for a moment, then let go.
  r = m.update(null, t += 300);
  assert.ok(r.active, 'a dropped frame or two is not lost');
  r = m.update({ valid: false }, t += 400);
  assert.ok(!r.active && !r.tracking && r.x === 0 && r.y === 0);
  // Back, somewhere else: the old spot still counts until recenter.
  r = at(0.1 + BODY_MOVE.rangeX, 0.95, t += DT);
  assert.ok(r.active && r.x > 0.99);
  m.recenter();
  for (const end = t + 1000; t < end; t += DT) r = at(0.45, 0.95, t);
  assert.ok(r.active && r.x === 0, 're-centred where the player stands now');
  for (const bad of [{ valid: true, room: { x: NaN, d: 1 } }, { valid: true, room: { x: 0, d: 0 } }, { valid: true }]) m.update(bad, t += DT);
});

test('body move: head and shoulders next to the Mac (0.9 m) are enough to follow a step', () => {
  // A cropped MacBook picture at 0.9 m: the legs and, in a swing, the hands are outside it.
  const cam = createSyntheticCamera({ hfovDeg: 68, cameraHeight: 1.25, crop: { seed: 3 }, noise: { imagePx: 2, worldM: 0.012, seed: 4 } });
  const tracker = createBodyTracker({ hfovDeg: 68 });
  const m = createBodyMove();
  let t = 0, r = null, s = null;
  const stand = (x, d, ms) => {
    const b = standingBody({ room: { x, d } });
    for (const end = t + ms; t < end; t += DT) { s = tracker.update(cam.frame(t, [b])); r = m.update(s, t); }
  };
  stand(0, 0.9, 1500);
  assert.ok(s && s.valid && s.trackMode === 'upper', 'tracked from the upper body');
  assert.ok(Math.abs(s.room.d - 0.9) < 0.12, `distance ${s.room.d.toFixed(2)} m`);
  assert.ok(r.active && Math.abs(r.x) < 0.15 && Math.abs(r.y) < 0.15, `on the spot (${r.x.toFixed(2)}, ${r.y.toFixed(2)})`);
  stand(0.3, 0.9, 1200);
  assert.ok(r.x > 0.6 && Math.abs(r.y) < 0.35, `a step right (${r.x.toFixed(2)}, ${r.y.toFixed(2)})`);
  stand(-0.3, 0.9, 1200);
  assert.ok(r.x < -0.6, `a step left (${r.x.toFixed(2)})`);
  stand(0, 0.7, 1200);
  assert.ok(r.y > 0.4 && Math.abs(r.x) < 0.35, `a step forward (${r.x.toFixed(2)}, ${r.y.toFixed(2)})`);
});

test('body move in the game: standing to one side keeps the player there; a coming ball still gets its stance', () => {
  const settings = resolveSettings({ assist: 'club' });
  const g = createGame({ spec: { kind: 'drill', drillId: 'fh-drive' }, settings, input: 'touch', startTime: 10, seed: 8 });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  const free = () => !w.timing.plan;
  g.advanceTo(w.time + 0.1);
  // Find a moment with no ball planned, then stand a full step to the right.
  let guard = 0;
  while (!free() && guard++ < 4000) g.advanceTo(w.time + 1 / 60);
  const homeX = w.player.home.x, homeZ = w.player.home.z;
  ctl.setBody(1, 0, true);
  let maxX = -Infinity, t0 = w.time;
  while (free() && w.time - t0 < 2.5) { g.advanceTo(w.time + 1 / 60); if (free()) maxX = Math.max(maxX, w.player.pos.x - w.player.home.x); }
  assert.ok(maxX > 1.2, `the player walked right of home (${maxX.toFixed(2)} m)`);
  assert.ok(maxX <= TOUCH.bodyRange + 0.05);
  // A ball comes: with the player standing on the spot again the stance is the game's own.
  ctl.setBody(0, 0, true);
  let P = null;
  while (w.time < 60 && !(P = w.timing.plan)) g.advanceTo(w.time + 1 / 60);
  assert.ok(P && P.stance, 'a ball is planned');
  while (w.time < P.tStar - 0.1) g.advanceTo(w.time + 1 / 60);
  assert.ok(Math.hypot(w.player.pos.x - P.stance.x, w.player.pos.z - P.stance.z) < 0.5, 'at the stance');
  ctl.setBody(NaN, 2, false);
  assert.ok(Number.isFinite(homeX) && Number.isFinite(homeZ));
});
