// Hit-stop (round 7, "the ball should feel hit"): for a few hundredths of a second after the player's
// racket meets the ball the simulation runs almost frozen, then releases. The eye reads the pause as
// weight on the strings; harder and better-timed strokes hold a little longer. Pure: main.js multiplies
// the clock rate by rate(nowMs), app/wiring.js calls hit() when a stroke is shown ('player:hit', once
// per stroke). Real time keeps running, so the tracked racket never stutters.

export const HIT_STOP = Object.freeze({
  /** Strokes softer than this (timingProfile effort 0..1) get no stop: blocks and touch volleys stay light. */
  minEffort: 0.3,
  /** Hold (ms) at minEffort and at full effort. */
  minMs: 26,
  maxMs: 62,
  /** Extra hold (ms) for a perfectly timed stroke. */
  perfectMs: 14,
  /** Sim rate during the hold. */
  rate: 0.06,
  /** No second stop sooner than this after one began (ms): volleys at the net come fast. */
  gapMs: 180,
});

/** Hold (ms) of a stroke's effort; 0 below HIT_STOP.minEffort or for a non-finite effort. */
export function hitStopMs(effort, perfect = false) {
  if (!Number.isFinite(effort) || effort < HIT_STOP.minEffort) return 0;
  const k = Math.min(1, (effort - HIT_STOP.minEffort) / (1 - HIT_STOP.minEffort));
  return HIT_STOP.minMs + (HIT_STOP.maxMs - HIT_STOP.minMs) * k + (perfect ? HIT_STOP.perfectMs : 0);
}

/** { hit(nowMs, effort, perfect) -> ms held, rate(nowMs) -> clock rate multiplier, active(nowMs), reset() } */
export function createHitStop({ enabled = true } = {}) {
  let from = -Infinity, until = -Infinity;
  return {
    enabled,
    /** Stops begun (diagnostics). */
    count: 0,
    hit(nowMs, effort, perfect = false) {
      if (!this.enabled || !Number.isFinite(nowMs) || nowMs - from < HIT_STOP.gapMs) return 0;
      const ms = hitStopMs(effort, perfect);
      if (ms <= 0) return 0;
      from = nowMs;
      until = nowMs + ms;
      this.count++;
      return ms;
    },
    rate(nowMs) {
      return nowMs >= from && nowMs < until ? HIT_STOP.rate : 1;
    },
    active(nowMs) {
      return nowMs >= from && nowMs < until;
    },
    reset() {
      from = -Infinity;
      until = -Infinity;
    },
  };
}
