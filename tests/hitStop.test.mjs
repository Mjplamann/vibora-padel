import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIT_STOP, hitStopMs, createHitStop } from '../src/app/hitStop.js';

test('hit-stop: soft strokes get none, hard and perfect strokes hold longer', () => {
  assert.equal(hitStopMs(0.1), 0);
  assert.equal(hitStopMs(NaN), 0);
  assert.equal(hitStopMs(HIT_STOP.minEffort), HIT_STOP.minMs);
  assert.equal(hitStopMs(1), HIT_STOP.maxMs);
  assert.equal(hitStopMs(1, true), HIT_STOP.maxMs + HIT_STOP.perfectMs);
  assert.ok(hitStopMs(0.6) > hitStopMs(0.4));
  assert.ok(hitStopMs(1, true) <= 80, 'never long enough to read as a stutter');
});

test('hit-stop: the clock rate drops for the hold only and volleys cannot stack stops', () => {
  const h = createHitStop();
  assert.equal(h.rate(1000), 1);
  const ms = h.hit(1000, 1);
  assert.equal(ms, HIT_STOP.maxMs);
  assert.equal(h.rate(1000), HIT_STOP.rate);
  assert.equal(h.rate(1000 + ms - 1), HIT_STOP.rate);
  assert.equal(h.rate(1000 + ms), 1);
  assert.equal(h.hit(1000 + HIT_STOP.gapMs - 1, 1), 0, 'inside the gap');
  assert.ok(h.hit(1000 + HIT_STOP.gapMs, 1) > 0);
  h.reset();
  assert.equal(h.rate(1000 + HIT_STOP.gapMs), 1);
});

test('hit-stop: disabled (accelerated autopilot runs) never changes the rate', () => {
  const h = createHitStop({ enabled: false });
  assert.equal(h.hit(0, 1, true), 0);
  assert.equal(h.rate(10), 1);
});
