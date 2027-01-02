// Procedural animation of the skinned athletes (skinnedHuman.js). Two layers:
//   createPoseSolver(human)  — model-space pose targets (pelvis, spine twist and lean, look-at,
//       wrist / hand frames with elbow poles, feet) -> bone rotations with two-bone IK; shared by
//       the AI actors and the player's own first-person body (fpBody.js).
//   createActorAnimator(human) — drives the solver from an actor state (game/coach.js shape: pos,
//       vel, facing, stroke, swingPhase, holding) with the stroke library, foot planting
//       (stepper.js), split-steps / celebrations / high fives (director.js cues), the serve routine
//       with a ball, looking at the ball, and an optional real racket path (instant replay).
// No allocation per frame: every temporary is preallocated here.
import * as THREE from 'three';
import { BONES, LIMBS, handBindBasis } from '../humanModel.js';
import { racketInHand, cradleInRacketMatrix } from '../handPose.js';
import { STROKES, sampleStroke, strokeSample, readySample, strokeFamily, STANCES, contactPhase, strokeVariant, reactionVariant, loopFor, idleVariant } from './strokes.js';
import { createStepper } from './stepper.js';
import { envelope } from './director.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPi = (a) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
const B = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
const SIDES = Object.freeze(['R', 'L']);
const SCALARS = Object.freeze(['turn', 'hip', 'crouch', 'lean', 'jump', 'sx', 'sz', 'fry', 'fly', 'frp', 'flp', 'fw']);

// ------------------------------------------------------------------ pose solver

/**
 * @param {ReturnType<import('../skinnedHuman.js').createSkinnedHuman>} human
 */
