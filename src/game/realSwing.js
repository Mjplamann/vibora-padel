// Real swing physics (round 11: "the ball doesn't feel like I hit it").
//
// A timing hit (game/swingAssist.js) picks a target and solves a flight to it: on time means in.
// With a racket the game can measure (a Joy-Con: input/racketPose.js gives the head's direction
// of travel, how fast it turns and which way the strings face), the ball can instead leave the
// strings the way a ball does:
//   - the head's speed is the swing's turning rate times the arm and racket it turns on;
//   - the ball bounces off the string face (physics/racket.js racketImpact: apparent restitution,
//     grip and slip across the face), so a faster swing is a faster ball, an open face lifts it, a
//     closed one drives it down, a face turned early or late sends it left or right;
//   - brushing up the back of the ball rolls topspin onto it, cutting under it slices it, and the
//     spin then bends the flight (physics/ball.js).
// A stick in a living room has no court to aim at and no strings to feel, so the swing is read
// against the player's own: their usual swing (its heading, face and path, learned per side by
// input/touch.js) is a sound, neutral stroke toward the shot's aim that lands in the court
// (calibrate), and what they do differently from it is played as it is: earlier or later turns the
// face and the ball goes across or down the line, an opener face or a steeper path lifts it,
// a closed face or a chop drives or cuts it, a faster swing is a faster, flatter ball.
// The assist level decides how much of that physical ball is kept and how much of the safe,
// target-bound one (REAL.blend), and how far a ball that would miss is brought back into the
// court (REAL.court): Pro plays the swing as it was, Club mostly, Rookie gently.
//
// Pure (tests/realSwing.test.mjs).
import { Vec3 } from '../util/vec3.js';
import { clamp, lerp } from '../util/math.js';
import { RACKET } from '../config.js';
import { racketImpact, racketProfile, spinComponents } from '../physics/racket.js';
import { cloneBall } from '../physics/ball.js';
import { predict } from '../physics/predict.js';
import { createRacketPose } from '../tracking/racketTrack.js';

const D2R = Math.PI / 180;

export const REAL = Object.freeze({
  /**
   * Metres from the centre a swing turns about to the sweet spot, for a 1.75 m player. A real
   * stroke turns about the shoulder and the hips as well as the wrist, and a room swing is
   * slower than a court one: 0.85 m makes an easy swing (800 deg/s) a 70 km/h drive and a full
   * one (1700 deg/s) a 130 km/h smash.
   */
  lever: 0.85,
  /** The head is never taken faster than this (m/s): a gyroscope clips at 2000 deg/s. */
  maxHead: 32,
  /** Share of the safe, target-bound shot blended in, by assist level (0 = the swing alone). */
  blend: Object.freeze({ pro: 0, club: 0.25, rookie: 0.6 }),
  /** The physical ball may leave at most this far (rad) left or right of straight at the net, by assist level. */
  maxAz: Object.freeze({ pro: 1.25, club: 1.0, rookie: 0.75 }),
  /** Launch angle limits (rad): below, it is driven into the court in front of the net; above, straight up. */
  minLaunch: -0.5,
  maxLaunch: 1.2,
  /** A poor contact (timing, spacing) loses this share of the strings' bounce. */
  qualityLoss: 0.2,
  /**
   * The face a player presents without thinking: open on a low ball, square at the shoulder
   * (loftDeg at loftLow m and below, 0 at loftHigh m and above, for a 1.75 m player). The stick's
   * twist opens or closes the face from there.
   */
  loftDeg: 8,
  loftLow: 0.5,
  loftHigh: 1.7,
  /** The neutral stroke's path: low to high by this much (deg), which rolls a little topspin on. */
  pathDeg: 12,
  /** A volley's neutral stroke (rad): the path a touch downward, the face this much more open (a blocked, cut ball). */
  volleyPath: -0.09,
  volleyOpen: 0.07,
  /**
   * How much of a swing's difference from the usual one is played. A 50 g stick turns in the hand
   * far more freely than a 370 g racket does, and a player on a court steadies the face by eye:
   * the heading (early / late), the face's tilt and the path count for these shares.
   */
  gainAz: 0.6,
  gainEl: 0.7,
  gainPath: 0.7,
  /** How far a swing may differ from the player's usual one (rad): heading, face, path, and the path's heading against the face's. */
  devAz: 0.9,
  devEl: 0.7,
  devPath: 0.9,
  devSkew: 0.7,
  /** A measured swing is used for a contact within this long of its peak (s): held and late hits included. */
  freshS: 0.9,
  /** Slower than this (m/s) the physical ball did not come off the strings: the safe shot is played. */
  minOut: 4,
  /**
   * Court sense (courtFit): how much of the way a ball that would miss the court is brought back
   * into it, by assist level. The swing still sets the pace, the side and the shape; what is
   * forgiven is the last few degrees that a player on a court corrects by eye. Pro gets none.
   */
  court: Object.freeze({ pro: 0.25, club: 0.7, rookie: 1 }),
  /** Steps of courtFit: degrees up / down / sideways per try, the pace taken off when neither height works, tries. */
  fitEl: 2,
  fitAz: 3,
  fitPace: 0.88,
  fitTries: 40,
  /** Where the usual swing sits between the lowest launch that clears the net and the highest that stays in (0..1). */
  window: 0.45,
  /** A ball counts as in when it first lands this far (m) inside the far court's lines. */
  fitMargin: 0.35,
});

