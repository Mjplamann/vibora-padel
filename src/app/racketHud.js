// Racket view for a tracked racket (a Joy-Con): a large picture of the racket as it is held, seen
// from behind the player, with where the strings are pointing. Turning the controller turns this
// racket the same way, so the player can see what a twist of the wrist or a tilt of the hand does
// before the ball arrives.
//
//   - the racket itself (handle and head) drawn from its axis and face normal in court axes;
//     a faint upright racket behind it is "flat to the net, pointing up";
//   - a target with a dot: where the strings would send the ball. Dot above the centre = face
//     open (the ball goes up), below = closed, left / right = aimed that way;
//   - the same in words: OPEN 14°, LEFT 8°.
//
// The maths (racketAim, project) is pure and runs under node; the canvas is only touched in a browser.

const DEG = 180 / Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Where the strings point, from the face normal read on the side that looks at the net (-z):
 * { open (deg, + = face open, ball goes up), side (deg, + = to the player's right), edge (0..1,
 * 1 = the racket is edge-on to the net and would not send the ball forward at all) }.
 */
export function racketAim(normal) {
  const l = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const sg = normal.z > 0 ? -1 : 1;
  const nx = (sg * normal.x) / l, ny = (sg * normal.y) / l, nz = (sg * normal.z) / l;
  return { open: Math.atan2(ny, Math.hypot(nx, nz)) * DEG, side: Math.atan2(nx, -nz) * DEG, edge: clamp(1 + nz, 0, 1), nx, ny, nz };
}

/** A point (m, from the grip, court axes: x right, y up, -z toward the net) on a picture seen from behind the player. */
export function project(p, { cx, cy, k }) {
  const sc = 1 / (1 - p.z * 0.55); // further toward the net = a little smaller
  return { x: cx + p.x * sc * k, y: cy - p.y * sc * k };
}

/** In words: { face: 'OPEN 14°' | 'CLOSED 9°' | 'FLAT', aim: 'LEFT 8°' | 'RIGHT 12°' | 'STRAIGHT' }. */
export function aimWords(aim) {
  const o = Math.round(aim.open), s = Math.round(aim.side);
  if (aim.edge > 0.75) return { face: 'EDGE ON', aim: 'TURN THE FACE TO THE NET' };
  return {
    face: Math.abs(o) < 5 ? 'FLAT' : o > 0 ? `OPEN ${o}°` : `CLOSED ${-o}°`,
    aim: Math.abs(s) < 5 ? 'STRAIGHT' : s > 0 ? `RIGHT ${s}°` : `LEFT ${-s}°`,
  };
}

/** 'SWING <b>38</b> · BALL <b>55 km/h</b> · UP <b>12°</b>' for a measured stroke, or null. */
export function lastSwingText(p) {
  const th = p && p.shot && p.shot.timingHit;
  const r = th && th.real;
  if (!r || !Number.isFinite(r.headKmh)) return null;
  const kmh = Number.isFinite(p.kmh) ? p.kmh : null;
  const up = Number.isFinite(r.launchDeg) ? Math.round(r.launchDeg) : null;
  return `SWING <b>${Math.round(r.headKmh)}</b>${kmh !== null ? ` · BALL <b>${Math.round(kmh)} km/h</b>` : ''}${up !== null ? ` · ${up >= 0 ? 'UP' : 'DOWN'} <b>${Math.abs(up)}°</b>` : ''}`;
}

const CSS = `
.vrk{position:fixed;right:14px;bottom:52px;z-index:89;width:230px;border-radius:14px;overflow:hidden;background:rgba(8,12,20,.78);border:2px solid #26344d;box-shadow:0 6px 18px rgba(0,0,0,.45);font:700 12px/1.2 system-ui,-apple-system,sans-serif;color:#e6ecf5;pointer-events:none}
.vrk[hidden]{display:none}
.vrk canvas{display:block;width:230px;height:230px}
.vrk-words{display:flex;justify-content:space-between;padding:6px 10px 8px;letter-spacing:.04em}
.vrk-words b{color:#ffb15c}
.vrk-last{padding:0 10px 9px;font-weight:600;font-size:11px;color:#aebbd0;letter-spacing:.02em;min-height:14px}
.vrk-last b{color:#fff}
html.xr-stereo .vrk{visibility:hidden !important}
`;

