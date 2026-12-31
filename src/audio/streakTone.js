// The streak chime (game/hitStreak.js): a soft mallet note that climbs a major pentatonic scale
// with the run, so a long rally plays a rising line and a miss is heard as the line breaking off.
// Pure synthesis into a Float32Array (the engine plays it on the UI bus).

const PENTATONIC = [0, 2, 4, 7, 9];
/** Notes the scale climbs before it stays on its top note (three octaves). */
export const STREAK_TOP_STEP = 15;
const BASE_HZ = 392; // G4

/** Frequency (Hz) of a 0-based scale step; climbs to STREAK_TOP_STEP, then holds. */
export function streakFreq(step) {
  const s = Math.max(0, Math.min(STREAK_TOP_STEP, Math.floor(Number.isFinite(step) ? step : 0)));
  const semis = Math.floor(s / PENTATONIC.length) * 12 + PENTATONIC[s % PENTATONIC.length];
  return BASE_HZ * 2 ** (semis / 12);
}

/**
 * @param {number} sampleRate
 * @param {number} step 0-based scale step
 * @param {{ milestone?: boolean }} [o] milestone: the note is followed by its fifth (a small flourish)
 * @returns {Float32Array} peak <= 1
 */
export function genStreakTone(sampleRate, step, { milestone = false } = {}) {
  const f = streakFreq(step);
  const dur = milestone ? 0.5 : 0.26;
  const n = Math.max(1, Math.floor(sampleRate * dur));
  const out = new Float32Array(n);
  const note = (f0, start, amp) => {
    const i0 = Math.floor(start * sampleRate);
    for (let i = i0; i < n; i++) {
      const t = (i - i0) / sampleRate;
      const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.085);
      out[i] += amp * env * (Math.sin(2 * Math.PI * f0 * t) + 0.32 * Math.exp(-t / 0.03) * Math.sin(2 * Math.PI * f0 * 4 * t) + 0.12 * Math.sin(2 * Math.PI * f0 * 2 * t));
    }
  };
  note(f, 0, 0.62);
  if (milestone) note(f * 1.5, 0.11, 0.55);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 1) for (let i = 0; i < n; i++) out[i] /= peak;
  return out;
}