const _n = new Vec3(), _a = new Vec3(), _t = new Vec3();

/**
 * The ball as the strings send it.
 * @param {{
 *   pos: Vec3, vIn: Vec3, spinIn: Vec3,      the ball at the contact (court axes, the player hits toward -z)
 *   head: {x,y,z}, rate: number,             the head's direction of travel (unit) and the swing's turning rate (deg/s)
 *   axis: {x,y,z}, normal: {x,y,z},          where the racket points and which way its strings face
 *   quality?: number, k?: number,            contact quality 0..1 and the player's size (1 = 1.75 m)
 *   lever?: number,
 * }} o
 * @returns {{ vel: Vec3, spin: Vec3, headSpeed: number, info: object }|null} null: the strings did not meet the ball
 */
export function realStrike({ pos, vIn, spinIn, head, rate, axis, normal, quality = 1, k = 1, lever = REAL.lever, speed = null }) {
  if (!head || !normal || !(rate > 0)) return null;
  const hl = Math.hypot(head.x, head.y, head.z), nl = Math.hypot(normal.x, normal.y, normal.z);
  if (!(hl > 1e-6) || !(nl > 1e-6)) return null;
  // A measured head speed (m/s, a Joy-Con's own arc) is used as it is; otherwise the turning rate on the lever.
  const headSpeed = Math.min(REAL.maxHead, Number.isFinite(speed) && speed > 0 ? speed : rate * D2R * lever * k);
  const pose = createRacketPose();
  _n.set(normal.x / nl, normal.y / nl, normal.z / nl);
  // The racket's long axis, square to the face (level across it when none is given).
  if (axis) _a.set(axis.x, axis.y, axis.z).addScaled(_n, -(axis.x * _n.x + axis.y * _n.y + axis.z * _n.z));
  else _a.set(-_n.z, 0, _n.x);
  if (_a.lengthSq() < 1e-6) _a.set(0, 1, 0).addScaled(_n, -_n.y);
  if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0);
  _a.normalize();
  pose.axis.copy(_a);
  pose.normal.copy(_n);
  pose.grip.copy(pos).addScaled(_a, -RACKET.sweetSpotY);
  pose.sweet.copy(pos);
  pose.vel.set(head.x / hl, head.y / hl, head.z / hl).scale(headSpeed);
  pose.angVel.set(0, 0, 0);
  const ball = cloneBall({ pos, vel: vIn, spin: spinIn || _t.set(0, 0, 0), t: 0, atRest: false, outside: false, lastSurface: null, id: 0 });
  const prof = racketProfile();
  const info = racketImpact(ball, pose, { local: { x: 0, y: RACKET.sweetSpotY } }, {
    cor: prof.apparentCOR * (1 - REAL.qualityLoss * (1 - clamp(quality, 0, 1))), twist: false,
  });
  if (!info.hit || !(ball.vel.length() >= REAL.minOut)) return null;
  return { vel: ball.vel.clone(), spin: ball.spin.clone(), headSpeed, info };
}

/** The natural loft (rad) of the face for a contact `height` m up (REAL.loftDeg ..). */
export function naturalLoft(height, k = 1) {
  const u = clamp((height / k - REAL.loftLow) / (REAL.loftHigh - REAL.loftLow), 0, 1);
  return REAL.loftDeg * D2R * (1 - u);
}

