// Pose maths of the courtside people (render/bystanders.js): pure, no THREE, unit-tested
// (tests/bystanders.test.mjs). The model faces +z; R is the model's -x side; bones bind at identity.

/** Seat height above a seated person's floor (m): crowd.js seats its impostors' hips at 0.47. */
export const SEAT_H = 0.47;
/** How far the head and chest follow the ball (rad) and how fast (1/s). */
export const LOOK = Object.freeze({ maxYaw: 1.05, maxPitch: 0.4, head: 0.62, chest: 0.22, rate: 5 });

const wrapPi = (a) => {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Yaw (rad, about +Y, 0 = facing +z) that turns a person at (x, z) toward (tx, tz). */
export function yawToward(x, z, tx, tz) {
  return Math.atan2(tx - x, tz - z);
}

/**
 * Where a person looks, relative to their own facing: { yaw, pitch } (rad), clamped to what a neck
 * and a turn of the shoulders can do. ball null: straight ahead.
 */
export function lookAngles(person, ball) {
  if (!ball || !Number.isFinite(ball.x) || !Number.isFinite(ball.z)) return { yaw: 0, pitch: 0 };
  const dx = ball.x - person.x, dz = ball.z - person.z;
  const yaw = clamp(wrapPi(Math.atan2(dx, dz) - person.yaw), -LOOK.maxYaw, LOOK.maxYaw);
  const eye = person.eyeY ?? 1.6;
  const pitch = clamp(Math.atan2((Number.isFinite(ball.y) ? ball.y : eye) - eye, Math.max(1, Math.hypot(dx, dz))), -LOOK.maxPitch, LOOK.maxPitch);
  return { yaw, pitch };
}

/**
 * Bone angles (rad, Euler XYZ on bind-identity bones; the model faces +z, R is the model's -x side)
 * of a relaxed person. Pure.
 * @param {{ seated: boolean, phase: number, variant: number }} p  variant 0..1 picks the stance
 * @param {number} time s
 * @param {{ yaw: number, pitch: number }} look  smoothed look angles
 * @param {number} cheer 0..1 (arms come up while the venue applauds)
 */
export function posePerson(p, time, look, cheer = 0) {
  const br = Math.sin(time * 1.3 + p.phase * 6.283) * 0.012; // breathing
  const sway = Math.sin(time * 0.37 + p.phase * 9.1) * 0.02; // weight shifting
  const out = {
    hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0],
    upperArmR: [0, 0, 0], upperArmL: [0, 0, 0], foreArmR: [0, 0, 0], foreArmL: [0, 0, 0],
    thighR: [0, 0, 0], thighL: [0, 0, 0], shinR: [0, 0, 0], shinL: [0, 0, 0], footR: [0, 0, 0], footL: [0, 0, 0],
    /** Height of the root above the person's floor, in units of the person's scale (0 standing). */
    drop: 0,
  };
  // Head and shoulders after the ball.
  out.chest[1] = look.yaw * LOOK.chest;
  out.neck[1] = look.yaw * LOOK.head * 0.45;
  out.head[1] = look.yaw * LOOK.head * 0.55;
  out.head[0] = -look.pitch * 0.7;
  out.chest[0] = br;
  const up = clamp(cheer, 0, 1);
  if (p.seated) {
    // Thighs forward along the seat, shins down, a slight lean on the forearms.
    const spread = 0.08 + p.variant * 0.1;
    out.thighR = [-1.48, 0, -spread];
    out.thighL = [-1.48, 0, spread];
    out.shinR = [1.5 + p.variant * 0.15, 0, 0];
    out.shinL = [1.5 - p.variant * 0.1, 0, 0];
    out.footR = [-0.05, 0, 0];
    out.footL = [-0.05, 0, 0];
    const lean = 0.1 + p.variant * 0.16;
    out.spine[0] = lean * 0.6 + br;
    out.chest[0] += lean * 0.4;
    out.neck[0] = -lean * 0.5;
    // Hands on the thighs; clapping height while cheering.
    out.upperArmR = [-0.42 - lean * 0.5 - up * 0.5, 0, 0.27];
    out.upperArmL = [-0.42 - lean * 0.5 - up * 0.5, 0, -0.27];
    // (The arm binds 20 deg out from the body: +z roll on the R side brings a segment in.)
    out.foreArmR = [-0.9 - up * 0.7, 0, 0.5 + up * 0.35];
    out.foreArmL = [-0.9 - up * 0.7, 0, -0.5 - up * 0.35];
    out.drop = SEAT_H - 0.9; // hips sit on the seat (the bind hips are ~0.93 up, the thigh has thickness)
  } else {
    // Standing at ease: arms in from the bind A-pose, weight on one leg, a slow sway.
    const side = p.variant < 0.5 ? 1 : -1;
    out.hips[2] = side * 0.035 + sway;
    out.spine[2] = -side * 0.03 - sway * 0.6;
    out.thighR = [side > 0 ? -0.1 : 0.02, 0, 0];
    out.thighL = [side > 0 ? 0.02 : -0.1, 0, 0];
    out.shinR = [side > 0 ? 0.2 : 0, 0, 0];
    out.shinL = [side > 0 ? 0 : 0.2, 0, 0];
    out.footR = [side > 0 ? -0.1 : -0.02, 0, 0];
    out.footL = [side > 0 ? -0.02 : -0.1, 0, 0];
    const fold = p.variant > 0.7 ? 1 : 0; // some stand with their hands together in front
    out.upperArmR = [-0.08 - fold * 0.25 - up * 0.9, 0, 0.27];
    out.upperArmL = [-0.08 - fold * 0.25 - up * 0.9, 0, -0.27];
    out.foreArmR = [-0.22 - fold * 0.75 - up * 0.9, 0, 0.3 + fold * 0.45 + up * 0.35];
    out.foreArmL = [-0.22 - fold * 0.75 - up * 0.9, 0, -0.3 - fold * 0.45 - up * 0.35];
  }
  return out;
}
