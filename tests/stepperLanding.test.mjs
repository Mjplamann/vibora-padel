// A foot in the air does not jump when its stance changes mid-step (a swing ending), and a foot
// adopted from captured footwork stays where it was put (render/animation/stepper.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStepper } from '../src/render/animation/stepper.js';

const READY = { R: [0.17, 0], L: [-0.17, 0] };
const WIDE = { R: [0.45, 0.3], L: [-0.45, -0.3] };

test('a stance that changes while a foot is in the air moves its landing spot, it does not teleport the foot', () => {
  const st = createStepper();
  st.reset(0, 0, 0, READY);
  const inp = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, stance: READY };
  const dt = 1 / 120;
  let worst = 0, prev = null, switched = false;
  for (let i = 0; i < 360; i++) {
    inp.x = Math.min(0.6, i * dt * 1.5); inp.vx = inp.x < 0.6 ? 1.5 : 0; // a short move starts steps
    const inAir = !st.feet.R.planted || !st.feet.L.planted;
    if (!switched && i > 20 && inAir) { inp.stance = WIDE; switched = true; }
    st.update(dt, inp);
    const now = { R: [st.feet.R.x, st.feet.R.z], L: [st.feet.L.x, st.feet.L.z] };
    if (prev) for (const s of ['R', 'L']) worst = Math.max(worst, Math.hypot(now[s][0] - prev[s][0], now[s][1] - prev[s][1]));
    prev = now;
  }
  assert.ok(switched, 'the stance changed mid-step');
  assert.ok(worst / dt < 9, `fastest foot ${(worst / dt).toFixed(1)} m/s`);
});

test('an adopted foot is planted where it was put', () => {
  const st = createStepper();
  st.reset(0, 0, 0, READY);
  st.adopt('R', 0.4, 0.5, 0.3);
  const f = st.feet.R;
  assert.ok(f.planted && f.x === 0.4 && f.z === 0.5 && f.yaw === 0.3 && f.y === 0);
});
