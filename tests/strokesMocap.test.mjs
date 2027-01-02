// Motion-captured strokes (render/animation/strokesMocap.js) in the stroke table's own format.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STROKES, AUTHORED_STROKES, STROKE_SETS, STROKE_STYLES, strokeVariant, reactionVariant, setStrokeSet, currentStrokeSet, DEFAULT_STROKE_SET, sampleStroke, strokeSample, contactPhase } from '../src/render/animation/strokes.js';
import { MOCAP_STROKES, MOCAP_REACTIONS } from '../src/render/animation/strokesMocap.js';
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
  for (const [name, keys] of Object.values(MOCAP_STROKES).flatMap((set) => Object.entries(set))) {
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

test('playing styles: each athlete swings one captured player\'s strokes; a style without a stroke uses the default one', () => {
  assert.ok(STROKE_STYLES.length >= 4 && STROKE_STYLES[0] === DEFAULT_STROKE_SET);
  const distinct = new Set(STROKE_STYLES.map((_, i) => strokeVariant('forehand', i)));
  assert.ok(distinct.size >= 4, `${distinct.size} different forehands`);
  assert.equal(strokeVariant('forehand', 0), STROKES.forehand);
  assert.equal(strokeVariant('forehand', STROKE_STYLES.length), STROKES.forehand, 'styles wrap');
  assert.equal(strokeVariant('glass-fh', 1), strokeVariant('forehand', 1));
  for (let i = 0; i < STROKE_STYLES.length; i++) {
    assert.equal(strokeVariant('serve', i), AUTHORED_STROKES.serve);
    for (const name of Object.keys(AUTHORED_STROKES)) assert.ok(Array.isArray(strokeVariant(name, i)) && strokeVariant(name, i).length >= 2, `${name} in style ${i}`);
  }
  let clips = 0;
  for (const set of Object.values(MOCAP_STROKES)) clips += Object.keys(set).length;
  assert.ok(clips >= 24, `${clips} captured strokes`);
  setStrokeSet('authored');
  assert.equal(strokeVariant('forehand', 2), AUTHORED_STROKES.forehand);
  assert.equal(reactionVariant('celebrate', 0), null);
  setStrokeSet(DEFAULT_STROKE_SET);
});

test('captured reactions: several for a point won and a point lost, each a short clip in the stroke format', () => {
  for (const kind of ['celebrate', 'frustrate']) {
    const list = MOCAP_REACTIONS[kind];
    assert.ok(list.length >= 6, `${kind}: ${list.length}`);
    assert.notEqual(reactionVariant(kind, 0), reactionVariant(kind, 1));
    assert.equal(reactionVariant(kind, list.length), reactionVariant(kind, 0));
    for (const r of list) {
      assert.ok(r.dur >= 1 && r.dur <= 2.7 && r.keys.length >= 8, `${kind}: ${r.dur} s, ${r.keys.length} keys`);
      assert.equal(r.keys[0].p, 0); assert.equal(r.keys[r.keys.length - 1].p, 1);
      for (const k of r.keys) {
        assert.ok(Math.abs(Math.hypot(...k.a) - 1) < 0.01 && Math.abs(Math.hypot(...k.n) - 1) < 0.01);
        assert.ok(Math.abs(k.turn) <= 55 && k.crouch >= 0 && k.crouch <= 1 && k.g[1] > 0.3 && k.g[1] < 2.6 && Array.isArray(k.off));
        assert.ok(Math.hypot(k.g[0], k.g[2]) < 1.1, 'the racket hand stays within reach of the body');
      }
      const o = sampleStroke(r.keys, 0.5, strokeSample());
      assert.ok(Number.isFinite(o.g[0]) && Number.isFinite(o.off[1]));
    }
  }
});

test('captured legs: strokes carry their own footwork, weighted in and out, and a smash leaves the ground', () => {
  for (const [name, keys] of Object.values(MOCAP_STROKES).flatMap((set) => Object.entries(set))) {
    assert.equal(keys[0].fw, 0); assert.equal(keys[keys.length - 1].fw, 0);
    assert.ok(keys.some((k) => k.fw === 1), `${name}: the legs are fully the captured ones through the swing`);
    for (const k of keys) {
      assert.ok(k.fr.length === 3 && k.fl.length === 3 && k.fw >= 0 && k.fw <= 1);
      assert.ok(k.fr[1] > -0.03 && k.fr[1] < 1.3 && k.fl[1] > -0.03 && k.fl[1] < 1.3, `${name}: foot height at p ${k.p}`);
      // Each ankle stays within a leg's length of the hips (sx, sz), over the floor.
      for (const f of [k.fr, k.fl]) assert.ok(Math.hypot(f[0] - k.sx, f[2] - k.sz) < 1.05, `${name}: foot ${Math.hypot(f[0] - k.sx, f[2] - k.sz).toFixed(2)} m from the hips at p ${k.p}`);
      assert.ok(Math.abs(k.frp) <= 1.01 && Math.abs(k.flp) <= 1.01);
    }
  }
  const s = sampleStroke(MOCAP_STROKES.captured.smash, contactPhase('smash'), strokeSample());
  assert.ok(s.fw > 0.99 && Math.min(s.fr[1], s.fl[1]) > 0.05, `both feet off the floor at the smash's contact (${s.fr[1].toFixed(2)}, ${s.fl[1].toFixed(2)})`);
  // An authored stroke has no captured legs.
  assert.equal(sampleStroke(AUTHORED_STROKES.forehand, 0.5, strokeSample()).fw, 0);
});
