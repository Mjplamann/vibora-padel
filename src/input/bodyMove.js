// Where the player stands moves the player (round 10): a racket in the hand (a Joy-Con, a phone)
// gives the swing but not the place; the Mac's camera gives the place. With the racket out of the
// camera's job, the head and shoulders are enough, so this works right next to the Mac (a player
// held there by a glasses cable).
//
// createBodyMove turns the body tracker's room position (tracking/body.js BodySample.room: x m to
// the player's right of the camera axis, d m from the camera) into a stick-like { x, y } in
// -1 .. 1 (x + = right, y + = toward the camera = toward the net), measured from where the player
// stood when tracking began (or at recenter()). input/touch.js setBody takes it as a position:
// standing still off the spot keeps the avatar off its spot; stepping back brings it back.
//
// Pure (tests/bodyMove.test.mjs).

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };

export const BODY_MOVE = Object.freeze({
  /** A step this far (m) to the side / toward or away from the camera is full tilt. */
  rangeX: 0.35,
  rangeD: 0.3,
  /** Share of the range around the spot that is "standing still". */
  dead: 0.18,
  /** The spot is the median of the first settleS seconds of tracking. */
  settleS: 0.8,
  /** Not seen for this long (s): the move lets go (the avatar goes back to the stick / its own feet). */
  lostS: 0.6,
});

/**
 * @param {{ rangeX?: number, rangeD?: number, dead?: number }} [o]
 * @returns {{ update(sample, tMs): { x, y, active, tracking, settling, d }, recenter(), home: {x,d}|null }}
 */
export function createBodyMove(o = {}) {
  const C = { ...BODY_MOVE, ...o };
  let home = null, xs = [], ds = [], t0 = null, lastOk = -Infinity;
  const out = { x: 0, y: 0, active: false, tracking: false, settling: false, d: null };
  return {
    get home() { return home; },
    /** Where the player stands now becomes the spot. */
    recenter() { home = null; xs = []; ds = []; t0 = null; },
    /** @param sample BodySample|null (valid, room: { x, d }); @param tMs the frame's time */
    update(sample, tMs) {
      const r = sample && sample.valid && sample.room;
      const ok = !!r && Number.isFinite(r.x) && Number.isFinite(r.d) && r.d > 0.2;
      if (!ok) {
        if (tMs - lastOk > C.lostS * 1000) { out.x = 0; out.y = 0; out.active = false; out.tracking = false; out.settling = false; }
        return out;
      }
      lastOk = tMs;
      out.tracking = true;
      out.d = r.d;
      if (!home) {
        if (t0 === null) t0 = tMs;
        xs.push(r.x); ds.push(r.d);
        out.settling = true;
        out.active = false;
        out.x = 0; out.y = 0;
        if (tMs - t0 >= C.settleS * 1000 && xs.length >= 5) { home = { x: median(xs), d: median(ds) }; xs = []; ds = []; t0 = null; }
        return out;
      }
      out.settling = false;
      let nx = (r.x - home.x) / C.rangeX, ny = (home.d - r.d) / C.rangeD;
      const m = Math.hypot(nx, ny);
      if (m < C.dead) { nx = 0; ny = 0; } else { const k = (m - C.dead) / (1 - C.dead) / m; nx *= k; ny *= k; }
      out.x = clamp(nx, -1, 1);
      out.y = clamp(ny, -1, 1);
      out.active = true;
      return out;
    },
  };
}