export function createPoseSolver(human) {
  const n = BONES.length;
  const parent = BONES.map((b) => b.parent);
  const offset = BONES.map(() => new THREE.Vector3());
  const mPos = BONES.map(() => new THREE.Vector3());
  const mQuat = BONES.map(() => new THREE.Quaternion());
  const boneObj = BONES.map((b) => human.bones[b.name]);

  // Bind bases for aimed bones: Y = direction to the child joint, Z = forward-ish secondary.
  const bindInv = BONES.map(() => new THREE.Quaternion());
  const m4 = new THREE.Matrix4();
  const tx = new THREE.Vector3(), ty = new THREE.Vector3(), tz = new THREE.Vector3();
  function basisQuat(y, zHint, out) {
    ty.copy(y).normalize();
    tz.copy(zHint).addScaledVector(ty, -tz.dot(ty));
    if (tz.lengthSq() < 1e-10) tz.set(0, 0, 1).addScaledVector(ty, -ty.z);
    if (tz.lengthSq() < 1e-10) tz.set(1, 0, 0);
    tz.normalize();
    tx.crossVectors(ty, tz);
    m4.makeBasis(tx, ty, tz);
    return out.setFromRotationMatrix(m4);
  }
  const FWD = new THREE.Vector3(0, 0, 1);
  const handBindInv = { R: new THREE.Quaternion(), L: new THREE.Quaternion() };
  /** Limb lengths and heights of the current bind (model metres). */
  const limbs = { ...LIMBS, hipX: 0.09, shoulderY: 1.445 };
  let bindVersion = null;
  const DEFAULT_POS = BONES.map((b) => b.pos);
  const _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
  /**
   * Bind data (offsets, aimed-bone bind bases, hand frames, limb lengths) from human.bind (the
   * realistic athletes each have their own skeleton) or the procedural BONES / LIMBS.
   */
  function rebind() {
    const b = human.bind || null;
    bindVersion = b ? b.version : 0;
    const pos = b ? b.positions : DEFAULT_POS;
    BONES.forEach((bone, i) => {
      const p = pos[i];
      const pp = bone.parent >= 0 ? pos[bone.parent] : [0, 0, 0];
      offset[i].set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    });
    const P = (name) => pos[B[name]];
    const dir = (a, c, out) => out.set(P(c)[0] - P(a)[0], P(c)[1] - P(a)[1], P(c)[2] - P(a)[2]).normalize();
    for (const S of SIDES) {
      // Upper arm: secondary = the bind elbow bend (the forearm's direction across the upper arm),
      // as solveArm aims it; a straight bind arm falls back to forward.
      dir(`upperArm${S}`, `foreArm${S}`, _d);
      dir(`foreArm${S}`, `hand${S}`, _e);
      _f.copy(_e).addScaledVector(_d, -_e.dot(_d));
      if (_f.lengthSq() < 0.02) _f.copy(FWD);
      basisQuat(_d, _f, bindInv[B[`upperArm${S}`]]).invert();
      // Forearm: secondary = the thumb side of the bind hand (solveArm twists the forearm by it).
      const hb = b ? b.handBasis[S] : handBindBasis(S);
      _f.set(hb.X[0], hb.X[1], hb.X[2]);
      if (S === 'L') _f.negate();
      if (!b) _f.copy(FWD);
      basisQuat(_e, _f, bindInv[B[`foreArm${S}`]]).invert();
      dir(`thigh${S}`, `shin${S}`, _d);
      basisQuat(_d, FWD, bindInv[B[`thigh${S}`]]).invert();
      dir(`shin${S}`, `foot${S}`, _d);
      basisQuat(_d, FWD, bindInv[B[`shin${S}`]]).invert();
    }
    handBindInv.R.copy(human.handQuat.R).invert();
    handBindInv.L.copy(human.handQuat.L).invert();
    Object.assign(limbs, LIMBS, { hipX: 0.09, shoulderY: 1.445 }, b && b.limbs ? b.limbs : {});
  }
  rebind();

  /** Pose targets (model space, metres of the 1.80 m model; the rig scale maps to the person). */
  const T = {
    hipsPos: new THREE.Vector3(0, LIMBS.hipY, 0),
    hips: new THREE.Euler(0, 0, 0, 'YXZ'), // pitch (lean), yaw, roll
    spine: new THREE.Euler(0, 0, 0, 'YXZ'),
    chest: new THREE.Euler(0, 0, 0, 'YXZ'),
    look: new THREE.Vector3(0, 1.6, 5), // head look-at point
    lookWeight: 1,
    headTilt: 0, // extra head pitch (frustration)
    clavRaise: { R: 0, L: 0 },
    arm: {
      R: { wrist: new THREE.Vector3(), hand: new THREE.Quaternion(), pole: new THREE.Vector3(), on: true },
      L: { wrist: new THREE.Vector3(), hand: new THREE.Quaternion(), pole: new THREE.Vector3(), on: true },
    },
    leg: {
      R: { ankle: new THREE.Vector3(), yaw: 0, pitch: 0, pole: new THREE.Vector3(0, 0, 1) },
      L: { ankle: new THREE.Vector3(), yaw: 0, pitch: 0, pole: new THREE.Vector3(0, 0, 1) },
    },
  };

  const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qC = new THREE.Quaternion();
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), vD = new THREE.Vector3(), vE = new THREE.Vector3(), vF = new THREE.Vector3();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');

  function fk(i) {
    const p = parent[i];
    if (p < 0) {
      mPos[i].copy(offset[i]);
      return;
    }
    mPos[i].copy(offset[i]).applyQuaternion(mQuat[p]).add(mPos[p]);
  }
  function inherit(i) {
    mQuat[i].copy(mQuat[parent[i]]);
    fk(i);
  }
  /** Bone i (aimed) so its child direction is `dir` and its forward secondary is `sec`. */
  function aim(i, dir, sec) {
    basisQuat(dir, sec, qA);
    mQuat[i].multiplyQuaternions(qA, bindInv[i]);
  }

  /** Two-bone IK: elbow / knee position for root S, target T, lengths and pole direction. */
  function twoBone(S, Tg, l1, l2, pole, out) {
    const d = vA.subVectors(Tg, S);
    const dist = clamp(d.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    d.normalize();
    const a = Math.acos(clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1));
    const perp = vB.copy(pole).addScaledVector(d, -pole.dot(d));
    if (perp.lengthSq() < 1e-8) perp.set(0, 0, 1).addScaledVector(d, -d.z);
    perp.normalize();
    return out.copy(S).addScaledVector(d, Math.cos(a) * l1).addScaledVector(perp, Math.sin(a) * l1);
  }

  const elbow = new THREE.Vector3(), knee = new THREE.Vector3(), wristReach = new THREE.Vector3();
  const thumb = new THREE.Vector3();

  function solveArm(side) {
    const A = T.arm[side];
    const u = B[`upperArm${side}`], f = B[`foreArm${side}`], h = B[`hand${side}`];
    if (!A.on) {
      inherit(u); inherit(f); inherit(h);
      return;
    }
    const S = mPos[u];
    twoBone(S, A.wrist, limbs.upperArm, limbs.foreArm, A.pole, elbow);
    // Upper arm: toward the elbow; secondary = the side the forearm bends to.
    vC.subVectors(elbow, S);
    vD.subVectors(A.wrist, elbow);
    vE.copy(vD).addScaledVector(vC, -vD.dot(vC) / Math.max(1e-9, vC.lengthSq()));
    if (vE.lengthSq() < 1e-6) vE.copy(A.pole);
    aim(u, vC, vE);
    fk(f);
    // Forearm: toward the (reachable) wrist; twist follows the hand's thumb side.
    wristReach.copy(A.wrist).sub(mPos[f]);
    const l = wristReach.length();
    if (l > 1e-6) wristReach.multiplyScalar(limbs.foreArm / l);
    else wristReach.set(0, -limbs.foreArm, 0);
    thumb.set(1, 0, 0).applyQuaternion(A.hand);
    if (side === 'L') thumb.negate();
    aim(f, wristReach, thumb);
    fk(h);
    mQuat[h].multiplyQuaternions(A.hand, handBindInv[side]);
  }

  function solveLeg(side) {
    const L = T.leg[side];
    const th = B[`thigh${side}`], sh = B[`shin${side}`], ft = B[`foot${side}`], to = B[`toe${side}`];
    fk(th);
    const H = mPos[th];
    twoBone(H, L.ankle, limbs.thigh, limbs.shin, L.pole, knee);
    vC.subVectors(knee, H);
    aim(th, vC, L.pole);
    fk(sh);
    vD.subVectors(L.ankle, knee);
    aim(sh, vD, L.pole);
    fk(ft);
    eul.set(L.pitch, L.yaw, 0, 'YXZ');
    mQuat[ft].setFromEuler(eul);
    fk(to);
    eul.set(-Math.max(0, L.pitch) * 0.9, 0, 0, 'YXZ');
    mQuat[to].copy(mQuat[ft]).multiply(qB.setFromEuler(eul));
  }

  const headDir = new THREE.Vector3();
  function solve() {
    if ((human.bind ? human.bind.version : 0) !== bindVersion) rebind();
    // Root, pelvis, spine, chest.
    mQuat[0].identity();
    mPos[0].set(0, 0, 0);
    mPos[B.hips].copy(T.hipsPos);
    mQuat[B.hips].setFromEuler(T.hips);
    mQuat[B.spine].setFromEuler(T.spine);
    fk(B.spine);
    mQuat[B.chest].setFromEuler(T.chest);
    fk(B.chest);
    // Neck and head look at T.look (yaw / pitch limited relative to the chest).
    fk(B.neck);
    headDir.subVectors(T.look, mPos[B.neck]);
    let yaw = Math.atan2(headDir.x, headDir.z);
    let pitch = Math.atan2(-headDir.y + 0.1, Math.hypot(headDir.x, headDir.z));
    const cy = T.chest.y;
    yaw = cy + clamp(wrapPi(yaw - cy), -1.3, 1.3) * T.lookWeight;
    pitch = clamp(pitch, -0.6, 0.75) * T.lookWeight + T.headTilt;
    eul.set(T.chest.x * 0.4 + pitch * 0.35, cy + wrapPi(yaw - cy) * 0.4, T.chest.z * 0.5, 'YXZ');
    mQuat[B.neck].setFromEuler(eul);
    fk(B.head);
    eul.set(pitch, yaw, 0, 'YXZ');
    mQuat[B.head].setFromEuler(eul);
    // Clavicles: shrug as the arm rises, and reach (protract) toward a wrist target beyond the
    // arm's length so wide strokes still put the hand on the racket.
    for (const side of SIDES) {
      const c = B[`clavicle${side}`], u = B[`upperArm${side}`];
      fk(c);
      const sgn = side === 'R' ? 1 : -1;
      qB.setFromAxisAngle(FWD, sgn * T.clavRaise[side] * 0.35);
      mQuat[c].multiplyQuaternions(mQuat[B.chest], qB);
      fk(u);
      const A = T.arm[side];
      if (A.on) {
        vC.subVectors(A.wrist, mPos[u]);
        const reach = (limbs.upperArm + limbs.foreArm) * 0.985;
        const excess = vC.length() - reach;
        if (excess > 0) {
          vD.subVectors(mPos[u], mPos[c]); // clavicle -> shoulder
          const cl = vD.length();
          vE.copy(vD).addScaledVector(vC.normalize(), Math.min(excess, 0.075)).normalize().multiplyScalar(cl);
          qB.setFromUnitVectors(vD.normalize(), vF.copy(vE).normalize());
          mQuat[c].premultiply(qB);
          fk(u);
        }
      }
    }
    solveArm('R');
    solveArm('L');
    solveLeg('R');
    solveLeg('L');
    // Write local rotations (and the pelvis position) to the bones.
    for (let i = 0; i < n; i++) {
      const b = boneObj[i];
      const p = parent[i];
      if (p < 0) {
        b.quaternion.identity();
        continue;
      }
      qC.copy(mQuat[p]).invert().multiply(mQuat[i]);
      if (Number.isFinite(qC.x) && Number.isFinite(qC.w)) b.quaternion.copy(qC);
    }
    const hp = mPos[B.hips];
    if (Number.isFinite(hp.x) && Number.isFinite(hp.y) && Number.isFinite(hp.z)) boneObj[B.hips].position.copy(hp);
  }

  // World <-> model conversions for the human's current root transform.
  const invQ = new THREE.Quaternion();
  const rootPos = new THREE.Vector3();
  function setRoot(x, z, yaw) {
    human.root.position.set(x, 0, z);
    human.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    rootPos.set(x, 0, z);
    invQ.copy(human.root.quaternion).invert();
  }
  function toModel(p, out) {
    return out.set(p.x - rootPos.x, p.y - rootPos.y, p.z - rootPos.z).applyQuaternion(invQ).multiplyScalar(1 / human.scale);
  }
  function dirToModel(d, out) {
    return out.set(d.x, d.y, d.z).applyQuaternion(invQ);
  }
  function modelToWorld(p, out) {
    return out.copy(p).multiplyScalar(human.scale).applyQuaternion(human.root.quaternion).add(rootPos);
  }

  return { T, solve, mPos, mQuat, B, setRoot, toModel, dirToModel, modelToWorld, basisQuat, fk, limbs, rebind, get bodyScale() { return human.bind && human.bind.bodyScale ? human.bind.bodyScale : 1; } };
}

