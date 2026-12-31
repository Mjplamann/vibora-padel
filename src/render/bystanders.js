// Courtside people (round 7): the handful of figures close to the court (the people on the club's
// benches, the stadium's ball kids and umpire, the terrace at the beach) are the same skinned
// athletes as the players (skinnedHuman.js), posed seated or standing, breathing, and turning their
// heads after the ball. Until now they were the stands' impostor billboards (crowd.js), which hold
// up at 15 m in a crowd of thousands and read as toy blocks at 3 m beside a realistic player.
// The far crowd stays an impostor crowd: one draw call for thousands.
//
// createBystanders(specs) -> { group, count, update(dt, time, ball), react(kind, level), dispose() }
//   spec: { x, y, z, seated, seed, face?: {x, z} (looks there; default the court centre),
//           kit?: skinnedHuman kit fields, height?: m }
//   y is the floor under a standing person, the floor under the seat of a seated one (the seat is
//   SEAT_H above it, as in crowd.js).
// The pose maths lives in bystanderPose.js (pure, unit-tested).
import * as THREE from 'three';
import { createSkinnedHuman, kitFor } from './skinnedHuman.js';
import { SEAT_H, LOOK, yawToward, lookAngles, posePerson } from './bystanderPose.js';

export { SEAT_H, LOOK, yawToward, lookAngles, posePerson };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const POSED = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmR', 'upperArmL', 'foreArmR', 'foreArmL', 'thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL'];

/**
 * @param {Array<object>} specs
 * @param {{ name?: string, shadows?: boolean }} [o]  shadows: cast shadows (off for far or indoor rows)
 */
export function createBystanders(specs, { name = 'bystanders', shadows = true } = {}) {
  const group = new THREE.Group();
  group.name = name;
  const euler = new THREE.Euler();
  const people = specs.map((s, i) => {
    const seed = s.seed || `${name}-${i}`;
    const kit = kitFor(seed, s.kit || {});
    const human = createSkinnedHuman({ kit, height: s.height || null, lod: 1 });
    const face = s.face || { x: 0, z: clamp(s.z, -6, 6) * 0.5 };
    const yaw = yawToward(s.x, s.z, face.x, face.z);
    let h = 0;
    for (let k = 0; k < seed.length; k++) h = (Math.imul(h, 31) + seed.charCodeAt(k)) >>> 0;
    const p = {
      human, x: s.x, y: s.y || 0, z: s.z, yaw, seated: !!s.seated,
      phase: (h % 1000) / 1000, variant: ((h >>> 10) % 1000) / 1000,
      look: { yaw: 0, pitch: 0 }, eyeY: 0,
    };
    p.eyeY = p.y + (p.seated ? SEAT_H + 0.72 : 1.6) * human.scale;
    human.root.position.set(p.x, p.y, p.z);
    human.root.rotation.y = yaw;
    for (const k of ['0', '1', 'shadow']) {
      const m = human.meshes[k];
      if (m) {
        m.castShadow = shadows && m.castShadow;
        m.frustumCulled = true;
      }
    }
    // The baked athletes arrive later and rebuild the meshes: keep the shadow choice.
    human.onRebuild = () => {
      for (const k of ['0', '1', 'shadow']) {
        const m = human.meshes[k];
        if (m && !shadows) m.castShadow = false;
      }
    };
    group.add(human.root);
    return p;
  });

  let cheer = 0, cheerTarget = 0, cheerHold = 0;
  function apply(p, time) {
    const pose = posePerson(p, time, p.look, cheer * (0.5 + p.variant * 0.5));
    const bones = p.human.bones;
    for (const k of POSED) {
      const a = pose[k];
      bones[k].quaternion.setFromEuler(euler.set(a[0], a[1], a[2], 'XYZ'));
    }
    p.human.root.position.y = p.y + pose.drop * p.human.scale;
  }
  for (const p of people) apply(p, 0);

  return {
    group,
    get count() { return people.length; },
    people,
    update(dt, time, ball = null) {
      if (cheerHold > 0) {
        cheerHold -= dt;
        if (cheerHold <= 0) cheerTarget = 0;
      }
      cheer += (cheerTarget - cheer) * Math.min(1, dt * 4);
      const k = Math.min(1, dt * LOOK.rate);
      for (const p of people) {
        const want = lookAngles(p, ball);
        p.look.yaw += (want.yaw - p.look.yaw) * k;
        p.look.pitch += (want.pitch - p.look.pitch) * k;
        apply(p, time);
      }
    },
    /** Venue reactions (crowdDirector kinds): the people at the court clap along with the stands. */
    react(kind, level = 1) {
      if (kind === 'applause' || kind === 'cheer' || kind === 'roar') {
        cheerTarget = Math.min(1, 0.45 + level * 0.55);
        cheerHold = kind === 'roar' ? 2.6 : 1.6;
      }
    },
    dispose() {
      for (const p of people) {
        p.human.root.removeFromParent();
        p.human.dispose();
      }
    },
  };
}
