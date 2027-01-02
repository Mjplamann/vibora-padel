// Captured movement loops (render/animation/strokesMocap.js MOCAP_LOOPS, strokes.js loopFor,
// animator.js): a moving athlete runs and shuffles like the captured players, each loop played by
// distance covered with its planted foot pinned to the floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { BONES } from '../src/render/humanModel.js';
import { MOCAP_LOOPS } from '../src/render/animation/strokesMocap.js';
import { loopFor, setStrokeSet, LOOP_COUNT } from '../src/render/animation/strokes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const hook = `
const three = ${JSON.stringify(pathToFileURL(join(ROOT, 'vendor/three/three.module.js')).href)};
const addons = ${JSON.stringify(pathToFileURL(join(ROOT, 'vendor/three/addons/')).href)};
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: three, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: addons + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

test('the loops: a cycle each, closed end to start, with a ground pace and planted feet marked', () => {
  assert.ok(LOOP_COUNT >= 20, `${LOOP_COUNT} loops`);
  for (const l of MOCAP_LOOPS) {
    assert.ok(l.speed > 0.5 && l.speed < 4.5 && l.T > 0.3 && l.T < 3, `pace ${l.speed} m/s over ${l.T} s`);
    assert.ok(Math.abs(Math.hypot(l.v[0], l.v[1]) - l.speed) < 0.02);
    const k = l.keys, a = k[0], z = k[k.length - 1];
    assert.equal(a.p, 0); assert.equal(z.p, 1);
    for (let i = 1; i < k.length; i++) assert.ok(k[i].p > k[i - 1].p, 'keys in order');
    for (const c of ['fr', 'fl', 'g']) for (let j = 0; j < 3; j++) assert.equal(a[c][j], z[c][j], 'the loop closes');
    assert.ok(k.some((q) => q.frd) && k.some((q) => q.fld), 'both feet touch down');
    assert.ok(k.some((q) => !q.frd) && k.some((q) => !q.fld), 'both feet leave the floor');
    for (const q of k) assert.ok(Math.hypot(q.fr[0], q.fr[2]) < 1.1 && Math.hypot(q.fl[0], q.fl[2]) < 1.1 && q.fr[1] < 0.9 && q.fl[1] < 0.9);
  }
});

test('loopFor picks by direction of travel and keeps the one already playing', () => {
  setStrokeSet('captured');
  for (const [r, f] of [[0, 3], [0, 1.6], [0, -1.6], [1.4, 0], [-1.2, 0], [1.5, 2]]) {
    const l = loopFor(r, f);
    const dot = (r * l.v[0] + f * l.v[1]) / (Math.hypot(r, f) * l.speed);
    assert.ok(dot > 0.8, `moving (${r}, ${f}) plays a loop heading (${l.v}), cos ${dot.toFixed(2)}`);
  }
  const a = loopFor(0, 2.4);
  assert.equal(loopFor(0.15, 2.5, a), a, 'a small change of course keeps the loop');
  setStrokeSet('authored');
  assert.equal(loopFor(0, 3), null, 'the authored set has no loops');
  setStrokeSet('captured');
});

async function mockHuman() {
  const THREE = await import('three');
  const { handBindQuat } = await import('../src/render/skinnedHuman.js');
  const root = new THREE.Group(), rig = new THREE.Group();
  root.add(rig);
  const bones = {};
  const list = BONES.map((b) => { const o = new THREE.Bone(); o.name = b.name; bones[b.name] = o; return o; });
  BONES.forEach((b, i) => {
    const pp = b.parent >= 0 ? BONES[b.parent].pos : [0, 0, 0];
    list[i].position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]);
    (b.parent >= 0 ? list[b.parent] : rig).add(list[i]);
  });
  return { THREE, human: { root, rig, bones, handQuat: { R: handBindQuat('R'), L: handBindQuat('L') }, scale: 1, handed: 'right', strokeStyle: 0 } };
}

