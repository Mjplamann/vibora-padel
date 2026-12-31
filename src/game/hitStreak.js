// Hit streak (round 7, "one more rally"): consecutive strokes of the player's without a miss or a
// lost rally, in every mode. Each stroke from the second on rings one note higher (audio/
// streakTone.js), every fifth is a milestone, and the best ever is kept to chase. Pure.

export const STREAK = Object.freeze({
  /** First stroke of a run that rings. */
  chimeFrom: 2,
  /** A milestone every this many strokes. */
  milestone: 5,
  /** A new personal best is only announced from this length on (and once per run). */
  bestFrom: 5,
});

/**
 * @param {{ best?: number }} [o] the best streak so far (from storage)
 * @returns {{ n, best, hit(): { n, step, milestone, newBest }, reset(): number }}
 *   step: 0-based note of the scale for this stroke (-1: silent), milestone: n is a multiple of
 *   STREAK.milestone, newBest: this stroke took the run past the stored best (true once per run).
 */
export function createHitStreak({ best = 0 } = {}) {
  let n = 0;
  let top = Number.isFinite(best) && best > 0 ? Math.floor(best) : 0;
  let toldBest = false;
  return {
    get n() { return n; },
    get best() { return top; },
    hit() {
      n++;
      let newBest = false;
      if (n > top) {
        top = n;
        if (!toldBest && n >= STREAK.bestFrom) {
          toldBest = true;
          newBest = true;
        }
      }
      return { n, step: n >= STREAK.chimeFrom ? n - STREAK.chimeFrom : -1, milestone: n % STREAK.milestone === 0, newBest };
    },
    /** Ends the run; returns its length. */
    reset() {
      const was = n;
      n = 0;
      toldBest = false;
      return was;
    },
  };
}
