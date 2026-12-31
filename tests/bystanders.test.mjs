import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEAT_H, LOOK, yawToward, lookAngles, posePerson } from '../src/render/bystanderPose.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('bystanders: a person faces where they are told (0 = +z, +x is a quarter turn)', () => {
  assert.ok(near(yawToward(0, 0, 0, 5), 0));
  assert.ok(near(yawToward(0, 0, 5, 0), Math.PI / 2));
  assert.ok(near(yawToward(6.6, 1, 0, 1), -Math.PI / 2), 'a bench on the right faces the court');
});

test('bystanders: heads follow the ball within what a neck can do', () => {
  const p = { x: 6.6, z: 0, yaw: -Math.PI / 2, eyeY: 1.2 };
  assert.deepEqual(lookAngles(p, null), { yaw: 0, pitch: 0 });
  const ahead = lookAngles(p, { x: 0, y: 1.2, z: 0 });
  assert.ok(near(ahead.yaw, 0) && near(ahead.pitch, 0));
  const farEnd = lookAngles(p, { x: 0, y: 1.2, z: -9 });
  const nearEnd = lookAngles(p, { x: 0, y: 1.2, z: 9 });
  assert.ok(farEnd.yaw * nearEnd.yaw < 0, 'opposite ends of the court turn the head opposite ways');
  const behind = lookAngles(p, { x: 20, y: 1.2, z: 0.1 });
  assert.ok(Math.abs(behind.yaw) <= LOOK.maxYaw + 1e-9);
  const lob = lookAngles(p, { x: 0, y: 30, z: 0 });
  assert.ok(lob.pitch > 0 && lob.pitch <= LOOK.maxPitch + 1e-9);
});

test('bystanders: seated people sit (thighs forward, shins down, hips on the seat), standing ones stand', () => {
  const look = { yaw: 0.4, pitch: 0.1 };
  const sit = posePerson({ seated: true, phase: 0.3, variant: 0.5 }, 2, look);
  assert.ok(sit.thighR[0] < -1.3 && sit.thighL[0] < -1.3, 'thighs along the seat');
  assert.ok(Math.abs(sit.thighR[0] + sit.shinR[0]) < 0.3, 'shins hang down');
  assert.ok(near(sit.drop, SEAT_H - 0.9));
  const stand = posePerson({ seated: false, phase: 0.3, variant: 0.2 }, 2, look);
  assert.equal(stand.drop, 0);
  assert.ok(Math.abs(stand.thighR[0]) < 0.3 && Math.abs(stand.thighL[0]) < 0.3);
  // Arms come in from the A-pose on both sides, mirrored.
  assert.ok(stand.upperArmR[2] > 0 && stand.upperArmL[2] < 0);
  assert.ok(stand.foreArmR[2] > 0 && stand.foreArmL[2] < 0 && sit.foreArmR[2] > 0 && sit.foreArmL[2] < 0, 'forearms roll in, not out');
  // The head carries most of the turn, the chest a little.
  assert.ok(Math.abs(stand.neck[1] + stand.head[1]) > Math.abs(stand.chest[1]));
  for (const pose of [sit, stand]) for (const k of Object.keys(pose)) {
    if (Array.isArray(pose[k])) assert.ok(pose[k].every(Number.isFinite), k);
  }
});

test('bystanders: applause lifts the hands', () => {
  const p = { seated: true, phase: 0.1, variant: 0.4 };
  const calm = posePerson(p, 1, { yaw: 0, pitch: 0 }, 0);
  const clap = posePerson(p, 1, { yaw: 0, pitch: 0 }, 1);
  assert.ok(clap.upperArmR[0] < calm.upperArmR[0] && clap.foreArmL[0] < calm.foreArmL[0]);
});
