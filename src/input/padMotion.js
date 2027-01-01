// Phone racket (round 8): the phone is held like a padel racket and swung; its gyroscope becomes the
// swing. This module is the pure part: it turns a stream of motion samples into swing events
// (when, how hard, how much up or down, how far across) and is shared by the phone page
// (src/pad/pad.js) and the tests. No DOM, no THREE.
//
// Frames. The device frame is the W3C one: x to the right of the screen, y to its top, z out of the
// screen. rotationRate is deg/s about those axes (alpha about z, beta about x, gamma about y).
// The racket head is the top of the phone (+y), so a rotation w moves the head with v = w x y.
// deviceorientation (alpha, beta, gamma) gives the device-to-earth rotation (earth z up), which is
// where "up" comes from; "forward" (toward the screen) is set once by pointing the phone at it.

export const PAD = Object.freeze({
  /** Angular speed (deg/s) that opens a swing; carrying the phone around stays below it. */
  onRate: 240,
  /** A swing counts only if its peak reaches this (deg/s). */
  minPeak: 340,
  /** The swing ends when the speed falls below offRatio x its peak. */
  offRatio: 0.6,
  /** ...or after this long (ms), whatever the speed. */
  maxMs: 700,
  /** No second swing sooner than this after one ended (ms): the follow-through is not a stroke. */
  refractoryMs: 260,
  /** Peak angular speed (deg/s) of the softest and of a full stroke (effort 0.1 .. 1). */
  softRate: 340,
  fullRate: 1250,
  /** Share of the head's speed that goes across the body on a neutral stroke (see dirX). */
  neutralAcross: 0.55,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Effort 0.1 .. 1 of a swing's peak angular speed (deg/s). */
export function effortOfRate(peak) {
  if (!Number.isFinite(peak)) return 0.1;
  return clamp(0.1 + 0.9 * ((peak - PAD.softRate) / (PAD.fullRate - PAD.softRate)), 0.1, 1);
}

/**
 * Device-to-earth rotation of a deviceorientation reading (degrees), row-major 3x3 (W3C: Z-X'-Y'').
 * Earth z is up; x and y are the horizontal reference the device reports against.
 */
export function orientationMatrix(alpha, beta, gamma) {
  const d = Math.PI / 180;
  const cA = Math.cos((alpha || 0) * d), sA = Math.sin((alpha || 0) * d);
  const cB = Math.cos((beta || 0) * d), sB = Math.sin((beta || 0) * d);
  const cG = Math.cos((gamma || 0) * d), sG = Math.sin((gamma || 0) * d);
  return [
    cA * cG - sA * sB * sG, -cB * sA, cG * sA * sB + cA * sG,
    cG * sA + cA * sB * sG, cA * cB, sA * sG - cA * cG * sB,
    -cB * sG, sB, cB * cG,
  ];
}

const mul = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

/**
 * The horizontal "forward" (toward the screen) of a phone pointed at it: the top of the phone's
 * direction, or the back of the phone's when the phone is held upright. Unit [x, y] in earth
 * coordinates, or null when the matrix is missing.
 */
export function forwardOf(m) {
  if (!m) return null;
  const top = mul(m, 0, 1, 0), back = mul(m, 0, 0, -1);
  const ht = Math.hypot(top[0], top[1]), hb = Math.hypot(back[0], back[1]);
  const v = ht >= hb ? top : back, h = Math.max(ht, hb);
  return h > 1e-3 ? [v[0] / h, v[1] / h] : null;
}

/**
 * Direction of the racket head at a swing's peak.
 * @param {{ rx: number, ry: number, rz: number }} w angular velocity, device frame (deg/s)
 * @param {number[]|null} m device-to-earth matrix at that moment
 * @param {number[]|null} fwd forwardOf() of the calibration
 * @returns {{ upness: number, dirX: number }} upness -1 (down) .. 1 (up); dirX -1 (left) .. 1
 *   (right) as the player faces the screen, with the natural sweep across the body taken out so
 *   a neutral forehand or backhand aims straight. Both 0 when the orientation is unknown.
 */
export function headDirection(w, m, fwd) {
  // v = w x (0, 1, 0) in the device frame.
  const vx = -w.rz, vy = 0, vz = w.rx;
  const sp = Math.hypot(vx, vz);
  if (!m || sp < 1e-6) return { upness: 0, dirX: 0 };
  const e = mul(m, vx / sp, vy, vz / sp);
  const upness = clamp(e[2], -1, 1);
  if (!fwd) return { upness, dirX: 0 };
  // Right of the player facing forward: forward turned a quarter turn clockwise seen from above.
  const across = e[0] * fwd[1] - e[1] * fwd[0];
  const side = across < 0 ? -1 : 1;
  const dirX = clamp((across - side * PAD.neutralAcross) / (1 - PAD.neutralAcross), -1, 1);
  return { upness, dirX };
}

/**
 * Swing detector. push() a sample per devicemotion event; it returns a swing when one ends.
 * sample: { t (ms), rx, ry, rz (deg/s, device x / y / z), m?: orientation matrix at that time,
 *           dir?: { upness, dirX } already worked out for this sample }
 * swing:  { tPeak (ms), peak (deg/s), effort, upness, dirX, ms (duration) }
 */
export function createSwingDetector(opts = {}) {
  const P = { ...PAD, ...opts };
  let fwd = null;
  let sw = null; // { t0, peak, tPeak, w, m }
  let quietUntil = -Infinity;
  return {
    /** Calibration: the phone points at the screen now (matrix of the current orientation). */
    setForward(m) {
      fwd = forwardOf(m);
      return !!fwd;
    },
    get calibrated() { return !!fwd; },
    get swinging() { return !!sw; },
    push(s) {
      if (!s || !Number.isFinite(s.t)) return null;
      const rate = Math.hypot(s.rx || 0, s.ry || 0, s.rz || 0);
      if (!sw) {
        if (rate >= P.onRate && s.t >= quietUntil) sw = { t0: s.t, peak: rate, tPeak: s.t, w: { rx: s.rx || 0, ry: s.ry || 0, rz: s.rz || 0 }, m: s.m || null, dir: s.dir || null };
        return null;
      }
      if (rate > sw.peak) {
        sw.peak = rate;
        sw.tPeak = s.t;
        sw.w = { rx: s.rx || 0, ry: s.ry || 0, rz: s.rz || 0 };
        sw.m = s.m || sw.m;
        sw.dir = s.dir || sw.dir;
      }
      const over = rate < sw.peak * P.offRatio || s.t - sw.t0 > P.maxMs;
      if (!over) return null;
      const done = sw;
      sw = null;
      quietUntil = s.t + P.refractoryMs;
      if (done.peak < P.minPeak) return null;
      // A source that works out the head's direction itself (input/joycon.js) passes it as sample.dir.
      const d = done.dir || headDirection(done.w, done.m, fwd);
      // A source that measures the racket itself (head travel, turning rate, axis, face) passes it on as `real`.
      const real = d.head && d.normal && d.axis && d.rate > 0 ? { head: d.head, rate: d.rate, axis: d.axis, normal: d.normal } : null;
      return { tPeak: done.tPeak, peak: done.peak, effort: effortOfRate(done.peak), upness: d.upness, dirX: d.dirX, ms: s.t - done.t0, real };
    },
    reset() {
      sw = null;
      quietUntil = -Infinity;
    },
  };
}

/**
 * The swipe-style swing event (input/swipe.js shape) of a phone swing, for the touch controller.
 * @param {{ effort, upness, dirX }} sw
 * @param {number} tSwing performance ms on the game's clock when the swing peaked
 * @param {(shape: object) => object} describe input/swipe.js describeSwing
 */
export function swingEvent(sw, tSwing, describe) {
  const up = clamp(Number.isFinite(sw.upness) ? sw.upness : 0, -1, 1);
  const x = clamp(Number.isFinite(sw.dirX) ? sw.dirX : 0, -1, 1);
  const n = Math.hypot(x, up) || 1;
  // A unit screen direction (y up) standing in for the swipe's: a level swing with no aim points
  // "forward" on a screen, which a swipe draws as straight up the glass with no topspin meant, so
  // the vertical part is the measured upness alone (no unit-length padding).
  const dir = { x: n > 1 ? x / n : x, y: n > 1 ? up / n : up };
  const effort = clamp(Number.isFinite(sw.effort) ? sw.effort : 0.5, 0.05, 1);
  const shape = { dir, length: 0.5, curve: 0, effort };
  const d = describe(shape);
  return {
    type: 'swing', id: 'pad', tSwing, tStart: tSwing - 120, tEnd: tSwing + 60,
    effort, speed: 1 + 3 * effort, length: shape.length, dir, curve: 0,
    aimX: d.aimX, upness: d.upness, curved: d.curved, lob: d.lob, path: d.path, hint: d.hint,
    x: 0, y: 0, pad: true,
    // The measured racket at the swing's peak (court axes), when the source has one: the ball then
    // leaves the strings by it (game/realSwing.js).
    real: sw.real || null,
  };
}