/** Tilts a face normal up by `loft` rad (about the level axis across it). Returns out. */
export function loftNormal(normal, loft, out = new Vec3()) {
  const h = Math.hypot(normal.x, normal.z);
  if (h < 1e-6 || !loft) return out.set(normal.x, normal.y, normal.z);
  const el = Math.atan2(normal.y, h) + loft;
  const c = Math.cos(el) / h;
  return out.set(normal.x * c, Math.sin(el), normal.z * c);
}

/** Turns a court direction about the vertical so that its heading (from -z toward +x) drops by `phi` rad. */
export function turnHeading(v, phi, out = new Vec3()) {
  const c = Math.cos(phi), s = Math.sin(phi);
  return out.set(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

/**
 * Keeps a physical ball playable for an assist level: toward the net, within the level's cone
 * left and right, within the launch limits. Returns false when it cannot be (it leaves backward).
 */
export function boundStrike(vel, assist = 'club') {
  if (!(vel.z < -0.5)) return false;
  const sp = vel.length();
  const h = Math.hypot(vel.x, vel.z);
  const maxAz = REAL.maxAz[assist] ?? REAL.maxAz.club;
  const az = clamp(Math.atan2(vel.x, -vel.z), -maxAz, maxAz);
  const el = clamp(Math.atan2(vel.y, h), REAL.minLaunch, REAL.maxLaunch);
  vel.set(Math.sin(az) * Math.cos(el) * sp, Math.sin(el) * sp, -Math.cos(az) * Math.cos(el) * sp);
  return true;
}

/**
 * The shot that is played: the physical ball turned and paced a little toward the safe one.
 * @param {{ vel: Vec3, spin: Vec3 }} phys realStrike's (bounded)
 * @param {Vec3} safeVel @param {Vec3} safeSpin the target-bound shot
 * @param {number} w 0 (the swing alone) .. 1 (the safe shot)
 */
export function blendStrike(phys, safeVel, safeSpin, w, outVel = new Vec3(), outSpin = new Vec3()) {
  const ww = clamp(w, 0, 1);
  // The safe shot lends its heading and a little of its pace, never its height: a drive blended
  // with a lob is neither (court sense looks after where it lands).
  const sp = phys.vel.length(), ss = safeVel.length();
  const azP = Math.atan2(phys.vel.x, -phys.vel.z), azS = Math.atan2(safeVel.x, -safeVel.z);
  const el = Math.atan2(phys.vel.y, Math.hypot(phys.vel.x, phys.vel.z));
  const az = azP + Math.atan2(Math.sin(azS - azP), Math.cos(azS - azP)) * ww;
  const speed = ss > 1e-6 ? lerp(sp, ss, 0.6 * ww) : sp;
  outVel.set(Math.sin(az) * Math.cos(el) * speed, Math.sin(el) * speed, -Math.cos(az) * Math.cos(el) * speed);
  outSpin.set(lerp(phys.spin.x, safeSpin.x, ww), lerp(phys.spin.y, safeSpin.y, ww), lerp(phys.spin.z, safeSpin.z, ww));
  return { vel: outVel, spin: outSpin };
}

const _fb = { pos: new Vec3(), vel: new Vec3(), spin: new Vec3(), t: 0, outside: false, atRest: false, lastSurface: 'racket', id: 0 };
const STOP = ['bounce', 'outside-bounce', 'wall', 'net', 'netcord', 'exit', 'rest'];

/**
 * Where a struck ball first comes down: { kind: 'in' | 'net' | 'long' | 'wide', x, z }.
 * 'net': the net (or the player's own half); 'long': past the far baseline on the fly;
 * 'wide': a side wall or beyond a sideline on the fly (x tells which side).
 */
export function landingOf(pos, vel, spin, court) {
  _fb.pos.copy(pos); _fb.vel.copy(vel); _fb.spin.copy(spin);
  _fb.t = 0; _fb.outside = false; _fb.atRest = false;
  const pred = predict(_fb, court, { maxTime: 4, dt: 1 / 120, stopOn: STOP });
  const e = pred.events[0];
  const end = e ? e.pos : pred.ball.pos;
  const out = { kind: 'long', x: end.x, z: end.z };
  if (!e) return out;
  const m = REAL.fitMargin;
  if (e.type === 'net' || e.type === 'netcord') out.kind = 'net';
  else if (e.type === 'bounce') {
    if (end.z >= 0) out.kind = 'net';
    else if (Math.abs(end.x) > 5 - m) out.kind = 'wide';
    else if (end.z < -(10 - m)) out.kind = 'long';
    else out.kind = 'in';
  } else if (end.z >= 0) out.kind = Math.abs(end.x) > 4 ? 'wide' : 'net';
  else out.kind = Math.abs(end.x) > 4.6 && end.z > -9.4 ? 'wide' : 'long';
  return out;
}

/**
 * Court sense: the nearest ball to the swing's own that lands in the far court, found by small
 * steps (up when it nets, down when it is long, inward when it is wide, a little pace off when no
 * height is both over the net and short of the baseline), and `strength` (0..1) of the way to it.
 * @param {Vec3} vel the struck ball's velocity (changed in place)
 * @param {(v: Vec3) => { kind: string, x: number }} judge landingOf for this contact
 * @returns {{ fitted: boolean, steps: number, first: string, dAz: number, dEl: number, pace: number }} first: where
 *   the swing's own ball was going; dAz / dEl (rad) and pace (factor): what was changed, for calibrate
 */
export function courtFit(vel, judge, strength = 1) {
  const first = judge(vel);
  const res = { fitted: first.kind === 'in', steps: 0, first: first.kind, dAz: 0, dEl: 0, pace: 1 };
  if (!(strength > 0) || first.kind === 'in') return res;
  const sp0 = vel.length();
  let sp = sp0;
  const az0 = Math.atan2(vel.x, -vel.z), el0 = Math.atan2(vel.y, Math.hypot(vel.x, vel.z));
  let az = az0, el = el0;
  // The highest launch known to net and the lowest known to go long, at the current pace.
  let elNet = -Infinity, elLong = Infinity;
  const put = (v, a, e, s) => v.set(Math.sin(a) * Math.cos(e) * s, Math.sin(e) * s, -Math.cos(a) * Math.cos(e) * s);
  let r = first;
  for (let i = 0; i < REAL.fitTries && r.kind !== 'in'; i++) {
    if (r.kind === 'net' || r.kind === 'long') {
      if (r.kind === 'net') elNet = Math.max(elNet, el);
      else elLong = Math.min(elLong, el);
      if (elNet > -Infinity && elLong < Infinity) {
        // Between a launch that nets and one that is long: halve the gap; when there is no gap
        // left, no height is both over the net and short of the baseline at this pace: softer.
        if (elLong - elNet < 0.3 * D2R || elLong <= elNet) {
          sp *= REAL.fitPace;
          el = Math.min(elNet, elLong) + 0.5 * Math.abs(elLong - elNet);
          elNet = -Infinity;
          elLong = Infinity;
        } else el = 0.5 * (elNet + elLong);
      } else el += (r.kind === 'net' ? 1 : -1) * REAL.fitEl * D2R;
    } else az -= Math.sign(r.x || az) * REAL.fitAz * D2R;
    el = clamp(el, REAL.minLaunch, REAL.maxLaunch);
    r = judge(put(_t, az, el, sp));
    res.steps++;
  }
  res.fitted = r.kind === 'in';
  const s = clamp(strength, 0, 1);
  res.dAz = (az - az0) * s;
  res.dEl = (el - el0) * s;
  res.pace = 1 + (sp / sp0 - 1) * s;
  put(vel, az0 + res.dAz, el0 + res.dEl, sp0 * res.pace);
  return res;
}

/** A unit court direction with heading `az` (rad from -z toward +x) and elevation `el`. */
export function dirOfAngles(az, el, out = new Vec3()) {
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/**
 * The strike of a swing read against the player's usual one.
 * @param {{ pos: Vec3, vIn: Vec3, spinIn: Vec3, rate: number, quality?: number, k?: number,
 *   aimAz: number,                                  heading of the shot's aim (rad)
 *   dAz?: number, dEl?: number, dPath?: number, dSkew?: number,   this swing against the usual one (rad)
 *   judge: (vel: Vec3, spin: Vec3) => { kind: string, x: number },  landingOf for this contact
 *   faceEl?: number, pathEl?: number,               the neutral stroke's face and path elevation (rad) when it is not a
 *                                                   groundstroke's (an overhead goes down along its own shot)
 *   spinRef?: Vec3,                                 the spin the neutral stroke carries (a bandeja's cut); the swing's
 *                                                   own difference is added to it
 * }} o
 * @returns {{ vel: Vec3, spin: Vec3, headSpeed: number, neutral: string }|null}
 *   the physical ball; neutral: where the usual swing itself would have gone before its calibration
 */
export function calibratedStrike({ pos, vIn, spinIn, rate, speed = null, quality = 1, k = 1, aimAz, dAz = 0, dEl = 0, dPath = 0, dSkew = 0, judge, faceEl = null, pathEl = null, spinRef = null }) {
  const loft = Number.isFinite(faceEl) ? faceEl : naturalLoft(pos.y, k);
  const path = Number.isFinite(pathEl) ? pathEl : REAL.pathDeg * D2R;
  const make = (a, e, p, sk) => realStrike({
    pos, vIn, spinIn, rate, speed, quality, k, axis: null,
    normal: dirOfAngles(aimAz + a, loft + e, new Vec3()), head: dirOfAngles(aimAz + a + sk, path + p, new Vec3()),
  });
  const base = make(0, 0, 0, 0);
  if (!base) return null;
  const baseSpin = base.spin.clone();
  if (spinRef) base.spin.copy(spinRef);
  // The usual swing at this pace, as a sound stroke: whatever it takes to land it in the court...
  const cal = courtFit(base.vel, (v) => judge(v, base.spin), 1);
  // ...with room to spare: from the lowest launch that is in, up to where it goes long, the usual
  // swing sits REAL.window of the way up, so a slightly closed face is not at once in the net.
  if (cal.fitted) {
    const sp0 = base.vel.length(), az0 = Math.atan2(base.vel.x, -base.vel.z);
    let e = Math.atan2(base.vel.y, Math.hypot(base.vel.x, base.vel.z));
    // From where the fit stopped, find both edges of the window.
    let lo = e, hi = e;
    for (let i = 0; i < 10; i++) {
      if (judge(dirOfAngles(az0, lo - D2R, _t).scale(sp0), base.spin).kind !== 'in') break;
      lo -= D2R;
    }
    for (let i = 0; i < 14; i++) {
      if (judge(dirOfAngles(az0, hi + D2R, _t).scale(sp0), base.spin).kind !== 'in') break;
      hi += D2R;
    }
    const mid = lo + REAL.window * (hi - lo);
    cal.dEl += mid - e;
  }
  const own = make(
    REAL.gainAz * clamp(dAz, -REAL.devAz, REAL.devAz), REAL.gainEl * clamp(dEl, -REAL.devEl, REAL.devEl),
    REAL.gainPath * clamp(dPath, -REAL.devPath, REAL.devPath), clamp(dSkew, -REAL.devSkew, REAL.devSkew),
  );
  if (!own) return null;
  if (spinRef) own.spin.sub(baseSpin).add(spinRef);
  // ...is what this swing is measured from.
  const sp = own.vel.length() * cal.pace;
  const az = Math.atan2(own.vel.x, -own.vel.z) + cal.dAz;
  const el = Math.atan2(own.vel.y, Math.hypot(own.vel.x, own.vel.z)) + cal.dEl;
  dirOfAngles(az, el, own.vel).scale(sp);
  return { vel: own.vel, spin: own.spin, headSpeed: own.headSpeed, neutral: cal.first };
}

/** The assist level's court sense (0..1). */
export function courtSenseOf(assist) {
  return REAL.court[assist] ?? REAL.court.club;
}

/**
 * One line for the shot card: what the racket did on this swing (timingHit.real of the shot).
 * "Racket 52 km/h · turned left 14° · face open 6°", or "... · your usual swing".
 */
export function realNote(real) {
  if (!real || !Number.isFinite(real.headKmh)) return null;
  const parts = [`Racket ${Math.round(real.headKmh)} km/h`];
  const t = real.turnDeg || 0, f = real.faceDeg || 0, p = real.pathDeg || 0;
  if (Math.abs(t) >= 8) parts.push(`turned ${t > 0 ? 'right' : 'left'} ${Math.round(Math.abs(t))}°`);
  if (Math.abs(f) >= 5) parts.push(`face ${f > 0 ? 'open' : 'closed'} ${Math.round(Math.abs(f))}°`);
  if (Math.abs(p) >= 10) parts.push(p > 0 ? 'brushed up' : 'cut down');
  if (parts.length === 1) parts.push('your usual swing');
  return parts.join(' · ');
}

/** The assist level's share of the safe shot, or an explicit override (0..1). */
export function realBlendOf(assist, override = null) {
  if (Number.isFinite(override)) return clamp(override, 0, 1);
  return REAL.blend[assist] ?? REAL.blend.club;
}

export { spinComponents };
