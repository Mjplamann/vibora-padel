// The ball against published measurements (README section 5). These pin the physics to real data,
// so a later tweak cannot quietly drift away from it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { v3 } from '../src/util/vec3.js';
import { BALL } from '../src/config.js';
import { createBall, stepBall } from '../src/physics/ball.js';
import { createCourt, resolveImpact } from '../src/physics/court.js';

const { turf, glass } = createCourt().surfaces;
const R = BALL.radius;
/** Bounce on a floor: speed (m/s), angle from the floor (deg), topspin (rad/s). */
function bounce(v, deg, w = 0) {
  const a = (deg * Math.PI) / 180;
  const vx = v * Math.cos(a), vy = v * Math.sin(a);
  const b = createBall(v3(), v3(0, -vy, -vx), v3(-w, 0, 0));
  resolveImpact(b, v3(0, 1, 0), turf);
  return { kept: -b.vel.z / vx, up: b.vel.y / vy, overspin: (-b.spin.x * R) / -b.vel.z };
}
const between = (x, lo, hi, what) => assert.ok(x >= lo && x <= hi, `${what}: ${x.toFixed(3)} not in ${lo}-${hi}`);

describe('ball vs published measurements', () => {
  test('turf drop: 11 padel courts return 92-98% of the hard-floor rebound (Sanchis Almenara 2015)', () => {
    const b = createBall(v3(0, 2.54 + R, 3));
    const court = createCourt(), ev = [];
    let top = 0;
    for (let i = 0; i < 360; i++) {
      stepBall(b, 1 / 240, court, null, ev);
      if (ev.length === 1) top = Math.max(top, b.pos.y - R);
    }
    between(top, 1.35 * 0.92, 1.45 * 0.98, 'rebound from 2.54 m'); // FIP ball range x court range
  });
  test('ITF pace shot (30 m/s at 16 deg) comes up at 0.77-0.86 of its downward speed, as on real courts', () => {
    between(bounce(30, 16).up, 0.77, 0.86, 'vertical ratio');
  });
  test('steeper bounces keep 0.41-0.56 of the forward speed and over-spin 1.0-1.3 (Cross 2003)', () => {
    for (const deg of [30, 35, 45]) {
      const r = bounce(15, deg);
      between(r.kept, 0.41, 0.56, `forward speed kept at ${deg} deg`);
      between(r.overspin, 1.0, 1.3, `overspin at ${deg} deg`);
    }
  });
  test('topspin 0 to 360 rad/s lifts the forward speed kept from about 0.5 to about 0.95 (Cross 2019)', () => {
    between(bounce(15, 40, 0).kept, 0.42, 0.56, 'no spin');
    between(bounce(15, 40, 360).kept, 0.83, 1.0, 'heavy topspin');
  });
  test('glass: a pressurised ball returns about 0.8 at 3 m/s and about 0.6 at 20 m/s (Dignall 2005)', () => {
    const e = (v) => { const b = createBall(v3(), v3(0, 0, -v)); resolveImpact(b, v3(0, 0, 1), glass); return b.vel.z / v; };
    between(e(3), 0.77, 0.82, '3 m/s');
    between(e(20), 0.57, 0.63, '20 m/s');
  });
});
