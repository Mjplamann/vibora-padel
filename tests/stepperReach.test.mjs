import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStepper, STEP } from '../src/render/animation/stepper.js';

const stance = { R: [0.17, 0], L: [-0.17, 0] };

/** Runs a body at `speed` m/s along `dir` (rad) and returns the furthest a foot got from it. */
function furthest(speed, dir, { jump = 0 } = {}) {
  const s = createStepper();
  s.reset(0, 0, 0, stance);
  let x = 0, z = 0, worst = 0, steps = 0;
  const dt = 1 / 60;
  for (let t = 0; t < 3; t += dt) {
    const v = t < 0.3 ? 0 : t < 2.2 ? speed : 0;
    const vx = Math.sin(dir) * v, vz = Math.cos(dir) * v;
    x += vx * dt; z += vz * dt;
    if (jump && Math.abs(t - 1) < dt / 2) x += jump;
    const st = s.update(dt, { x, z, vx, vz, yaw: 0, stance });
    steps = st.stepCount;
    for (const side of ['R', 'L']) worst = Math.max(worst, Math.hypot(s.feet[side].x - x, s.feet[side].z - z));
  }
  return { worst, steps, feet: s.feet, x, z };
}

test('footwork: feet stay within a leg\'s reach of the body at any speed (no legs stretched behind a sprint)', () => {
  for (const dir of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const v of [1, 2, 3.5, 5, 6.5, 8]) {
      const r = furthest(v, dir);
      assert.ok(r.worst <= STEP.reach + 1e-6, `${v} m/s toward ${dir.toFixed(2)}: a foot ${r.worst.toFixed(2)} m from the body`);
      assert.ok(r.steps >= 2, 'and the player steps');
    }
  }
  // At rest the feet are planted under the body again.
  const r = furthest(6.5, 0);
  for (const side of ['R', 'L']) assert.ok(Math.hypot(r.feet[side].x - r.x, r.feet[side].z - r.z) < 0.45 && r.feet[side].planted);
});

test('footwork: a body moved to another place takes its feet along', () => {
  const r = furthest(0, 0, { jump: 3 });
  assert.ok(r.worst < 0.3, `feet ${r.worst.toFixed(2)} m behind after a 3 m jump`);
});