test('a running athlete: the loop plays, a planted foot holds the floor, legs stay leg-length, and feet never jump', async () => {
  const { THREE, human } = await mockHuman();
  const { createActorAnimator } = await import('../src/render/animation/animator.js');
  const anim = createActorAnimator(human);
  const st = { pos: { x: 0, y: 0, z: -6 }, vel: { x: 0, y: 0, z: 0 }, facing: 0, stroke: null, swingPhase: 0, holding: 'ready', handed: 'right' };
  // Stand, run forward, stop, shuffle sideways, swing, run diagonally back, stop.
  const script = [[0.4, 0, 0], [1.2, 0, 3], [0.6, 0, 0], [1.0, -1.8, 0], [0.7, 0, 0, 'forehand'], [1.0, 2, -2], [0.7, 0, 0]];
  const dt = 1 / 120, v = new THREE.Vector3(), hip = new THREE.Vector3();
  let t = 0, seg = 0, segT = 0, prev = null, fastest = 0, longest = 0, slide = 0, pinned = 0, looped = 0, lift = 0;
  const was = {};
  while (seg < script.length) {
    const [dur, tx, tz, stroke] = script[seg];
    const a = 9 * dt;
    st.vel.x += Math.max(-a, Math.min(a, tx - st.vel.x)); st.vel.z += Math.max(-a, Math.min(a, tz - st.vel.z));
    st.pos.x += st.vel.x * dt; st.pos.z += st.vel.z * dt;
    st.stroke = stroke || null; st.holding = stroke ? 'swing' : 'ready'; st.swingPhase = stroke ? Math.min(1, segT / dur) : 0;
    anim.update(st, dt, { time: t, ball: { x: 0, y: 1, z: 5 } });
    t += dt; segT += dt;
    if (segT >= dur) { seg++; segT = 0; }
    human.root.updateMatrixWorld(true);
    human.bones.hips.getWorldPosition(hip);
    const f = { R: human.bones.footR.getWorldPosition(new THREE.Vector3()), L: human.bones.footL.getWorldPosition(new THREE.Vector3()) };
    const lp = anim.loop;
    if (lp) looped += dt;
    for (const s of ['R', 'L']) {
      assert.ok(Number.isFinite(f[s].x + f[s].y + f[s].z));
      longest = Math.max(longest, f[s].distanceTo(hip));
      if (lp) lift = Math.max(lift, f[s].y);
      if (prev) {
        const d = v.subVectors(f[s], prev[s]).length();
        fastest = Math.max(fastest, d / dt);
        const on = !!lp && lp.weight === 1 && (s === 'R' ? lp.plantedR : lp.plantedL);
        if (on && was[s]) { slide += Math.hypot(f[s].x - prev[s].x, f[s].z - prev[s].z); pinned += dt; }
        was[s] = on;
      }
    }
    prev = f;
  }
  assert.ok(looped > 2.5, `loops played for ${looped.toFixed(1)} s of the moving time`);
  assert.ok(pinned > 1, `feet were planted for ${pinned.toFixed(1)} foot-seconds`);
  // Steady running holds the floor exactly; what is left is a foot drawn in after a hard change of pace.
  assert.ok(slide / pinned < 0.3, `a planted foot slides ${(slide / pinned).toFixed(3)} m/s`);
  assert.ok(lift > 0.2, `a running foot lifts ${lift.toFixed(2)} m`);
  assert.ok(longest < 0.96, `longest hip-to-ankle ${longest.toFixed(2)} m`);
  assert.ok(fastest < 22, `fastest foot ${fastest.toFixed(1)} m/s`);
});

test('between points a standing athlete is not a statue: captured idles and warm-ups play in turn, feet never jump', async () => {
  const { THREE, human } = await mockHuman();
  const { createActorAnimator } = await import('../src/render/animation/animator.js');
  const { IDLE_COUNT, idleVariant } = await import('../src/render/animation/strokes.js');
  assert.ok(IDLE_COUNT >= 3, `${IDLE_COUNT} idle clips`);
  for (let i = 0; i < IDLE_COUNT; i++) { const c = idleVariant(i); assert.ok(c.dur > 1 && c.dur <= 7.2 && c.keys.length > 8); }
  const anim = createActorAnimator(human);
  const st = { pos: { x: 0, y: 0, z: -6 }, vel: { x: 0, y: 0, z: 0 }, facing: 0, stroke: null, swingPhase: 0, holding: 'ready', handed: 'right' };
  const dt = 1 / 60, hand = new THREE.Vector3(), v = new THREE.Vector3();
  let lo = 9, hi = -9, prev = null, fastest = 0, longest = 0;
  for (let i = 0; i < 60 * 24; i++) {
    anim.update(st, dt, { time: i * dt, ball: null }); // no ball in play: between points
    human.root.updateMatrixWorld(true);
    human.bones.handR.getWorldPosition(hand);
    assert.ok(Number.isFinite(hand.x + hand.y + hand.z));
    if (i > 120) { lo = Math.min(lo, hand.y); hi = Math.max(hi, hand.y); }
    const f = { R: human.bones.footR.getWorldPosition(new THREE.Vector3()), L: human.bones.footL.getWorldPosition(new THREE.Vector3()) };
    const hip = human.bones.hips.getWorldPosition(new THREE.Vector3());
    for (const s of ['R', 'L']) { longest = Math.max(longest, f[s].distanceTo(hip)); if (prev) fastest = Math.max(fastest, v.subVectors(f[s], prev[s]).length() / dt); }
    prev = f;
  }
  assert.ok(hi - lo > 0.12, `the racket hand moves through ${(hi - lo).toFixed(2)} m of height over 24 s`);
  assert.ok(fastest < 6, `fastest foot ${fastest.toFixed(1)} m/s`);
  assert.ok(longest < 0.97, `longest hip-to-ankle ${longest.toFixed(2)} m`);
});
