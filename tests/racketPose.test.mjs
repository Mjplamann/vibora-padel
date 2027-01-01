import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRacketAim, createOrientation, steer, AIM, qmul, qaxis, qrot, qconj, qnorm } from '../src/input/racketPose.js';
import { createTouchController, attachTouchGame, liveReach } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';
import { Vec3 } from '../src/util/vec3.js';

const D2R = Math.PI / 180;

/**
 * A stick in a real room (y up, -z toward the screen, +x to the player's right), lying level and
 * pointing at the screen with its buttons up. turn(w, T) turns it with the world angular velocity w
 * (deg/s) for T seconds; every 5 ms the aim gets what the stick's sensors would read. right: the
 * right Joy-Con's reversed y and z; bias: a resting gyroscope offset (deg/s).
 */
function stick({ right = false, bias = [0, 0, 0], opts = {} } = {}) {
  let q = qaxis([0, 1, 0], Math.PI / 2); // stick x -> -z
  const z = qrot(q, [0, 0, 1]);
  q = qmul(qaxis([0, 0, -1], -Math.atan2(z[0], z[1])), q); // stick z -> up
  const aim = createRacketAim(opts);
  const fix = (v) => (right ? [v[0], -v[1], -v[2]] : v);
  return {
    aim,
    turn(w, T, log = null) {
      const dt = 0.005;
      for (let t = 0; t < T - 1e-9; t += dt) {
        const wb = qrot(qconj(q), w), n = Math.hypot(...wb);
        if (n > 1e-9) q = qnorm(qmul(q, qaxis(wb.map((x) => x / n), n * D2R * dt)));
        const r = aim.update(fix(qrot(qconj(q), [0, 1, 0])), fix(wb).map((x, i) => x + bias[i]), dt);
        if (log) log.push(r);
      }
    },
  };
}
const near = (v, e, tol, msg) => assert.ok(v.every((x, i) => Math.abs(x - e[i]) < tol), `${msg}: ${v.map((x) => x.toFixed(2))}`);

test('racket aim: raising, lowering and turning the stick raises, lowers and turns the racket (both Joy-Cons)', () => {
  for (const right of [false, true]) {
    const s = stick({ right, bias: [1.5, -2, 0.8] });
    s.turn([0, 0, 0], 2);
    near(s.aim.pose.axis, [0, 0, -1], 0.06, 'at rest it points at the screen');
    s.turn([60, 0, 0], 1);
    near(s.aim.pose.axis, [0, 0.87, -0.5], 0.06, 'raised 60 degrees');
    s.turn([-120, 0, 0], 1);
    near(s.aim.pose.axis, [0, -0.87, -0.5], 0.06, 'lowered to 60 degrees down');
    s.turn([60, 0, 0], 1);
    s.turn([0, -45, 0], 1);
    near(s.aim.pose.axis, [0.7, 0, -0.7], 0.08, 'turned 45 degrees to the right');
    const n = s.aim.pose.normal, a = s.aim.pose.axis;
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-6 && Math.abs(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) < 1e-6, 'the face is square to the racket');
  }
});

test('racket aim: the heading drifts back to where the stick rests; recenter sets it at once', () => {
  const s = stick();
  s.turn([0, 0, 0], 1);
  s.turn([0, -45, 0], 1);
  assert.ok(s.aim.pose.axis[0] > 0.6);
  s.turn([0, 0, 0], 30);
  near(s.aim.pose.axis, [0, 0, -1], 0.1, 'held there, that becomes forward');
  s.turn([0, 60, 0], 1);
  assert.ok(s.aim.pose.axis[0] < -0.7, 'turned left');
  s.aim.recenter();
  s.turn([0, 0, 0], 0.05);
  near(s.aim.pose.axis, [0, 0, -1], 0.03, 're-centred');
});

test('racket aim: a resting gyroscope offset is learned, so a still stick stays still', () => {
  const o = createOrientation();
  for (let i = 0; i < 1200; i++) o.update([0, 0, 1], [3, -2, 1], 0.005);
  assert.ok(Math.abs(o.bias[0] - 3) < 0.3 && Math.abs(o.bias[1] + 2) < 0.3 && Math.abs(o.bias[2] - 1) < 0.3, o.bias.join());
  const up = o.rotate([0, 0, 1]);
  assert.ok(up[1] > 0.999, 'up stays up');
});

