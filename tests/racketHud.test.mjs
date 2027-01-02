// Racket view (app/racketHud.js): the words and the aim dot say what the held racket would do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { racketAim, aimWords, project } from '../src/app/racketHud.js';

test('flat to the net reads FLAT / STRAIGHT, from either face', () => {
  for (const n of [{ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }]) {
    const w = aimWords(racketAim(n));
    assert.deepEqual(w, { face: 'FLAT', aim: 'STRAIGHT' });
  }
});

test('an open face, a closed face, and a face turned left or right', () => {
  const up = racketAim({ x: 0, y: 0.34, z: -0.94 });
  assert.ok(up.open > 15 && up.open < 25);
  assert.match(aimWords(up).face, /^OPEN 2\d°$/);
  assert.match(aimWords(racketAim({ x: 0, y: -0.26, z: -0.966 })).face, /^CLOSED 1\d°$/);
  assert.match(aimWords(racketAim({ x: 0.26, y: 0, z: -0.966 })).aim, /^RIGHT 1\d°$/);
  assert.match(aimWords(racketAim({ x: -0.26, y: 0, z: -0.966 })).aim, /^LEFT 1\d°$/);
  // The back of the racket toward the net (a backhand) reads the same way.
  assert.match(aimWords(racketAim({ x: -0.26, y: 0, z: 0.966 })).aim, /^RIGHT 1\d°$/);
});

test('edge-on to the net says so instead of an angle', () => {
  assert.equal(aimWords(racketAim({ x: 1, y: 0, z: -0.05 })).face, 'EDGE ON');
});

test('the picture: right is right, up is up, and further toward the net is smaller', () => {
  const V = { cx: 100, cy: 100, k: 200 };
  assert.ok(project({ x: 0.2, y: 0, z: 0 }, V).x > 100);
  assert.ok(project({ x: 0, y: 0.2, z: 0 }, V).y < 100);
  assert.ok(project({ x: 0.2, y: 0, z: -0.4 }, V).x < project({ x: 0.2, y: 0, z: 0 }, V).x);
});

import { lastSwingText } from '../src/app/racketHud.js';

test('the last stroke in words: swing, ball and launch, only for a measured swing', () => {
  const t = lastSwingText({ kmh: 55.4, shot: { timingHit: { real: { headKmh: 38.2, launchDeg: 12.4 } } } });
  assert.equal(t, 'SWING <b>38</b> · BALL <b>55 km/h</b> · UP <b>12°</b>');
  assert.match(lastSwingText({ kmh: 90, shot: { timingHit: { real: { headKmh: 60, launchDeg: -6 } } } }), /DOWN <b>6°<\/b>$/);
  assert.equal(lastSwingText({ kmh: 50, shot: { timingHit: {} } }), null);
});
