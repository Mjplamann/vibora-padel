// The game's physical constants against published rules and measurements. Each check names its
// source; none of them is a tuning knob. Where a source gives a range, the game must sit inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL, COURT, RACKET, PLAYER } from '../src/config.js';
import { TIMING } from '../src/game/swingAssist.js';
import { JOYCON } from '../src/input/joycon.js';
import { createBall, stepBall } from '../src/physics/ball.js';
import { createCourt } from '../src/physics/court.js';
import { v3 } from '../src/util/vec3.js';

const within = (x, lo, hi, what) => assert.ok(x >= lo && x <= hi, `${what}: ${x} not in ${lo} .. ${hi}`);

test('the ball (FIP ball rules): 6.35-6.77 cm across, 56.0-59.4 g', () => {
  within(BALL.radius * 2 * 100, 6.35, 6.77, 'diameter, cm');
  within(BALL.mass * 1000, 56.0, 59.4, 'mass, g');
  // Tennis Warehouse University, padel spin study: ball 58 g, radius 33 mm, moment-of-inertia factor 0.55.
  assert.equal(BALL.inertiaFactor, 0.55);
});

test('the court (FIP): 10 x 20 m, net 0.88 m in the middle and 0.92 m at the posts, service line 6.95 m, back wall 3 m of glass under 1 m of mesh', () => {
  assert.equal(COURT.halfWidth * 2, 10);
  assert.equal(COURT.halfLength * 2, 20);
  assert.equal(COURT.net.centerHeight, 0.88);
  assert.equal(COURT.net.postHeight, 0.92);
  assert.equal(COURT.serviceLine, 6.95);
  assert.equal(COURT.backWall.glassTop, 3);
  assert.equal(COURT.backWall.meshTop, 4);
});

test('the floor: a ball dropped from 2.54 m comes back to at least 80% of its hard-floor rebound (UNE 147301 / NIDE 2024: >= 1.12 m) and no higher than the ball rule allows on a hard floor (1.45 m)', () => {
  const b = createBall(v3(0, 2.54 + BALL.radius, 3));
  const court = createCourt(), ev = [];
  let top = 0;
  for (let i = 0; i < 400; i++) { stepBall(b, 1 / 240, court, null, ev); if (ev.length === 1) top = Math.max(top, b.pos.y - BALL.radius); }
  within(+top.toFixed(3), 1.12, 1.45, 'rebound, m');
});

test('the racket (Tennis Warehouse University, padel racket power and spin studies)', () => {
  // Free racket: effective mass 0.290 kg at the centre of the head against a 0.058 kg ball; the
  // collision gives back e = 0.66 of the closing speed on a clamped racket, 0.72 by the study's
  // combined energy return (52%). ACOR = (e Me - m) / (Me + m).
  const acor = (e) => (e * 0.29 - 0.058) / (0.29 + 0.058);
  within(RACKET.apparentCOR, +acor(0.66).toFixed(3) - 0.005, +acor(0.72).toFixed(3) + 0.005, 'apparent COR at the sweet spot');
  // Static friction of the ball on three racket faces: 0.181 (smooth), 0.334, 0.499 (rough).
  within(RACKET.mu, 0.181, 0.499, 'ball on the racket face');
});

test('pace: the smash range holds the radar means (amateurs 104.5, semi-professionals 120.7 against opposition, 133.1 without: Rivilla-Garcia 2019; elite men 133 to 156: Kinesiology 2023)', () => {
  const [lo, hi] = TIMING.pace.smash;
  for (const kmh of [104.5, 120.7, 124.6, 133.1, 145.1]) within(kmh, lo, hi, `${kmh} km/h`);
  assert.ok(hi >= 150 && hi <= 175, 'the top of the range is an elite smash, not more');
  // An all-out arm swing with the Joy-Con is a full-effort stroke.
  assert.ok(JOYCON.fullHead >= 14 && JOYCON.fullHead <= 22);
});

test('running: no faster than elite players have been recorded in matches (25 km/h; Biology of Sport 2024 reports 15.2 km/h as the median top speed of professionals)', () => {
  within(+(PLAYER.maxSpeed * 3.6).toFixed(1), 15.2, 25.5, 'top speed, km/h');
});