// ------------------------------------------------------------------ actor animator

const _rih = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };

/**
 * @param human createSkinnedHuman(...)
 * @returns {{ update(state, dt, ctx), solver, stepper, reset(), ball: THREE.Mesh }}
 * ctx: { time, ball: {x,y,z}|null (look at), cue: director cue|null, partner: {x,z}|null,
 *        racket: {grip, axis, normal}|null (world; the real racket path, replay), lookAt }
 */
export function createActorAnimator(human) {
  const solver = createPoseSolver(human);
  const { T } = solver;
  const stepper = createStepper();
  let hand = human.handed;
  let mir = hand === 'left' ? -1 : 1;
  let rih = racketInHand(hand, _rih);
  let cradle = cradleInRacketMatrix(hand);

  const tgt = strokeSample();
  const cur = strokeSample();
  readySample(cur);
  let curOffW = 1; // off hand cradle weight
  let yawS = null;
  let runTurn = 0;
  let time = 0;
  let splitDone = -Infinity;
  let initialized = false;
  let lastStroke = null, lastPhase = 0, lateStart = -Infinity;
  let alertS = 1; // 1: athletic ready stance (ball in play), 0: relaxed between points
  let shiftS = 0; // weight shift along the stroke (-1 back foot .. 1 front foot)
  let heelS = 0; // back-heel lift through the follow-through (rad)
  const phaseOff = (hashPhase(human) % 1000) / 1000 * 6.283; // idle rhythms differ per person
  const style = strokeStyleOf(human); // which captured player's swings this athlete has

  // Ball for the serve routine.
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.033, 14, 10), new THREE.MeshStandardMaterial({ color: '#d8f03c', roughness: 0.75, emissive: '#2a3005' }));
  ball.visible = false;
  ball.castShadow = true;
  ball.name = 'serve-ball';
  human.rig.add(ball);

  // Scratch.
  const gM = new THREE.Vector3(), aM = new THREE.Vector3(), nM = new THREE.Vector3(), offM = new THREE.Vector3();
  const qR = new THREE.Quaternion(), qHand = new THREE.Quaternion(), qOff = new THREE.Quaternion(), qFree = new THREE.Quaternion();
  const mR = new THREE.Matrix4(), mOff = new THREE.Matrix4();
  const vT = new THREE.Vector3(), vU = new THREE.Vector3(), vS = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const wGrip = new THREE.Vector3(), wAxis = new THREE.Vector3(), wNorm = new THREE.Vector3(), wGripM = new THREE.Vector3();
  const pWrist = new THREE.Vector3();
  const stance = { R: [0, 0], L: [0, 0] };
  const footYaw = { R: 0, L: 0 };
  const stepIn = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, stance, footYaw, hop: false, jump: 0 };
  const lookW = new THREE.Vector3();
  const bodyArr = [0, 0, 0];

  const toM = (arr, out) => out.set(-mir * arr[0], arr[1], arr[2]);

  function setStance(name) {
    const s = STANCES[name] || STANCES.ready;
    // Mirror for left-handers: the racket-side foot is the left one.
    if (mir > 0) {
      stance.R[0] = s.R[0]; stance.R[1] = s.R[1]; stance.L[0] = s.L[0]; stance.L[1] = s.L[1];
    } else {
      stance.L[0] = -s.R[0]; stance.L[1] = s.R[1]; stance.R[0] = -s.L[0]; stance.R[1] = s.L[1];
    }
  }

  function blendToward(o, k) {
    for (let j = 0; j < 3; j++) {
      cur.g[j] += (o.g[j] - cur.g[j]) * k;
      cur.a[j] += (o.a[j] - cur.a[j]) * k;
      cur.n[j] += (o.n[j] - cur.n[j]) * k;
      cur.off[j] += (o.off[j] - cur.off[j]) * k;
    }
    // Captured feet are followed only while the target has them (their place means nothing otherwise).
    if (o.fw > 0.01) {
      const kf = cur.fw < 0.02 ? 1 : k;
      for (let j = 0; j < 3; j++) { cur.fr[j] += (o.fr[j] - cur.fr[j]) * kf; cur.fl[j] += (o.fl[j] - cur.fl[j]) * kf; }
      if (kf === 1) { cur.fry = o.fry; cur.fly = o.fly; cur.frp = o.frp; cur.flp = o.flp; }
    }
    for (let i = 0; i < SCALARS.length; i++) { const c = SCALARS[i]; cur[c] += (o[c] - cur[c]) * k; }
  }

  /** Gesture overlays on the target sample (weights 0..1). */
  function toward(arr, x, y, z, w) {
    arr[0] += (x - arr[0]) * w; arr[1] += (y - arr[1]) * w; arr[2] += (z - arr[2]) * w;
  }
  const react = strokeSample();
  // Idles between points (strokes.js idleVariant).
  let idleCur = null, idleT0 = 0, idleN = 0;
  // Movement loops (strokes.js loopFor): captured running and shuffling while the athlete moves.
  const loopS = strokeSample();
  let loopW = 0, loopPh = 0, loopCur = null, feetRot = 0, loopOn = false, loopWant = false;
  // A loop's planted foot is pinned to the floor where it landed; the pin's offset from the captured
  // place eases out while the foot is in the air.
  const mkPin = () => ({ on: false, x: 0, z: 0, ox: 0, oz: 0, oy: 0, wx: 0, wy: 0, wz: 0, has: false });
  const pin = { R: mkPin(), L: mkPin() };
  let loopHold = 0, loopSwitched = false;
  const PIN_MAX = 0.27;
  function gesture(kind, w, t, at = 0) {
    if (w <= 0) return;
    // A captured reaction (strokes.js reactionVariant): this athlete's own, a different one each point.
    const cap = reactionVariant(kind, style + Math.round(at * 3));
    if (cap) {
      overlay(cap, w, t);
      return;
    }
    gestureAuthored(kind, w, t);
  }
  /** A captured clip laid over the target pose with weight w, t seconds into it (reactions, idles). */
  function overlay(cap, w, t) {
    {
      sampleStroke(cap.keys, clamp(t / cap.dur, 0, 1), react);
      for (let j = 0; j < 3; j++) {
        tgt.g[j] += (react.g[j] - tgt.g[j]) * w; tgt.a[j] += (react.a[j] - tgt.a[j]) * w;
        tgt.n[j] += (react.n[j] - tgt.n[j]) * w; tgt.off[j] += (react.off[j] - tgt.off[j]) * w;
      }
      tgt.offThroat *= 1 - w;
      tgt.turn += (react.turn - tgt.turn) * w; tgt.hip += (react.hip - tgt.hip) * w;
      tgt.crouch += (react.crouch - tgt.crouch) * w; tgt.lean += (react.lean - tgt.lean) * w;
      tgt.jump += (react.jump - tgt.jump) * w;
      if (react.fw > 0.01) {
        for (let j = 0; j < 3; j++) { tgt.fr[j] = react.fr[j]; tgt.fl[j] = react.fl[j]; }
        tgt.fry = react.fry; tgt.fly = react.fly; tgt.frp = react.frp; tgt.flp = react.flp;
        tgt.fw = Math.max(tgt.fw, w * react.fw);
      }
    }
  }
  function gestureAuthored(kind, w, t) {
    if (kind === 'celebrate') {
      const pump = Math.max(0, Math.sin(t * Math.PI * 2 * 2.1));
      toward(tgt.g, 0.26, 1.62 + 0.06 * pump, 0.26, w);
      toward(tgt.a, 0.1, 0.98, 0.15, w);
      toward(tgt.n, -0.95, 0.0, 0.25, w);
      toward(tgt.off, -0.18, 1.18 + 0.2 * pump, 0.3, w);
      tgt.offThroat *= 1 - w;
      tgt.turn *= 1 - w; tgt.hip *= 1 - w;
      tgt.crouch += (0.35 - tgt.crouch) * w;
      tgt.lean += (0.02 - tgt.lean) * w;
    } else if (kind === 'frustrate') {
      toward(tgt.g, 0.26, 0.74, 0.14, w);
      toward(tgt.a, 0.25, -0.55, 0.6, w);
      toward(tgt.n, -0.95, 0.1, 0.2, w);
      toward(tgt.off, -0.19, 1.0, -0.03, w);
      tgt.offThroat *= 1 - w;
      tgt.turn *= 1 - w; tgt.hip *= 1 - w;
      tgt.crouch += (0.1 - tgt.crouch) * w;
      tgt.lean += (0.05 - tgt.lean) * w;
    }
  }

  function reset() {
    initialized = false;
  }

  /**
   * One frame. state: actor state (pos, vel, facing, stroke, swingPhase, holding, handed).
   */
  function update(state, dt = 1 / 60, ctx = {}) {
    if (!state || !state.pos) return;
    dt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
    time = Number.isFinite(ctx.time) ? ctx.time : time + dt;
    if (state.handed && state.handed !== hand) {
      hand = state.handed === 'left' ? 'left' : 'right';
      mir = hand === 'left' ? -1 : 1;
      rih = racketInHand(hand, _rih);
      cradle = cradleInRacketMatrix(hand);
    }
    const facing = Number.isFinite(state.facing) ? state.facing : 0;
    if (yawS === null || !initialized) yawS = facing;
    yawS += wrapPi(facing - yawS) * (1 - Math.exp(-10 * dt));
    const px = state.pos.x, pz = state.pos.z;
    const vx = state.vel ? state.vel.x || 0 : 0, vz = state.vel ? state.vel.z || 0 : 0;
    const speed = Math.hypot(vx, vz);
    const fx = Math.sin(yawS), fz = Math.cos(yawS);
    const vF = vx * fx + vz * fz, vR = vx * -fz + vz * fx;
    const holding = state.holding || 'ready';
    const keys = holding === 'swing' && state.stroke ? strokeVariant(state.stroke, style) : null;
    const cue = ctx.cue || null;

    // ---- upper body target
    let lam = 12;
    let phase = state.swingPhase || 0;
    let stroke = keys ? state.stroke : null;
    // Pre-serve routine (cue.serve): bounce the ball while the serve is awaited; with the serve
    // time known (coach state.serveAt) drop it 0.95 s before, let it bounce, and play the swing
    // into the contact.
    let servePrep = false;
    let serveT = null;
    if (!keys && cue && cue.serve) {
      const at = cue.serve.at;
      serveT = Number.isFinite(at) ? at - time : null;
      if (serveT !== null && serveT <= 0.6 && serveT > -0.05) {
        stroke = 'serve';
        phase = clamp(0.6 - serveT, 0, 0.6);
      } else if (serveT !== null && serveT <= 0.95 && serveT > 0.6) {
        stroke = 'serve';
        phase = 0;
      } else servePrep = true;
    }
    if (stroke && STROKES[stroke]) {
      sampleStroke(strokeVariant(stroke, style), clamp(phase, 0, 1), tgt);
      // A swing that starts late (hand feeds and AI serves begin at the contact phase) sweeps in
      // over ~0.2 s instead of snapping to the contact pose.
      if (stroke !== lastStroke || phase < lastPhase - 0.05) lateStart = phase > 0.25 ? time : -Infinity;
      lam = time - lateStart < 0.22 ? 16 : 40;
      alertS = 1;
    } else {
      readySample(tgt);
      // Between points (no ball in play) the athlete relaxes: upright, racket low at the side, the
      // free hand loose; with the ball in play, the athletic ready stance.
      const alert = ctx.ball ? 1 : 0;
      alertS += (alert - alertS) * (initialized ? 1 - Math.exp(-(alert ? 6 : 1.5) * dt) : 1);
      const rel = 1 - alertS;
      if (rel > 0.001) {
        toward(tgt.g, 0.24, 0.9, 0.2, rel);
        toward(tgt.a, 0.1, 0.32, 0.94, rel);
        toward(tgt.n, -0.96, 0.12, 0.15, rel);
        tgt.offThroat *= 1 - rel;
        toward(tgt.off, -0.24, 0.86 + 0.015 * Math.sin(time * 0.9 + phaseOff), 0.06, rel);
        tgt.crouch += (0.18 - tgt.crouch) * rel;
        tgt.lean += (0.03 - tgt.lean) * rel;
      }
      if (speed > 0.6) {
        // Running: racket carried up at the side, the off arm swings with the stride.
        const r = clamp((speed - 0.6) / 2.4, 0, 1);
        const ft = stepper.feet;
        const sw = (!ft.R.planted ? Math.sin(Math.PI * ft.R.u) : 0) - (!ft.L.planted ? Math.sin(Math.PI * ft.L.u) : 0);
        tgt.g[0] += (0.27 - tgt.g[0]) * r; tgt.g[1] += (1.02 - tgt.g[1]) * r; tgt.g[2] += (0.2 + 0.08 * sw * mir - tgt.g[2]) * r;
        tgt.a[0] += (0.05 - tgt.a[0]) * r; tgt.a[1] += (0.85 - tgt.a[1]) * r; tgt.a[2] += (0.5 - tgt.a[2]) * r;
        tgt.n[0] += (-0.95 - tgt.n[0]) * r; tgt.n[1] += (0 - tgt.n[1]) * r; tgt.n[2] += (0.1 - tgt.n[2]) * r;
        tgt.offThroat = 1 - r;
        tgt.off[0] = -0.22; tgt.off[1] = 1.0 + 0.06 * Math.abs(sw); tgt.off[2] = 0.08 - 0.26 * sw * mir;
        tgt.crouch += (0.45 - tgt.crouch) * r;
        tgt.lean += (0.1 + 0.1 * clamp(vF / 6, 0, 1) - tgt.lean) * r;
      } else if (holding === 'recover') {
        lam = 8;
      }
      if (servePrep) {
        // Bouncing the ball before the serve: side-on, racket back, the free hand dribbling.
        const T0 = 0.85;
        const u = (time % T0) / T0;
        tgt.g[0] = 0.32; tgt.g[1] = 0.98; tgt.g[2] = -0.05;
        tgt.a[0] = 0.35; tgt.a[1] = 0.75; tgt.a[2] = -0.4;
        tgt.n[0] = -0.6; tgt.n[1] = 0.0; tgt.n[2] = -0.8;
        tgt.offThroat = 0;
        tgt.off[0] = -0.04; tgt.off[1] = 0.93 - 0.08 * Math.sin(Math.PI * Math.min(1, u * 4)); tgt.off[2] = 0.46;
        tgt.turn = 30; tgt.hip = 18; tgt.crouch = 0.3; tgt.lean = 0.18;
      }
      // Between points, standing still: a captured stretch of standing about or warming up, one
      // after another (each eased in and out of the relaxed stance), instead of a statue.
      const idling = !ctx.ball && speed < 0.4 && !(cue && cue.react) && !servePrep;
      if (idling) {
        if (!idleCur || time - idleT0 >= idleCur.dur + 0.8) { idleCur = idleVariant(style * 3 + idleN++); idleT0 = time + (idleN === 1 ? 1.2 + (phaseOff % 1.5) : 0); }
        if (idleCur && time >= idleT0) overlay(idleCur, (1 - alertS) * envelope(time, idleT0, idleCur.dur, 0.5, 0.6), time - idleT0);
      } else if (idleCur) { idleCur = null; idleN = idleN ? idleN : 0; }
      // Reactions between points.
      if (cue && cue.react) gesture(cue.react.kind, envelope(time, cue.react.t0, cue.react.dur), time - cue.react.t0, cue.react.t0);
    }
    // Split-step: a little deeper on the landing.
    let hop = false;
    if (cue && cue.split && !stroke) {
      if (cue.split.t0 > splitDone && time >= cue.split.t0 && speed < 3.5) {
        hop = true;
        splitDone = cue.split.t0;
      }
      const land = envelope(time, cue.split.tLand - 0.05, 0.3, 0.05, 0.2);
      tgt.crouch = Math.min(1, tgt.crouch + 0.25 * land);
    }

    // Moving without a swing: the legs, arms and torso of a captured run or shuffle in the
    // direction of travel, paced to the ground speed so the feet hold the floor.
    // On above a jog, off below a walk (the procedural steps handle small adjustments better), and
    // never half on for long: a half-blended foot belongs to neither and skates.
    loopWant = !stroke && !servePrep && !hop && speed > (loopWant ? 0.7 : 0.95);
    const loopT = loopWant ? 1 : 0;
    loopW = initialized ? clamp(loopW + (loopT ? 1 : -1) * dt / 0.14, 0, 1) : loopT;
    feetRot = 0; loopOn = false;
    if (loopW > 0.02) {
      const h = yawS + runTurn, hs = Math.sin(h), hc = Math.cos(h);
      // One loop is kept for a few steps: hopping between two makes the legs stutter.
      const vr = (vx * -hc + vz * hs) * mir, vf = vx * hs + vz * hc;
      loopHold -= dt;
      const off = loopCur ? (vr * loopCur.v[0] + vf * loopCur.v[1]) / (speed * loopCur.speed) < 0.35 || speed > loopCur.speed * 1.9 || speed < loopCur.speed * 0.45 : true;
      const lp = loopCur && loopHold > 0 && !off ? loopCur : loopFor(vr, vf, loopCur);
      if (lp) {
        if (lp !== loopCur) {
          loopSwitched = !!loopCur; loopHold = 0.45;
          if (loopCur) {
            // Join the new loop at the moment of its stride that looks most like this one.
            let bestC = Infinity, bestP = loopPh;
            for (let q = 0; q < 24; q++) {
              sampleStroke(lp.keys, q / 24, loopS);
              let c = 0;
              for (let j = 0; j < 3; j++) c += (loopS.fr[j] - cur.fr[j]) ** 2 + (loopS.fl[j] - cur.fl[j]) ** 2;
              if (pin.R.on !== pin.L.on) {
                const rk = mir > 0 ? pin.R.on : pin.L.on; // is the racket-side foot the planted one
                if ((loopS.frd > 0.5) !== rk) c += 0.08;
                if ((loopS.fld > 0.5) === rk) c += 0.08;
              }
              if (c < bestC) { bestC = c; bestP = q / 24; }
            }
            loopPh = bestP;
          }
        }
        loopCur = lp;
        // Played by distance covered: the loop is retimed to a steady ground pace, so its planted
        // foot passes under the hips exactly as fast as the body moves.
        loopPh = (loopPh + (dt * clamp((vr * lp.v[0] + vf * lp.v[1]) / (lp.speed * lp.speed), 0.5, 1.8)) / lp.T) % 1;
        sampleStroke(lp.keys, loopPh, loopS);
        const w = loopW;
        for (let j = 0; j < 3; j++) {
          tgt.g[j] += (loopS.g[j] - tgt.g[j]) * w; tgt.a[j] += (loopS.a[j] - tgt.a[j]) * w;
          tgt.n[j] += (loopS.n[j] - tgt.n[j]) * w; tgt.off[j] += (loopS.off[j] - tgt.off[j]) * w;
          tgt.fr[j] = loopS.fr[j]; tgt.fl[j] = loopS.fl[j];
        }
        tgt.offThroat *= 1 - w;
        tgt.turn += (loopS.turn - tgt.turn) * w; tgt.hip += (loopS.hip - tgt.hip) * w;
        tgt.crouch += (loopS.crouch - tgt.crouch) * w; tgt.lean += (loopS.lean - tgt.lean) * w;
        tgt.fry = loopS.fry; tgt.fly = loopS.fly; tgt.frp = loopS.frp; tgt.flp = loopS.flp;
        tgt.fw = Math.max(tgt.fw, w);
        loopOn = true;
        feetRot = runTurn; // the loop is in the heading of the hips (a crossover run turns them)
      }
    } else { loopCur = null; loopHold = 0; }

    lastStroke = stroke;
    lastPhase = stroke ? phase : 0;
    const k = initialized ? 1 - Math.exp(-lam * dt) : 1;
    blendToward(tgt, k);
    // The player's own jump (state.lift, m): the whole body leaves the floor by that much.
    const extLift = state.lift > 0 ? state.lift / human.scale : 0;
    if (extLift > 0) cur.jump = Math.max(cur.jump, extLift / solver.bodyScale);
    // A loop's feet are followed exactly: smoothing would shorten the stride and the feet would skate.
    if (loopCur && loopW > 0.02) {
      const w = loopW;
      for (let j = 0; j < 3; j++) { cur.fr[j] += (loopS.fr[j] - cur.fr[j]) * w; cur.fl[j] += (loopS.fl[j] - cur.fl[j]) * w; }
      cur.fry += (loopS.fry - cur.fry) * w; cur.fly += (loopS.fly - cur.fly) * w;
      cur.frp += (loopS.frp - cur.frp) * w; cur.flp += (loopS.flp - cur.flp) * w;
    }
    curOffW += (tgt.offThroat - curOffW) * (initialized ? 1 - Math.exp(-14 * dt) : 1);
    // Racket axis / normal stay unit and orthogonal.
    normalizeArr(cur.a);
    orthoArr(cur.n, cur.a);

    // ---- lower body: run orientation, stance, foot planting
    // Long sideways / backward runs turn the hips toward the run (crossover), the chest keeps
    // facing the ball.
    const runDir = speed > 0.3 ? Math.atan2(vx, vz) : yawS;
    let wantTurn = 0;
    if (!stroke && speed > 2.6) {
      const rel = wrapPi(runDir - yawS);
      wantTurn = Math.abs(rel) > 2.4 ? 0 : clamp(rel, -1.2, 1.2) * clamp((speed - 2.6) / 1.4, 0, 1);
      if (Math.abs(rel) > 2.4) wantTurn = clamp(wrapPi(rel - Math.sign(rel) * Math.PI), -0.6, 0.6); // backpedal
    }
    runTurn += (wantTurn - runTurn) * (1 - Math.exp(-6 * dt));
    const fam = stroke ? strokeFamily(stroke) : servePrep ? 'serve' : speed > 2.6 ? 'run' : cue && cue.split && time < cue.split.tLand + 0.25 ? 'split' : 'ready';
    setStance(fam);
    footYaw.R = (mir > 0 ? -0.18 : 0.12) - (fam === 'fh' || fam === 'oh' || fam === 'serve' ? 0.5 * mir : 0) + (fam === 'bh' ? 0.4 * mir : 0);
    footYaw.L = (mir > 0 ? 0.12 : -0.18) - (fam === 'bh' ? 0.5 * -mir : 0);
    if (fam === 'ready' || fam === 'split' || fam === 'run') { footYaw.R = -0.12; footYaw.L = 0.12; }
    // Weight transfer through a stroke: back foot in the backswing, onto the front foot through
    // the contact, the back heel rising on the follow-through (ground strokes, overheads, serve).
    let shiftT = 0, heelT = 0;
    if (stroke) {
      const ph = clamp(phase, 0, 1), cp = contactPhase(stroke);
      const big = fam === 'fh' || fam === 'bh' || fam === 'oh' || fam === 'serve' || fam === 'low';
      const amp = big ? 1 : 0.5;
      shiftT = amp * (ph < cp * 0.55 ? -0.6 * smoothstep(0, cp * 0.55, ph) : ph < cp + 0.07 ? -0.6 + 1.6 * smoothstep(cp * 0.55, cp + 0.07, ph) : 1 - 0.5 * smoothstep(cp + 0.07, 1, ph));
      if (big) heelT = 0.5 * smoothstep(cp - 0.04, cp + 0.14, ph) * (1 - smoothstep(0.86, 1, ph));
    }
    const kS = initialized ? 1 - Math.exp(-18 * dt) : 1;
    shiftS += (shiftT - shiftS) * kS;
    heelS += (heelT - heelS) * kS;
    if (!initialized) {
      stepper.reset(px, pz, yawS + runTurn, stance);
    }
    // A captured stroke carries the hips over the stance (sx right, sz forward): the feet follow
    // that body, so the player steps into the ball instead of reaching for it.
    const sK = solver.bodyScale * (human.scale || 1);
    const sxW = (cur.sx || 0) * mir * sK, szW = (cur.sz || 0) * sK;
    stepIn.x = px + sxW * -fz + szW * fx; stepIn.z = pz + sxW * fx + szW * fz; stepIn.vx = vx; stepIn.vz = vz; stepIn.yaw = yawS + runTurn;
    stepIn.hop = hop; stepIn.jump = cur.jump;
    const st = stepper.update(dt, stepIn);

    // ---- solve
    solver.setRoot(px, pz, yawS);
    const limbs = solver.limbs;
    const bs = solver.bodyScale; // stroke targets are authored for a 1.80 m body
    const crouchDrop = (cur.crouch * 0.13 + Math.max(0, st.stride - 0.55) * 0.12) * bs;
    T.hipsPos.set((-st.sway * 0.5 - mir * (cur.sx || 0)) * bs, limbs.hipY - crouchDrop + (st.bob + st.hopY) * bs + cur.jump * bs, (-0.02 - cur.lean * 0.05 + (cur.sz || 0)) * bs);
    // Weight transfer (toward the front foot: forward, and to the open side for the forehand family).
    const frontSide = fam === 'bh' || fam === 'vbh' ? -1 : 1;
    T.hipsPos.z += shiftS * 0.055 * bs;
    T.hipsPos.x += shiftS * 0.02 * frontSide * mir * bs;
    // Idle life: a light bounce on the balls of the feet in the ready stance, a slow weight shift and
    // breathing between points.
    if (!stroke && speed < 0.4) {
      T.hipsPos.y += alertS * 0.006 * bs * Math.sin(time * 11.3 + phaseOff);
      T.hipsPos.x += (1 - alertS) * 0.018 * bs * Math.sin(time * 1.4 + phaseOff);
    }
    const chestYaw = -cur.turn * DEG * mir;
    const hipYaw = -cur.hip * DEG * mir + runTurn;
    const lean = cur.lean + cur.crouch * 0.1;
    const roll = -vR * 0.025 * (fam === 'ready' || fam === 'split' ? 1 : 0.3);
    T.hips.set(lean * 0.35, hipYaw, roll * 0.6 - st.sway * 1.5, 'YXZ');
    T.spine.set(lean * 0.7, hipYaw + (chestYaw - hipYaw) * 0.5, roll * 0.3, 'YXZ');
    T.chest.set(lean + 0.012 * Math.sin(time * 1.9 + phaseOff), chestYaw + runTurn * 0.45, roll * 0.15, 'YXZ');
    T.clavRaise.R = 0; T.clavRaise.L = 0;

    // Racket frame (model space): the stroke target, or the real recorded racket (replay).
    toM(cur.g, gM).multiplyScalar(bs);
    gM.y += cur.jump * bs;
    toM(cur.a, aM);
    toM(cur.n, nM);
    let offLet = 0, liveW = 0;
    if (ctx.racket && ctx.racket.grip) {
      // racketWeight < 1 (a tracked racket easing in or out): part way from the pose's own racket.
      const rw = ctx.racketWeight === undefined ? 1 : clamp(ctx.racketWeight, 0, 1);
      wGrip.set(ctx.racket.grip.x, ctx.racket.grip.y, ctx.racket.grip.z);
      solver.toModel(wGrip, wGripM);
      solver.dirToModel(ctx.racket.axis, wAxis);
      solver.dirToModel(ctx.racket.normal, wNorm);
      wAxis.normalize();
      liveW = rw;
      // The free hand stays on the throat while the racket is near the pose's own; it lets go as the racket leaves.
      offLet = clamp(ctx.offFree || 0, 0, 1) * clamp((gM.distanceTo(wGripM) / bs - 0.2) / 0.35, 0, 1);
      gM.lerp(wGripM, rw);
      aM.lerp(wAxis, rw);
      if (aM.lengthSq() < 1e-6) aM.copy(wAxis);
      aM.normalize();
      nM.lerp(wNorm, rw);
      nM.addScaledVector(aM, -nM.dot(aM));
      if (nM.lengthSq() < 1e-6) nM.copy(wNorm).addScaledVector(aM, -wNorm.dot(aM));
      nM.normalize();
    }
    solver.basisQuat(aM, nM, qR);
    // Hand canonical frame and wrist from the grip.
    const rs = mir > 0 ? 'R' : 'L', os = mir > 0 ? 'L' : 'R';
    qHand.multiplyQuaternions(qR, vQinv(rih.quat));
    pWrist.copy(rih.pos).applyQuaternion(qHand);
    T.arm[rs].wrist.copy(gM).sub(pWrist);
    T.arm[rs].hand.copy(qHand);
    // Elbow pole: down / out / back, swinging outward and forward for overheads.
    const over = clamp((T.arm[rs].wrist.y - 1.35 * bs) / (0.35 * bs), 0, 1);
    T.arm[rs].pole.set(-mir * (0.7 + 0.3 * over), -1 + 1.4 * over, -0.35 + 0.2 * over).normalize();
    // A tracked racket says where its arm's elbow is (input/touch.js liveReach): the elbow goes there.
    if (liveW > 0 && ctx.racket.elbow) {
      solver.dirToModel(ctx.racket.elbow, wNorm);
      if (wNorm.lengthSq() > 1e-6) T.arm[rs].pole.lerp(wNorm.normalize(), liveW).normalize();
    }
    T.clavRaise[rs] = over;

    // Off hand: cradle at the throat, or its own target (palm in, fingers forward-down).
    mR.compose(gM, qR, one);
    mOff.multiplyMatrices(mR, cradle);
    mOff.decompose(offM, qOff, vS);
    toM(cur.off, vT).multiplyScalar(bs);
    // Free hand frame: fingers forward-down, palm toward the body's midline.
    vU.set(0, -0.35, 1).normalize();
    vS.set(-mir, 0.15, 0);
    solver.basisQuat(vU, vS, qFree);
    // The wrist sits ~7 cm behind the palm target along the fingers.
    vT.addScaledVector(vU, -0.07);
    // offFree (a tracked racket): the free hand lets go of the throat instead of chasing the racket.
    const offW = curOffW * (1 - offLet);
    offM.lerp(vT, 1 - offW);
    qOff.slerp(qFree, 1 - offW);
    // High five: the free hand meets the partner's halfway (or reaches toward them).
    if (cue && cue.five && ctx.partner && !stroke) {
      const w5 = envelope(time, cue.five.t0, cue.five.dur, 0.3, 0.4);
      if (w5 > 0) {
        vT.set(ctx.partner.x, 0, ctx.partner.z);
        solver.toModel(vT, vU);
        const d = Math.hypot(vU.x, vU.z);
        const reach = Math.min(0.55, d * 0.5);
        const dirx = d > 1e-3 ? vU.x / d : -mir, dirz = d > 1e-3 ? vU.z / d : 0;
        vT.set(dirx * reach - mir * 0.12, 1.58, dirz * reach + 0.08);
        vU.set(dirx * 0.3, 1, dirz * 0.3).normalize(); // fingers up
        vS.set(dirx, 0, dirz); // palm toward the partner
        solver.basisQuat(vU, vS, qFree);
        vT.addScaledVector(vU, -0.07);
        offM.lerp(vT, w5);
        qOff.slerp(qFree, w5);
        // Turn the chest toward the partner.
        const yawTo = Math.atan2(dirx, dirz);
        T.chest.y += wrapPi(yawTo - T.chest.y) * 0.45 * w5;
        T.spine.y += wrapPi(yawTo - T.spine.y) * 0.25 * w5;
        T.clavRaise[os] = Math.max(T.clavRaise[os], w5);
      }
    }
    T.arm[os].wrist.copy(offM);
    T.arm[os].hand.copy(qOff);
    const overO = clamp((offM.y - 1.35 * bs) / (0.35 * bs), 0, 1);
    T.arm[os].pole.set(mir * (0.7 + 0.2 * overO), -1 + 1.3 * overO, -0.4 + 0.3 * overO).normalize();
    T.clavRaise[os] = Math.max(T.clavRaise[os], overO);

    // Look at the ball (or ahead / at the partner).
    const look = ctx.lookAt || ctx.ball;
    T.headTilt = 0;
    if (look) {
      lookW.set(look.x, look.y, look.z);
      solver.toModel(lookW, T.look);
      T.lookWeight = 1;
    } else {
      // No ball: the gaze wanders a little (partner, the other side, the racket strings).
      const wx = 1.2 * Math.sin(time * 0.31 + phaseOff) + 0.6 * Math.sin(time * 0.17 + 2 * phaseOff);
      T.look.set(Math.sin(T.chest.y) * 5 + wx, 1.4 + 0.25 * Math.sin(time * 0.23 + phaseOff), Math.cos(T.chest.y) * 5);
      T.lookWeight = 0.6;
    }
    if (cue && cue.react && cue.react.kind === 'frustrate') {
      const wf = envelope(time, cue.react.t0, cue.react.dur);
      T.headTilt = 0.5 * wf;
      T.lookWeight *= 1 - wf * 0.8;
    } else if (cue && cue.react && cue.react.kind === 'celebrate') {
      const wc = envelope(time, cue.react.t0, cue.react.dur);
      T.headTilt = -0.2 * wc;
      T.lookWeight *= 1 - wc * 0.6;
    }

    // Feet (court -> model).
    for (const side of SIDES) {
      const f = stepper.feet[side];
      vT.set(f.x, 0, f.z);
      solver.toModel(vT, vU);
      const L = T.leg[side];
      // The back foot (racket side for forehands / overheads / serve, the other one for backhands)
      // comes up on its toes through the follow-through while planted.
      const backSide = (fam === 'bh' || fam === 'vbh') === (mir > 0) ? 'L' : 'R';
      const lift = side === backSide && f.planted ? heelS : 0;
      const pitch = f.pitch + lift;
      const heel = Math.max(0, pitch) * 0.075;
      L.ankle.set(vU.x, limbs.ankleY + f.y / human.scale + heel + cur.jump * 0.85 * bs, vU.z);
      L.yaw = wrapPi(f.yaw - yawS);
      L.pitch = pitch;
      const sgn = side === 'R' ? -1 : 1;
      L.pole.set(Math.sin(L.yaw) + sgn * 0.12, 0, Math.cos(L.yaw)).normalize();
      // Captured footwork (stroke keys fr / fl): the legs are the captured player's own through the
      // swing, so the step into the ball, the lunge and the jump are theirs.
      const fw = cur.fw > 0.999 ? 1 : cur.fw < 0.001 ? 0 : cur.fw;
      if (fw > 0) {
        const racketSide = (side === 'R') === (mir > 0);
        const c = racketSide ? cur.fr : cur.fl;
        const cy = -mir * (racketSide ? cur.fry : cur.fly), cp = racketSide ? cur.frp : cur.flp;
        let ax = -mir * c[0] * bs, az = c[2] * bs;
        let cyw = cy;
        if (feetRot) {
          const rs = Math.sin(feetRot), rc = Math.cos(feetRot), x0 = ax;
          ax = x0 * rc + az * rs; az = -x0 * rs + az * rc; cyw += feetRot;
        }
        const P = pin[side];
        if (loopOn) {
          vT.set(ax, 0, az);
          solver.modelToWorld(vT, vU);
          if (loopSwitched && P.has) {
            // Another loop took over: each foot carries on from where it was drawn.
            P.ox = P.wx - vU.x; P.oz = P.wz - vU.z; P.oy = P.wy - (limbs.ankleY + c[1] * bs);
            if (P.on) { P.x = P.wx; P.z = P.wz; }
          }
          if ((racketSide ? loopS.frd : loopS.fld) > 0.5) {
            if (!P.on) { P.on = true; P.x = vU.x + P.ox; P.z = vU.z + P.oz; }
            P.ox = P.x - vU.x; P.oz = P.z - vU.z;
            const od = Math.hypot(P.ox, P.oz);
            // Too far from where the loop wants it: the foot is drawn in, quickly but never in a jump.
            if (od > PIN_MAX) { const k = (PIN_MAX + (od - PIN_MAX) * Math.exp(-12 * dt)) / od; P.ox *= k; P.oz *= k; P.x = vU.x + P.ox; P.z = vU.z + P.oz; }
          } else {
            P.on = false;
            const e = Math.exp(-16 * dt);
            P.ox *= e; P.oz *= e;
          }
          P.oy *= Math.exp(-14 * dt);
          vT.set(vU.x + P.ox * loopW, 0, vU.z + P.oz * loopW);
          solver.toModel(vT, vU);
          ax = vU.x; az = vU.z;
        } else { P.on = false; P.ox = 0; P.oz = 0; P.oy = 0; P.has = false; }
        const dist = Math.hypot(ax - L.ankle.x, az - L.ankle.z);
        // A foot carried to its captured place is lifted on the way, like a step.
        const arc = 0.05 * bs * 4 * fw * (1 - fw) * Math.min(1, dist / 0.25);
        L.ankle.x += (ax - L.ankle.x) * fw;
        L.ankle.z += (az - L.ankle.z) * fw;
        L.ankle.y += (limbs.ankleY + c[1] * bs + extLift * 0.85 + (loopOn ? P.oy * loopW : 0) - L.ankle.y) * fw + arc;
        if (loopOn) { vT.copy(L.ankle); solver.modelToWorld(vT, vU); P.wx = vU.x; P.wz = vU.z; P.wy = L.ankle.y; P.has = true; }
        L.yaw += wrapPi(cyw - L.yaw) * fw;
        L.pitch += (cp - L.pitch) * fw;
        L.pole.set(Math.sin(L.yaw) + sgn * 0.12, 0, Math.cos(L.yaw)).normalize();
        if (fw === 1) {
          // The stepper carries on from here when the swing lets go of the legs.
          vT.set(ax, 0, az);
          solver.modelToWorld(vT, vU);
          stepper.adopt(side, vU.x, vU.z, yawS + L.yaw);
        }
      }
    }
    loopSwitched = false;
    keepFeetReachable(T, limbs);
    solver.solve();

    // Serve routine ball: dribbled while waiting, then dropped 0.95 s before the contact.
    if (servePrep) {
      ball.visible = true;
      const u = (time % 0.85) / 0.85;
      ball.position.set(0.04 * mir, 0.035 + 0.88 * Math.abs(Math.cos(Math.PI * u)), 0.5);
    } else if (serveT !== null && serveT > 0 && serveT <= 0.95 && !keys) {
      ball.visible = true;
      const fall = 0.95 - serveT;
      let h;
      if (fall < 0.44) h = 0.95 - 4.9 * fall * fall;
      else {
        const tau = fall - 0.44;
        h = 0.035 + 3.66 * tau - 4.9 * tau * tau;
      }
      ball.position.set(0.04 * mir + 0.12 * mir * clamp(fall / 0.95, 0, 1), Math.max(0.035, h), 0.5);
    } else ball.visible = false;
    initialized = true;
  }

  const _qi = new THREE.Quaternion();
  function vQinv(q) {
    return _qi.copy(q).invert();
  }

  return {
    /** What the movement loop is doing (checks and the motion viewer). */
    get loop() { return loopOn ? { speed: loopCur.speed, v: loopCur.v, phase: loopPh, weight: loopW, plantedR: pin.R.on, plantedL: pin.L.on } : null; },
    update,
    solver,
    stepper,
    reset,
    ball,
    get handed() { return hand; },
  };
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** A stable per-person number (idle rhythm offsets). */
/** An athlete's playing style (strokes.js strokeVariant): human.strokeStyle when set, else from their kit. */
export function strokeStyleOf(human) {
  if (human && Number.isInteger(human.strokeStyle)) return human.strokeStyle;
  if (!human || !human.kit) return 0;
  return hashPhase(human) % 97;
}

