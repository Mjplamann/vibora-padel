import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REAL, realStrike, boundStrike, blendStrike, realBlendOf, naturalLoft, loftNormal, turnHeading, realNote, courtFit, calibratedStrike, landingOf } from '../src/game/realSwing.js';
import { createCourt } from '../src/physics/court.js';
import { spinComponents } from '../src/physics/racket.js';
import { v3 } from '../src/util/vec3.js';
import { createTouchController, attachTouchGame, TOUCH } from '../src/input/touch.js';
import { createGame } from '../src/app/game.js';
import { resolveSettings } from '../src/game/world.js';
import { flightKeyOf } from '../src/game/swingAssist.js';
import { createSwingDetector, swingEvent } from '../src/input/padMotion.js';
import { describeSwing } from '../src/input/swipe.js';

const pos = v3(0.6, 1.0, 7.5), vIn = v3(0, -1.5, 9), spinIn = v3(0, 0, 0);
const F = { x: 0, y: 0, z: -1 };
const tilt = (deg) => ({ x: 0, y: Math.sin((deg * Math.PI) / 180), z: -Math.cos((deg * Math.PI) / 180) });
const strike = (o) => realStrike({ pos, vIn, spinIn, axis: { x: 1, y: 0, z: 0 }, head: F, normal: F, rate: 900, ...o });
const launch = (v) => (Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180) / Math.PI;
const az = (v) => (Math.atan2(v.x, -v.z) * 180) / Math.PI;

test('real swing: the faster the racket, the faster the ball; pace in a padel range', () => {
  const slow = strike({ rate: 500 }), mid = strike({ rate: 900 }), fast = strike({ rate: 1700 });
  assert.ok(slow.vel.length() < mid.vel.length() && mid.vel.length() < fast.vel.length());
  const kmh = (r) => r.vel.length() * 3.6;
  assert.ok(kmh(mid) > 60 && kmh(mid) < 100, `an easy swing is a drive (${kmh(mid).toFixed(0)} km/h)`);
  assert.ok(kmh(fast) > 115 && kmh(fast) < 175, `a full swing is a smash (${kmh(fast).toFixed(0)} km/h)`);
  assert.ok(Math.abs(mid.headSpeed - 900 * (Math.PI / 180) * REAL.lever) < 1e-9);
  assert.ok(strike({ rate: 5000 }).headSpeed <= REAL.maxHead, 'a clipped gyroscope is not a cannon');
  assert.ok(strike({ rate: 900, k: 1.1 }).headSpeed > mid.headSpeed, 'a taller player has a longer lever');
});

test('real swing: the face decides where it goes; the path decides the spin', () => {
  const sq = strike({}), open = strike({ normal: tilt(20) }), closed = strike({ normal: tilt(-12) });
  assert.ok(launch(open.vel) > launch(sq.vel) + 12 && launch(closed.vel) < launch(sq.vel) - 6, 'an open face lifts, a closed one drives down');
  const left = strike({ normal: { x: -0.342, y: 0, z: -0.94 } }), right = strike({ normal: { x: 0.342, y: 0, z: -0.94 } });
  assert.ok(az(left.vel) < -12 && az(right.vel) > 12, `a face turned left sends it left (${az(left.vel).toFixed(0)}, ${az(right.vel).toFixed(0)})`);
  const brush = strike({ head: tilt(30), rate: 1000 }), chop = strike({ head: tilt(-25), normal: tilt(20) });
  const top = (r) => spinComponents(r.vel, r.spin).top;
  assert.ok(top(brush) > 1000, `brushing up is topspin (${top(brush).toFixed(0)} rpm)`);
  assert.ok(top(chop) < -1200, `cutting under an open face is slice (${top(chop).toFixed(0)} rpm)`);
  assert.ok(top(brush) > top(sq) && top(sq) > top(chop));
  const pull = strike({ head: { x: -0.5, y: 0, z: -0.866 } });
  assert.ok(az(pull.vel) < -3 && az(pull.vel) > az(left.vel), 'the path pulls it a little; the face more');
  // A poor contact comes off the strings slower.
  assert.ok(strike({ quality: 0.2 }).vel.length() < sq.vel.length());
  // The other face (a backhand) plays the same way.
  const bh = strike({ normal: { x: 0, y: 0, z: 1 } });
  assert.ok(Math.abs(bh.vel.length() - sq.vel.length()) < 1e-6 && bh.vel.z < 0);
  // Nothing to bounce off.
  assert.equal(strike({ rate: 0 }), null);
  assert.equal(strike({ head: { x: 0, y: 0, z: 1 }, rate: 300, normal: F }), null, 'a racket moving away from the ball does not strike it');
  assert.equal(realStrike({ pos, vIn, spinIn, head: null, rate: 900, axis: F, normal: F }), null);
});

