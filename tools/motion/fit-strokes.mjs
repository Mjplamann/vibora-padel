// Solver-in-the-loop fit: each captured key is posed on the game's own skeleton; where the racket
// hand cannot reach the captured grip, the hips are carried toward it (and the grip's height is
// brought within reach), so the strings stay on the captured path.
import fs from 'node:fs';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
const R = new URL('../../', import.meta.url).pathname;
// 'three' under Node: the vendored module (as the tests do).
const hook = `
const three = ${JSON.stringify(pathToFileURL(R + 'vendor/three/three.module.js').href)};
const addons = ${JSON.stringify(pathToFileURL(R + 'vendor/three/addons/').href)};
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: three, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: addons + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
const THREE = await import('three');
const { BONES } = await import(R + 'src/render/humanModel.js');
const { handBindQuat } = await import(R + 'src/render/skinnedHuman.js');
const { createActorAnimator } = await import(R + 'src/render/animation/animator.js');
const { racketInHand } = await import(R + 'src/render/handPose.js');
const S = await import(R + 'src/render/animation/strokes.js');
const { MOCAP_STROKES } = await import(R + 'src/render/animation/strokesMocap.js');
function mockHuman() {
  const root = new THREE.Group(), rig = new THREE.Group(); root.add(rig);
  const bones = {};
  const list = BONES.map((b) => { const o = new THREE.Bone(); o.name = b.name; bones[b.name] = o; return o; });
  BONES.forEach((b, i) => { const pp = b.parent >= 0 ? BONES[b.parent].pos : [0, 0, 0]; list[i].position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]); (b.parent >= 0 ? list[b.parent] : rig).add(list[i]); });
  return { root, rig, bones, handQuat: { R: handBindQuat('R'), L: handBindQuat('L') }, scale: 1, handed: 'right' };
}
const r = racketInHand('right');
function gapAt(name, p, keys, style) {
  const human = mockHuman();
  human.strokeStyle = style;
  const anim = createActorAnimator(human);
  const state = { pos: { x: 1, y: 0, z: -6 }, vel: { x: 0, y: 0, z: 0 }, facing: 0, stroke: name, swingPhase: p, holding: 'swing', handed: 'right' };
  for (let i = 0; i < 70; i++) anim.update(state, 1 / 60, { time: i / 60, ball: { x: 1.4, y: 1, z: -5.5 } });
  human.root.updateMatrixWorld(true);
  const hand = human.bones.handR, q = new THREE.Quaternion(); hand.getWorldQuaternion(q);
  const grip = new THREE.Vector3().copy(r.pos).applyQuaternion(human.handQuat.R).applyQuaternion(q).add(hand.getWorldPosition(new THREE.Vector3()));
  const o = S.sampleStroke(keys, p, S.strokeSample());
  const gb = [-(grip.x - 1), grip.y, grip.z + 6];
  return [o.g[0] - gb[0], o.g[1] + o.jump - gb[1], o.g[2] - gb[2]];
}
// The module's own key objects are fitted in place: the animator reads them through strokeVariant.
const out = MOCAP_STROKES;
let styleIndex = -1;
for (const [setName, set] of Object.entries(out)) {
  styleIndex++;
  for (const [name, keys] of Object.entries(set)) {
    let worst0 = 0, worst1 = 0;
    for (const k of keys) {
      if (k.p === 0 || k.p === 1) continue;
      let g = gapAt(name, k.p, keys, styleIndex);
      worst0 = Math.max(worst0, Math.hypot(...g));
      for (let it = 0; it < 5 && Math.hypot(...g) > 0.012; it++) {
        const sx0 = k.sx, sz0 = k.sz;
        k.sx = +(k.sx + g[0] * 0.9).toFixed(3); k.sz = +(k.sz + g[2] * 0.9).toFixed(3);
        const lim = Math.hypot(k.sx, k.sz); if (lim > 0.7) { k.sx = +(k.sx * 0.7 / lim).toFixed(3); k.sz = +(k.sz * 0.7 / lim).toFixed(3); }
        // The captured feet go with the hips: the legs keep the captured player's own shape.
        if (k.fr) for (const f of [k.fr, k.fl]) { f[0] = +(f[0] + k.sx - sx0).toFixed(3); f[2] = +(f[2] + k.sz - sz0).toFixed(3); }
        if (it >= 1 && Math.abs(g[1]) > 0.012) k.g[1] = +(k.g[1] - g[1] * 0.9).toFixed(3);
        g = gapAt(name, k.p, keys, styleIndex);
      }
      worst1 = Math.max(worst1, Math.hypot(...g));
    }
    console.log(setName, name.padEnd(10), 'worst reach gap', worst0.toFixed(3), '->', worst1.toFixed(3));
  }
}
const src = fs.readFileSync(R + 'src/render/animation/strokesMocap.js', 'utf8');
const head = src.slice(0, src.indexOf('export const MOCAP_STROKES'));
const js = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));
let body = 'export const MOCAP_STROKES = {\n';
for (const [setName, set] of Object.entries(out)) {
  body += `  ${setName}: {\n`;
  for (const [name, keys] of Object.entries(set)) {
    body += `    '${name}': [\n`;
    for (const k of keys) body += '      { ' + Object.entries(k).map(([a, b]) => `${a}: ${js(b)}`).join(', ') + ' },\n';
    body += '    ],\n';
  }
  body += '  },\n';
}
const tail = src.slice(src.indexOf('export const MOCAP_REACTIONS'));
fs.writeFileSync(R + 'src/render/animation/strokesMocap.js', head + body + '};\n' + tail);