test('racket aim: the path of a swing gives its aim and its lift', () => {
  // The racket out to the right, swept forward and across to the left: a forehand pulled across.
  const s = stick();
  s.turn([0, 0, 0], 1);
  s.turn([0, -90, 0], 1);
  let log = [];
  s.turn([0, 900, 0], 0.02, log);
  assert.equal(log.at(-1).dirX, 0, 'the head going straight at the net is straight');
  s.turn([0, 900, 0], 0.08, log);
  assert.ok(log.at(-1).dirX < -0.5 && Math.abs(log.at(-1).upness) < 0.1, `pulled across goes left (${log.at(-1).dirX})`);
  // Brushing up the back of the ball.
  log = [];
  s.turn([700, 0, 0], 0.05, log);
  assert.ok(log.at(-1).upness > 0.5, `an upward brush is up (${log.at(-1).upness})`);
  log = [];
  s.turn([-700, 0, 0], 0.05, log);
  assert.ok(log.at(-1).upness < -0.5, 'a chop is down');
  // The mirrors for a stick that reports the other way.
  const m = stick({ opts: { flipUp: true, flipSide: true } });
  m.turn([0, 0, 0], 1);
  m.turn([60, 0, 0], 1);
  assert.ok(m.aim.pose.axis[1] < -0.8, 'flipUp');
  assert.equal(steer(0.2), 0);
  assert.ok(steer(1) === 1 && steer(-1) === -1 && steer(0.67) > 0.4 && steer(NaN) === 0);
  assert.ok(AIM.neutralAcross > 0.2 && AIM.neutralAcross < 0.5);
});