function hashPhase(human) {
  const k = human && human.kit ? JSON.stringify([human.kit.shirt, human.kit.skin, human.kit.hair, human.kit.body]) : 'x';
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  return h >>> 0;
}

function normalizeArr(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l; v[1] /= l; v[2] /= l;
}
function orthoArr(nv, a) {
  const d = nv[0] * a[0] + nv[1] * a[1] + nv[2] * a[2];
  nv[0] -= a[0] * d; nv[1] -= a[1] * d; nv[2] -= a[2] * d;
  normalizeArr(nv);
}

/**
 * Lowers the pelvis (bends both knees) when a foot target is beyond the leg's reach from its hip
 * joint, so planted feet stay planted in wide stances and lunges (at most 0.22 m).
 */
export function keepFeetReachable(T, limbs = LIMBS) {
  const reach = (limbs.thigh + limbs.shin) * 0.985;
  const hipX = limbs.hipX || 0.09;
  let maxY = Infinity;
  for (const side of SIDES) {
    const a = T.leg[side].ankle;
    const hx = T.hipsPos.x + (side === 'R' ? -hipX : hipX), hz = T.hipsPos.z;
    const dh = Math.hypot(a.x - hx, a.z - hz);
    const vy = dh < reach ? Math.sqrt(reach * reach - dh * dh) : 0;
    maxY = Math.min(maxY, a.y + vy + 0.05);
  }
  const y0 = T.hipsPos.y;
  if (maxY < y0) T.hipsPos.y = Math.max(y0 - 0.22, maxY);
}

/** Converts a body-frame array to a model-space vector for a handedness (exported for tests). */
export function bodyToModel(arr, handed, out) {
  const mir = handed === 'left' ? -1 : 1;
  return out.set(-mir * arr[0], arr[1], arr[2]);
}