test('real swing: the natural loft, the playable cone and the assist blend', () => {
  assert.ok(naturalLoft(0.4) > naturalLoft(1.0) && naturalLoft(1.0) > 0 && naturalLoft(1.9) === 0, 'open on a low ball, square at the shoulder');
  const n = loftNormal(F, naturalLoft(0.5));
  assert.ok(Math.abs(n.length() - 1) < 1e-9 && Math.abs(Math.asin(n.y) * 180 / Math.PI - REAL.loftDeg) < 1e-6);
  const t = turnHeading({ x: Math.sin(0.5), y: 0.2, z: -Math.cos(0.5) }, 0.5);
  assert.ok(Math.abs(t.x) < 1e-9 && t.z < 0 && Math.abs(t.y - 0.2) < 1e-12, 'turnHeading takes a heading out');
  // A low ball with the natural face clears the net at a drive's pace.
  const low = realStrike({ pos: v3(0.6, 0.6, 7.5), vIn, spinIn, axis: { x: 1, y: 0, z: 0 }, head: F, normal: loftNormal(F, naturalLoft(0.6)), rate: 900 });
  assert.ok(launch(low.vel) > 2 && launch(low.vel) < 16, `launch ${launch(low.vel).toFixed(0)}`);
  // Bounds.
  const wide = v3(20, 1, -5);
  assert.ok(boundStrike(wide, 'club'));
  assert.ok(Math.abs(Math.atan2(wide.x, -wide.z)) <= REAL.maxAz.club + 1e-9 && Math.abs(wide.length() - Math.hypot(20, 1, 5)) < 1e-9, 'turned into the cone, pace kept');
  assert.equal(boundStrike(v3(1, 1, 3), 'club'), false, 'backward is not a shot');
  const steep = v3(0, 30, -1);
  boundStrike(steep, 'pro');
  assert.ok(launch(steep) <= REAL.maxLaunch * 180 / Math.PI + 1e-6);
  // Blend.
  assert.equal(realBlendOf('pro'), 0);
  assert.ok(realBlendOf('club') > 0 && realBlendOf('club') < realBlendOf('rookie') && realBlendOf('rookie') < 1);
  assert.equal(realBlendOf('club', 1), 1);
  assert.equal(realBlendOf('nope'), REAL.blend.club);
  const phys = { vel: v3(0, 2, -20), spin: v3(100, 0, 0) }, safeV = v3(5, 5, -12), safeS = v3(0, 0, 0);
  const a = blendStrike(phys, safeV.clone(), safeS.clone(), 0);
  assert.ok(a.vel.distanceTo(phys.vel) < 1e-9 && a.spin.x === 100);
  const b = blendStrike(phys, safeV.clone(), safeS.clone(), 0.3);
  assert.ok(b.vel.x > 0.5 && b.vel.x < 5 && b.spin.x === 70, 'part way to the safe shot');
});

// ---- in the game ---------------------------------------------------------------------------

