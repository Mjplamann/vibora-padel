// Live racket tracking (round 9): where a swung stick (a Joy-Con) points, all the time, so the arm
// on screen rises, drops and turns with the player's, and the path of a swing aims the ball.
//
// An inertial sensor knows how it turns and which way is down; it does not know where it is in the
// room. So this module gives an ORIENTATION, in the court's axes (x to the player's right, y up,
// -z toward the net), never a position:
//   - createOrientation: gyroscope integrated into a rotation, pulled toward the accelerometer's
//     "up" whenever the stick is calm, with the gyroscope's resting offset learned on the way;
//   - createRacketAim: that rotation read as a racket (head axis, string-face normal) plus the
//     direction of the head's motion (for the swing's aim). "Forward" is wherever the stick rests:
//     the heading relaxes toward it over a few seconds, so the gyroscope's drift never builds up,
//     and recenter() sets it at once.
//
// Device axes (Joy-Con, both hands): +x points toward the shoulder buttons, which is the racket's
// head when the stick is held by its lower end. The right Joy-Con's y and z are reversed against
// the left one's, which is a half turn about x: nothing here depends on those two axes' signs.
//
// Pure: no DOM, no THREE (tests/racketPose.test.mjs).

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = (v) => Math.hypot(v[0], v[1], v[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const n = hyp(v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Quaternions [w, x, y, z]; q rotates stick axes into world axes (world y up).
export function qmul(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
export const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
export function qnorm(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
/** Rotation by `angle` (rad) about the unit `axis`. */
export function qaxis(axis, angle) {
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
}
export function qrot(q, v) {
  const p = qmul(qmul(q, [0, v[0], v[1], v[2]]), qconj(q));
  return [p[1], p[2], p[3]];
}
/** The shortest rotation taking unit a onto unit b. */
function qbetween(a, b) {
  const c = cross(a, b), s = hyp(c), d = dot(a, b);
  if (s < 1e-9) return d > 0 ? [1, 0, 0, 0] : qaxis(Math.abs(a[0]) < 0.9 ? unit(cross(a, [1, 0, 0])) : unit(cross(a, [0, 1, 0])), Math.PI);
  return qaxis([c[0] / s, c[1] / s, c[2] / s], Math.atan2(s, d));
}

export const AIM = Object.freeze({
  /** The racket head and the string face in the stick's own axes. */
  head: Object.freeze([1, 0, 0]),
  face: Object.freeze([0, 0, 1]),
  /** Gravity pulls the estimate upright with this time constant (s) while the stick is calm. */
  gravityS: 0.35,
  /** Calm: turning slower than this (deg/s) and within this of 1 g. */
  calmRate: 150,
  calmG: 0.12,
  /** The gyroscope's offset is learned when the stick is this still (deg/s, g) for stillS seconds. */
  stillRate: 10,
  stillG: 0.06,
  stillS: 0.5,
  biasS: 1.2,
  /** At rest (slower than restRate deg/s) the heading and the wrist roll relax toward "forward" / "square" (s). */
  restRate: 60,
  headingS: 10,
  rollS: 8,
  /** Share of a neutral stroke's head speed that goes across the body (sin of the game's usual 0.35 rad): no aim up to it. */
  neutralAcross: 0.34,
});

/** Gyroscope + accelerometer -> the stick's rotation in a world whose y is up (heading free). */
export function createOrientation() {
  let q = null;
  const bias = [0, 0, 0];
  const rate = [0, 0, 0];
  let still = 0;
  return {
    get ready() { return !!q; },
    get q() { return q; },
    get bias() { return bias; },
    /** Angular velocity of the last update, offset removed (deg/s, stick axes). */
    get rate() { return rate; },
    /**
     * @param {number[]} a acceleration (g, stick axes): at rest it points up
     * @param {number[]} w angular velocity (deg/s, stick axes, right-hand rule)
     * @param {number} dt s
     */
    update(a, w, dt) {
      const g = hyp(a);
      const calmNow = hyp(w) < AIM.stillRate + hyp(bias) && Math.abs(g - 1) < AIM.stillG;
      still = calmNow ? still + dt : 0;
      if (still > AIM.stillS) {
        const k = Math.min(1, dt / AIM.biasS);
        for (let i = 0; i < 3; i++) bias[i] += (w[i] - bias[i]) * k;
      }
      for (let i = 0; i < 3; i++) rate[i] = w[i] - bias[i];
      if (!q) {
        if (g > 0.8 && g < 1.2) q = qbetween(unit(a), [0, 1, 0]);
        return !!q;
      }
      const sp = hyp(rate) * D2R;
      if (sp * dt > 1e-9) q = qnorm(qmul(q, qaxis(unit(rate), sp * dt)));
      if (Math.abs(g - 1) < AIM.calmG && sp < AIM.calmRate * D2R) {
        const u = qrot(q, unit(a));
        let e = cross(u, [0, 1, 0]);
        let s = hyp(e);
        if (s < 1e-6 && u[1] < 0) { e = [1, 0, 0]; s = 1; }
        if (s > 1e-6) {
          const ang = Math.atan2(s, u[1]) * (1 - Math.exp(-dt / AIM.gravityS));
          q = qnorm(qmul(qaxis([e[0] / s, e[1] / s, e[2] / s], ang), q));
        }
      }
      return true;
    },
    rotate(v) { return q ? qrot(q, v) : null; },
    reset() { q = null; still = 0; bias[0] = bias[1] = bias[2] = 0; },
  };
}

/**
 * How far left (-1) or right (+1) a swing aims, from the share of the head's speed that goes
 * across the body (-1 .. 1, + to the player's right). Every stroke sweeps a little across
 * (AIM.neutralAcross, the game's usual swing direction): up to that it is straight; beyond it the
 * ball follows the head, further the more the swing is pulled across.
 */
export function steer(across) {
  const a = clamp(Number.isFinite(across) ? across : 0, -1, 1);
  const m = Math.abs(a) - AIM.neutralAcross;
  return m <= 0 ? 0 : Math.sign(a) * clamp(m / (1 - AIM.neutralAcross), 0, 1);
}

/** String-face normal of a racket along `axis` held square: toward the net, or up when it points there. */
function squareNormal(axis) {
  const c = axis[2] * -1; // how much it points at the net
  const f = [-c * axis[0], -c * axis[1], -1 - c * axis[2]];
  const u = [-axis[1] * axis[0], 1 - axis[1] * axis[1], -axis[1] * axis[2]];
  const k = Math.abs(c);
  const n = [f[0] + k * u[0], f[1] + k * u[1], f[2] + k * u[2]];
  return hyp(n) > 1e-6 ? unit(n) : [0, 1, 0];
}

function rotateAbout(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(v, axis), x = cross(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * d * (1 - c), v[1] * c + x[1] * s + axis[1] * d * (1 - c), v[2] * c + x[2] * s + axis[2] * d * (1 - c)];
}

/**
 * The stick read as a racket, in court axes.
 * @param {{ flipUp?: boolean, flipSide?: boolean }} [o] mirrors for a stick that reports the other way
 * @returns {{ update(a, w, dt): { upness: number, dirX: number, head?: number[], rate?: number, axis?: number[], normal?: number[] }, pose: { axis: number[], normal: number[], ready: boolean },
 *   recenter(), setHeadSign(s), headSign: number, reset() }}
 */
export function createRacketAim({ flipUp = false, flipSide = false } = {}) {
  const ori = createOrientation();
  let sign = 1, yaw0 = null, roll0 = null;
  // roll: the stick's twist about the racket against where it rests (rad), for a face drawn on an arm.
  const pose = { axis: [0, 0.6, -0.8], normal: [0, 0.8, 0.6], roll: 0, ready: false };
  const none = { upness: 0, dirX: 0 };
  // World -> court: a turn about y that brings the resting heading onto -z.
  const court = (v) => {
    const c = Math.cos(yaw0 || 0), s = Math.sin(yaw0 || 0);
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  };
  const mirror = (v) => [flipSide ? -v[0] : v[0], flipUp ? -v[1] : v[1], v[2]];
  return {
    get pose() { return pose; },
    get headSign() { return sign; },
    get orientation() { return ori; },
    /** The head is the other end of the stick (held by the shoulder-button end). */
    setHeadSign(s) { sign = s < 0 ? -1 : 1; },
    /** The stick points at the screen now: that is forward, and the wrist is square. */
    recenter() { yaw0 = null; roll0 = null; },
    /** One motion sample; returns the direction of the head's motion (for the swing detector). */
    update(a, w, dt) {
      if (!ori.update(a, w, dt)) return none;
      const hw = ori.rotate([AIM.head[0] * sign, AIM.head[1] * sign, AIM.head[2] * sign]);
      const sp = hyp(ori.rate);
      const flat = Math.hypot(hw[0], hw[2]);
      const heading = Math.atan2(hw[0], -hw[2]);
      if (yaw0 === null) { if (flat > 0.3) yaw0 = heading; } else if (sp < AIM.restRate && flat > 0.5) yaw0 += wrap(heading - yaw0) * (1 - Math.exp(-dt / AIM.headingS));
      const axis = unit(court(hw));
      // Wrist roll: the stick's face turned about the racket, against where it usually rests.
      const sq = squareNormal(axis);
      const zw = court(ori.rotate(AIM.face));
      const d = dot(zw, axis);
      const zp = [zw[0] - d * axis[0], zw[1] - d * axis[1], zw[2] - d * axis[2]];
      let normal = sq;
      if (hyp(zp) > 0.2) {
        const rho = Math.atan2(dot(cross(sq, zp), axis), dot(sq, zp));
        if (roll0 === null) roll0 = rho;
        else if (sp < AIM.restRate) roll0 += wrap(rho - roll0) * (1 - Math.exp(-dt / AIM.rollS));
        pose.roll = wrap(rho - roll0);
        normal = unit(rotateAbout(sq, axis, pose.roll));
      }
      pose.axis = mirror(axis);
      pose.normal = mirror(normal);
      pose.ready = true;
      // The head moves with v = w x axis.
      const v = cross(court(ori.rotate(ori.rate)), axis), vs = hyp(v);
      if (vs < 1e-6) return none;
      const m = mirror([v[0] / vs, v[1] / vs, v[2] / vs]);
      // For real swing physics (game/realSwing.js): the head's direction of travel, how fast the
      // racket turns about the hand (deg/s, the twist about its own axis left out), and the racket.
      return { upness: clamp(m[1], -1, 1), dirX: steer(m[0]), head: m, rate: vs, axis: pose.axis, normal: pose.normal };
    },
    reset() { ori.reset(); yaw0 = null; roll0 = null; pose.ready = false; },
  };
}
