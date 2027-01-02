// The Mac side of the phone racket (?pad=1): shows a QR code, pairs with the phone page
// (pad.html, src/pad/pad.js) over a WebRTC data channel and feeds the phone's swings to the swipe
// controller as swing events (input/padMotion.js swingEvent). The game answers with hit, miss and
// point messages, which the phone turns into buzzes. PeerJS's public broker only introduces the
// two devices; swings travel directly between them.
import qrcode from '../../vendor/qrcode/qrcode.mjs';
import { swingEvent } from '../input/padMotion.js';
import { describeSwing } from '../input/swipe.js';

export const PAD_PREFIX = 'vibora-pad-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

/** A pairing code: 5 characters that read unambiguously. */
export function makeCode(rng = Math.random, n = 5) {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[Math.floor(rng() * ALPHABET.length) % ALPHABET.length];
  return s;
}

/** Game-clock time (performance ms) of a swing the phone reported `ago` ms after its peak. */
export function swingTime(nowMs, agoMs, rttMs) {
  const ago = Number.isFinite(agoMs) ? Math.min(400, Math.max(0, agoMs)) : 0;
  const half = Number.isFinite(rttMs) ? Math.min(150, Math.max(0, rttMs / 2)) : 15;
  return nowMs - ago - half;
}

const CSS = `
.vpad{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(6,9,14,.82);backdrop-filter:blur(6px);font-family:inherit}
.vpad[hidden]{display:none}
.vpad-card{width:min(92vw,440px);background:#101826;border:1px solid #26344d;border-radius:18px;padding:26px 26px 22px;color:#eef1f4;text-align:center;box-shadow:0 30px 80px rgba(0,0,0,.5)}
.vpad-card h2{margin:0 0 4px;font-size:30px;letter-spacing:.04em}
.vpad-card p{margin:6px 0;color:#9aa7bb;font-size:15px;line-height:1.4}
.vpad-qr{width:220px;height:220px;margin:16px auto 10px;background:#fff;border-radius:12px;padding:10px}
.vpad-qr svg{width:100%;height:100%;display:block}
.vpad-code{font:900 34px/1 ui-monospace,Menlo,monospace;letter-spacing:.28em;color:#d9f03a;margin:6px 0 2px}
.vpad-url{font:500 12px/1.3 ui-monospace,Menlo,monospace;color:#6f7d94;word-break:break-all}
.vpad-card button{margin-top:14px;font:inherit;font-weight:800;letter-spacing:.06em;border:1px solid #26344d;background:#162134;color:#eef1f4;border-radius:10px;padding:10px 16px;cursor:pointer}
.vpad-alt{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.vpad-alt:empty{display:none}
.vpad-alt button{margin-top:0;background:#d9f03a;color:#0a0f18;border-color:#d9f03a}
.vpad-alt small{color:#6f7d94;font-size:12px;line-height:1.35}
.vpad-pill{position:fixed;left:14px;bottom:14px;z-index:89;font:700 12px/1 inherit;letter-spacing:.08em;color:#0a0f18;background:#d9f03a;border:0;border-radius:999px;padding:8px 12px;cursor:pointer;opacity:.92}
.vpad-pill.off{background:#26344d;color:#cfd7e3}
`;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (globalThis.Peer) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('peerjs'));
    document.head.appendChild(s);
  });
}

/**
 * @param {{ onEvent: (e: object) => void, isServing?: () => boolean, describe?: Function }} o
 *   onEvent receives swipe-style events: swing, tap, pause (app/mobile.js inject).
 */