/** Plays a forehand drill, swinging on time at every ball with the measured racket `real(i)`. */
function play(real, { assist = 'pro', seconds = 40, seed = 3 } = {}) {
  const settings = resolveSettings({ assist, handed: 'right', height: 1.75 });
  const g = createGame({ spec: { kind: 'drill', drillId: 'fh-drive' }, settings, input: 'touch', startTime: 10, seed });
  const ctl = createTouchController({ simTimeOf: (ms) => ms / 1000 });
  attachTouchGame(g, ctl);
  const w = g.world;
  const shots = [];
  w.bus.on('ball:hit', ({ shot }) => { if (shot.by === 'player' && !shot.provisional) shots.push(shot); });
  const seen = new Set();
  let i = 0;
  while (w.time < 10 + seconds && !g.isFinished()) {
    const P = w.timing.plan;
    if (P && P.key === flightKeyOf(w) && !seen.has(P.key) && w.time >= P.tStar + TOUCH.displayLatency - 1 / 120) {
      seen.add(P.key);
      const r = real(i++);
      ctl.onSwipe({ type: 'swing', tSwing: (P.tStar + TOUCH.displayLatency) * 1000, effort: 0.6, upness: 0.2, aimX: 0, curve: 0, curved: false, lob: false, x: 0, y: 0, pad: true, real: r });
    }
    g.advanceTo(w.time + 1 / 60);
  }
  return { shots, ctl, g };
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const R = (rate, normal = [0, 0, -1], head = [0, 0.1, -0.995]) => ({ head, rate, axis: [1, 0, 0], normal });

const turned = (deg) => [Math.sin((deg * Math.PI) / 180), 0, -Math.cos((deg * Math.PI) / 180)];
const azOf = (s) => Math.atan2(s.physVel.x, -s.physVel.z);
const launchOf = (s) => Math.atan2(s.physVel.y, Math.hypot(s.physVel.x, s.physVel.z));

test('real swing in play: the speed of the swing is the speed of the ball; the usual swing lands in (Pro)', () => {
  const soft = play(() => R(600)), hard = play(() => R(1500));
  assert.ok(soft.shots.length >= 5 && hard.shots.length >= 5, `${soft.shots.length} / ${hard.shots.length} hits`);
  const kS = avg(soft.shots.map((s) => s.speedOut * 3.6)), kH = avg(hard.shots.map((s) => s.speedOut * 3.6));
  assert.ok(kH > kS + 30, `a hard swing is a much faster ball (${kS.toFixed(0)} -> ${kH.toFixed(0)} km/h)`);
  for (const s of hard.shots) assert.ok(s.timingHit && s.timingHit.real && s.timingHit.real.blend === 0 && s.timingHit.real.headKmh > 70, JSON.stringify(s.timingHit && s.timingHit.real));
  // Swung the same way every time, whatever that way is, it is a sound stroke into the court.
  for (const r of [soft, play(() => R(900, turned(25), [0.3, 0.4, -0.87]))]) {
    assert.ok(r.g.stats.inCourt >= r.shots.length - 1, `${r.g.stats.inCourt} of ${r.shots.length} in`);
    assert.ok(r.shots.every((s) => Math.abs(s.timingHit.real.turnDeg) < 1e-6 && Math.abs(s.timingHit.real.faceDeg) < 1e-6));
  }
});

test('real swing in play: what the player does differently from their usual swing shows in the ball (Pro)', () => {
  // Four usual swings, then one that is different.
  const odd = (real) => play((i) => (i === 4 ? real : R(900)), { seconds: 45 });
  const base = odd(R(900));
  assert.ok(base.shots.length >= 5);
  const late = odd(R(900, turned(25))), early = odd(R(900, turned(-25)));
  assert.ok(azOf(late.shots[4]) > azOf(base.shots[4]) + 0.12, `late: the face is turned right, the ball goes right (${azOf(base.shots[4]).toFixed(2)} -> ${azOf(late.shots[4]).toFixed(2)})`);
  assert.ok(azOf(early.shots[4]) < azOf(base.shots[4]) - 0.12, 'early: left');
  assert.ok(late.shots[4].timingHit.real.turnDeg > 15 && early.shots[4].timingHit.real.turnDeg < -15);
  const open = odd(R(900, [0, 0.34, -0.94])), closed = odd(R(900, [0, -0.26, -0.966]));
  assert.ok(launchOf(open.shots[4]) > launchOf(base.shots[4]) + 0.05 && launchOf(closed.shots[4]) < launchOf(base.shots[4]) - 0.04, 'an opener face lifts it, a closed one drives it down');
  const brush = odd(R(1000, [0, 0, -1], [0, 0.6, -0.8])), chop = odd(R(900, [0, 0.2, -0.98], [0, -0.35, -0.94]));
  assert.ok(brush.shots[4].spinRpm.top > base.shots[4].spinRpm.top + 400, `a steeper path brushes topspin on (${base.shots[4].spinRpm.top.toFixed(0)} -> ${brush.shots[4].spinRpm.top.toFixed(0)} rpm)`);
  assert.ok(chop.shots[4].spinRpm.top < base.shots[4].spinRpm.top - 400, 'a chop under an open face slices');
  // The usual swing follows the player: the same different swing, repeated, becomes the usual one.
  const habit = play((i) => (i < 3 ? R(900) : R(900, turned(25))), { seconds: 90 });
  const t = habit.shots.map((s) => s.timingHit.real.turnDeg);
  assert.ok(t[3] > 15 && t.at(-1) < t[3] * 0.5, `the turn fades as it becomes the habit (${t[3].toFixed(0)} -> ${t.at(-1).toFixed(0)} deg)`);
  assert.ok(habit.ctl.realHabit.fh.n >= 8 && habit.ctl.realHabit.fh.az > 0.2);
  // A swing going backward is not a stroke: the timing shot is played.
  const back = play(() => ({ head: [0, 0, 1], rate: 900, axis: [1, 0, 0], normal: [0, 0, -1] }), { seconds: 20 });
  assert.ok(back.shots.length >= 2 && back.shots.every((s) => !s.timingHit.real));
});

test('real swing in play: Club and Rookie forgive what a court would not; no measurement plays as before', () => {
  // A player whose swings vary: heading +-13 deg, face +-7 deg, path +-9 deg, pace 650..1150 deg/s.
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const wild = () => {
    const az = rnd() * 0.45, el = rnd() * 0.25, up = 0.2 + rnd() * 0.3;
    const h = [Math.sin(az * 0.5), up, -1], hl = Math.hypot(...h);
    return { head: h.map((x) => x / hl), rate: 900 + rnd() * 500, axis: [1, 0, 0], normal: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)] };
  };
  const run = (assist) => { seed = 1; return play(wild, { assist, seconds: 110 }); };
  const pro = run('pro'), club = run('club'), rookie = run('rookie');
  for (const r of [pro, club, rookie]) assert.ok(r.shots.length >= 12, `${r.shots.length} hits`);
  const blend = (r) => r.shots[0].timingHit.real.blend;
  assert.ok(blend(pro) === 0 && blend(club) === REAL.blend.club && blend(rookie) === REAL.blend.rookie);
  const inRate = (r) => r.g.stats.inCourt / r.shots.length;
  const line = `${inRate(pro).toFixed(2)} pro, ${inRate(club).toFixed(2)} club, ${inRate(rookie).toFixed(2)} rookie`;
  assert.ok(inRate(rookie) >= 0.95, `Rookie keeps it in (${line})`);
  assert.ok(inRate(club) >= 0.7 && inRate(club) >= inRate(pro) + 0.15, `Club forgives most of it (${line})`);
  assert.ok(inRate(pro) < 0.8, `Pro plays the swing as it was (${line})`);
  // The pace is still the swing's on every level.
  for (const r of [club, rookie]) {
    const k = r.shots.map((s) => s.speedOut * 3.6);
    assert.ok(Math.max(...k) - Math.min(...k) > 15, 'fast and slow swings are fast and slow balls');
  }
  const none = play(() => null, { assist: 'club' });
  assert.ok(none.shots.length >= 5 && none.shots.every((s) => !s.timingHit.real), 'a swipe or a phone without the measurement is the timing shot');
  assert.ok(none.g.stats.inCourt >= none.shots.length - 1);
});

