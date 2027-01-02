// Motion-captured strokes (render/animation/strokesMocap.js) in the stroke table's own format.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STROKES, AUTHORED_STROKES, STROKE_SETS, setStrokeSet, currentStrokeSet, DEFAULT_STROKE_SET, sampleStroke, strokeSample, contactPhase } from '../src/render/animation/strokes.js';
import { MOCAP_STROKES } from '../src/render/animation/strokesMocap.js';
import { RACKET } from '../src/config.js';

const sweet = (s) => s.g.map((v, i) => v + s.a[i] * RACKET.sweetSpotY);

test('the captured set is the default, the serve stays authored, and the sets switch in place', () => {
  assert.equal(currentStrokeSet(), DEFAULT_STROKE_SET);
  assert.ok(STROKE_SETS.includes('authored') && STROKE_SETS.includes('captured'));
  assert.equal(STROKES.forehand, MOCAP_STROKES.captured.forehand);
  assert.equal(STROKES.serve, AUTHORED_STROKES.serve);
  assert.equal(STROKES['glass-fh'], STROKES.forehand);
  assert.equal(setStrokeSet('authored'), 'authored');
  assert.equal(STROKES.forehand, AUTHORED_STROKES.forehand);
  assert.equal(STROKES['glass-bh'], AUTHORED_STROKES.backhand);
  assert.equal(setStrokeSet('nobody'), 'authored');
  assert.equal(setStrokeSet(DEFAULT_STROKE_SET), DEFAULT_STROKE_SET);
});

test('every captured stroke: ordered keys from ready to ready, unit racket axes, the contact on the game\'s contact line', () => {
  for (const [name, keys] of Object.entries(MOCAP_STROKES.captured)) {
    assert.ok(keys.length >= 12, `${name}: ${keys.length} keys`);
    assert.equal(keys[0].p, 0); assert.equal(keys[keys.length - 1].p, 1);
    for (let i = 1; i < keys.length; i++) assert.ok(keys[i].p > keys[i - 1].p, `${name}: keys in order`);
    assert.equal(keys[0].off, 'throat'); assert.equal(keys[keys.length - 1].off, 'throat');
    assert.ok(Math.abs(keys[0].sx) < 1e-6 && Math.abs(keys[0].sz) < 1e-6 && Math.abs(keys[keys.length - 1].sz) < 1e-6, `${name}: starts and ends over the stance`);
    const cp = contactPhase(name);
    assert.ok(keys.some((k) => Math.abs(k.p - cp) < 1e-6), `${name}: a key at the contact`);
    for (const k of keys) {
      assert.ok(Math.abs(Math.hypot(...k.a) - 1) < 0.01 && Math.abs(Math.hypot(...k.n) - 1) < 0.01, `${name}: unit axis and face`);
      assert.ok(k.crouch >= 0 && k.crouch <= 1 && k.jump >= 0 && Math.hypot(k.sx, k.sz) < 0.8 && k.g[1] > 0.2 && k.g[1] < 2.6, `${name}: in range at p ${k.p}`);
    }
    // The strings meet the ball where the authored stroke does (stance offsets are built on it): x and z.
    const m = sweet(sampleStroke(keys, cp, strokeSample()));
    const a = sweet(sampleStroke(AUTHORED_STROKES[name], cp, strokeSample()));
    assert.ok(Math.abs(m[0] - a[0]) < 0.02 && Math.abs(m[2] - a[2]) < 0.02, `${name}: contact ${m.map((v) => v.toFixed(2))} vs ${a.map((v) => v.toFixed(2))}`);
    assert.ok(Math.abs(m[1] - a[1]) < 0.75, `${name}: contact height ${m[1].toFixed(2)} vs ${a[1].toFixed(2)}`);
  }
});

test('a captured swing is fastest around the contact, like a real one', () => {
  for (const name of ['forehand', 'backhand', 'smash', 'bandeja']) {
    const keys = MOCAP_STROKES.captured[name], cp = contactPhase(name);
    const at = (p) => sweet(sampleStroke(keys, p, strokeSample()));
    const speed = (p) => { const a = at(p - 0.01), b = at(p + 0.01); return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); };
    let best = 0, bestP = 0;
    for (let p = 0.05; p < 0.95; p += 0.01) { const s = speed(p); if (s > best) { best = s; bestP = p; } }
    assert.ok(Math.abs(bestP - cp) < 0.12, `${name}: fastest at ${bestP.toFixed(2)}, contact ${cp}`);
  }
});