export function createRacketHud({ doc = globalThis.document, size = 230 } = {}) {
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.append(style);
  const el = doc.createElement('div');
  el.className = 'vrk';
  el.hidden = true;
  el.innerHTML = '<canvas></canvas><div class="vrk-words"><span>FACE <b class="vrk-face">FLAT</b></span><span>AIM <b class="vrk-aim">STRAIGHT</b></span></div><div class="vrk-last"></div>';
  doc.body.append(el);
  const cv = el.querySelector('canvas');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  cv.width = size * dpr; cv.height = size * dpr;
  const g = cv.getContext('2d');
  const faceEl = el.querySelector('.vrk-face'), aimEl = el.querySelector('.vrk-aim'), lastEl = el.querySelector('.vrk-last');
  const V = { cx: size / 2, cy: size * 0.58, k: size * 0.95 };
  let lastWords = '';

  function racketPath(axis, side, alpha, stroke, fill) {
    const at = (a, s) => project({ x: axis.x * a + side.x * s, y: axis.y * a + side.y * s, z: axis.z * a + side.z * s }, V);
    g.globalAlpha = alpha;
    // handle
    const h0 = at(-0.02, 0), h1 = at(0.2, 0);
    g.lineCap = 'round'; g.strokeStyle = stroke; g.lineWidth = 9;
    g.beginPath(); g.moveTo(h0.x, h0.y); g.lineTo(h1.x, h1.y); g.stroke();
    // head
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * Math.PI * 2;
      const p = at(0.335 + Math.cos(t) * 0.13, Math.sin(t) * 0.105);
      if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
    }
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.lineWidth = 5; g.stroke();
    g.globalAlpha = 1;
    return at(0.335, 0);
  }

  return {
    el,
    /** @param live { axis, normal } in court axes, or null (no tracked racket: the view hides). */
    update(live) {
      if (!live || !live.axis || !live.normal) { el.hidden = true; return; }
      el.hidden = false;
      const a = live.axis, n = live.normal;
      // Across the face: normal x axis.
      let sx = n.y * a.z - n.z * a.y, sy = n.z * a.x - n.x * a.z, sz = n.x * a.y - n.y * a.x;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const side = { x: sx / sl, y: sy / sl, z: sz / sl };
      const aim = racketAim(n);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      // Reference: upright, flat to the net.
      racketPath({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 0.16, '#9fb2cf', null);
      // The racket as held: the face brightens as it squares up to the net.
      const bright = Math.round(70 + 150 * (1 - aim.edge));
      const c = racketPath(a, side, 1, '#ff8a3c', `rgba(${bright},${Math.round(bright * 0.55)},40,0.55)`);
      // Where the strings send the ball: a target on the head, the dot is the aim.
      const R = 34;
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(c.x, c.y, R, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(c.x - R, c.y); g.lineTo(c.x + R, c.y); g.moveTo(c.x, c.y - R); g.lineTo(c.x, c.y + R); g.stroke();
      const dx = clamp(aim.nx, -1, 1) * R * 1.6, dy = -clamp(aim.ny, -1, 1) * R * 1.6;
      const dl = Math.hypot(dx, dy), q = dl > R ? R / dl : 1;
      g.strokeStyle = '#fff'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + dx * q, c.y + dy * q); g.stroke();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(c.x + dx * q, c.y + dy * q, 6, 0, Math.PI * 2); g.fill();
      const w = aimWords(aim);
      if (w.face + w.aim !== lastWords) { faceEl.textContent = w.face; aimEl.textContent = w.aim; lastWords = w.face + w.aim; }
    },
    /**
     * The stroke just played ('player:hit' { kmh, shot }): how fast the racket was swung, how fast
     * the ball left and how steeply, so the player can see what their swing did.
     */
    hit(p) {
      const t = lastSwingText(p);
      if (t) lastEl.innerHTML = t;
    },
    hide() { el.hidden = true; },
    dispose() { el.remove(); style.remove(); },
  };
}