test('real swing: the swing detector hands the measured racket on to the swing event', () => {
  const det = createSwingDetector();
  let out = null;
  for (let i = 0; i < 80 && !out; i++) {
    const t = i * 5, rate = 1000 * Math.exp(-(((t - 150) / 45) ** 2));
    out = det.push({ t, rx: 0, ry: rate, rz: 0, dir: { upness: 0.1, dirX: 0, head: [0, 0.1, -0.99], rate, axis: [1, 0, 0], normal: [0, 0, -1] } });
  }
  assert.ok(out && out.real && Math.abs(out.real.rate - out.peak) < 1e-9 && out.real.normal[2] === -1);
  const ev = swingEvent(out, 1234, describeSwing);
  assert.deepEqual(ev.real, out.real);
  // A phone's swing has no measured face: nothing is passed.
  const det2 = createSwingDetector();
  let o2 = null;
  for (let i = 0; i < 80 && !o2; i++) {
    const t = i * 5, rate = 1000 * Math.exp(-(((t - 150) / 45) ** 2));
    o2 = det2.push({ t, rx: 0, ry: rate, rz: 0, dir: { upness: 0.1, dirX: 0 } });
  }
  assert.equal(o2.real, null);
  assert.equal(swingEvent(o2, 1, describeSwing).real, null);
});

