import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STREAK, createHitStreak } from '../src/game/hitStreak.js';
import { streakFreq, genStreakTone, STREAK_TOP_STEP } from '../src/audio/streakTone.js';

test('hit streak: the first stroke is silent, each one after rings a step higher, a miss starts over', () => {
  const s = createHitStreak();
  assert.equal(s.hit().step, -1);
  assert.equal(s.hit().step, 0);
  assert.equal(s.hit().step, 1);
  assert.equal(s.n, 3);
  assert.equal(s.reset(), 3);
  assert.equal(s.n, 0);
  assert.equal(s.hit().step, -1);
});

test('hit streak: milestones every five, a new best is told once per run and only from five on', () => {
  const s = createHitStreak({ best: 6 });
  const seen = [];
  for (let i = 0; i < 12; i++) seen.push(s.hit());
  assert.deepEqual(seen.filter((r) => r.milestone).map((r) => r.n), [STREAK.milestone, STREAK.milestone * 2]);
  assert.deepEqual(seen.filter((r) => r.newBest).map((r) => r.n), [7]);
  assert.equal(s.best, 12);
  s.reset();
  for (let i = 0; i < 12; i++) assert.equal(s.hit().newBest, false, 'equalling the best is not a new best');
  assert.equal(s.hit().newBest, true);
  const fresh = createHitStreak();
  const firsts = [];
  for (let i = 0; i < 6; i++) firsts.push(fresh.hit().newBest);
  assert.deepEqual(firsts, [false, false, false, false, true, false]);
});

test('streak chime: the scale climbs, then holds its top note; samples stay in range', () => {
  for (let i = 1; i <= STREAK_TOP_STEP; i++) assert.ok(streakFreq(i) > streakFreq(i - 1), `step ${i}`);
  assert.equal(streakFreq(STREAK_TOP_STEP + 9), streakFreq(STREAK_TOP_STEP));
  assert.ok(streakFreq(STREAK_TOP_STEP) < 4000, 'never shrill');
  assert.equal(streakFreq(NaN), streakFreq(0));
  for (const m of [false, true]) {
    const b = genStreakTone(48000, 3, { milestone: m });
    assert.ok(b.length > 48000 * 0.2);
    let peak = 0;
    for (const v of b) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.2 && peak <= 1, `peak ${peak}`);
    assert.ok(Math.abs(b[b.length - 1]) < 0.05, 'decays to silence');
  }
});