test('live racket: the shown racket and the avatar arm follow the stick; no canned stroke on top', () => {
  const sh = new Vec3(0.18, 1.43, 0);
  const up = liveReach({ x: 0, y: 1, z: 0 }, sh, 1, 1), fwd = liveReach({ x: 0, y: 0, z: -1 }, sh, 1, 1), down = liveReach({ x: 0, y: -1, z: 0 }, sh, 1, 1);
  const rt = liveReach({ x: 1, y: 0, z: 0 }, sh, 1, 1), lf = liveReach({ x: -1, y: 0, z: 0 }, sh, 1, 1);
  assert.ok(up.y > 2.0 && fwd.y > 0.9 && fwd.y < 1.3 && down.y < 0.7, `overhead / waist / by the leg: ${up.y.toFixed(2)} ${fwd.y.toFixed(2)} ${down.y.toFixed(2)}`);
  assert.ok(fwd.z < -0.5 && rt.x > 0.7 && lf.x < -0.25, 'in front, out to the side, across the body');
  for (const p of [up, fwd, down, rt, lf]) assert.ok(Math.hypot(p.x - sh.x, p.y - sh.y, p.z - sh.z) < 0.285 + 0.255 + 0.071 + 0.037 + 0.235 + 0.01, 'within the arm and racket');
  // The arm that holds it: a straight wrist (the palm's plane holds the racket and the forearm, the
  // forearm below the racket), the palm to the midline / the net / away from it, never a twisted hand.
  const arm = { elbow: new Vec3(), fore: new Vec3(), normal: new Vec3() };
  const dirs = [[0, 0, -1], [0, 0.707, -0.707], [1, 0, 0], [-1, 0, 0], [0.6, 0.3, -0.74], [-0.5, 0.6, -0.62], [0.4, -0.5, 0.77], [0, 0.97, -0.24], [0, -0.97, -0.24]];
  for (const d of dirs) {
    const a = { x: d[0], y: d[1], z: d[2] };
    liveReach(a, sh, 1, 1, new Vec3(), arm);
    const dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
    assert.ok(Math.abs(arm.elbow.length() - 1) < 1e-6 && Math.abs(arm.fore.length() - 1) < 1e-6 && Math.abs(arm.normal.length() - 1) < 1e-6);
    assert.ok(Math.abs(dot(arm.normal, a)) < 1e-6, 'the face is square to the racket');
    assert.ok(Math.abs(dot(arm.normal, arm.fore)) < 0.35, `the wrist is not twisted (${d})`);
    const dev = Math.acos(Math.min(1, dot(arm.fore, a))) * 180 / Math.PI;
    assert.ok(dev <= 48, `the racket leaves the hand at the grip's angle or less (${dev.toFixed(0)} deg for ${d})`);
    if (a.y > -0.8) assert.ok(arm.fore.y <= a.y + 1e-6, 'the forearm is below the racket');
    const bend = Math.acos(dot(arm.elbow, arm.fore)) * 180 / Math.PI;
    assert.ok(bend < 150, `the elbow is not folded shut (${bend.toFixed(0)} deg for ${d})`);
  }
  liveReach({ x: 0, y: 0, z: -1 }, sh, 1, 1, new Vec3(), arm);
  assert.ok(arm.normal.x < -0.9, 'racket forward: the palm faces the midline');
  liveReach({ x: 1, y: 0, z: 0 }, sh, 1, 1, new Vec3(), arm);
  assert.ok(arm.normal.z < -0.9, 'racket out to the hitting side: the palm faces the net');
  liveReach({ x: -1, y: 0, z: 0 }, sh, 1, 1, new Vec3(), arm);
  assert.ok(arm.normal.z > 0.9, 'across the body: the back of the hand faces the net');
  liveReach({ x: 0, y: 0, z: -1 }, sh, 1, -1, new Vec3(), arm);
  assert.ok(arm.normal.x > 0.9 && arm.elbow.x < 0, 'left-handed: mirrored');
  for (const y of [1, -1]) {
    liveReach({ x: 0, y, z: 0 }, sh, 1, 1, new Vec3(), arm);
    assert.ok(arm.normal.x < -0.9 && Math.abs(arm.fore.y - y) < 1e-6, 'straight up or down: the arm and the racket in one line');
  }

  const settings = resolveSettings({ assist: 'club' });
  const g = createGame({ spec: { kind: 'drill', drillId: 'fh-drive' }, settings, input: 'touch', startTime: 10, seed: 8 });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  g.advanceTo(w.time + 0.2);
  assert.equal(ctl.liveRacket, null, 'no stick: nothing to follow');
  const hold = (axis, normal, T) => {
    const end = w.time + T;
    while (w.time < end) {
      ctl.setLive({ axis, normal });
      g.advanceTo(w.time + 1 / 60);
    }
  };
  hold({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 0.5);
  const high = ctl.shownPose.sweet.y;
  assert.ok(high > 1.9, `racket up: overhead (${high.toFixed(2)})`);
  assert.ok(ctl.shownPose.axis.y > 0.99 && ctl.live);
  assert.ok(ctl.shownPose.elbow && Math.abs(ctl.shownPose.elbow.length() - 1) < 1e-6, 'the avatar is told where the elbow is');
  assert.ok(ctl.liveRacket && ctl.liveRacket.weight === 1 && ctl.liveRacket.pose === ctl.shownPose);
  assert.ok(w.player.racket.axis.y > 0.99, 'the first-person racket too');
  hold({ x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: -1 }, 0.5);
  assert.ok(ctl.shownPose.sweet.y < 0.8, `racket down: low (${ctl.shownPose.sweet.y.toFixed(2)})`);
  // With a ball coming the avatar does not play its own take-back or stroke: the arm is the player's.
  let P = null;
  while (w.time < 40 && !(P = w.timing.plan)) hold({ x: 0.5, y: 0.5, z: -0.7 }, { x: 0, y: 0, z: -1 }, 1 / 60);
  assert.ok(P, 'a ball is planned');
  while (w.time < P.tStar - 0.05) hold({ x: 0.5, y: 0.5, z: -0.7 }, { x: 0, y: 0, z: -1 }, 1 / 60);
  assert.equal(ctl.selfActor(w).stroke, null);
  ctl.onSwipe({ type: 'swing', tSwing: (w.time - 0.02) * 1000, effort: 0.7, upness: 0.3, aimX: 0, curve: 0, curved: false, lob: false, x: 0, y: 0 });
  hold({ x: -0.6, y: 0.3, z: -0.7 }, { x: 0, y: 0, z: -1 }, 0.3);
  assert.equal(ctl.selfActor(w).stroke, null, 'the swing is the stick\'s own');
  assert.ok(ctl.shownPose.axis.x < -0.5, 'and the racket is where the stick is');
  assert.ok(ctl.log.length === 1 && ctl.log[0].result !== 'shadow', 'the swing is still judged against the ball');
  // Bad readings are ignored.
  ctl.setLive({ axis: { x: NaN, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 } });
  ctl.setLive(null);
  assert.ok(ctl.shownPose.axis.x < -0.5);
});