export function createPadHost({ onEvent, isServing = () => false, describe = describeSwing } = {}) {
  const code = makeCode();
  const url = `${new URL('pad.html', location.href).href.split('#')[0].split('?')[0]}#${code}`;
  let peer = null, conn = null, rtt = NaN, pingId = 0, pingTimer = null;
  const pings = new Map();
  const stats = { swings: 0, connected: false, phone: null, rtt: NaN, lastPeak: 0 };

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'vpad';
  el.innerHTML = `<div class="vpad-card"><h2>PICK YOUR RACKET</h2><p class="vpad-status">Scan with your phone's camera to swing the phone, or connect a Joy-Con.</p><div class="vpad-qr"></div><div class="vpad-code">${code}</div><div class="vpad-url">${url}</div><div class="vpad-alt"></div><button type="button" class="vpad-skip">PLAY WITHOUT A RACKET</button></div>`;
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'vpad-pill off';
  pill.textContent = 'RACKET: NOT PAIRED';
  document.body.append(el, pill);
  const statusEl = el.querySelector('.vpad-status');
  const setStatus = (t) => { statusEl.textContent = t; };
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    el.querySelector('.vpad-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch { el.querySelector('.vpad-qr').textContent = code; }
  let gated = false, ungated = null;
  el.querySelector('.vpad-skip').addEventListener('click', () => { if (!gated) el.hidden = true; });
  pill.addEventListener('click', () => { el.hidden = gated ? false : !el.hidden; });
  // Keep the keyboard for the game: the card is only buttons.
  el.addEventListener('keydown', (e) => e.stopPropagation());

  function send(msg) {
    if (conn && conn.open) {
      try { conn.send(msg); } catch { /* the phone left */ }
    }
  }
  function onData(d) {
    if (!d || typeof d !== 'object') return;
    const now = performance.now();
    if (d.t === 'pong') {
      const at = pings.get(d.id);
      pings.delete(d.id);
      if (at !== undefined) {
        const r = now - at;
        rtt = Number.isFinite(rtt) ? Math.min(r, rtt * 0.8 + r * 0.2) : r;
        stats.rtt = rtt;
      }
    } else if (d.t === 'hello') {
      stats.phone = { ios: !!d.ios, vibrate: !!d.vibrate };
    } else if (d.t === 'swing') {
      stats.swings++;
      stats.lastPeak = d.peak || 0;
      if (isServing()) onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'pad' });
      else onEvent(swingEvent(d, swingTime(now, d.ago, rtt), describe));
    } else if (d.t === 'tap') onEvent({ type: 'tap', t: now, x: 0, y: 0, id: 'pad' });
    else if (d.t === 'pause') onEvent({ type: 'pause', t: now });
  }
  function onConnection(c) {
    if (conn && conn.open) { try { conn.close(); } catch { /* ignore */ } }
    conn = c;
    c.on('open', () => {
      stats.connected = true;
      setStatus('Phone paired. Swing it like a racket.');
      pill.classList.remove('off');
      pill.textContent = 'PHONE RACKET: PAIRED';
      setTimeout(() => { el.hidden = true; }, 900);
      clearInterval(pingTimer);
      const ping = () => { const id = ++pingId; pings.set(id, performance.now()); if (pings.size > 8) pings.clear(); send({ t: 'ping', id }); };
      ping();
      pingTimer = setInterval(ping, 2000);
    });
    c.on('data', onData);
    c.on('close', () => {
      if (conn !== c) return;
      stats.connected = false;
      clearInterval(pingTimer);
      pill.classList.add('off');
      pill.textContent = 'RACKET: NOT PAIRED';
      setStatus('Phone disconnected. Scan again to pair.');
      el.hidden = false;
    });
  }

  return {
    code, url, stats,
    get connected() { return stats.connected; },
    /** Another racket (input/joycon.js) shares the card: a button with a line of help under it. */
    addButton(label, help, onClick) {
      const alt = el.querySelector('.vpad-alt');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', onClick);
      alt.append(b);
      if (help) { const h = document.createElement('small'); h.textContent = help; alt.append(h); }
      return b;
    },
    status: setStatus,
    /** Another racket paired (true) or left (false): the pill and the card follow. */
    racket(on, label, message, { stay = false } = {}) {
      pill.classList.toggle('off', !on);
      pill.textContent = label;
      if (message) setStatus(message);
      // stay: the card has more to set up (the camera that follows you, glasses), so it waits for
      // the player to start instead of closing under their hand.
      if (on && stay) { el.hidden = false; if (gated) ungated = 'START PLAYING (OR PRESS A JOY-CON BUTTON)'; else el.querySelector('.vpad-skip').textContent = 'START PLAYING (OR PRESS A JOY-CON BUTTON)'; }
      else if (on) setTimeout(() => { el.hidden = true; }, 900);
      else if (!stats.connected) el.hidden = false;
    },
    /** Is the card on screen. */
    get open() { return !el.hidden; },
    hide() { if (!gated) el.hidden = true; },
    /**
     * Something the player must do before play can start (text on the start button), or null when
     * it is done. While gated the card cannot be closed.
     */
    gate(text) {
      const b = el.querySelector('.vpad-skip');
      if (text) {
        if (!gated) ungated = b.textContent;
        gated = true;
        b.disabled = true;
        if (b.textContent !== text) b.textContent = text;
        el.hidden = false;
      } else if (gated) {
        gated = false;
        b.disabled = false;
        b.textContent = ungated || b.textContent;
      }
    },
    get gated() { return gated; },
    async start() {
      try {
        await loadScript(new URL('vendor/peerjs/peerjs.min.js', location.href).href);
        peer = new globalThis.Peer(PAD_PREFIX + code);
        peer.on('connection', onConnection);
        peer.on('error', (err) => {
          if (!stats.connected) setStatus(err && err.type === 'unavailable-id' ? 'That code is taken. Reload the page for a new one.' : 'Cannot reach the pairing service. Check the internet connection and reload.');
        });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* ignore */ } });
      } catch {
        setStatus('The pairing code could not load. Check the internet connection and reload.');
      }
    },
    /** The player's stroke met the ball (wiring 'player:hit'). */
    hit(p) { send({ t: 'hit', effort: p && Number.isFinite(p.effort) ? p.effort : 0.6 }); },
    miss() { send({ t: 'miss' }); },
    point(won) { send({ t: 'point', won: !!won }); },
    dispose() {
      clearInterval(pingTimer);
      try { peer && peer.destroy(); } catch { /* ignore */ }
      el.remove();
      pill.remove();
      style.remove();
    },
  };
}