test('real swing: court sense finds the nearest ball that is in, and the usual swing is calibrated with room to spare', () => {
  const court = createCourt();
  const C = v3(2.5, 1.0, 7.8);
  const judge = (v) => landingOf(C, v, v3(0, 0, 0), court);
  // Into the net: lifted until it is over; long: brought down; wide: turned in. Pace kept when a height exists.
  const net = v3(0, -1.5, -22), long = v3(0, 9, -24), wide = v3(16, 4, -16);
  for (const v of [net, long, wide]) {
    const sp = v.length();
    assert.notEqual(judge(v).kind, 'in');
    const r = courtFit(v, judge, 1);
    assert.ok(r.fitted && judge(v).kind === 'in', `${r.first} is brought in (${r.steps} steps)`);
    assert.ok(v.length() > sp * 0.8, 'with most of its pace');
  }
  // A cannon from the baseline has no height that is both over the net and in: pace comes off.
  const cannon = v3(0, 0, -50);
  const r = courtFit(cannon, judge, 1);
  assert.ok(r.fitted && r.pace < 0.95 && cannon.length() < 50);
  // Strength: half of the way is not yet in for a ball that was far off; none leaves it alone.
  const half = v3(0, -1.5, -22), none = v3(0, -1.5, -22);
  courtFit(half, judge, 0.5);
  assert.ok(half.y > -1.5 && half.y < net.y);
  assert.equal(courtFit(none, judge, 0).fitted, false);
  assert.ok(none.y === -1.5);
  assert.equal(courtFit(v3(0, 3.2, -19), judge, 1).steps, 0, 'a ball that is in is left as struck');
  // The usual swing: in, over the net with room, at the swing's own pace.
  const vIn = v3(-1, -1.5, 9);
  const j2 = (v, sp) => landingOf(C, v, sp, court);
  for (const rate of [500, 900, 1300]) {
    const s = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate, aimAz: -0.3, judge: j2 });
    assert.equal(j2(s.vel, s.spin).kind, 'in', `${rate} deg/s`);
    const lower = s.vel.clone();
    const el = Math.atan2(lower.y, Math.hypot(lower.x, lower.z)) - 0.012, h = Math.hypot(lower.x, lower.z), sp = lower.length();
    lower.set((lower.x / h) * Math.cos(el) * sp, Math.sin(el) * sp, (lower.z / h) * Math.cos(el) * sp);
    assert.equal(j2(lower, s.spin).kind, 'in', 'a little lower is still in');
  }
  const slow = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate: 500, aimAz: -0.3, judge: j2 });
  const quick = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate: 1100, aimAz: -0.3, judge: j2 });
  assert.ok(quick.vel.length() > slow.vel.length() * 1.3, 'a faster swing is a faster ball');
  assert.ok(Math.abs(Math.atan2(quick.vel.x, -quick.vel.z) + 0.3) < 0.12, 'toward the aim');
  // Later than usual: to the right of it; an opener face: higher.
  const late = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate: 900, aimAz: -0.3, dAz: 0.4, judge: j2 });
  const usual = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate: 900, aimAz: -0.3, judge: j2 });
  const open = calibratedStrike({ pos: C, vIn, spinIn: v3(0, 0, 0), rate: 900, aimAz: -0.3, dEl: 0.3, judge: j2 });
  assert.ok(Math.atan2(late.vel.x, -late.vel.z) > Math.atan2(usual.vel.x, -usual.vel.z) + 0.15);
  assert.ok(open.vel.y > usual.vel.y + 1);
});

test('real swing: the shot card says what the racket did', () => {
  assert.equal(realNote({ headKmh: 51.6, turnDeg: -14, faceDeg: 6.2, pathDeg: 3 }), 'Racket 52 km/h · turned left 14° · face open 6°');
  assert.equal(realNote({ headKmh: 40, turnDeg: 9, faceDeg: -7, pathDeg: -14 }), 'Racket 40 km/h · turned right 9° · face closed 7° · cut down');
  assert.equal(realNote({ headKmh: 40, turnDeg: 1, faceDeg: 0, pathDeg: 14 }), 'Racket 40 km/h · brushed up');
  assert.equal(realNote({ headKmh: 40, turnDeg: 1, faceDeg: 0, pathDeg: 2 }), 'Racket 40 km/h · your usual swing');
  assert.equal(realNote(null), null);
  assert.equal(realNote({}), null);
});
