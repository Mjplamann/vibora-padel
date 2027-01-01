// Víbora Padel 10-foot UI (SPEC §8): every screen, the play HUD, banners, toasts,
// camera previews with skeleton overlay, the hand-cursor visual, and spatial
// keyboard navigation. Works with hand dwell (via cursor.js), keyboard and mouse.
//
// Navigation the UI performs on its own (title -> camera -> calibrate -> hub,
// hub card -> drill intro, settings/help and back) re-uses the data last passed to
// show() for that screen and notifies `handlers.onScreen?.(name, data)` so main.js
// can refresh it (e.g. list cameras, reload bests).

import { TRACKING, ASSIST } from '../config.js';
import { clamp, createRng } from '../util/math.js';
import { courtDiagram, landingMap, strokeBars, strokeName, drawSkeleton, escapeHtml as esc, fitCanvas } from './charts.js';
import { buildDiagnostics, browserEnv, copyText } from '../app/diagnostics.js';
import { createGameScreens } from './gameScreens.js';
import { CAL_STEPS_CLOSE, bodyPanelHtml, updateBodyPanel, bodyCheck, spotCheck, areaReadout, areaStep } from './calibrate.js';
import { createFeedbackQueue } from './feedback.js';
import { intrudesPlayRegion } from './playRegion.js';

export const SCREENS = Object.freeze([
  'loading', 'title', 'camera', 'calibrate', 'hub', 'drill-intro', 'play', 'pause', 'results', 'settings', 'help',
  // Round 4: game modes.
  'training', 'career', 'event-intro', 'trophies', 'arcade', 'freeplay',
]);

export const SKILLS = Object.freeze([
  { id: 'Groundstrokes', en: 'Groundstrokes', es: 'Fondo' },
  { id: 'Walls', en: 'Walls', es: 'Paredes' },
  { id: 'Net', en: 'Net', es: 'Red' },
  { id: 'Overheads', en: 'Overheads', es: 'Juego aéreo' },
  { id: 'Tactics', en: 'Tactics', es: 'Táctica' },
  { id: 'Serve', en: 'Serve', es: 'Saque y resto' },
]);

/** Settings the UI edits. Mirrors game/world.js DEFAULT_SETTINGS plus UI/render-only keys. */
export const UI_DEFAULT_SETTINGS = Object.freeze({
  assist: 'club', latency: TRACKING.latencyDefault, height: 1.75, handed: 'right',
  gainLateral: TRACKING.gainLateral, gainDepth: TRACKING.gainDepth, fov: 70,
  gazeFollow: true, landingMarker: true, contactGhost: false, racketGhost: true, halo: false, cameraTilt: 'auto',
  quality: 'high', voice: 'en', volumes: Object.freeze({ master: 0.9, sfx: 1, ambience: 0.5, crowd: 0.7 }),
  // Round 6: the camera picture is off by default (a tracking dot in the top bar; the picture comes
  // back by itself while tracking is lost), and the clean HUD is the default layout.
  skinTone: '#c58c6a', racketColor: '#e8572a', pip: false, skeleton: true, hud: 'clean', approachTick: 'auto', timingAdapt: true,
  cameraPreset: TRACKING.defaultCamera,
  // Round 3: ball visibility 'realistic' | 'enhanced' | 'max' (render/ballView.js BALL_VISIBILITY).
  ballVisibility: 'enhanced',
  // Round 4 (game): free-play venue, umpire language, partner callouts, automatic replays of special
  // moments, the equipped racket model and outfit (game/progression.js).
  venue: 'club', umpireLang: 'es', callouts: true, autoReplay: true, racketModel: 'fang', outfit: 'club',
});
/** Crowd volume default (volumes.crowd), merged into volumes by the settings store. */
export const DEFAULT_CROWD_VOLUME = 0.7;

// Calibration steps (round 4, ui/calibrate.js): the first step accepts the upper body (close mode,
// 1.3–2.2 m) as well as the full body (2.2–3.5 m).
const CAL_STEPS = CAL_STEPS_CLOSE;
const LAT_BEAT_MS = 1100;
const LAT_LEAD_BEATS = 3;
const LAT_FLASHES = 6;
const LAT_FLASH_MS = 170;
const SPOT_HOLD_S = 2;

const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), [role="slider"]:not([aria-disabled="true"]), [data-focus]';
const PRESET_SHORT = { 'macbook-builtin': 'MacBook', 'iphone-continuity': 'iPhone', 'iphone-ultrawide': 'iPhone wide', 'usb-webcam': 'USB', 'usb-wide': 'USB wide' };
const SKIN_TONES = ['#f2cdb0', '#e2b08c', '#c58c6a', '#a46b4b', '#7b4a33', '#4e3024'];
const RACKET_COLORS = [['#e8572a', 'Ember'], ['#1f6fe0', 'Court blue'], ['#13a89e', 'Teal'], ['#d81b4f', 'Raspberry'], ['#eceae4', 'Chalk'], ['#16181d', 'Carbon']];

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : '—');
const fmtTime = (s) => {
  if (typeof s === 'string') return s;
  if (!Number.isFinite(s)) return '';
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const pct = (v) => `${Math.round(v * 100)}%`;
const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

// ---------------------------------------------------------------------------
// Small inline SVG glyphs (line icons drawn for this product, no emoji).

const ICON = {
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.75 6.1 6.65.7-5 4.47 1.42 6.53L12 17.1l-5.82 3.3 1.42-6.53-5-4.47 6.65-.7z"/></svg>',
  laptop: '<svg viewBox="0 0 32 24" aria-hidden="true"><rect x="5" y="3" width="22" height="14" rx="1.5"/><path d="M2 20h28"/><circle cx="16" cy="5.6" r=".9" class="fill"/></svg>',
  phone: '<svg viewBox="0 0 32 24" aria-hidden="true"><rect x="10" y="1.5" width="12" height="21" rx="2"/><circle cx="13.5" cy="5" r="1.3"/><circle cx="13.5" cy="8.6" r="1.3"/></svg>',
  webcam: '<svg viewBox="0 0 32 24" aria-hidden="true"><circle cx="16" cy="10" r="7"/><circle cx="16" cy="10" r="2.6"/><path d="M11 22h10M16 17v5"/></svg>',
  arrow: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 7v24M10 22l10 10 10-10"/></svg>',
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>',
  back: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4l-6 6 6 6"/></svg>',
  hand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 13V5.5a1.5 1.5 0 013 0V11m0-6.5V4a1.5 1.5 0 013 0v7m0-5.5a1.5 1.5 0 013 0V12m0-3.5a1.5 1.5 0 013 0V15a7 7 0 01-7 7h-1.2a6 6 0 01-4.8-2.4L4.3 15.5a1.6 1.6 0 012.4-2.1L8 14.7"/></svg>',
  install: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12.5" rx="1.8"/><path d="M8 20.5h8M12 7.5v6M9.2 11l2.8 2.8 2.8-2.8"/></svg>',
  racket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 14.8a6.2 6.2 0 118.6-1.4c-1.6 1.6-3.3 2.4-5.2 2.4l-5.4 5.4-1.8-1.8 5.4-5.4c-.2-.7-.9-1.4-1.6.8z"/><circle cx="13.2" cy="8.4" r=".7" class="fill"/><circle cx="15.6" cy="8.4" r=".7" class="fill"/><circle cx="13.2" cy="10.8" r=".7" class="fill"/><circle cx="15.6" cy="10.8" r=".7" class="fill"/></svg>',
};

function starsHtml(n, total = 3, cls = '') {
  let s = `<span class="stars ${cls}" role="img" aria-label="${n} of ${total} stars">`;
  for (let i = 0; i < total; i++) s += `<i class="${i < n ? 'on' : ''}">${ICON.star}</i>`;
  return s + '</span>';
}

function levelHtml(level) {
  const l = clamp(Math.round(level || 1), 1, 3);
  return `<span class="lvl" role="img" aria-label="Level ${l} of 3"><i class="${l >= 1 ? 'on' : ''}"></i><i class="${l >= 2 ? 'on' : ''}"></i><i class="${l >= 3 ? 'on' : ''}"></i></span>`;
}

// ---------------------------------------------------------------------------
// Control builders (segmented pickers, sliders, switches, swatches).

function segHtml(name, options, value, { label = '' } = {}) {
  const btns = options.map(([v, text, sub]) => `<button type="button" role="radio" data-value="${esc(v)}" aria-checked="${String(v) === String(value)}">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('');
  return `<div class="seg" role="radiogroup" data-seg="${esc(name)}" aria-label="${esc(label || name)}">${btns}</div>`;
}

function rangeHtml(name, { min, max, step, value, label = '', fmt = (v) => String(v) }) {
  const t = (clamp(value, min, max) - min) / (max - min);
  return `<div class="range" data-range="${esc(name)}" data-min="${min}" data-max="${max}" data-step="${step}">
    <button type="button" class="range-step" data-delta="-1" tabindex="-1" aria-label="Decrease ${esc(label)}" data-dwell-repeat>−</button>
    <div class="range-track" role="slider" tabindex="0" aria-label="${esc(label)}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}" aria-valuetext="${esc(fmt(value))}" style="--t:${t}">
      <span class="range-rail"></span><span class="range-fill"></span><span class="range-thumb"></span>
    </div>
    <button type="button" class="range-step" data-delta="1" tabindex="-1" aria-label="Increase ${esc(label)}" data-dwell-repeat>+</button>
  </div>`;
}

function switchHtml(name, on, label) {
  return `<button type="button" class="switch" role="switch" data-switch="${esc(name)}" aria-checked="${!!on}" aria-label="${esc(label)}"><span class="sw-track"><span class="sw-knob"></span></span><span class="sw-text">${on ? 'On' : 'Off'}</span></button>`;
}

function swatchHtml(name, colors, value, label) {
  return `<div class="swatches" role="radiogroup" data-seg="${esc(name)}" aria-label="${esc(label)}">${colors.map((c) => {
    const [hex, title] = Array.isArray(c) ? c : [c, c];
    return `<button type="button" role="radio" class="swatch" data-value="${hex}" aria-checked="${hex.toLowerCase() === String(value).toLowerCase()}" aria-label="${esc(title)}" style="--sw:${hex}"></button>`;
  }).join('')}</div>`;
}

function fieldHtml(label, es, control, { valueId = null, value = '', hint = '' } = {}) {
  return `<div class="field"><div class="field-head"><span class="field-label">${esc(label)}${es ? `<span class="es">${esc(es)}</span>` : ''}</span>${valueId ? `<output class="field-val" data-out="${esc(valueId)}">${esc(value)}</output>` : ''}</div>${control}${hint ? `<p class="field-hint">${esc(hint)}</p>` : ''}</div>`;
}

// ---------------------------------------------------------------------------
// Settings schema (SPEC §8 settings screen).

const SETTINGS_GROUPS = [
  {
    en: 'Play', es: 'Juego', items: [
      { key: 'assist', type: 'seg', en: 'Assist', es: 'Ayuda', options: [['rookie', 'Rookie'], ['club', 'Club'], ['pro', 'Pro']] },
      // Round 3: Club / Rookie hit on timing (game/swingAssist.js), Pro physically.
      { key: 'hitMode', type: 'seg', en: 'Hitting', es: 'Golpeo', options: [['auto', 'Auto', 'by assist'], ['timing', 'Timing'], ['physical', 'Contact', 'racket on ball']] },
      { key: 'hitPrediction', type: 'switch', en: 'Predictive hitting', es: 'Golpe predictivo' },
      // Round 6 (game/timingProfile.js): the timing windows follow the player's own learned moment.
      { key: 'timingAdapt', type: 'switch', en: 'Adapt timing to me', es: 'Ajustar el tiempo a mí' },
      { key: 'timingInfo', type: 'timing', en: 'Your timing', es: 'Tu tiempo' },
      { key: 'gazeFollow', type: 'switch', en: 'Gaze follows the ball', es: 'Mirada a la bola' },
    ],
  },
  {
    en: 'Ball & aids', es: 'Bola y ayudas', items: [
      // Round 6: how much text the play HUD shows (src/ui/feedback.js, src/ui/playRegion.js).
      { key: 'hud', type: 'seg', en: 'Screen text', es: 'Textos en pantalla', options: [['clean', 'Clean', 'one line'], ['standard', 'Standard', '+ shot card'], ['coach', 'Coach', 'all cards']],
        hint: 'Clean: one message line, nothing over the court in play. H switches.' },
      { key: 'ballVisibility', type: 'seg', en: 'Ball visibility', es: 'Visibilidad de la bola', options: [['realistic', 'Real'], ['enhanced', 'Enhanced'], ['max', 'Max']] },
      { key: 'learningSlowmo', type: 'seg', en: 'Slow motion off the glass', es: 'Cámara lenta en el cristal', options: [['auto', 'Rookie'], ['on', 'On'], ['off', 'Off']] },
      // Round 6: a soft tick 0.2 s before the approach circle closes (render/approach.js; balls off the glass always tick).
      { key: 'approachTick', type: 'seg', en: 'Timing tick', es: 'Tic de tiempo', options: [['auto', 'Rookie'], ['on', 'On'], ['off', 'Off']] },
      { key: 'landingMarker', type: 'switch', en: 'Landing marker', es: 'Marca de bote' },
      { key: 'racketGhost', type: 'switch', en: 'Racket ghost at the contact', es: 'Pala fantasma en el impacto' },
      { key: 'contactGhost', type: 'switch', en: 'Ideal contact ghost', es: 'Punto de impacto ideal' },
      { key: 'halo', type: 'switch', en: 'Ball halo', es: 'Halo de la bola' },
    ],
  },
  {
    en: 'Movement & view', es: 'Movimiento y vista', items: [
      { key: 'gainLateral', type: 'range', en: 'Side-step gain', es: 'Lateral', min: 1, max: 4, step: 0.1, fmt: (v) => `×${v.toFixed(1)}` },
      { key: 'gainDepth', type: 'range', en: 'Forward / back gain', es: 'Profundidad', min: 1, max: 4, step: 0.1, fmt: (v) => `×${v.toFixed(1)}` },
      { key: 'fov', type: 'range', en: 'Field of view', es: 'Campo de visión', min: 55, max: 100, step: 1, fmt: (v) => `${Math.round(v)}°` },
      // Round 3 (render/gaze.js GLASS_VIEW, render/rearView.js): a ball going past you to the glass.
      { key: 'glassView', type: 'seg', en: 'Balls behind you', es: 'Bolas detrás de ti', options: [['mirror', 'Mirror', 'Espejo retrovisor'], ['turn', 'Turn the view', 'Girar la vista'], ['fixed', 'Fixed', 'Fija']],
        hint: 'Mirror: the view stays on the net; a rear-view mirror shows the glass. Turn: the view turns smoothly toward the glass, up to 75°. Fixed: no mirror, no turn.' },
      { key: 'latency', type: 'range', en: 'Latency compensation', es: 'Latencia', min: 0, max: 0.3, step: 0.005, fmt: (v) => `${Math.round(v * 1000)} ms` },
      // Round 5 (tracking/body.js TILT): measured in calibration; a tilted MacBook lid can be set here.
      { key: 'cameraTilt', type: 'seg', en: 'Camera tilt', es: 'Inclinación de la cámara', options: [['auto', 'Auto', 'measured'], ['0', 'Level'], ['5', '5° up'], ['10', '10° up'], ['15', '15° up'], ['20', '20° up']],
        hint: 'Auto measures it while you step forward and back in calibration. A MacBook lid tilted back is often 10–15° up.' },
      { key: 'offAxisYaw', type: 'switch', en: 'Off-axis arm correction (experimental)', es: 'Corrección fuera de eje (experimental)' },
    ],
  },
  {
    en: 'Player', es: 'Jugador', items: [
      { key: 'handed', type: 'seg', en: 'Handedness', es: 'Mano', options: [['right', 'Right', 'Diestro'], ['left', 'Left', 'Zurdo']] },
      { key: 'height', type: 'range', en: 'Height', es: 'Altura', min: 1.4, max: 2.1, step: 0.01, fmt: (v) => `${v.toFixed(2)} m` },
      { key: 'skinTone', type: 'swatch', en: 'Skin tone', es: 'Tono de piel', options: SKIN_TONES },
      { key: 'racketColor', type: 'swatch', en: 'Racket colour', es: 'Color de la pala', options: RACKET_COLORS },
    ],
  },
  {
    en: 'Game & venue', es: 'Juego y sede', items: [
      { key: 'venue', type: 'seg', en: 'Free-play venue', es: 'Sede', options: [['club', 'Club', 'Indoor'], ['sunset', 'Sunset', 'Atardecer'], ['stadium', 'Stadium', 'Estadio']] },
      { key: 'umpireLang', type: 'seg', en: 'Umpire', es: 'Árbitro', options: [['es', 'Español'], ['en', 'English'], ['off', 'Off']] },
      { key: 'volumes.crowd', type: 'range', en: 'Crowd volume', es: 'Público', min: 0, max: 1, step: 0.05, fmt: pct },
      { key: 'callouts', type: 'switch', en: 'Partner callouts', es: 'Avisos de la pareja' },
      { key: 'autoReplay', type: 'switch', en: 'Replays of great moments', es: 'Repeticiones automáticas' },
    ],
  },
  {
    en: 'Picture & sound', es: 'Imagen y sonido', items: [
      { key: 'quality', type: 'seg', en: 'Graphics quality', es: 'Calidad', options: [['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra']] },
      { key: 'voice', type: 'seg', en: 'Voice coach', es: 'Entrenador por voz', options: [['off', 'Off'], ['en', 'English'], ['es', 'Español']] },
      { key: 'volumes.master', type: 'range', en: 'Master volume', es: 'Volumen', min: 0, max: 1, step: 0.05, fmt: pct },
      { key: 'volumes.sfx', type: 'range', en: 'Ball & racket', es: 'Efectos', min: 0, max: 1, step: 0.05, fmt: pct },
      { key: 'volumes.ambience', type: 'range', en: 'Club ambience', es: 'Ambiente', min: 0, max: 1, step: 0.05, fmt: pct },
      { key: 'pip', type: 'switch', en: 'Camera picture-in-picture', es: 'Cámara en pantalla' },
      { key: 'skeleton', type: 'switch', en: 'Skeleton overlay', es: 'Esqueleto' },
    ],
  },
];
const SETTING_ITEMS = Object.fromEntries(SETTINGS_GROUPS.flatMap((g) => g.items.map((it) => [it.key, it])));

/** Builds a settings patch for a (possibly nested 'volumes.x') key. */
function patchFor(settings, key, value) {
  if (!key.includes('.')) return { [key]: value };
  const [a, b] = key.split('.');
  return { [a]: { ...(settings[a] || {}), [b]: value } };
}

function applyPatch(settings, patch) {
  const out = { ...settings };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && settings[k] && typeof settings[k] === 'object' ? { ...settings[k], ...v } : v;
  }
  return out;
}

// ---------------------------------------------------------------------------

/**
 * @param {HTMLElement} root
 * @param {object} handlers  SPEC §8 handlers plus optional onScreen(name, data)
 */
export function createUI(root, handlers = {}) {
  const call = (name, ...args) => (typeof handlers[name] === 'function' ? handlers[name](...args) : undefined);

  const state = {
    screen: null,
    data: {},
    returnTo: {},
    settings: { ...UI_DEFAULT_SETTINGS, volumes: { ...UI_DEFAULT_SETTINGS.volumes } },
    hubLevel: 'club',
    focusMemory: {},
    hud: null,
    hudKeyShot: null,
    hudKeyBanner: null,
    hudKeyMiss: null,
    hudKeyMeter: null,
    lastDiagnostics: null,
    lastPoints: null,
    preview: null,
    skeleton: null,
    skeletonAt: 0,
    calib: null,
    calStatus: {},
    loading: { p: 0, text: 'Warming up the court…' },
    ballInd: null,
    install: { kind: 'none', onInstall: null }, // app packaging (src/app/pwa.js)
    // Round 4: arcade selection, trophies tab, free-play setup, external calibration screen.
    arcadeSel: null,
    trophiesTab: 'trophies',
    free: { mode: 'rally', level: 'club', venue: null, games: 4 },
    calibFactory: null,
    hudKeyChallenge: null,
    // Round 6: clean HUD (feedback line, top bar, tracking dot, play-region guard).
    feedKey: '',
    feedShown: null,
    barKey: '',
    feedMeterKey: '',
    trackOkAt: 0,
    trackLostAt: 0,
    trackBackAt: 0,
    pipAuto: false,
    guardAt: 0,
  };
  const gs = createGameScreens({ esc, ICON, starsHtml, segHtml, fmtInt, courtDiagram });

  // ---- DOM scaffold ---------------------------------------------------------
  root.classList.add('vp');
  root.dataset.input = 'keys';
  root.innerHTML = `
    <div class="vp-screen" data-layer="screen"></div>
    <div class="vp-hud" data-layer="hud" hidden></div>
    <div class="vp-banner" aria-live="assertive"></div>
    <div class="vp-toasts" aria-live="polite"></div>
    <div class="vp-update" role="status" hidden><span class="vu-text">Update ready<small>Nueva versión lista</small></span><button type="button" class="btn btn-sm go" data-update-restart>Restart</button></div>
    <div class="vp-pausehold" hidden><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="27"/><circle class="fg" cx="32" cy="32" r="27"/></svg><span>Hold to pause<small>Mantén para pausar</small></span></div>
    <div class="vp-cursor" hidden aria-hidden="true"><svg viewBox="0 0 80 80"><circle class="halo" cx="40" cy="40" r="30"/><circle class="track" cx="40" cy="40" r="30"/><circle class="ring" cx="40" cy="40" r="30"/></svg><span class="dot"></span></div>
    <div class="vp-achievements" aria-live="polite"></div>`;
  const $ = (sel, scope = root) => scope.querySelector(sel);
  const layerScreen = $('[data-layer="screen"]');
  const layerHud = $('[data-layer="hud"]');
  const bannerEl = $('.vp-banner');
  const toastEl = $('.vp-toasts');
  const cursorEl = $('.vp-cursor');
  const pauseHoldEl = $('.vp-pausehold');
  const achEl = $('.vp-achievements');
  const RING_C = 2 * Math.PI * 30;
  const HOLD_C = 2 * Math.PI * 27;

  buildHud();

  // ---- Focus & spatial navigation ------------------------------------------
  function isVisible(el) {
    if (!el.isConnected || el.closest('[hidden], [inert]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function scopeEl() {
    return state.screen === 'play' ? layerHud : layerScreen;
  }

  function focusables(scope = scopeEl()) {
    return Array.from(scope.querySelectorAll(FOCUSABLE)).filter(isVisible);
  }

  function focusEl(el) {
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  function defaultFocus(scope = scopeEl()) {
    const key = state.focusMemory[state.screen];
    if (key) {
      const m = scope.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
      if (m && isVisible(m)) return m;
    }
    const a = scope.querySelector('[data-autofocus]');
    if (a && isVisible(a) && !a.disabled) return a;
    return focusables(scope)[0] || null;
  }

  function navigate(dir) {
    const items = focusables();
    if (!items.length) return;
    const cur = document.activeElement;
    if (!items.includes(cur)) {
      focusEl(defaultFocus());
      return;
    }
    const r0 = cur.getBoundingClientRect();
    const cx0 = r0.left + r0.width / 2, cy0 = r0.top + r0.height / 2;
    const horiz = dir === 'left' || dir === 'right';
    const sign = dir === 'right' || dir === 'down' ? 1 : -1;
    let best = null, bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = horiz ? (cx - cx0) * sign : (cy - cy0) * sign;
      if (d <= 2) continue;
      const gap = horiz ? (sign > 0 ? r.left - r0.right : r0.left - r.right) : (sign > 0 ? r.top - r0.bottom : r0.top - r.bottom);
      const overlap = horiz ? Math.min(r.bottom, r0.bottom) - Math.max(r.top, r0.top) : Math.min(r.right, r0.right) - Math.max(r.left, r0.left);
      const ortho = overlap > 0 ? 0 : horiz ? Math.abs(cy - cy0) : Math.abs(cx - cx0);
      const score = Math.max(0, gap) + ortho * 2.2 + (overlap > 0 ? 0 : 60) + (horiz ? 0 : Math.abs(cx - cx0) * 0.05);
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) focusEl(best);
  }

  root.addEventListener('focusin', (e) => {
    const k = e.target.dataset && e.target.dataset.focusKey;
    if (k && state.screen) state.focusMemory[state.screen] = k;
  });

  const onKey = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    root.dataset.input = 'keys';
    const k = e.key;
    const dirs = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (diagEl && !diagEl.hidden && k === 'Escape') {
      e.preventDefault();
      closeDiagnostics();
      return;
    }
    if (state.screen === 'pause' && (k === 'd' || k === 'D')) {
      e.preventDefault();
      copyDiagnostics();
      return;
    }
    if (state.screen === 'play') {
      if (k === 'Escape' || k === 'p' || k === 'P') {
        e.preventDefault();
        call('onPause');
      } else if (k === 'c' || k === 'C') {
        changeSetting('pip', !state.settings.pip);
        toast(`Camera view ${state.settings.pip ? 'on' : 'off'}`);
      } else if (k === 'k' || k === 'K') {
        changeSetting('skeleton', !state.settings.skeleton);
        toast(`Skeleton overlay ${state.settings.skeleton ? 'on' : 'off'}`);
      } else if (k === 'h' || k === 'H') {
        // Round 6: cycle the play HUD layout (Settings → Ball & aids → Screen text).
        const order = ['clean', 'standard', 'coach'];
        const next = order[(order.indexOf(hudMode()) + 1) % order.length];
        changeSetting('hud', next);
        toast(`Screen text: ${next[0].toUpperCase()}${next.slice(1)}`);
      }
      return;
    }
    if (dirs[k]) {
      e.preventDefault();
      navigate(dirs[k]);
      return;
    }
    if (k === 'Escape' || k === 'Backspace') {
      e.preventDefault();
      escapeAction();
      return;
    }
    if (k === 'Enter' || k === ' ') {
      const a = document.activeElement;
      if (!a || a === document.body || !root.contains(a)) {
        e.preventDefault();
        const d = defaultFocus();
        if (state.screen === 'title') d?.click();
        else focusEl(d);
      }
    }
  };
  window.addEventListener('keydown', onKey);
  const onPointer = () => { root.dataset.input = 'pointer'; };
  window.addEventListener('pointermove', onPointer, { passive: true });

  function escapeAction() {
    switch (state.screen) {
      case 'pause': call('onResume'); break;
      case 'settings': case 'help': goBack(); break;
      case 'camera': goto('title'); break;
      case 'calibrate': calBack(); break;
      case 'drill-intro': goto(state.data['drill-intro'] && state.data['drill-intro'].from === 'hub' ? 'hub' : 'training'); break;
      case 'results': goto('hub'); call('onQuit'); break;
      case 'training': case 'career': case 'trophies': case 'arcade': case 'freeplay': goto('hub'); break;
      case 'event-intro': goto('career'); break;
      default: break;
    }
  }

  // ---- Screen management -----------------------------------------------------
  const RENDER = {
    loading: renderLoading,
    title: renderTitle,
    camera: renderCamera,
    calibrate: renderCalibrate,
    hub: renderHub,
    training: renderTraining,
    career: renderCareer,
    'event-intro': renderEventIntro,
    trophies: renderTrophies,
    arcade: renderArcade,
    freeplay: renderFreeplay,
    'drill-intro': renderDrillIntro,
    pause: renderPause,
    results: renderResults,
    settings: renderSettings,
    help: renderHelp,
    play: () => null,
  };

  let mounted = null; // { el, mount, unmount, redraw }

  function show(screen, data) {
    if (!RENDER[screen]) throw new Error(`Unknown UI screen: ${screen}`);
    const prev = state.screen;
    if (data !== undefined) state.data[screen] = data;
    if (screen === 'hub' && data) {
      if (data.level) state.hubLevel = data.level;
    }
    if (screen === 'settings' && data && typeof data === 'object' && !Array.isArray(data)) {
      state.settings = applyPatch(state.settings, data);
    }
    if ((screen === 'settings' || screen === 'help') && prev && prev !== screen && prev !== 'settings' && prev !== 'help') {
      state.returnTo[screen] = prev;
    }
    if (mounted && mounted.unmount) mounted.unmount();
    mounted = null;
    state.screen = screen;
    root.dataset.screen = screen;

    const playing = screen === 'play' || screen === 'pause';
    layerHud.hidden = !playing;
    layerHud.classList.toggle('is-paused', screen === 'pause');
    if (playing && data && screen === 'play') {
      if (data.mode) layerHud.dataset.mode = data.mode;
      if (data.hud) hud(data.hud);
    }
    if (screen !== 'play' && screen !== 'pause') {
      hideBallIndicator();
      // The feedback line belongs to one session's play (results / menus start clean).
      feed.clear();
      renderFeed();
    }

    const view = RENDER[screen](state.data[screen] || {});
    layerScreen.innerHTML = '';
    if (view) {
      view.el.classList.add('screen', `screen-${screen}`);
      if (!reducedMotion() && prev !== screen) view.el.classList.add('is-entering');
      layerScreen.appendChild(view.el);
      mounted = view;
      if (view.mount) view.mount();
      bindControls(view.el, view.onControl || null);
      requestAnimationFrame(() => view.el.classList.remove('is-entering'));
      const d = defaultFocus(view.el);
      if (d && !(screen === 'pause' && document.activeElement && view.el.contains(document.activeElement))) d.focus({ preventScroll: true });
    } else if (document.activeElement && layerScreen.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    updatePreviewSize();
    ensureLoop();
    return api;
  }

  /** UI-initiated navigation: shows with cached data and tells main.js. */
  function goto(screen, data) {
    show(screen, data);
    call('onScreen', screen, state.data[screen]);
  }

  function goBack() {
    const to = state.returnTo[state.screen] || (state.screen === 'help' ? 'title' : 'hub');
    goto(to);
  }

  // ---- Event delegation for data-action buttons -----------------------------
  layerScreen.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (!b || !layerScreen.contains(b) || b.disabled) return;
    action(b.dataset.action, b);
  });

  function action(name, el) {
    const d = el.dataset;
    switch (name) {
      case 'start': goto('camera'); break;
      case 'fallback': call('onUseFallbackControls'); break;
      case 'help': goto('help'); break;
      case 'install': if (state.install.onInstall) state.install.onInstall(); break;
      case 'settings': goto('settings'); break;
      case 'back': goBack(); break;
      case 'hub': goto('hub'); break;
      case 'camera': goto('camera'); break;
      case 'camera-retry': call('onCameraRetry'); break;
      case 'select-camera': {
        const cam = state.data.camera || {};
        const c = (cam.cameras || []).find((x) => x.deviceId === d.device) || {};
        const preset = c.presetKey || cam.presetKey || state.settings.cameraPreset;
        state.data.camera = { ...cam, selectedId: d.device, presetKey: preset };
        call('onCameraSelect', d.device, preset);
        refreshCameraList();
        break;
      }
      case 'to-calibrate': state.returnTo.calibrate = 'camera'; goto('calibrate', { step: 'body' }); break;
      case 'recalibrate': goto('calibrate', { step: 'body' }); break;
      case 'cal-next': calAdvance(); break;
      case 'cal-skip': calAdvance(true); break;
      case 'cal-back': calBack(); break;
      case 'lat-start': latStart(); break;
      case 'lat-accept': latAccept(); break;
      case 'cal-done': calFinish(); break;
      case 'drill': openDrill(d.drill); break;
      case 'start-drill': call('onStartDrill', d.drill); break;
      case 'rally': call('onStartRally', state.hubLevel); break;
      case 'match': call('onStartMatch', state.hubLevel); break;
      // Round 4: game modes.
      case 'training': goto('training'); break;
      case 'career': goto('career'); break;
      case 'trophies': goto('trophies', { ...(state.data.trophies || {}), tab: state.trophiesTab }); break;
      case 'arcade': goto('arcade'); break;
      case 'freeplay': {
        state.free.mode = d.mode || state.free.mode;
        goto('freeplay', { ...(state.data.freeplay || {}), mode: state.free.mode });
        break;
      }
      case 'event': {
        const ev = ((state.data.career || {}).events || []).find((x) => x.id === d.event);
        if (ev && ev.status === 'locked') {
          toast('Win the previous event to unlock it · Gana el torneo anterior');
          break;
        }
        goto('event-intro', { eventId: d.event });
        break;
      }
      case 'start-event': call('onStartCareer', d.event); break;
      case 'abandon-event': call('onAbandonEvent', d.event); break;
      case 'next-match': call('onStartCareer', d.event); break;
      case 'partner': call('onCareerPartner', d.partner); break;
      case 'tab': {
        state.trophiesTab = d.tab;
        show('trophies', { ...(state.data.trophies || {}), tab: d.tab });
        call('onScreen', 'trophies', state.data.trophies);
        break;
      }
      case 'equip': call('onEquip', d.kind, d.id); break;
      case 'challenge-select': {
        state.arcadeSel = d.challenge;
        const keepFocus = d.challenge;
        show('arcade', { ...(state.data.arcade || {}), selected: d.challenge });
        const f = layerScreen.querySelector(`[data-focus-key="ch-${CSS.escape(keepFocus)}"]`);
        if (f) f.focus({ preventScroll: true });
        break;
      }
      case 'start-challenge': call('onStartChallenge', d.challenge); break;
      case 'challenge-again': call('onStartChallenge', d.challenge); break;
      case 'fp-venue': {
        state.free.venue = d.venue;
        layerScreen.querySelectorAll('.venue-card').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.venue === d.venue)));
        call('onPreviewVenue', d.venue);
        break;
      }
      case 'free-start': call('onStartFree', { ...state.free, venue: state.free.venue || state.settings.venue || 'club' }); break;
      case 'resume': call('onResume'); break;
      case 'restart': call('onRestart'); break;
      case 'replay': call('onReplay'); break;
      case 'quit': call('onQuit'); goto('hub'); break;
      case 'quit-to': call('onQuit'); goto(d.to || 'hub'); break;
      case 'next-drill': openDrill(d.drill); break;
      case 'pause-settings': state.returnTo.settings = 'pause'; goto('settings'); break;
      case 'pause-recal': state.returnTo.calibrate = 'pause'; goto('calibrate', { step: 'body' }); break;
      case 'diagnostics': copyDiagnostics(); break;
      case 'diag-close': closeDiagnostics(); break;
      case 'timing-reset': {
        refreshTimingText(call('onResetTiming'));
        toast('Timing reset · it learns again from your next swings');
        break;
      }
      default: break;
    }
  }

  // ---- Copy diagnostics (round 3) -------------------------------------------------
  // A compact JSON of the setup and the last swings (app/diagnostics.js), copied from inside the
  // click / key handler; when the clipboard refuses, a selectable text box instead.
  let diagEl = null;
  function diagnosticsText() {
    try {
      const data = typeof handlers.onDiagnostics === 'function' ? handlers.onDiagnostics() : null;
      if (data) return typeof data === 'string' ? data : JSON.stringify(data);
      const v = globalThis.__vibora || {};
      return JSON.stringify(buildDiagnostics({
        world: v.world || null, settings: v.settings || state.settings, tracking: v.tracking || null, calibration: v.calibration || null,
        pwa: v.pwa || null, stats: v.stats || null, params: v.params || null, env: browserEnv(),
        glasses: v.glasses || null, safety: v.stage ? v.stage.safety : null,
      }));
    } catch (err) {
      return JSON.stringify({ kind: 'vibora-diagnostics', error: String(err && err.message ? err.message : err) });
    }
  }
  function showDiagnosticsText(text) {
    if (!diagEl) {
      diagEl = document.createElement('div');
      diagEl.className = 'vp-diag';
      diagEl.setAttribute('role', 'dialog');
      diagEl.setAttribute('aria-label', 'Diagnostics');
      diagEl.innerHTML = `<div class="diag-panel panel"><p class="eyebrow">Diagnostics · Diagnóstico</p><p class="diag-hint">Select all and copy (⌘A, ⌘C), then paste it into a message.</p><textarea class="diag-text" readonly spellcheck="false"></textarea><button type="button" class="btn go" data-diag-close>Close<span class="es">Cerrar</span></button></div>`;
      diagEl.querySelector('[data-diag-close]').addEventListener('click', () => closeDiagnostics());
      root.appendChild(diagEl);
    }
    const ta = diagEl.querySelector('.diag-text');
    ta.value = text;
    diagEl.hidden = false;
    try {
      ta.focus({ preventScroll: true });
      ta.select();
    } catch { /* ignore */ }
  }
  function closeDiagnostics() {
    if (diagEl) diagEl.hidden = true;
    focusEl(defaultFocus());
  }
  function copyDiagnostics() {
    const text = diagnosticsText();
    state.lastDiagnostics = text;
    return copyText(text, showDiagnosticsText).then((r) => {
      if (r === 'copied') toast('Diagnostics copied · paste them into a message');
      return r;
    });
  }

  function openDrill(id) {
    const hubData = state.data.hub || {};
    const drill = (hubData.drills || []).find((x) => x.id === id) || (state.data['drill-intro'] && state.data['drill-intro'].drill && state.data['drill-intro'].drill.id === id ? state.data['drill-intro'].drill : null);
    if (!drill) {
      call('onStartDrill', id);
      return;
    }
    const best = (hubData.bests || {})[id] || null;
    goto('drill-intro', { drill, best });
  }

  // ---- Controls binding ------------------------------------------------------
  function bindControls(scope, onControl) {
    const emit = onControl || ((key, value) => changeSetting(key, value));
    scope.querySelectorAll('[data-seg]').forEach((group) => {
      group.addEventListener('click', (e) => {
        const b = e.target.closest('[role="radio"]');
        if (!b || !group.contains(b)) return;
        group.querySelectorAll('[role="radio"]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        emit(group.dataset.seg, b.dataset.value);
      });
    });
    scope.querySelectorAll('[data-switch]').forEach((sw) => {
      sw.addEventListener('click', () => {
        const on = sw.getAttribute('aria-checked') !== 'true';
        setSwitch(sw, on);
        emit(sw.dataset.switch, on);
      });
    });
    scope.querySelectorAll('[data-range]').forEach((rg) => bindRange(rg, emit));
  }

  function setSwitch(sw, on) {
    sw.setAttribute('aria-checked', String(on));
    const t = sw.querySelector('.sw-text');
    if (t) t.textContent = on ? 'On' : 'Off';
  }

  function bindRange(rg, emit) {
    const key = rg.dataset.range;
    const min = Number(rg.dataset.min), max = Number(rg.dataset.max), step = Number(rg.dataset.step);
    const track = rg.querySelector('.range-track');
    const item = SETTING_ITEMS[key];
    const fmt = (item && item.fmt) || rg._fmt || ((v) => String(v));
    const decimals = (String(step).split('.')[1] || '').length;
    const quant = (v) => Number(clamp(Math.round((v - min) / step) * step + min, min, max).toFixed(decimals));
    const setVal = (v, fire = true) => {
      const q = quant(v);
      const t = (q - min) / (max - min);
      track.style.setProperty('--t', t);
      track.setAttribute('aria-valuenow', q);
      track.setAttribute('aria-valuetext', fmt(q));
      const out = rg.closest('.field')?.querySelector('.field-val');
      if (out) out.textContent = fmt(q);
      if (fire && q !== rg._v) emit(key, q);
      rg._v = q;
    };
    rg._v = Number(track.getAttribute('aria-valuenow'));
    rg._set = setVal;
    const fromX = (x) => {
      const r = track.getBoundingClientRect();
      setVal(min + clamp((x - r.left) / r.width, 0, 1) * (max - min));
    };
    let drag = false;
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = true;
      try { track.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      fromX(e.clientX);
    });
    track.addEventListener('pointermove', (e) => { if (drag) fromX(e.clientX); });
    track.addEventListener('pointerup', () => { drag = false; });
    track.addEventListener('pointercancel', () => { drag = false; });
    track.addEventListener('click', (e) => { if (e.vpDwell) fromX(e.clientX); });
    track.addEventListener('keydown', (e) => {
      const big = (max - min) / 10;
      const map = { ArrowLeft: -step, ArrowRight: step, PageDown: -big, PageUp: big };
      if (map[e.key] != null) setVal(rg._v + map[e.key]);
      else if (e.key === 'Home') setVal(min);
      else if (e.key === 'End') setVal(max);
      else return;
      e.preventDefault();
    });
    rg.querySelectorAll('.range-step').forEach((b) => b.addEventListener('click', () => setVal(rg._v + Number(b.dataset.delta) * step)));
  }

  function changeSetting(key, value) {
    const patch = patchFor(state.settings, key, value);
    state.settings = applyPatch(state.settings, patch);
    call('onSettings', patch);
    if (key === 'pip' || key === 'skeleton') syncPip();
    if (key === 'hud') syncHudMode();
    if ((key === 'timingAdapt' || key === 'assist' || key === 'hitMode') && state.screen === 'settings') refreshTimingText();
  }

  // ---- Loading ----------------------------------------------------------------
  function renderLoading() {
    const el = document.createElement('section');
    el.innerHTML = `
      <div class="load-center">
        <div class="wordmark wordmark-md" aria-label="Víbora Padel">VÍBORA<span class="wm-sub">PADEL · TRAINING</span></div>
        <div class="load-bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="load-fill"></span><span class="load-ball"></span></div>
        <p class="load-text"></p>
      </div>
      <p class="load-foot">Best on a TV · Mac + camera at chest height, 1.5–3 m away</p>`;
    return { el, mount: () => applyLoading() };
  }

  function applyLoading() {
    const bar = $('.load-bar', layerScreen);
    if (!bar) return;
    const p = clamp(state.loading.p || 0, 0, 1);
    bar.style.setProperty('--p', p);
    bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    $('.load-text', layerScreen).textContent = state.loading.text || '';
  }

  function setLoading(p, text) {
    state.loading = { p, text: text ?? state.loading.text };
    if (state.screen !== 'loading') show('loading');
    else applyLoading();
  }

  // ---- Title --------------------------------------------------------------------
  // The hand cursor needs a running camera; until a person is tracked the title only offers
  // the keyboard / mouse (QA: "raise a hand" did nothing when no camera was open yet).
  function titleCtaHtml() {
    return state.titleHand
      ? '<strong>Raise a hand or press Enter</strong><span class="es">Levanta la mano o pulsa Enter</span>'
      : '<strong>Press Enter or click Start</strong><span class="es">Pulsa Enter o haz clic en Empezar</span>';
  }

  /** true once the camera tracks a person (the hand cursor works on the title). */
  function setTitleHandHint(on) {
    if (state.titleHand === !!on) return;
    state.titleHand = !!on;
    const el = layerScreen.querySelector('.title-cta-text');
    if (el) el.innerHTML = titleCtaHtml();
    layerScreen.querySelectorAll('.raise-hint').forEach((r) => { r.hidden = !state.titleHand; });
  }

  // ---- Install as an app (PWA; state from src/app/pwa.js via setInstall) ------------------
  function installTitleHtml() {
    switch (state.install.kind) {
      case 'prompt':
        return `<button type="button" class="btn btn-install" data-action="install" data-focus-key="install">${ICON.install}<span>Install Víbora<span class="es">Instalar la app</span></span></button><p class="install-note">Its own window and Dock icon · works offline</p>`;
      case 'safari':
        return `<p class="install-note">${ICON.install}<span>Make it an app: <b>File → Add to Dock</b><span class="es">Archivo → Añadir al Dock</span></span></p>`;
      default:
        return '';
    }
  }

  function installHelpHtml() {
    const k = state.install.kind;
    const chrome = 'In <b>Chrome</b>: the install icon at the right of the address bar, or <b>⋮ → Cast, save and share → Install page as app</b>.';
    const safari = 'In <b>Safari</b> (macOS Sonoma or later): <b>File → Add to Dock</b>.';
    let body;
    if (k === 'installed') body = '<p>You are running the Víbora app. Press <b>F</b> for full screen (hold <b>Esc</b> to leave it).</p>';
    else if (k === 'done') body = '<p>Installed. Open <b>Víbora</b> from the Dock or Launchpad.</p>';
    else if (k === 'prompt') body = `<div class="hi-row"><button type="button" class="btn btn-install" data-action="install" data-focus-key="install-help">${ICON.install}<span>Install Víbora<span class="es">Instalar la app</span></span></button><p>Its own window and Dock icon, no browser bars.</p></div>`;
    else if (k === 'safari') body = `<p>${safari}</p>`;
    else if (k === 'chrome') body = `<p>${chrome}</p>`;
    else body = `<p>${chrome}</p><p>${safari}</p>`;
    return `<h3 class="skill-head">Use it like an app<span class="es">Como una app</span></h3>${body}<p class="muted">Works offline after the first visit.</p>`;
  }

  function syncInstall() {
    layerScreen.querySelectorAll('[data-install-slot]').forEach((el) => {
      const html = el.dataset.installSlot === 'help' ? installHelpHtml() : installTitleHtml();
      const hadFocus = el.contains(document.activeElement);
      el.innerHTML = html;
      el.hidden = !html;
      if (hadFocus) focusEl(defaultFocus());
    });
  }

  /** info: { kind: 'installed'|'prompt'|'done'|'safari'|'chrome'|'none', onInstall } */
  function setInstall(info = {}) {
    state.install = { kind: info.kind || 'none', onInstall: info.onInstall || null };
    syncInstall();
  }

  /** A new version is waiting: a small "Update ready — Restart" notice (hidden during play). */
  function updateReady(onRestart) {
    const el = root.querySelector('.vp-update');
    if (!el) return;
    el.hidden = false;
    const b = el.querySelector('[data-update-restart]');
    b.onclick = () => {
      b.disabled = true;
      b.textContent = 'Restarting…';
      if (onRestart) onRestart();
    };
  }

  function renderTitle(data) {
    const el = document.createElement('section');
    el.innerHTML = `
      <div class="title-brand">
        <p class="eyebrow">Padel training · Entrenamiento de pádel</p>
        <h1 class="wordmark wordmark-xl" aria-label="Víbora">VÍBORA</h1>
        <div class="title-line" aria-hidden="true"><span></span></div>
        <p class="title-tag">First-person court. Your arms, your racket, real glass.<span class="es">Tu cuerpo es el mando.</span></p>
      </div>
      <div class="title-cta">
        <div class="raise-hint" aria-hidden="true"${state.titleHand ? '' : ' hidden'}><span class="raise-ring">${ICON.hand}</span></div>
        <div class="title-cta-text">${titleCtaHtml()}</div>
        <div class="btn-row">
          <button type="button" class="btn go btn-lg" data-action="start" data-autofocus data-focus-key="start">Start<span class="es">Empezar</span></button>
          <button type="button" class="btn" data-action="fallback" data-focus-key="fallback">Play with mouse</button>
          <button type="button" class="btn" data-action="help" data-focus-key="help">Setup help</button>
        </div>
      </div>
      <div class="title-install" data-install-slot="title"${installTitleHtml() ? '' : ' hidden'}>${installTitleHtml()}</div>
      ${data && data.version ? `<p class="title-version">${esc(data.version)}</p>` : ''}`;
    return { el };
  }

  // ---- Camera -------------------------------------------------------------------
  function cameraIcon(kind) {
    return kind === 'continuity' ? ICON.phone : kind === 'builtin' ? ICON.laptop : ICON.webcam;
  }

  function cameraListHtml(cam) {
    const list = cam.cameras || [];
    if (cam.error) {
      // Integration: human-readable camera errors (tracking/camera.js describeCameraError).
      const e = cam.error;
      return `<div class="cam-error" role="alert"><p class="ce-title">${esc(e.title || 'Camera problem')}</p><p class="ce-msg">${esc(e.message || '')}</p>${(e.help || []).length ? `<ol class="ce-help">${e.help.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}<button type="button" class="btn" data-action="camera-retry" data-focus-key="cam-retry">Refresh cameras<span class="es">Buscar de nuevo</span></button></div>`;
    }
    if (!list.length) {
      return `<p class="muted cam-empty">${esc(cam.status || 'Looking for cameras… allow camera access in the browser prompt.')}</p>`;
    }
    return list.map((c, i) => {
      const sel = c.deviceId === cam.selectedId || (!cam.selectedId && i === 0);
      const kind = c.kind || 'unknown';
      const sub = kind === 'continuity' ? 'Continuity Camera' : kind === 'builtin' ? 'Built-in' : kind === 'usb' ? 'USB' : 'Camera';
      return `<button type="button" class="cam-item" role="radio" aria-checked="${sel}" data-action="select-camera" data-device="${esc(c.deviceId)}" data-focus-key="cam-${i}">
        <span class="cam-ico">${cameraIcon(kind)}</span><span class="cam-name">${esc(c.label || `Camera ${i + 1}`)}<small>${esc(sub)}</small></span>${sel ? `<span class="cam-check">${ICON.check}</span>` : ''}</button>`;
    }).join('');
  }

  function refreshCameraList() {
    const box = $('.cam-list', layerScreen);
    if (box) box.innerHTML = cameraListHtml(state.data.camera || {});
    const seg = $('[data-seg="cameraPreset"]', layerScreen);
    const preset = (state.data.camera || {}).presetKey;
    if (seg && preset) seg.querySelectorAll('[role="radio"]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === preset)));
  }

  function renderCamera(cam) {
    const presets = Object.entries(TRACKING.cameraPresets);
    const preset = cam.presetKey || state.settings.cameraPreset || TRACKING.defaultCamera;
    const el = document.createElement('section');
    el.innerHTML = `
      <header class="screen-head">
        <button type="button" class="btn btn-ghost btn-back" data-action="back" aria-label="Back">${ICON.back}<span>Back</span></button>
        <div><p class="eyebrow">Step 1 of 2 · Paso 1</p><h2 class="h-display">Camera<span class="es">Cámara</span></h2></div>
      </header>
      <div class="cam-grid">
        <div class="preview-wrap panel">
          <canvas class="preview" data-preview aria-label="Live camera preview"></canvas>
          <div class="frame-guide" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          <p class="preview-cap">Live preview · mirrored</p>
        </div>
        <div class="cam-side">
          <p class="eyebrow">Choose camera · Elige cámara</p>
          <div class="cam-list" role="radiogroup" aria-label="Cameras">${cameraListHtml(cam)}</div>
          <p class="eyebrow">Lens preset · Objetivo</p>
          <div class="preset-list">${segHtml('cameraPreset', presets.map(([k, p]) => [k, PRESET_SHORT[k] || p.label, `${p.hfov}°`]), preset, { label: 'Lens preset' })}</div>
          <aside class="tip">
            <p class="tip-head">Continuity Camera tip</p>
            <p>Mount your iPhone on top of the TV, landscape, rear camera facing you. In Control Centre turn <b>Center Stage off</b> so the framing stays fixed.</p>
          </aside>
          <div class="btn-row">
            <button type="button" class="btn go btn-lg" data-action="to-calibrate" data-autofocus data-focus-key="continue">Continue<span class="es">Seguir</span></button>
            <button type="button" class="btn" data-action="fallback" data-focus-key="fallback">Use mouse instead</button>
          </div>
        </div>
      </div>`;
    return {
      el,
      onControl: (key, value) => {
        if (key === 'cameraPreset') {
          const c = state.data.camera || {};
          state.data.camera = { ...c, presetKey: value };
          state.settings.cameraPreset = value;
          call('onCameraSelect', c.selectedId || (c.cameras && c.cameras[0] && c.cameras[0].deviceId) || null, value);
        }
      },
    };
  }

  // ---- Calibrate ----------------------------------------------------------------
  function newCalib(step = 'body') {
    return {
      step, auto: true, okSince: null, spot: 0, spotDone: false, spotDoneAt: 0,
      lat: { phase: 'idle', start: 0, flashes: [], swings: [], result: null, message: '' },
      area: { left: 0, right: 0, fwd: 0, back: 0 },
    };
  }

  /** Context handed to external screens (calibration hook, registerScreen). */
  function screenCtx() {
    return {
      get settings() { return state.settings; },
      changeSetting,
      goto,
      show,
      back: () => calBack(),
      finish: () => calFinish(),
      call,
      toast,
      status: () => ({ ...state.calStatus }),
      returnTo: state.returnTo,
    };
  }

  function renderCalibrate(data) {
    if (state.calibFactory) {
      const v = state.calibFactory(data || {}, screenCtx());
      if (v && v.el) return v;
    }
    if (!state.calib || data.step || data.reset) state.calib = newCalib(data.step || 'body');
    if (data.autoAdvance !== undefined) state.calib.auto = data.autoAdvance !== false;
    const el = document.createElement('section');
    const stepIdx = CAL_STEPS.findIndex((s) => s.id === state.calib.step);
    el.innerHTML = `
      <header class="screen-head">
        <button type="button" class="btn btn-ghost btn-back" data-action="cal-back" aria-label="Back">${ICON.back}<span>Back</span></button>
        <div><p class="eyebrow">Setup · Calibración</p><h2 class="h-display">Calibrate<span class="es">Calibrar</span></h2></div>
        <ol class="stepper" aria-label="Calibration steps">${CAL_STEPS.map((s, i) => `<li class="${i < stepIdx ? 'done' : i === stepIdx ? 'current' : ''}"${i === stepIdx ? ' aria-current="step"' : ''}><b>${i + 1}</b><span>${esc(s.en)}${s.optional ? ` <em data-k="${s.id}-tag">${esc(optTag(s.id))}</em>` : ''}<small>${esc(s.es)}</small></span></li>`).join('')}</ol>
      </header>
      <div class="cal-grid">
        <div class="preview-wrap panel">
          <canvas class="preview" data-preview aria-label="Camera with body tracking"></canvas>
          <div class="frame-guide" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          <div class="lat-flash" aria-hidden="true"></div>
          <p class="preview-cap"><span class="track-dot"></span><span class="track-text">Tracking</span></p>
        </div>
        <div class="cal-panel">${calPanelHtml(state.calib.step)}</div>
      </div>`;
    return {
      el,
      mount: () => calUpdate(),
      onControl: (key, value) => {
        changeSetting(key, value);
      },
    };
  }

  function calPanelHtml(step) {
    const s = state.settings;
    switch (step) {
      case 'body': return bodyPanelHtml({ esc, check: ICON.check });
      case 'spot': return `
        <h3 class="cal-title">Stand on your spot<span class="es">Ponte en tu sitio</span></h3>
        <p class="cal-lead">${state.calStatus && state.calStatus.trackMode === 'upper' ? 'Ready position, arms relaxed, stay still for two seconds.' : 'Feet shoulder-width apart, ready position, stay still for two seconds.'} This becomes your home position on court.</p>
        <div class="countdown" aria-live="polite"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52"/></svg><b data-k="count">2.0</b><span>seconds · segundos</span></div>
        <div class="checks"><span class="chk" data-k="chk-frame"><i>${ICON.check}</i>In frame</span><span class="chk" data-k="chk-still"><i>${ICON.check}</i>Still · quieto</span></div>
        <p class="cal-msg" data-k="msg" aria-live="polite"></p>`;
      case 'profile': return `
        <h3 class="cal-title">About you<span class="es">Sobre ti</span></h3>
        <p class="cal-lead">Your racket hand and height set the eye height, reach and which side is your forehand.</p>
        ${fieldHtml('Racket hand', 'Mano de la pala', segHtml('handed', [['right', 'Right', 'Diestro'], ['left', 'Left', 'Zurdo']], s.handed, { label: 'Racket hand' }))}
        ${fieldHtml('Height', 'Altura', rangeHtml('height', { min: 1.4, max: 2.1, step: 0.01, value: s.height, label: 'Height', fmt: SETTING_ITEMS.height.fmt }), { valueId: 'height', value: SETTING_ITEMS.height.fmt(s.height) })}
        <div class="btn-row"><button type="button" class="btn go btn-lg" data-action="cal-next" data-autofocus data-focus-key="cal-next">Continue<span class="es">Seguir</span></button></div>`;
      case 'latency': return `
        <h3 class="cal-title">Latency test <em class="opt" data-k="latency-tag">${esc(optTag('latency'))}</em><span class="es">Prueba de latencia</span></h3>
        <p class="cal-lead cal-why" data-k="lat-why"${needsLatencyTest() ? '' : ' hidden'}><b>Your browser doesn't report camera timestamps (Safari) – run the latency test.</b><span class="es">Tu navegador no da la hora de captura: haz la prueba de latencia.</span></p>
        <p class="cal-lead">Six flashes on a steady beat. Swing your racket hand <b>down</b> exactly on each flash. We measure how late the camera sees it.</p>
        <div class="lat-dots" role="list" aria-label="Flashes">${Array.from({ length: LAT_FLASHES }, (_, i) => `<span role="listitem" data-flash="${i}"></span>`).join('')}</div>
        <div class="lat-readout"><span class="meter-label">Measured · medido</span><b data-k="lat">${Math.round(s.latency * 1000)}<small>ms now</small></b></div>
        <p class="cal-msg" data-k="msg" aria-live="polite"></p>
        <div class="btn-row" data-k="lat-btns"></div>`;
      case 'area': return `
        <h3 class="cal-title">Check your play area<span class="es">Comprueba tu zona</span></h3>
        <p class="cal-lead">Take one step left, right, toward the TV and back. On court each step is amplified ×<span data-k="gain-lat">${s.gainLateral.toFixed(1)}</span> sideways and ×<span data-k="gain-dep">${s.gainDepth.toFixed(1)}</span> forward.</p>
        <div class="area-wrap">
          <div class="area-mat" aria-hidden="true">
            <span class="am-target" data-dir="fwd">TV</span><span class="am-target" data-dir="left">L</span><span class="am-target" data-dir="right">R</span><span class="am-target" data-dir="back">Back</span>
            <span class="am-home"></span><span class="am-dot" data-k="area-dot"></span>
          </div>
          <dl class="area-read">
            <dt>Side · lateral</dt><dd data-k="ax">—</dd>
            <dt>Depth · profundidad</dt><dd data-k="ad">—</dd>
            <dt>Court side · pista</dt><dd data-k="acx">—</dd>
            <dt>Court depth · pista</dt><dd data-k="acz">—</dd>
          </dl>
        </div>
        <p class="cal-msg cal-sub" data-k="tilt" aria-live="polite">Camera tilt: measuring as you step forward and back…</p>
        <p class="cal-msg cal-sub" data-k="overhead" aria-live="polite">Then raise your racket hand high above your head, as for a smash.</p>
        <div class="btn-row"><button type="button" class="btn btn-lg" data-action="cal-done" data-k="done" data-autofocus data-focus-key="cal-done">Done<span class="es">Listo</span></button></div>`;
      default: return '';
    }
  }

  function calSetStep(step) {
    state.calib.step = step;
    state.calib.okSince = null;
    if (step === 'spot') { state.calib.spot = 0; state.calib.spotDone = false; }
    if (step === 'latency') state.calib.lat = { phase: 'idle', start: 0, flashes: [], swings: [], result: null, message: '' };
    if (step === 'area') state.calib.area = { left: 0, right: 0, fwd: 0, back: 0 };
    show('calibrate', { step: undefined });
    call('onScreen', 'calibrate', { step });
  }

  function calAdvance() {
    const i = CAL_STEPS.findIndex((s) => s.id === state.calib.step);
    if (i < 0 || i >= CAL_STEPS.length - 1) calFinish();
    else calSetStep(CAL_STEPS[i + 1].id);
  }

  function calBack() {
    const i = state.calib ? CAL_STEPS.findIndex((s) => s.id === state.calib.step) : -1;
    if (i <= 0) goto(state.returnTo.calibrate === 'pause' ? 'pause' : 'camera');
    else calSetStep(CAL_STEPS[i - 1].id);
  }

  function calFinish() {
    const to = state.returnTo.calibrate === 'pause' ? 'pause' : 'hub';
    state.returnTo.calibrate = null;
    goto(to);
  }

  /** Live calibration: in-place DOM updates plus the step timers (called every frame while visible). */
  function calUpdate(dt = 0) {
    if (state.screen !== 'calibrate' || !state.calib) return;
    const scope = layerScreen;
    const q = (k) => scope.querySelector(`[data-k="${k}"]`);
    const c = state.calib;
    // Body check (ui/calibrate.js): close mode (head + shoulders, 1.3–2.2 m) or full body (2.2–3.5 m).
    const b = bodyCheck(state.calStatus || {});
    const now = performance.now();

    const tt = scope.querySelector('.track-text');
    const td = scope.querySelector('.track-dot');
    if (tt) {
      const label = b.tracking === 'lost' ? 'Tracking lost · buscando' : b.mode === 'full' ? 'Tracking · full body' : b.mode === 'upper' ? 'Tracking · close (upper body)' : b.bif ? 'Tracking · step into frame' : 'Searching for you…';
      if (tt.textContent !== label) tt.textContent = label;
      td.dataset.state = b.ok ? 'ok' : b.bif ? 'warn' : 'off';
    }
    const guide = scope.querySelector('.frame-guide');
    if (guide) guide.classList.toggle('ok', b.ok);

    if (c.step === 'body') {
      updateBodyPanel(scope, state.calStatus || {}, c, now);
      if (c.advance) {
        c.advance = false;
        calAdvance();
      }
    } else if (c.step === 'spot') {
      const sc = spotCheck(state.calStatus || {});
      const ok = b.bif != null ? sc.ok : false;
      if (!c.spotDone) {
        c.spot = ok ? c.spot + dt : Math.max(0, c.spot - dt * 2);
        if (c.spot >= SPOT_HOLD_S) {
          c.spotDone = true;
          c.spotDoneAt = now;
          call('onCalibrate');
        }
      } else if (now - c.spotDoneAt > 800) {
        calAdvance();
        return;
      }
      const left = Math.max(0, SPOT_HOLD_S - c.spot);
      setText(q('count'), c.spotDone ? '✓' : left.toFixed(1));
      const fg = scope.querySelector('.countdown .fg');
      if (fg) fg.style.strokeDashoffset = String(2 * Math.PI * 52 * (1 - clamp(c.spot / SPOT_HOLD_S, 0, 1)));
      scope.querySelector('.countdown')?.classList.toggle('done', c.spotDone);
      q('chk-frame')?.classList.toggle('on', b.bif != null && sc.inFrame);
      q('chk-still')?.classList.toggle('on', b.bif != null && sc.still);
      setText(q('msg'), c.spotDone ? 'Home position saved · guardado' : !b.bif ? 'Waiting for the camera to find you…' : !sc.inFrame ? 'Step back into the picture: head and shoulders' : !sc.still ? 'Keep still for a moment' : 'Hold still… · quieto');
      q('msg')?.classList.toggle('ok', c.spotDone || (ok && c.spot > 0));
    } else if (c.step === 'latency') {
      latTick(now);
    } else if (c.step === 'area') {
      const off = state.calStatus.offset;
      const a = c.area;
      // Close mode: a smaller room (0.2 m steps) and the boosted gains (tracking/locomotion.js closeRangeBoost).
      const step = areaStep(state.calStatus.trackMode === 'upper' ? 'upper' : 'full');
      const rd = areaReadout(off, state.settings, state.calStatus.boost);
      const dot = q('area-dot');
      if (off && Number.isFinite(off.x) && Number.isFinite(off.d)) {
        a.left = Math.max(a.left, -off.x);
        a.right = Math.max(a.right, off.x);
        a.fwd = Math.max(a.fwd, -off.d);
        a.back = Math.max(a.back, off.d);
        if (dot) {
          dot.hidden = false;
          dot.style.left = `${50 + clamp(off.x / 0.6, -1, 1) * 42}%`;
          dot.style.top = `${50 + clamp(off.d / 0.6, -1, 1) * 42}%`;
        }
        if (rd) {
          setText(q('ax'), rd.x);
          setText(q('ad'), rd.d);
          setText(q('acx'), rd.courtX);
          setText(q('acz'), rd.courtZ);
          setText(q('gain-lat'), rd.gains.lateral.toFixed(1));
          setText(q('gain-dep'), rd.gains.depth.toFixed(1));
        }
      } else if (dot) dot.hidden = true;
      let all = true;
      for (const dir of ['left', 'right', 'fwd', 'back']) {
        const hit = a[dir] >= step;
        all = all && hit;
        scope.querySelector(`.am-target[data-dir="${dir}"]`)?.classList.toggle('on', hit);
      }
      q('done')?.classList.toggle('go', all);
      // Camera tilt learned from these steps (tracking/body.js TILT_CAL) and the overhead check
      // (QA r5: hands leaving the top of the picture at a smash's contact).
      const tl = state.calStatus.tilt;
      if (tl && tl.confidence >= 0.5) {
        const dgr = Math.round(tl.deg);
        setText(q('tilt'), tl.locked ? `Camera tilt: set to ${dgr}° in Settings` : Math.abs(dgr) < 2 ? 'Camera tilt: level ✓' : `Camera tilted ~${Math.abs(dgr)}° ${dgr > 0 ? 'up' : 'down'} · corrected ✓`);
        q('tilt')?.classList.add('ok');
      }
      const oh = state.calStatus.overhead;
      if (oh && oh.raised) {
        if (oh.out) a.ohOut = (a.ohOut || 0) + dt;
        else a.ohIn = (a.ohIn || 0) + dt;
      }
      const ohEl = q('overhead');
      if (a.ohOut > 0.25 && !(a.ohIn > 0.6 && a.ohIn > a.ohOut * 3)) {
        setText(ohEl, 'Your hand leaves the top of the picture: step back a little or tilt the camera up (overheads are tracked better)');
        ohEl?.classList.remove('ok');
        ohEl?.classList.add('warn');
      } else if (a.ohIn > 0.4) {
        setText(ohEl, 'Overhead: your racket hand stays in the picture ✓');
        ohEl?.classList.add('ok');
        ohEl?.classList.remove('warn');
      }
    }
  }

  function setText(el, t) {
    if (el && el.textContent !== t) el.textContent = t;
  }

  function latStart() {
    const L = state.calib.lat;
    L.phase = 'run';
    L.start = performance.now() + 400;
    L.flashes = [];
    L.swings = [];
    L.result = null;
    L.message = '';
    layerScreen.querySelectorAll('[data-flash]').forEach((d) => { d.className = ''; });
    latButtons();
  }

  function latButtons() {
    const box = layerScreen.querySelector('[data-k="lat-btns"]');
    if (!box) return;
    const L = state.calib.lat;
    let html;
    if (L.phase === 'run') html = '<button type="button" class="btn" data-action="cal-skip" data-focus-key="lat-skip">Skip<span class="es">Saltar</span></button>';
    else if (L.phase === 'done' && L.result != null) html = `<button type="button" class="btn go btn-lg" data-action="lat-accept" data-autofocus data-focus-key="lat-accept">Use ${L.result} ms</button><button type="button" class="btn" data-action="lat-start" data-focus-key="lat-start">Retry</button><button type="button" class="btn" data-action="cal-skip" data-focus-key="lat-skip">Skip</button>`;
    else html = `<button type="button" class="btn go btn-lg" data-action="lat-start" data-autofocus data-focus-key="lat-start">${L.phase === 'done' ? 'Try again' : 'Start test'}<span class="es">Empezar</span></button><button type="button" class="btn" data-action="cal-skip" data-focus-key="lat-skip">Skip<span class="es">Saltar</span></button>`;
    box.innerHTML = html;
    const f = box.querySelector('[data-autofocus]') || box.querySelector('button');
    if (f && root.dataset.input === 'keys') f.focus({ preventScroll: true });
  }

  function latTick(now) {
    const L = state.calib.lat;
    const scope = layerScreen;
    const flashEl = scope.querySelector('.lat-flash');
    const msg = scope.querySelector('[data-k="msg"]');
    if (!scope.querySelector('[data-k="lat-btns"]').childElementCount) latButtons();
    if (L.phase !== 'run') {
      if (flashEl) flashEl.classList.remove('on');
      setText(msg, L.message || 'Stand on your spot, racket hand up and ready.');
      msg?.classList.toggle('ok', L.result != null);
      return;
    }
    const tRel = now - L.start;
    const beat = Math.floor(tRel / LAT_BEAT_MS);
    const inBeat = tRel - beat * LAT_BEAT_MS;
    if (tRel < 0) {
      setText(msg, 'Get ready…');
    } else if (beat < LAT_LEAD_BEATS) {
      setText(msg, `On the beat… ${LAT_LEAD_BEATS - beat}`);
      if (flashEl) {
        flashEl.dataset.count = String(LAT_LEAD_BEATS - beat);
        flashEl.classList.toggle('tick', inBeat < 160);
      }
    } else {
      const i = beat - LAT_LEAD_BEATS;
      if (flashEl) flashEl.dataset.count = '';
      if (i < LAT_FLASHES) {
        const on = inBeat < LAT_FLASH_MS;
        if (flashEl) flashEl.classList.toggle('on', on);
        // A long frame can skip a whole flash: fall back to its scheduled time.
        while (L.flashes.length < i) {
          const k = L.flashes.length;
          L.flashes.push(L.start + (LAT_LEAD_BEATS + k) * LAT_BEAT_MS);
          scope.querySelector(`[data-flash="${k}"]`)?.classList.add('shown');
        }
        if (on && L.flashes.length === i) {
          L.flashes.push(now);
          scope.querySelector(`[data-flash="${i}"]`)?.classList.add('shown');
        }
        setText(msg, `Swing down! ${i + 1} / ${LAT_FLASHES}`);
      } else if (tRel > (LAT_LEAD_BEATS + LAT_FLASHES) * LAT_BEAT_MS + 600) {
        if (flashEl) flashEl.classList.remove('on');
        latFinish();
      }
    }
    // Mark matched swings on the dots.
    L.flashes.forEach((ft, i) => {
      const hit = L.swings.some((s) => Math.abs(s - ft) < 550);
      scope.querySelector(`[data-flash="${i}"]`)?.classList.toggle('hit', hit);
    });
  }

  function latFinish() {
    const L = state.calib.lat;
    const offs = [];
    for (const ft of L.flashes) {
      let best = null;
      for (const s of L.swings) if (Math.abs(s - ft) < 550 && (best == null || Math.abs(s - ft) < Math.abs(best - ft))) best = s;
      if (best != null) offs.push(best - ft);
    }
    L.phase = 'done';
    if (offs.length >= 3) {
      offs.sort((a, b) => a - b);
      const med = offs[Math.floor(offs.length / 2)];
      L.result = Math.round(clamp(med, 0, 300));
      L.message = `${offs.length} of ${LAT_FLASHES} swings matched · spread ${Math.round(offs[offs.length - 1] - offs[0])} ms`;
      const out = layerScreen.querySelector('[data-k="lat"]');
      if (out) out.innerHTML = `${L.result}<small>ms</small>`;
    } else {
      L.result = null;
      L.message = `Only ${offs.length} swing${offs.length === 1 ? '' : 's'} seen. Swing a bit bigger, or skip.`;
    }
    latButtons();
  }

  function latAccept() {
    const L = state.calib.lat;
    if (L.result != null) changeSetting('latency', L.result / 1000);
    calAdvance();
  }

  /** The latency step is recommended (not optional) when the browser gives no capture timestamps. */
  function needsLatencyTest() {
    return !!state.calStatus.needsLatencyTest;
  }
  function optTag(id) {
    return id === 'latency' && needsLatencyTest() ? 'recommended' : 'optional';
  }

  function calibration(status = {}) {
    if (state.calibFactory) {
      // External calibration screen: it gets every status (including swingAt) through onStatus.
      state.calStatus = { ...state.calStatus, ...status };
      delete state.calStatus.swingAt;
      if (state.screen === 'calibrate' && mounted && mounted.onStatus) mounted.onStatus({ ...state.calStatus }, status);
      return;
    }
    const st = { ...state.calStatus, ...status };
    if (status.swingAt != null && state.calib && state.calib.lat.phase === 'run') state.calib.lat.swings.push(status.swingAt);
    delete st.swingAt;
    const latChanged = status.needsLatencyTest !== undefined && !!status.needsLatencyTest !== !!state.calStatus.needsLatencyTest;
    state.calStatus = st;
    if (latChanged && state.screen === 'calibrate') {
      layerScreen.querySelectorAll('[data-k="latency-tag"]').forEach((e) => { e.textContent = optTag('latency'); });
      const why = layerScreen.querySelector('[data-k="lat-why"]');
      if (why) why.hidden = !needsLatencyTest();
    }
    if (status.step && state.screen === 'calibrate' && status.step !== state.calib.step) calSetStep(status.step);
  }

  // ---- Hub ------------------------------------------------------------------------
  // Round 4: mode tiles (Career, Arcade, Training, Rally, Match) over a profile / fitness strip;
  // the drill grid moved to its own Training screen.
  function renderHub(data) {
    const s = state.settings;
    const el = document.createElement('section');
    el.innerHTML = gs.hubHtml(data || {}, s, (ASSIST[s.assist] || {}).label || s.assist);
    return { el, mount: () => gs.mountHub(el), redraw: () => gs.mountHub(el) };
  }

  // ---- Training (drills) ------------------------------------------------------------
  function renderTraining(data) {
    const hub = state.data.hub || {};
    const drills = (data && data.drills) || hub.drills || [];
    const bests = (data && data.bests) || hub.bests || {};
    const el = document.createElement('section');
    const groups = SKILLS.map((sk) => ({ ...sk, drills: drills.filter((d) => d.skill === sk.id) })).filter((g) => g.drills.length);
    const other = drills.filter((d) => !SKILLS.some((sk) => sk.id === d.skill));
    if (other.length) groups.push({ id: 'Other', en: 'More', es: 'Más', drills: other });
    const card = (d) => {
      const b = bests[d.id] || null;
      return `<button type="button" class="drill-card" data-action="drill" data-drill="${esc(d.id)}" data-focus-key="drill-${esc(d.id)}">
        <canvas class="dc-diagram" data-diagram="${esc(d.id)}" aria-hidden="true"></canvas>
        <span class="dc-body">
          <span class="dc-name">${esc(d.name)}</span>
          <span class="dc-es">${esc(d.es && d.es !== d.name ? d.es : ' ')}</span>
          <span class="dc-meta">${levelHtml(d.level)}${b ? starsHtml(b.stars || 0) : '<span class="dc-new">New</span>'}</span>
          ${b ? `<span class="dc-best">Best <b>${fmtInt(b.points)}</b></span>` : ''}
        </span>
      </button>`;
    };
    el.innerHTML = `
      <header class="screen-head">
        <button type="button" class="btn btn-ghost btn-back" data-action="hub" aria-label="Back" data-focus-key="back">${ICON.back}<span>Back</span></button>
        <div><p class="eyebrow">Training · Entrenamiento</p><h2 class="h-display">Drills<span class="es">Ejercicios con la máquina</span></h2></div>
      </header>
      <div class="hub-drills" style="--cols:${groups.length}">
        ${groups.map((g) => `<section class="skill-col" aria-label="${esc(g.en)}">
          <h3 class="skill-head">${esc(g.en)}<span class="es">${esc(g.es)}</span></h3>
          ${g.drills.map(card).join('')}
        </section>`).join('')}
      </div>`;
    const first = el.querySelector('.drill-card');
    if (first) first.setAttribute('data-autofocus', '');
    const draw = () => {
      el.querySelectorAll('[data-diagram]').forEach((cv) => {
        const d = drills.find((x) => x.id === cv.dataset.diagram);
        if (d) courtDiagram(cv, { view: 'far', targets: d.targets || [], compact: true });
      });
    };
    return { el, mount: draw, redraw: draw };
  }

  // ---- Career, event intro, trophies, arcade, free play (round 4; gameScreens.js) -------------
  function renderCareer(data) {
    const el = document.createElement('section');
    el.innerHTML = gs.careerHtml(data || {});
    return { el };
  }

  function renderEventIntro(data) {
    const el = document.createElement('section');
    el.innerHTML = gs.eventIntroHtml(data || {});
    return { el };
  }

  function renderTrophies(data) {
    const el = document.createElement('section');
    el.innerHTML = gs.trophiesHtml({ ...(data || {}), tab: (data && data.tab) || state.trophiesTab });
    return { el };
  }

  function renderArcade(data) {
    const el = document.createElement('section');
    el.innerHTML = gs.arcadeHtml({ ...(data || {}), selected: (data && data.selected) || state.arcadeSel });
    return { el };
  }

  function renderFreeplay(data) {
    const d = data || {};
    if (d.mode) state.free.mode = d.mode;
    if (!state.free.venue) state.free.venue = state.settings.venue || 'club';
    if (d.level && !state.free.levelSet) state.free.level = d.level;
    const el = document.createElement('section');
    el.innerHTML = gs.freeplayHtml({ ...d, mode: state.free.mode, level: state.free.level, venue: state.free.venue, games: state.free.games });
    return {
      el,
      onControl: (key, value) => {
        if (key === 'fpMode') {
          state.free.mode = value;
          show('freeplay', { ...d, mode: value });
        } else if (key === 'fpLevel') {
          state.free.level = value;
          state.free.levelSet = true;
          state.hubLevel = value;
        } else if (key === 'fpGames') state.free.games = Number(value);
      },
    };
  }

  // ---- Drill intro ---------------------------------------------------------------
  function sampleFeeds(drill, n = 10) {
    if (Array.isArray(drill.feedPoints)) return drill.feedPoints;
    if (typeof drill.feeds !== 'function') return [];
    const rng = createRng(0xfeed);
    const out = [];
    for (let i = 0; i < n; i++) {
      try {
        const f = drill.feeds(i, rng, { home: drill.home });
        if (f && f.target && Number.isFinite(f.target.x) && Number.isFinite(f.target.z) && f.target.z > 0) out.push(f.target);
      } catch {
        break;
      }
    }
    return out;
  }

  function renderDrillIntro(data) {
    const d = data.drill || {};
    const best = data.best || null;
    const cues = d.cues || {};
    const tips = (cues.tips || []).slice(0, 3);
    const tipsEs = cues.tipsEs || [];
    const el = document.createElement('section');
    const reps = d.reps ? `${d.reps} balls` : '';
    const interval = d.interval ? `every ${d.interval.toFixed(1)} s` : '';
    const sk = SKILLS.find((x) => x.id === d.skill);
    el.innerHTML = `
      <div class="intro-text">
        <button type="button" class="btn btn-ghost btn-back" data-action="training" aria-label="Back to drills" data-focus-key="back">${ICON.back}<span>Drills</span></button>
        <p class="eyebrow">${esc(sk ? `${sk.en} · ${sk.es}` : d.skill || 'Drill')}</p>
        <h2 class="intro-title">${esc(d.name || '')}</h2>
        ${d.es && d.es !== d.name ? `<p class="intro-es">${esc(d.es)}</p>` : ''}
        <div class="intro-meta">${levelHtml(d.level)}<span>Level ${esc(d.level || 1)}</span>${reps ? `<i></i><span>${esc(reps)}${interval ? ` · ${esc(interval)}` : ''}</span>` : ''}${best ? `<i></i>${starsHtml(best.stars || 0)}<span>Best <b>${fmtInt(best.points)}</b></span>` : ''}</div>
        <p class="intro-lead">${esc(cues.intro || '')}</p>
        ${cues.introEs ? `<p class="intro-lead-es">${esc(cues.introEs)}</p>` : ''}
        ${tips.length ? `<ol class="intro-tips">${tips.map((t, i) => `<li><b>${i + 1}</b><span>${esc(t)}${tipsEs[i] ? `<small>${esc(tipsEs[i])}</small>` : ''}</span></li>`).join('')}</ol>` : ''}
        <div class="intro-go">
          <div class="raise-racket"><span class="rr-ico">${ICON.racket}</span><span><strong>Raise your racket to start</strong><small>Levanta la pala para empezar</small></span></div>
          <div class="btn-row">
            <button type="button" class="btn go btn-lg" data-action="start-drill" data-drill="${esc(d.id || '')}" data-autofocus data-focus-key="start">Start drill<span class="es">Empezar</span></button>
          </div>
        </div>
      </div>
      <figure class="intro-court panel">
        <canvas class="intro-canvas" aria-label="Court diagram: your position, where the feeds land and the target zones"></canvas>
        <figcaption class="legend">
          <span><i class="lg-you"></i>You</span>${d.id === 'serve' ? '' : '<span><i class="lg-machine"></i>Machine</span><span><i class="lg-feed"></i>Feed bounce</span>'}<span><i class="lg-target"></i>Target</span>
        </figcaption>
      </figure>`;
    const draw = () => {
      const cv = el.querySelector('.intro-canvas');
      courtDiagram(cv, {
        view: 'full',
        home: d.home,
        targets: d.targets || [],
        feeds: sampleFeeds(d),
        machine: d.id === 'serve' ? null : { x: 0, z: -9.2 },
        opponents: d.opponentsAtNet ? [{ x: -2.2, z: -3.4 }, { x: 2.2, z: -3.4 }] : [],
      });
    };
    return { el, mount: draw, redraw: draw };
  }

  // ---- Pause -----------------------------------------------------------------------
  function renderPause(data) {
    const el = document.createElement('section');
    const h = state.hud || {};
    el.innerHTML = `
      <div class="pause-panel panel">
        <p class="eyebrow">${esc(data.title || h.title || 'Session')}</p>
        <h2 class="h-display h-xl">Paused<span class="es">Pausa</span></h2>
        <div class="pause-btns">
          <button type="button" class="btn go btn-lg" data-action="resume" data-autofocus data-focus-key="resume">Resume<span class="es">Seguir</span></button>
          <button type="button" class="btn" data-action="restart" data-focus-key="restart">Restart<span class="es">Reiniciar</span></button>
          <button type="button" class="btn" data-action="replay" data-focus-key="replay">Instant replay<span class="es">Repetición</span></button>
          <button type="button" class="btn" data-action="pause-settings" data-focus-key="settings">Settings<span class="es">Ajustes</span></button>
          <button type="button" class="btn" data-action="pause-recal" data-focus-key="recal">Recalibrate<span class="es">Calibrar</span></button>
          <button type="button" class="btn" data-action="quit" data-focus-key="quit">Quit to menu<span class="es">Salir al menú</span></button>
          <button type="button" class="btn btn-ghost" data-action="diagnostics" data-focus-key="diag">Copy diagnostics<span class="es">Copiar diagnóstico</span></button>
        </div>
        <p class="pause-hint">Both hands above your head for 2 s pauses play (between points) · Esc · D copies diagnostics</p>
      </div>`;
    return { el };
  }

  // ---- Results ---------------------------------------------------------------------
  function renderResults(sum) {
    if (sum && sum.mode === 'challenge') return renderChallengeResults(sum);
    const el = document.createElement('section');
    const drill = sum.drill || {};
    const stars = clamp(sum.stars || 0, 0, 3);
    const points = sum.points || 0;
    const tips = (sum.tips || []).slice(0, 3);
    const shots = sum.shots || 0;
    const madeTxt = sum.reps ? `${sum.reps.made} / ${sum.reps.total}` : Number.isFinite(sum.successRate) ? pct(sum.successRate) : '—';
    const avgKmh = (() => {
      let n = 0, s = 0;
      for (const v of Object.values(sum.byStroke || {})) if (Number.isFinite(v.avgSpeedKmh)) { s += v.avgSpeedKmh * v.count; n += v.count; }
      return n ? s / n : null;
    })();
    const next = sum.nextDrill || null;
    // Rewards, workout and the career line: a row under the map and the stroke table.
    const strip = sum.rewards || sum.fitness || sum.careerResult ? `${gs.careerLineHtml(sum.careerResult)}${gs.rewardsHtml(sum.rewards)}${gs.fitnessHtml(sum.fitness)}` : '';
    const stat = (v, en, es) => `<div class="stat"><b>${v}</b><span>${esc(en)}<small>${esc(es)}</small></span></div>`;
    // Match and rally: a scoreline (or the best rally) instead of stars, and the stats of a point game.
    const play = sum.mode === 'match' || sum.mode === 'rally';
    const kmhTxt = avgKmh != null ? fmtInt(avgKmh) : '—';
    const kcalTxt = Number.isFinite(sum.kcal) ? fmtInt(sum.kcal) : '—';
    const inPlay = shots && Number.isFinite(sum.successRate) ? pct(sum.successRate) : '—';
    const statsHtml = play
      ? [
        stat(inPlay, 'Shots in play', 'Bolas dentro'),
        stat(fmtInt(shots), 'Shots', 'Golpes'),
        stat(`${fmtInt(sum.pointsWon || 0)}<small>/ ${fmtInt(sum.pointsPlayed || 0)}</small>`, sum.mode === 'match' ? 'Points won' : 'Rallies won', sum.mode === 'match' ? 'Puntos ganados' : 'Peloteos ganados'),
        stat(fmtInt(sum.bestRally || 0), 'Best rally', 'Mejor peloteo'),
        stat(kmhTxt, 'Avg km/h', 'Velocidad media'),
        stat(kcalTxt, 'kcal', 'Calorías'),
      ].join('')
      : [
        stat(madeTxt, 'On target', 'Al objetivo'),
        stat(fmtInt(shots), 'Shots', 'Golpes'),
        stat(fmtInt(sum.longestStreak), 'Best streak', 'Mejor racha'),
        stat(kmhTxt, 'Avg km/h', 'Velocidad media'),
        stat(Number.isFinite(sum.avgReactionMs) ? `${fmtInt(sum.avgReactionMs)}<small>ms</small>` : '—', 'Reaction', 'Reacción'),
        stat(kcalTxt, 'kcal', 'Calorías'),
      ].join('');
    const sl = sum.mode === 'match' && sum.scoreline ? sum.scoreline : null;
    const slRow = (team) => {
      const n = sl.names && sl.names[team] ? sl.names[team] : team ? ['Rivals', 'Rivales'] : ['You', 'Nosotros'];
      const sets = (sl.sets || []).length > 1 ? sl.sets.map((x) => `<i>${fmtInt(x[team])}</i>`).join('') : '';
      return `<div class="rsl-row${sl.won === (team === 0) ? ' is-win' : ''}"><span>${esc(n[0])}<small>${esc(n[1] || '')}</small></span>${sets}<b>${fmtInt(sl.games[team])}</b></div>`;
    };
    const scoreHtml = sl
      ? `<div class="res-scoreline" aria-label="Final score">${slRow(0)}${slRow(1)}</div>`
      : sum.mode === 'rally'
        ? `<div class="res-points"><b>${fmtInt(sum.bestRally || 0)}</b><span>best rally · mejor peloteo</span></div>`
        : `${starsHtml(stars, 3, 'stars-xl')}
          <div class="res-points"><b>${fmtInt(points)}</b><span>points · puntos</span></div>
          ${sum.newBest ? '<span class="new-best">New best · récord</span>' : Number.isFinite(sum.best) ? `<span class="prev-best">Best ${fmtInt(sum.best)}</span>` : ''}`;
    el.innerHTML = `
      <header class="res-head">
        <div>
          <p class="eyebrow">${esc(sum.career ? `${sum.career.eventName} · ${sum.career.round}` : sum.mode === 'rally' ? 'Rally with Coach · Peloteo' : sum.mode === 'match' ? 'Match · Partido' : 'Drill complete · Ejercicio terminado')}</p>
          <h2 class="h-display h-xl">${esc(sum.title || drill.name || 'Session')}${drill.es && drill.es !== drill.name ? `<span class="es">${esc(drill.es)}</span>` : ''}</h2>
        </div>
        <div class="res-score">
          ${scoreHtml}
        </div>
      </header>
      <div class="res-grid${strip ? ' has-strip' : ''}">
        <div class="res-stats">${statsHtml}</div>
        <figure class="res-map panel">
          <figcaption><span class="eyebrow">Landings · Botes</span><span class="legend"><span><i class="lg-hit"></i>${play ? 'In · dentro' : 'On target'}</span><span><i class="lg-miss"></i>${play ? 'Out · fuera' : 'Missed'}</span></span></figcaption>
          <canvas class="landing-canvas" aria-label="Landing map of your shots on the far court"></canvas>
        </figure>
        <div class="res-side">
          <div class="res-strokes"><p class="eyebrow">Strokes · Golpes</p><div class="sb" data-strokes></div></div>
          ${tips.length ? `<div class="res-tips"><p class="eyebrow">Coach's notes · Consejos</p><ol>${tips.map((t, i) => `<li><b>${i + 1}</b><span>${esc(typeof t === 'string' ? t : t.text)}${t && t.es ? `<small>${esc(t.es)}</small>` : ''}</span></li>`).join('')}</ol></div>` : ''}
          ${missesHtml(sum.misses)}
        </div>
        ${strip ? `<div class="res-strip">${strip}</div>` : ''}
      </div>
      <div class="btn-row res-btns">${resultButtons(sum, next)}</div>`;
    const draw = () => {
      landingMap(el.querySelector('.landing-canvas'), sum.landings || [], sum.targets || drill.targets || []);
    };
    return {
      el,
      mount: () => {
        strokeBars(el.querySelector('[data-strokes]'), sum.byStroke || {});
        draw();
      },
      redraw: draw,
    };
  }

  /** Results buttons by mode: drill (retry / next drill), career (next match / career), free play. */
  function resultButtons(sum, next) {
    const c = sum.careerResult;
    if (c) {
      const nextBtn = c.nextMatch
        ? `<button type="button" class="btn go btn-lg" data-action="next-match" data-event="${esc(c.eventId)}" data-autofocus data-focus-key="next">Next: ${esc(c.nextRound)}<span class="es">Siguiente partido</span></button>`
        : `<button type="button" class="btn go btn-lg" data-action="quit-to" data-to="career" data-autofocus data-focus-key="career">Career<span class="es">Carrera</span></button>`;
      return `${nextBtn}
        ${!c.eventWon && c.eventDone ? `<button type="button" class="btn btn-lg" data-action="next-match" data-event="${esc(c.eventId)}" data-focus-key="retry">Try again<span class="es">Reintentar</span></button>` : ''}
        <button type="button" class="btn" data-action="replay" data-focus-key="replay">Watch replay</button>
        <button type="button" class="btn" data-action="quit" data-focus-key="hub">Hub<span class="es">Inicio</span></button>`;
    }
    if (sum.mode !== 'drill') {
      return `<button type="button" class="btn go btn-lg" data-action="restart" data-focus-key="retry" data-autofocus>Play again<span class="es">Otra vez</span></button>
        <button type="button" class="btn" data-action="replay" data-focus-key="replay">Watch replay</button>
        <button type="button" class="btn" data-action="quit" data-focus-key="hub">Hub<span class="es">Inicio</span></button>`;
    }
    return `<button type="button" class="btn ${next ? '' : 'go '}btn-lg" data-action="restart" data-focus-key="retry" ${next ? '' : 'data-autofocus'}>Retry<span class="es">Repetir</span></button>
        ${next ? `<button type="button" class="btn go btn-lg" data-action="next-drill" data-drill="${esc(next.id)}" data-autofocus data-focus-key="next">Next: ${esc(next.name)}</button>` : ''}
        <button type="button" class="btn" data-action="replay" data-focus-key="replay">Watch replay</button>
        <button type="button" class="btn" data-action="quit-to" data-to="training" data-focus-key="hub">All drills<span class="es">Ejercicios</span></button>`;
  }

  /** Arcade results: score, rank on the leaderboard, combos, rewards and the workout. */
  function renderChallengeResults(sum) {
    const el = document.createElement('section');
    el.classList.add('screen-cresults');
    const lb = sum.leaderboard || {};
    el.innerHTML = `
      <header class="res-head">
        <div>
          <p class="eyebrow">${esc(sum.daily ? `Daily challenge · ${sum.daily.date}` : 'Arcade · Reto')}</p>
          <h2 class="h-display h-xl">${esc(sum.name || 'Challenge')}<span class="es">${esc(sum.es || '')}</span></h2>
        </div>
        <div class="res-score">
          ${lb.rank ? `<div class="cres-rank"><b>#${esc(lb.rank)}</b><span>rank · puesto</span></div>` : ''}
          <div class="res-points"><b>${fmtInt(sum.score || 0)}</b><span>score · puntos</span></div>
          ${lb.isBest ? '<span class="new-best">New best · récord</span>' : Number.isFinite(lb.previousBest) ? `<span class="prev-best">Best ${fmtInt(lb.previousBest)}</span>` : ''}
        </div>
      </header>
      ${gs.challengeResultsHtml(sum)}
      <div class="btn-row res-btns">
        <button type="button" class="btn go btn-lg" data-action="challenge-again" data-challenge="${esc(sum.boardId || sum.challengeId)}" data-autofocus data-focus-key="again">Play again<span class="es">Otra vez</span></button>
        <button type="button" class="btn" data-action="replay" data-focus-key="replay">Watch replay</button>
        <button type="button" class="btn" data-action="quit-to" data-to="arcade" data-focus-key="arcade">Arcade<span class="es">Retos</span></button>
        <button type="button" class="btn" data-action="quit" data-focus-key="hub">Hub<span class="es">Inicio</span></button>
      </div>`;
    return { el };
  }

  function results(summary) {
    show('results', summary);
  }

  /** Balls not hit, by reason (timing hits): "3 late · 2 no swing". */
  function missesHtml(misses) {
    const LABEL = {
      'no-swing': 'no swing', early: 'early', late: 'late', below: 'racket below', above: 'racket above', 'too-far': 'too far',
      'too-close': 'too close', behind: 'behind the ball', 'in-front': 'in front', rules: 'rules', 'out-of-reach': 'out of reach',
      tracking: 'out of frame', 'late-detect': 'seen late',
    };
    const items = Object.entries(misses || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (!items.length) return '';
    return `<p class="res-misses"><span class="eyebrow">Missed balls · Fallos</span>${items.map(([k, n]) => `<span><b>${n}</b> ${esc(LABEL[k] || k)}</span>`).join('')}</p>`;
  }

  // ---- Settings --------------------------------------------------------------------
  function controlFor(it, s) {
    const v = get(s, it.key);
    switch (it.type) {
      case 'seg': return segHtml(it.key, it.options, v, { label: it.en });
      case 'switch': return switchHtml(it.key, v, it.en);
      case 'swatch': return swatchHtml(it.key, it.options, v, it.en);
      case 'range': return rangeHtml(it.key, { min: it.min, max: it.max, step: it.step, value: v, label: it.en, fmt: it.fmt });
      default: return '';
    }
  }

  function renderSettings() {
    const s = state.settings;
    const el = document.createElement('section');
    el.innerHTML = `
      <header class="screen-head">
        <button type="button" class="btn btn-ghost btn-back" data-action="back" aria-label="Back" data-focus-key="back">${ICON.back}<span>Back</span></button>
        <div><p class="eyebrow">Changes apply instantly · Se aplican al momento</p><h2 class="h-display">Settings<span class="es">Ajustes</span></h2></div>
        <div class="head-actions"><button type="button" class="btn" data-action="diagnostics" data-focus-key="diag">Copy diagnostics</button><button type="button" class="btn" data-action="camera" data-focus-key="camera">Camera</button><button type="button" class="btn" data-action="recalibrate" data-focus-key="recal">Recalibrate</button></div>
      </header>
      <div class="settings-grid">
        ${SETTINGS_GROUPS.map((g) => `<section class="set-group" aria-label="${esc(g.en)}">
          <h3 class="skill-head">${esc(g.en)}<span class="es">${esc(g.es)}</span></h3>
          ${g.items.map((it) => {
            const v = get(s, it.key);
            if (it.type === 'timing') return timingFieldHtml(it);
            if (it.type === 'switch') return `<div class="field field-inline"><span class="field-label">${esc(it.en)}<span class="es">${esc(it.es)}</span></span>${controlFor(it, s)}</div>`;
            return fieldHtml(it.en, it.es, controlFor(it, s), it.type === 'range' ? { valueId: it.key, value: it.fmt(v) } : { hint: it.hint || '' });
          }).join('')}
        </section>`).join('')}
      </div>`;
    const first = el.querySelector('[data-seg="assist"] [aria-checked="true"]');
    if (first) first.setAttribute('data-autofocus', '');
    return { el };
  }

  /**
   * Round 6: the personal timing readout ("Timing tuned to you: −0.14 s", handlers.onTimingInfo) and
   * its Reset button (handlers.onResetTiming): forgets this camera's learned timing and swing speeds.
   */
  function timingText(info) {
    if (!info) return '—';
    if (info.mode && info.mode !== 'timing') return 'Not used with contact hitting';
    if (info.adapt === false) return 'Off: the standard timing';
    if (info.text) return info.text;
    return info.n > 0 ? `Learning from your swings (${info.n})` : 'Learns from your first swings';
  }
  function timingFieldHtml(it) {
    const info = call('onTimingInfo');
    return `<div class="field field-inline field-timing"><span class="field-label">${esc(it.en)}<span class="es">${esc(it.es)}</span><output class="field-hint" data-timing-text>${esc(timingText(info))}</output></span><button type="button" class="btn btn-sm" data-action="timing-reset" data-focus-key="timing-reset">Reset timing<span class="es">Reiniciar</span></button></div>`;
  }
  function refreshTimingText(info = call('onTimingInfo')) {
    const out = layerScreen.querySelector('[data-timing-text]');
    if (out) out.textContent = timingText(info);
  }

  /** Re-syncs visible settings controls to state.settings without rebuilding (keeps focus). */
  function syncSettingsControls() {
    const s = state.settings;
    layerScreen.querySelectorAll('[data-seg]').forEach((g) => {
      const v = get(s, g.dataset.seg);
      if (v === undefined) return;
      g.querySelectorAll('[role="radio"]').forEach((b) => b.setAttribute('aria-checked', String(String(b.dataset.value).toLowerCase() === String(v).toLowerCase())));
    });
    layerScreen.querySelectorAll('[data-switch]').forEach((sw) => {
      const v = get(s, sw.dataset.switch);
      if (v !== undefined) setSwitch(sw, !!v);
    });
    layerScreen.querySelectorAll('[data-range]').forEach((rg) => {
      const v = get(s, rg.dataset.range);
      if (Number.isFinite(v) && rg._set) rg._set(v, false);
    });
  }

  function settings(current = {}) {
    state.settings = applyPatch(state.settings, current || {});
    if (state.screen === 'settings' || state.screen === 'calibrate') syncSettingsControls();
    syncPip();
    syncHudMode();
    ensureLoop();
  }

  // ---- Help ----------------------------------------------------------------------
  function renderHelp() {
    const el = document.createElement('section');
    const strokesRead = [
      ['forehand', 'Contact on your racket side after the bounce, waist height.'],
      ['backhand', 'Contact across your body on the other side.'],
      ['volley-fh', 'Any contact before the ball bounces on your side.'],
      ['glass-fh', 'Contact after the ball comes back off your back or side glass.'],
      ['bandeja', 'Above-shoulder contact, controlled, face slightly open.'],
      ['vibora', 'Above-shoulder with strong sideways slice.'],
      ['smash', 'High contact, racket over 60 km/h and steeply down.'],
      ['lob', 'Ball leaves high: apex over 4 m, or climbing over 25° at 70 km/h or less.'],
      ['chiquita', 'Slow, low touch under 30 km/h racket speed.'],
    ];
    el.innerHTML = `
      <header class="screen-head">
        <button type="button" class="btn btn-ghost btn-back" data-action="back" aria-label="Back" data-autofocus data-focus-key="back">${ICON.back}<span>Back</span></button>
        <div><p class="eyebrow">Mac · TV · Camera</p><h2 class="h-display">Help<span class="es">Ayuda</span></h2></div>
      </header>
      <div class="help-grid">
        <section class="help-col">
          <h3 class="skill-head">Set up the room<span class="es">Prepara el espacio</span></h3>
          <figure class="room-fig panel" aria-label="Room layout: TV and camera on one wall, you 2.5 metres away with a clear area of about 2 by 1.5 metres">
            <svg viewBox="0 0 320 210" aria-hidden="true">
              <rect x="70" y="14" width="180" height="12" class="tv"/><text x="160" y="44" class="lbl">TV + camera on top</text>
              <rect x="150" y="6" width="20" height="8" class="cam"/>
              <path d="M160 26 L70 196 M160 26 L250 196" class="fov"/>
              <rect x="104" y="112" width="112" height="84" class="area"/>
              <circle cx="160" cy="150" r="9" class="you"/><text x="160" y="182" class="lbl">you</text>
              <path d="M286 26 V150" class="dim"/><text x="296" y="94" class="lbl" transform="rotate(90 296 94)">2.5 m</text>
              <text x="160" y="206" class="lbl dimmed">clear area ≈ 2 × 1.5 m</text>
            </svg>
          </figure>
          <ol class="help-steps">
            <li><b>1</b><span>Connect the Mac to the TV with HDMI. Mirror the display, set the TV to <em>Game mode</em> to cut lag.</span></li>
            <li><b>2</b><span>Put the camera on top of the TV, centred, at roughly chest height or tilted slightly down.</span></li>
            <li><b>3</b><span>Stand 1.3–2.2 m back (close: head, shoulders and arms in view; camera at chest height) or 2.2–3.5 m (head to ankles). Held next to the Mac by a cable: 0.6–1.3 m works with head and shoulders in view. Light on you, not behind you. Clear a 2 × 1.5 m area.</span></li>
            <li><b>4</b><span>Install it as an app (see <em>Use it like an app</em>) or open it in Chrome / Safari; full screen with F (or ⌃⌘F); allow camera access.</span></li>
          </ol>
        </section>
        <section class="help-col">
          <h3 class="skill-head">Camera<span class="es">Cámara</span></h3>
          <aside class="tip"><p class="tip-head">Continuity Camera · iPhone</p><p>Mount the iPhone on the TV, landscape, rear camera toward you. Pick it in the camera list; it appears automatically when it's near the Mac.</p><p>In Control Centre → Video Effects, turn <b>Center Stage off</b>. Auto-framing moves the image and breaks distance tracking.</p></aside>
          <ul class="help-list">
            <li>Choose the lens preset that matches your camera so distance reads right.</li>
            <li>60 fps cameras track swings best. Avoid backlight and mirrors behind you.</li>
            <li>Plain clothes with sleeves that contrast with the wall help the tracker.</li>
            <li>Pause between points: both hands above your head for 2 s, or Esc.</li>
          </ul>
          <div class="help-install" data-install-slot="help">${installHelpHtml()}</div>
        </section>
        <section class="help-col">
          <h3 class="skill-head">How strokes are read<span class="es">Cómo leemos el golpe</span></h3>
          <dl class="stroke-guide">${strokesRead.map(([id, txt]) => { const n = strokeName(id); return `<div><dt>${esc(n.en)}<small>${esc(n.es)}</small></dt><dd>${esc(txt)}</dd></div>`; }).join('')}</dl>
          <p class="muted">Ideal groundstroke contact: 25–75 cm in front of your hips, 50–90 cm to the side, 60–130 cm high.</p>
        </section>
      </div>`;
    return { el };
  }

  // ---- HUD -----------------------------------------------------------------------
  // Round 6 (clarity): three layouts, settings.hud. 'clean' (default) is a slim top bar (left: mode,
  // reps / score; right: points, streak, clock) and ONE feedback line under it (src/ui/feedback.js):
  // miss reasons, km/h, coaching notes, "Perfect", achievements, toasts and point banners queue there,
  // at most 1.6 s each and never while the ball is coming to the player. 'standard' adds the last-shot
  // card between points; 'coach' is the full round-5 HUD (cards, meter, callouts, camera picture).
  // In every layout no HUD block may sit in the central play region (src/ui/playRegion.js) while a ball
  // is live: guardRegion() hides any that would, every frame.
  function buildHud() {
    layerHud.dataset.mode = 'drill';
    layerHud.innerHTML = `
      <div class="hud-bar">
        <div class="hb-left"><span class="track-dot hb-dot" data-state="off" title="Tracking"></span><span class="hb-title"></span><span class="hb-info"></span></div>
        <div class="hb-right"></div>
      </div>
      <div class="hud-feed" hidden aria-live="polite"><span class="hf-text"></span><span class="hf-pow" hidden title="Swing power"></span><span class="hf-tags"></span><small class="hf-sub"></small></div>
      <div class="hud-tl">
        <div class="hud-title"><span class="ht-name"></span><span class="ht-sub es"></span></div>
        <div class="hud-reps"><span class="hr-lbl">Rep</span><b class="hr-i">0</b><span class="hr-of">/ 0</span><span class="hr-timer"></span></div>
        <div class="hud-ticks" aria-hidden="true"></div>
        <div class="scoreboard" hidden></div>
        <div class="pip" data-k="pip">
          <canvas class="pip-canvas" data-preview="pip" aria-label="Camera view with tracked skeleton"></canvas>
          <span class="pip-tag"><span class="track-dot" data-state="off"></span><span class="pip-text">Camera</span></span>
        </div>
      </div>
      <div class="hud-tr">
        <div class="hud-points"><b>0</b><span class="hp-lbl">pts</span></div>
        <div class="hud-streak"><span class="hs-x"></span><span class="hs-lbl">streak · racha</span></div>
        <div class="hud-combo" hidden><b class="hc-mult">×1</b><span class="hc-lbl">combo<small></small></span><span class="hc-lives" aria-label="Lives"></span></div>
        <div class="hud-pop" aria-hidden="true"></div>
      </div>
      <div class="hud-clock" hidden><b class="hcl-t">1:00</b><span class="hcl-bar"><i></i></span></div>
      <div class="hud-callout" hidden aria-live="polite"><b></b><small></small></div>
      <div class="hud-partner" hidden aria-live="polite"><span class="hpa-who"></span><b class="hpa-text"></b><small class="hpa-en"></small></div>
      <div class="hud-prompt" hidden><span class="hp-ring"></span><span class="hp-text"></span></div>
      <div class="hud-timing" hidden>
        <div class="htm-miss" hidden aria-live="polite"><span class="htm-text"></span><span class="htm-es"></span></div>
        <div class="htm-meter" hidden aria-hidden="true"><span class="htm-l">Early</span><span class="htm-track"><i class="htm-win"></i><i class="htm-good"></i><i class="htm-zero"></i><i class="htm-mark"></i></span><span class="htm-l">Late</span><b class="htm-val"></b></div>
      </div>
      <div class="hud-now" hidden aria-hidden="true">Now!<small>¡Ya!</small></div>
      <div class="shotcard" hidden aria-live="polite"></div>
      <div class="ball-ind" hidden><span class="bi-arrow">${ICON.arrow}</span><span class="bi-text">Ball behind you<small>detrás</small></span></div>`;
    syncPip();
    syncHudMode();
  }

  /** settings.hud: 'clean' | 'standard' | 'coach'. */
  function hudMode() {
    const m = state.settings && state.settings.hud;
    return m === 'standard' || m === 'coach' ? m : 'clean';
  }
  /** Clean / standard layouts route transient messages to the one feedback line. */
  const feedMode = () => hudMode() !== 'coach';

  function syncHudMode() {
    const m = hudMode();
    if (layerHud.dataset.hud !== m) layerHud.dataset.hud = m;
    if (root.dataset.hud !== m) root.dataset.hud = m;
  }

  function syncPip() {
    const pip = layerHud.querySelector('.pip');
    if (pip) pip.hidden = !(state.settings.pip || state.pipAuto);
    layerHud.classList.toggle('pip-auto', !!state.pipAuto && !state.settings.pip);
  }

  function setRepTicks(i, total) {
    const box = layerHud.querySelector('.hud-ticks');
    if (!total || total > 60) {
      box.innerHTML = '';
      return;
    }
    if (box.childElementCount !== total) box.innerHTML = '<i></i>'.repeat(total);
    Array.from(box.children).forEach((t, k) => {
      t.className = k < i - 1 ? 'done' : k === i - 1 ? 'cur' : '';
    });
  }

  // ---- Live play state (app/wiring.js bindPlay): incoming ball, live ball ------------------
  let playBinding = null;
  function isIncoming() {
    if (!playBinding || typeof playBinding.incoming !== 'function') return false;
    try { return !!playBinding.incoming(); } catch { return false; }
  }
  function isLive() {
    if (playBinding && typeof playBinding.live === 'function') {
      try { return !!playBinding.live(); } catch { /* fall back to the HUD tick */ }
    }
    return !!(state.hud && state.hud.live);
  }

  // ---- Feedback line ------------------------------------------------------------------
  const feed = createFeedbackQueue();
  const feedNow = () => performance.now();
  const URGENT_PROMPT = /out of frame|out of view|in front of the camera|top of the picture|lost you/i;
  const BANNER_TONE = { gold: 'gold', plain: 'info', info: 'info', bad: 'bad' };

  function pushFeed(msg) {
    if (!msg || !msg.text) return null;
    const m = feed.push(msg, feedNow());
    renderFeed();
    return m;
  }

  /** Draws the line (each UI frame while playing). */
  function renderFeed() {
    const now = feedNow(); // one timebase with push() (rAF stamps can run ahead of performance.now)
    const el = layerHud.querySelector('.hud-feed');
    if (!el) return;
    const on = state.screen === 'play' && feedMode() && !layerHud.hidden;
    const m = on ? feed.update(now, { hold: isIncoming() }) : null;
    const tags = m && m.tags ? m.tags : [];
    const pow = m && Number.isFinite(m.power) ? Math.max(0, Math.min(1, m.power)) : null;
    const key = m ? `${m.id || 'prompt'}|${m.text}|${tags.join(',')}|${m.sub || ''}|${m.tone || ''}|${pow ?? ''}` : '';
    if (key === state.feedKey) return;
    state.feedKey = key;
    if (!m) {
      el.hidden = true;
      state.feedShown = null;
      return;
    }
    el.hidden = false;
    el.dataset.kind = m.kind || 'info';
    el.dataset.tone = m.tone || 'info';
    el.classList.toggle('long', m.text.length + (m.sub ? m.sub.length * 0.6 : 0) > 58);
    setText(el.querySelector('.hf-text'), m.text);
    const tg = el.querySelector('.hf-tags');
    const th = tags.map((t) => `<i class="hf-tag${/^(on time|perfect)/i.test(t) ? ' good' : /^(early|late|miss)/i.test(t) ? ' warn' : /^\+/.test(t) ? ' gold' : ''}">${esc(t)}</i>`).join('');
    if (tg.innerHTML !== th) tg.innerHTML = th;
    setText(el.querySelector('.hf-sub'), m.sub || '');
    // Round 6 ("would be cool if swing speed made an impact"): the swing's power (ShotRecord.effort,
    // the swing against the player's own recent swings) as five pips after the km/h.
    const pw = el.querySelector('.hf-pow');
    pw.hidden = pow === null;
    if (pow !== null) {
      const n = Math.max(1, Math.min(5, Math.round(pow * 5 + 0.5)));
      const ph = Array.from({ length: 5 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
      if (pw.innerHTML !== ph) pw.innerHTML = ph;
      pw.classList.toggle('full', pow >= 0.85);
      pw.title = `Swing power ${Math.round(pow * 100)} %`;
    }
    const fresh = state.feedShown !== (m.id || m.text);
    state.feedShown = m.id || m.text;
    if (fresh && !reducedMotion()) {
      el.classList.remove('fresh');
      void el.offsetWidth;
      el.classList.add('fresh');
    }
  }

  /** The last shot as a feedback line: "Forehand · 64 km/h" + chips (timing, points). */
  function shotFeed(rec) {
    const s = normalizeShot(rec);
    if (!s) return;
    const id = rec.id ?? rec.shotId ?? `${s.stroke}|${Math.round(s.speedKmh || 0)}`;
    const n = strokeName(s.stroke);
    const tags = [];
    // Round 6 merge: how early / late, in ms (the timing hit's error around the player's own moment).
    const ms = s.timingMs != null && Math.abs(s.timingMs) >= 30 ? ` ${Math.abs(s.timingMs)} ms` : '';
    if (s.timing === 'good') tags.push('On time');
    else if (s.timing === 'early') tags.push(`Early${ms}`);
    else if (s.timing === 'late') tags.push(`Late${ms}`);
    if (s.points != null && s.points > 0) tags.push(`+${fmtInt(s.points)}`);
    else if (s.success === false) tags.push('Miss');
    const tone = s.success === false ? 'warn' : s.points > 0 ? 'good' : 'info';
    // A new hit makes a queued miss of the ball before stale (it waited while this ball came).
    pushFeed({ kind: 'shot', key: `shot:${id}`, text: `${n.en}${s.speedKmh == null ? '' : ` · ${Math.round(s.speedKmh)} km/h`}`, tags, tone, power: s.effort, supersedes: ['miss'] });
    const note = (s.notes || [])[0];
    if (note) pushFeed({ kind: 'note', key: `note:${id}`, text: note, tone: 'info' });
  }

  /** A miss reason as a feedback line (the bus event and the HUD tick are the same miss: one key). */
  function missFeed(m) {
    if (!m || !m.text) return;
    const sub = m.reason === 'early' ? 'wait until the circle closes on the ball' : m.reason === 'late' ? 'start the swing a little sooner' : '';
    pushFeed({ kind: 'miss', key: `miss:${m.at ?? m.text}`, text: m.text, sub, tone: 'warn' });
  }

  // ---- Top bar ------------------------------------------------------------------------
  function barHud(h) {
    const match = !!h.score;
    const hasReps = Number.isFinite(h.repTotal) && h.repTotal > 0;
    const c = h.challenge || null;
    let info = '';
    if (match) {
      const sc = h.score;
      const names = sc.names || [['You'], ['Rivals']];
      const g = sc.games || [0, 0], pt = sc.points || ['0', '0'];
      const srv = sc.server ? sc.server.team : null;
      const side = (t) => `<span class="hb-team${srv === t ? ' serving' : ''}"><em>${esc(String(names[t][0] || '').slice(0, 10))}</em><b>${esc(g[t])}</b><i>${esc(pt[t] || '0')}</i></span>`;
      info = `${side(0)}${side(1)}`;
    } else if (hasReps) {
      info = `<b>${esc(Math.max(0, h.repIndex || 0))}</b><span>/ ${esc(h.repTotal)}</span>`;
    }
    const right = [];
    if (c) {
      const left = Math.max(0, c.timeLeft || 0);
      right.push(`<span class="hb-clock${left <= 10 && left > 0 ? ' low' : ''}">${esc(fmtTime(Math.ceil(left)))}</span>`);
      if (c.maxLives) right.push(`<span class="hb-lives">${Array.from({ length: c.maxLives }, (_, i) => `<i class="${i < (c.lives ?? 0) ? 'on' : ''}"></i>`).join('')}</span>`);
      if ((c.mult || 1) > 1) right.push(`<span class="hb-mult" data-mult="${esc(c.mult)}">×${esc(c.mult)}</span>`);
      right.push(`<span class="hb-pts"><b>${esc(fmtInt(h.points || 0))}</b><small>pts</small></span>`);
    } else if (match) {
      if (h.rally) right.push(`<span class="hb-pts"><b>${esc(h.rally)}</b><small>rally</small></span>`);
    } else if (h.rally != null && !Number.isFinite(h.points)) {
      right.push(`<span class="hb-pts"><b>${esc(h.rally || 0)}</b><small>rally</small></span>`);
      if (h.bestRally) right.push(`<span class="hb-streak">best ${esc(h.bestRally)}</span>`);
    } else {
      if ((h.streak || 0) >= 2) right.push(`<span class="hb-streak">×${esc(h.streak)}</span>`);
      right.push(`<span class="hb-pts"><b>${esc(fmtInt(Number.isFinite(h.points) ? h.points : 0))}</b><small>pts</small></span>`);
    }
    const title = String(h.title || '');
    const key = `${title}|${info}|${right.join('')}`;
    if (key === state.barKey) return;
    state.barKey = key;
    setText(layerHud.querySelector('.hb-title'), title);
    const inf = layerHud.querySelector('.hb-info');
    if (inf.innerHTML !== info) inf.innerHTML = info;
    const r = layerHud.querySelector('.hb-right');
    const rh = right.join('');
    if (r.innerHTML !== rh) r.innerHTML = rh;
    layerHud.querySelector('.hud-bar').classList.toggle('is-match', match);
  }

  // ---- Tracking status: a dot in the bar; the camera picture comes back while tracking is lost ----
  function trackingState(now) {
    const fresh = state.skeleton && now - state.skeletonAt < 700;
    if (fresh && state.skeleton.people && state.skeleton.people.length) {
      state.trackOkAt = now;
      return 'ok';
    }
    if (!fresh && !state.preview) return 'off';
    return now - state.trackOkAt > 900 ? 'lost' : 'ok';
  }

  function syncTracking(now) {
    const st = trackingState(now);
    const dot = layerHud.querySelector('.hb-dot');
    const want = st === 'ok' ? 'ok' : st === 'lost' ? 'warn' : 'off';
    if (dot && dot.dataset.state !== want) {
      dot.dataset.state = want;
      dot.title = st === 'ok' ? 'Tracking' : st === 'lost' ? 'Tracking lost · no body found' : 'Camera off';
    }
    // Auto picture-in-picture: lost for 1 s (play only), back to the dot 1.5 s after tracking returns.
    if (st === 'lost') { if (!state.trackLostAt) state.trackLostAt = now; } else state.trackLostAt = 0;
    if (st === 'ok') { if (!state.trackBackAt) state.trackBackAt = now; } else state.trackBackAt = 0;
    let next = state.pipAuto;
    if (state.screen !== 'play' || st === 'off') next = false;
    else if (st === 'lost') next = next || now - state.trackLostAt > 1000;
    else if (next && now - state.trackBackAt > 1500) next = false;
    if (next !== state.pipAuto) {
      state.pipAuto = next;
      syncPip();
    }
  }

  // ---- Central play region guard (every layout) -----------------------------------------
  const GUARD_SEL = '.vp-hud > :not(.hud-tl):not(.hud-tr), .vp-hud .hud-tl > *, .vp-hud .hud-tr > *, .vp-banner .banner, .vp-toasts .toast, .vp-achievements .ach-toast';
  function guardRegion() {
    const live = (state.screen === 'play') && !layerHud.hidden && isLive();
    const W = window.innerWidth || 1, H = window.innerHeight || 1;
    for (const el of root.querySelectorAll(GUARD_SEL)) {
      let block = false;
      if (live && !el.hidden) {
        const r = el.getBoundingClientRect();
        block = r.width > 0 && r.height > 0 && intrudesPlayRegion(r, W, H, { margin: 1 });
      }
      if (el.classList.contains('in-play-region') !== block) el.classList.toggle('in-play-region', block);
    }
  }

  function hud(h) {
    if (!h) return;
    state.hud = h;
    if (achEl.childElementCount) placeAchievements();
    const q = (s) => layerHud.querySelector(s);
    setText(q('.ht-name'), h.title || '');
    setText(q('.ht-sub'), h.subtitle || '');
    const match = !!h.score;
    layerHud.classList.toggle('has-score', match);
    const reps = q('.hud-reps');
    const hasReps = Number.isFinite(h.repTotal) && h.repTotal > 0;
    q('.hr-lbl').hidden = !hasReps;
    q('.hr-i').hidden = !hasReps;
    q('.hr-of').hidden = !hasReps;
    if (hasReps) {
      setText(q('.hr-i'), String(Math.max(0, h.repIndex || 0)));
      setText(q('.hr-of'), `/ ${h.repTotal}`);
    }
    setText(q('.hr-timer'), h.timer != null ? fmtTime(h.timer) : '');
    reps.hidden = !hasReps && h.timer == null;
    setRepTicks(hasReps ? h.repIndex || 0 : 0, hasReps ? h.repTotal : 0);

    // Ball in play toward the player: HUD blocks near the action step back (PiP dims, the
    // shot card collapses to a strip); between reps they come back in full.
    layerHud.classList.toggle('ball-live', !!h.live);

    const pts = q('.hud-points');
    const rallyMode = h.rally != null && !Number.isFinite(h.points);
    pts.hidden = match;
    // Rally / match: the big number is the current rally length, not points.
    const p = rallyMode ? h.rally || 0 : Number.isFinite(h.points) ? h.points : 0;
    setText(pts.querySelector('b'), fmtInt(p));
    setText(pts.querySelector('.hp-lbl'), rallyMode ? 'rally · peloteo' : 'pts');
    if (!rallyMode && state.lastPoints != null && p > state.lastPoints && !reducedMotion()) {
      pts.classList.remove('bump');
      void pts.offsetWidth;
      pts.classList.add('bump');
    }
    state.lastPoints = rallyMode ? null : p;
    const st = q('.hud-streak');
    if (rallyMode || (match && h.rally != null)) {
      // Rally: best rally under the current one. Match: the rally length beside the scoreboard.
      const val = match ? h.rally || 0 : h.bestRally || 0;
      st.hidden = val < 1;
      setText(st.querySelector('.hs-x'), String(val));
      setText(st.querySelector('.hs-lbl'), match ? 'rally · peloteo' : 'best · mejor');
    } else {
      const streak = h.streak || 0;
      st.hidden = streak < 2;
      setText(st.querySelector('.hs-x'), `×${streak}`);
      setText(st.querySelector('.hs-lbl'), 'streak · racha');
    }

    if (match) renderScoreboard(h.score);
    else q('.scoreboard').hidden = true;
    barHud(h);

    // Prompts: the old centre strip ('coach'), else the feedback line while it is idle (camera
    // warnings are urgent: they show even while the ball is coming).
    const pr = q('.hud-prompt');
    pr.hidden = !h.prompt || feedMode();
    if (h.prompt) setText(pr.querySelector('.hp-text'), h.prompt);
    feed.setPrompt(h.prompt ? { text: h.prompt, urgent: URGENT_PROMPT.test(h.prompt) } : null);

    if (h.lastShot) {
      const key = JSON.stringify([h.lastShot.stroke, h.lastShot.speedKmh, h.lastShot.spinRpm, h.lastShot.netClearance, h.lastShot.quality]);
      if (key !== state.hudKeyShot) {
        state.hudKeyShot = key;
        renderShotCard(normalizeShot(h.lastShot));
      }
    }
    if (h.banner && h.banner.text) {
      const key = `${h.banner.text}|${h.banner.kind}|${h.banner.id ?? ''}`;
      if (key !== state.hudKeyBanner) {
        state.hudKeyBanner = key;
        banner(h.banner.text, h.banner.kind);
      }
    } else state.hudKeyBanner = null;
    if (h.ballIndicator !== undefined) ballIndicator(h.ballIndicator);
    timingHud(h.miss || null, h.meter || null);
    challengeHud(h.challenge || null);
    if (feedMode()) {
      if (h.miss) missFeed(h.miss);
      // The timing meter's reading ("Early 120 ms") replaces the shot line's timing chip.
      const mk = h.meter ? `${h.meter.e}|${h.meter.at}` : '';
      if (mk && mk !== state.feedMeterKey && h.meter.hit && h.meter.label) {
        feed.push({ kind: 'shot', tag: true, text: h.meter.label, replace: /^(on time|early|late)/i, tone: /^on time/i.test(h.meter.label) ? 'good' : undefined }, feedNow());
      }
      state.feedMeterKey = mk;
    }
    renderFeed();
    guardRegion();
  }

  // ---- Arcade challenge HUD: clock, combo multiplier, lives, score pop (round 4) ------------------
  function challengeHud(c) {
    const clock = layerHud.querySelector('.hud-clock');
    const combo = layerHud.querySelector('.hud-combo');
    layerHud.classList.toggle('has-challenge', !!c);
    if (!c) {
      clock.hidden = true;
      combo.hidden = true;
      return;
    }
    clock.hidden = false;
    const left = Math.max(0, c.timeLeft || 0);
    setText(clock.querySelector('.hcl-t'), fmtTime(Math.ceil(left)));
    clock.querySelector('.hcl-bar i').style.width = `${(c.duration ? left / c.duration : 0) * 100}%`;
    clock.classList.toggle('low', left <= 10 && left > 0);
    combo.hidden = false;
    combo.dataset.mult = String(c.mult || 1);
    setText(combo.querySelector('.hc-mult'), `×${c.mult || 1}`);
    setText(combo.querySelector('.hc-lbl small'), c.combo ? `${c.combo} in a row · seguidas` : 'build a streak · haz racha');
    const lives = combo.querySelector('.hc-lives');
    if (c.maxLives) {
      const html = Array.from({ length: c.maxLives }, (_, i) => `<i class="${i < (c.lives ?? 0) ? 'on' : ''}"></i>`).join('');
      if (lives.innerHTML !== html) lives.innerHTML = html;
      lives.hidden = false;
    } else lives.hidden = true;
    const a = c.lastAward;
    const key = a ? `${a.at}|${a.points}` : null;
    if (key && key !== state.hudKeyChallenge) {
      state.hudKeyChallenge = key;
      if (a.points > 0) scorePop(a);
    }
  }

  function scorePop(a) {
    const el = layerHud.querySelector('.hud-pop');
    if (!el) return;
    el.innerHTML = `<b>+${fmtInt(a.points)}</b>${a.mult > 1 ? `<i>×${esc(a.mult)}</i>` : ''}${a.perfect ? '<em>Perfect</em>' : ''}`;
    el.classList.remove('go');
    if (!reducedMotion()) void el.offsetWidth;
    el.classList.add('go');
  }

  /** Big centre-top callout ("Perfect timing!", "Combo ×3"), never over the racket at the bottom. */
  function callout(text, sub = '', kind = 'perfect') {
    // Clean / standard: a chip on the shot line (or a line of its own), never a big centre callout.
    if (feedMode() && state.screen === 'play') {
      pushFeed({ kind: kind === 'combo' ? 'combo' : 'perfect', tag: true, text, tone: kind === 'combo' ? 'gold' : 'good' });
      return;
    }
    const el = layerHud.querySelector('.hud-callout');
    if (!el) return;
    setText(el.querySelector('b'), text);
    setText(el.querySelector('small'), sub);
    el.dataset.kind = kind;
    el.hidden = false;
    el.classList.remove('flash');
    if (!reducedMotion()) void el.offsetWidth;
    el.classList.add('flash');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 1100);
  }

  function perfect(streak = 1) {
    if (feedMode() && state.screen === 'play') {
      pushFeed({ kind: 'perfect', tag: true, text: streak > 1 ? `Perfect ×${streak}` : 'Perfect timing', tone: 'good' });
      return;
    }
    callout(streak > 1 ? `Perfect ×${streak}` : 'Perfect timing!', streak > 1 ? 'golpes perfectos seguidos' : '¡Golpe perfecto!', 'perfect');
  }

  /** Hit streak milestone (game/hitStreak.js): a chip in the clean HUDs, a callout otherwise. */
  function streak(n, { best = false } = {}) {
    if (feedMode() && state.screen === 'play') {
      pushFeed({ kind: 'combo', tag: true, text: best ? `Best streak ×${n}` : `Streak ×${n}`, tone: 'gold' });
      return;
    }
    callout(best ? `Best streak ×${n}` : `Streak ×${n}`, best ? '¡Nueva mejor racha!' : 'golpes seguidos', 'combo');
  }

  /** The partner's call ("¡Mía!") as a chip at the left, under the score blocks. */
  function partnerCall(c) {
    if (!c || (state.settings && state.settings.callouts === false)) return;
    // Clean / standard: the partner's call is voiced (audio/umpire.js); it comes while the ball is
    // coming, when nothing may cover the court.
    if (feedMode()) return;
    const el = layerHud.querySelector('.hud-partner');
    if (!el) return;
    // Left column, just under the scoreboard and the camera inset (whatever their height).
    const tl = layerHud.querySelector('.hud-tl');
    const below = tl && !layerHud.hidden ? Math.round(tl.getBoundingClientRect().bottom + 10) : 0;
    const top = below > 0 ? `${Math.max(below, Math.round(window.innerHeight * 0.3))}px` : '';
    if (el.style.top !== top) el.style.top = top;
    setText(el.querySelector('.hpa-who'), c.who || '');
    setText(el.querySelector('.hpa-text'), c.text || '');
    setText(el.querySelector('.hpa-en'), c.en || '');
    el.hidden = false;
    el.classList.remove('fresh');
    if (!reducedMotion()) void el.offsetWidth;
    el.classList.add('fresh');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 2200);
  }

  /** During play the toasts sit in the right column under the points, combo and last-shot
   *  card (measured; only while a toast is up), so they never cover the card or the racket. */
  function placeAchievements() {
    if (!achEl.childElementCount || layerHud.hidden) {
      if (achEl.style.top) achEl.style.top = '';
      return;
    }
    let bottom = 0;
    for (const sel of ['.hud-tr', '.shotcard']) {
      const el = layerHud.querySelector(sel);
      if (el && !el.hidden) bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
    }
    const top = bottom ? `${Math.round(bottom + 12)}px` : '';
    if (achEl.style.top !== top) achEl.style.top = top;
  }

  /** Achievement toast (top right; any screen). a: { name, es, desc, xp, tier, icon }. */
  function achievement(a) {
    if (!a) return;
    // During play (clean / standard) a line, not a card; the results screen lists it in full.
    if (feedMode() && (state.screen === 'play' || state.screen === 'pause')) {
      pushFeed({ kind: 'achievement', text: `Achievement · ${a.name}`, sub: `+${fmtInt(a.xp || 0)} XP`, tone: 'gold' });
      return;
    }
    const t = document.createElement('div');
    t.className = `ach-toast ach-${a.tier || 'bronze'}`;
    t.innerHTML = `<i class="ach-ico">${gs.glyph(a.icon)}</i><span><small>Achievement · Logro</small><b>${esc(a.name)}</b><em>${esc(a.desc || '')}</em></span><strong>+${fmtInt(a.xp || 0)} XP</strong>`;
    achEl.appendChild(t);
    while (achEl.childElementCount > 3) achEl.firstElementChild.remove();
    placeAchievements();
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), reducedMotion() ? 0 : 400);
    }, 4200);
  }

  // ---- Timing hits: miss reason card, timing meter, "Now!" (round 3) ------------------
  /** Top-centre, compact, clear of the racket and hands at the bottom of the picture. */
  function timingHud(miss, meter) {
    const box = layerHud.querySelector('.hud-timing');
    if (!box) return;
    const mEl = box.querySelector('.htm-miss');
    const key = miss ? `${miss.text}|${miss.at}` : '';
    if (key !== state.hudKeyMiss) {
      state.hudKeyMiss = key;
      mEl.hidden = !miss;
      if (miss) {
        setText(mEl.querySelector('.htm-text'), miss.text);
        setText(mEl.querySelector('.htm-es'), miss.es || '');
        mEl.classList.remove('fresh');
        if (!reducedMotion()) {
          void mEl.offsetWidth;
          mEl.classList.add('fresh');
        }
      }
    }
    const tEl = box.querySelector('.htm-meter');
    const mk = meter ? `${meter.e}|${meter.at}` : '';
    if (mk !== state.hudKeyMeter) {
      state.hudKeyMeter = mk;
      tEl.hidden = !meter;
      if (meter) {
        const span = 0.5; // the track shows ±0.5 s around the moment to swing
        const pctOf = (v) => `${(clamp((v + span) / (2 * span), 0, 1) * 100).toFixed(1)}%`;
        const win = tEl.querySelector('.htm-win');
        win.style.left = pctOf(-meter.early);
        win.style.width = `${(((meter.early + meter.late) / (2 * span)) * 100).toFixed(1)}%`;
        const mark = tEl.querySelector('.htm-mark');
        mark.style.left = pctOf(meter.e);
        const good = tEl.querySelector('.htm-good');
        const gw = Number.isFinite(meter.green) ? meter.green : 0.06;
        if (good) { good.style.left = pctOf(-gw); good.style.width = `${((gw / span) * 100).toFixed(1)}%`; }
        const onTime = Math.abs(meter.e) <= gw;
        tEl.dataset.state = !meter.hit ? 'miss' : onTime ? 'good' : 'ok';
        setText(tEl.querySelector('.htm-val'), meter.label || '');
      }
    }
    box.hidden = !miss && !meter;
    layerHud.classList.toggle('has-timing', !box.hidden);
  }

  /** Immediate miss card (the bus event; the HUD tick keeps it while recent). */
  function missCard(m) {
    if (!m) return;
    if (feedMode()) {
      missFeed(m);
      return;
    }
    const h = state.hud || {};
    timingHud({ text: m.text, es: m.es, reason: m.reason, at: m.at }, h.meter || null);
  }

  /** 'now': the moment to swing at a ball off the glass (a short flash under the miss card). */
  function timingCue(kind) {
    if (kind !== 'now') return;
    // Clean / standard: the approach circle and the voice carry "now" (no flash over the court).
    if (feedMode()) return;
    const el = layerHud.querySelector('.hud-now');
    if (!el) return;
    el.hidden = false;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 650);
  }

  function renderScoreboard(sc) {
    const box = layerHud.querySelector('.scoreboard');
    box.hidden = false;
    const flags = sc.flags || {};
    const serverTeam = sc.server ? sc.server.team : null;
    const sets = sc.sets || [];
    const games = sc.games || [0, 0];
    const points = sc.points || ['0', '0'];
    const names = sc.names || [['You', 'Nosotros'], ['Rivals', 'Rivales']];
    const row = (t) => `<div class="sb-team${serverTeam === t ? ' serving' : ''}">
      <span class="sbt-serve" aria-label="${serverTeam === t ? 'Serving' : ''}"></span>
      <span class="sbt-name">${esc(names[t][0])}<small>${esc(names[t][1] || '')}</small></span>
      ${sets.map((s) => `<span class="sbt-set">${esc(s[t])}</span>`).join('')}
      <span class="sbt-games">${esc(games[t])}</span>
      <span class="sbt-pts">${esc(points[t] || '')}</span>
    </div>`;
    const tags = [];
    if (flags.tiebreak) tags.push('Tie-break');
    if (flags.goldenPoint && points[0] === '40' && points[1] === '40') tags.push('Punto de oro');
    if (flags.matchPoint != null && flags.matchPoint !== false) tags.push('Match point');
    else if (flags.setPoint != null && flags.setPoint !== false) tags.push('Set point');
    else if (flags.gamePoint != null && flags.gamePoint !== false && !tags.length) tags.push('Game point');
    box.innerHTML = `${row(0)}${row(1)}${tags.length ? `<div class="sb-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}`;
  }

  function normalizeShot(s) {
    if (!s) return null;
    const spin = s.spinRpm;
    const spinTotal = typeof spin === 'number' ? spin : spin && Number.isFinite(spin.total) ? spin.total : null;
    const spinTop = spin && typeof spin === 'object' && Number.isFinite(spin.top) ? spin.top : Number.isFinite(s.spinTop) ? s.spinTop : null;
    return {
      stroke: s.stroke,
      speedKmh: Number.isFinite(s.speedKmh) ? s.speedKmh : Number.isFinite(s.speedOut) ? s.speedOut * 3.6 : null,
      spinRpm: spinTotal,
      spinTop,
      netClearance: Number.isFinite(s.netClearance) ? s.netClearance : null,
      quality: Number.isFinite(s.quality) ? s.quality : null,
      timing: s.timing || null,
      spacing: s.spacing || null,
      notes: s.notes || (s.result && s.result.notes) || [],
      points: Number.isFinite(s.points) ? s.points : s.result && Number.isFinite(s.result.points) ? s.result.points : null,
      success: s.success ?? s.inTarget ?? (s.result ? s.result.success ?? s.result.inTarget ?? null : null),
      afterWall: !!s.afterWall,
      // Round 6: swing power 0..1 (game/timingProfile.js effort), or null.
      effort: Number.isFinite(s.effort) ? s.effort : null,
      // Round 6 merge: a timing hit's error (ms, around the player's own moment), or null.
      timingMs: s.timingHit && Number.isFinite(s.timingHit.e) ? Math.round(s.timingHit.e * 1000) : null,
    };
  }

  function chip(kind, value) {
    if (!value) return '';
    const good = value === 'good';
    const label = { early: 'Early', late: 'Late', good: kind === 'timing' ? 'On time' : 'Good space', cramped: 'Cramped', stretched: 'Stretched' }[value] || value;
    const es = { early: 'pronto', late: 'tarde', good: kind === 'timing' ? 'a tiempo' : 'buena distancia', cramped: 'pegado', stretched: 'lejos' }[value] || '';
    return `<span class="chip ${good ? 'chip-good' : 'chip-warn'}" title="${esc(kind)}"><i></i>${esc(label)}<small>${esc(es)}</small></span>`;
  }

  function renderShotCard(s) {
    const card = layerHud.querySelector('.shotcard');
    if (!s) {
      card.hidden = true;
      return;
    }
    const n = strokeName(s.stroke);
    const spinLbl = s.spinTop == null ? 'spin' : s.spinTop >= 0 ? 'topspin · liftado' : 'slice · cortado';
    const clr = s.netClearance == null ? '—' : `${s.netClearance >= 0 ? '+' : '−'}${Math.round(Math.abs(s.netClearance) * 100)}`;
    const q = s.quality == null ? null : clamp(s.quality, 0, 1);
    const note = (s.notes || [])[0] || '';
    const pts = s.points != null && s.points > 0 ? `<span class="sc-pts">+${fmtInt(s.points)}</span>` : s.success === false ? '<span class="sc-miss">Miss · fallo</span>' : '';
    card.innerHTML = `
      <div class="sc-head"><span class="sc-stroke">${esc(n.en)}</span><span class="sc-es">${esc(n.es)}</span><span class="sc-chips">${chip('timing', s.timing)}${chip('spacing', s.spacing)}</span>${pts}</div>
      <div class="sc-stats">
        <div class="sc-stat sc-speed"><b>${s.speedKmh == null ? '—' : Math.round(s.speedKmh)}</b><span>km/h</span></div>
        <div class="sc-stat"><b>${s.spinRpm == null ? '—' : fmtInt(s.spinRpm)}</b><span>rpm ${esc(spinLbl)}</span></div>
        <div class="sc-stat"><b>${clr}${s.netClearance == null ? '' : '<small>cm</small>'}</b><span>over net · sobre la red</span></div>
        ${q != null ? `<div class="sc-stat sc-q"><span class="sc-qbar" style="--q:${q}"><i></i></span><span>sweet spot ${Math.round(q * 100)}%</span></div>` : ''}
      </div>
      ${note ? `<p class="sc-note"><span class="sc-coach">Coach</span>${esc(note)}</p>` : ''}`;
    card.hidden = false;
    card.classList.remove('fresh');
    if (!reducedMotion()) {
      void card.offsetWidth;
      card.classList.add('fresh');
    }
    clearTimeout(card._fade);
    card.classList.remove('faded');
    card._fade = setTimeout(() => card.classList.add('faded'), 7000);
  }

  function shotCard(rec) {
    const s = normalizeShot(rec);
    state.hudKeyShot = JSON.stringify([s && s.stroke, s && s.speedKmh, s && s.spinRpm, s && s.netClearance, s && s.quality]);
    renderShotCard(s);
    if (rec && feedMode() && state.screen === 'play') shotFeed(rec);
  }

  // ---- Banner & toast ------------------------------------------------------------
  const BANNER_KIND = {
    'por-tres': 'gold', 'por-cuatro': 'gold', winner: 'gold', great: 'gold', go: 'gold', win: 'gold', best: 'gold',
    point: 'plain', info: 'info', rep: 'plain', good: 'plain', bad: 'bad',
    fault: 'bad', miss: 'bad', net: 'bad', out: 'bad', lose: 'bad', 'double-bounce': 'bad', 'double-fault': 'bad',
    'serve-fault': 'bad', 'own-side': 'bad', 'volleyed-serve': 'bad', ceiling: 'bad',
  };

  function banner(text, kind = 'point', { sub = '', duration = 1400 } = {}) {
    clearTimeout(bannerEl._t);
    if (!text) {
      bannerEl.innerHTML = '';
      return;
    }
    const tone = BANNER_KIND[kind] || 'plain';
    // Clean / standard: brief, in the feedback line at the top (no 5 rem word over the court).
    if (feedMode() && state.screen === 'play') {
      bannerEl.innerHTML = '';
      pushFeed({ kind: 'banner', text, sub, tone: BANNER_TONE[tone] || 'info' });
      return;
    }
    bannerEl.innerHTML = `<div class="banner banner-${tone}" data-kind="${esc(kind)}"><span class="bn-line" aria-hidden="true"></span><span class="bn-text">${esc(text)}</span>${sub ? `<span class="bn-sub">${esc(sub)}</span>` : ''}</div>`;
    bannerEl._t = setTimeout(() => {
      const b = bannerEl.firstElementChild;
      if (b) b.classList.add('out');
      bannerEl._t = setTimeout(() => { bannerEl.innerHTML = ''; }, reducedMotion() ? 0 : 380);
    }, duration);
  }

  function toast(text, { duration = 3200 } = {}) {
    // During play (clean / standard) toasts are lines of the feedback queue.
    // (Not during an instant replay: the HUD is hidden then, the toast stack is not.)
    if (feedMode() && state.screen === 'play' && text && !root.classList.contains('is-replay')) {
      pushFeed({ kind: 'info', text: String(text), tone: 'info' });
      return;
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    toastEl.appendChild(t);
    while (toastEl.childElementCount > 3) toastEl.firstElementChild.remove();
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), reducedMotion() ? 0 : 300);
    }, duration);
  }

  // ---- Ball indicator -------------------------------------------------------------
  /** v: { angle (rad, 0 = straight ahead, +clockwise / to the right, PI = behind), label? } | null */
  function ballIndicator(v) {
    state.ballInd = v;
    const el = layerHud.querySelector('.ball-ind');
    if (!v || !Number.isFinite(v.angle)) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    const a = v.angle;
    const sx = Math.sin(a), sy = -Math.cos(a);
    // Round 6: on the left / right edge (the side glass), never in the central play region: a ball
    // behind or beside the player is shown at the side it is on, a third of the way down.
    const x = 50 + (a >= 0 ? 1 : -1) * 42;
    const y = clamp(34 + sy * 10, 26, 46);
    void sx;
    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
    el.querySelector('.bi-arrow').style.transform = `rotate(${a - Math.PI}rad)`;
    const lbl = v.label || (Math.abs(a) > Math.PI * 0.6 ? 'Ball behind you' : a > 0 ? 'Ball to your right' : 'Ball to your left');
    const es = v.es || (Math.abs(a) > Math.PI * 0.6 ? 'detrás' : a > 0 ? 'a tu derecha' : 'a tu izquierda');
    el.querySelector('.bi-text').innerHTML = `${esc(lbl)}<small>${esc(es)}</small>`;
  }

  function hideBallIndicator() {
    const el = layerHud.querySelector('.ball-ind');
    if (el) el.hidden = true;
  }

  // ---- Camera preview & skeleton --------------------------------------------------
  function setCameraPreview(src) {
    state.preview = src || null;
    ensureLoop();
  }

  function setSkeleton(frame) {
    state.skeleton = frame || null;
    if (frame) state.skeletonAt = performance.now();
  }

  const previewSizes = new WeakMap();
  function updatePreviewSize() {
    root.querySelectorAll('canvas[data-preview]').forEach((cv) => previewSizes.delete(cv));
  }

  function sourceSize(src) {
    if (!src) return null;
    const w = src.videoWidth || src.naturalWidth || src.width;
    const h = src.videoHeight || src.naturalHeight || src.height;
    return w && h ? { w, h } : null;
  }

  function drawPreview(cv) {
    let sz = previewSizes.get(cv);
    if (!sz) {
      const r = fitCanvas(cv, 320, 180);
      sz = { w: r.w, h: r.h };
      previewSizes.set(cv, sz);
    }
    const ctx = cv.getContext('2d');
    const dpr = cv.width / sz.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { w, h } = sz;
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, w, h);
    const src = state.preview;
    const ss = sourceSize(src);
    // Contain the source in the canvas so landmarks line up exactly.
    let rx = 0, ry = 0, rw = w, rh = h;
    if (ss) {
      const k = Math.min(w / ss.w, h / ss.h);
      rw = ss.w * k;
      rh = ss.h * k;
      rx = (w - rw) / 2;
      ry = (h - rh) / 2;
      const ready = src.readyState === undefined || src.readyState >= 2;
      if (ready) {
        ctx.save();
        ctx.translate(rx + rw, ry);
        ctx.scale(-1, 1);
        try { ctx.drawImage(src, 0, 0, rw, rh); } catch { /* not ready */ }
        ctx.restore();
        ctx.fillStyle = 'rgba(4,8,14,0.28)';
        ctx.fillRect(rx, ry, rw, rh);
      }
    } else {
      const g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h / 2, w * 0.6);
      g.addColorStop(0, '#111c2b');
      g.addColorStop(1, '#05080d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // The placeholder only while no pose frames arrive (QA r5: it sat over the tracked skeleton).
      if (cv.dataset.preview !== 'pip' && !(state.skeleton && performance.now() - state.skeletonAt < 1500)) {
        ctx.fillStyle = 'rgba(244,239,228,0.55)';
        ctx.font = `600 ${Math.round(h * 0.05)}px 'Barlow Semi Condensed', sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('No camera yet', w / 2, h / 2);
      }
    }
    const frame = state.skeleton;
    const showSkel = cv.dataset.preview !== 'pip' || state.settings.skeleton;
    if (frame && showSkel && frame.people && frame.people[0] && performance.now() - state.skeletonAt < 600) {
      ctx.save();
      ctx.translate(rx, ry);
      drawSkeleton(ctx, frame.people[0].landmarks, rw, rh, { mirror: true, scale: cv.dataset.preview === 'pip' ? 0.7 : 1.15 });
      ctx.restore();
    }
  }

  // ---- Cursor visual --------------------------------------------------------------
  function setCursor(s = {}) {
    const vis = !!s.visible;
    cursorEl.hidden = !vis;
    if (vis) {
      cursorEl.style.transform = `translate3d(${Math.round(s.x)}px, ${Math.round(s.y)}px, 0)`;
      const p = clamp(s.progress || 0, 0, 1);
      cursorEl.querySelector('.ring').style.strokeDashoffset = String(RING_C * (1 - p));
      cursorEl.classList.toggle('on-target', !!s.target || p > 0);
      if (s.clicked && !reducedMotion()) {
        cursorEl.classList.remove('clicked');
        void cursorEl.offsetWidth;
        cursorEl.classList.add('clicked');
      }
      root.dataset.input = 'hand';
    }
    const pp = clamp(s.pauseProgress || 0, 0, 1);
    pauseHoldEl.hidden = !(pp > 0.02);
    if (pp > 0.02) pauseHoldEl.querySelector('.fg').style.strokeDashoffset = String(HOLD_C * (1 - pp));
  }

  // ---- Frame loop (previews, calibration timers) ------------------------------------
  let rafId = 0;
  let lastFrame = 0;
  let lastDraw = 0;
  function needLoop() {
    return state.screen === 'calibrate' || state.screen === 'camera' || state.screen === 'play' || (state.screen === 'pause' && (state.settings.pip || state.pipAuto));
  }
  function ensureLoop() {
    if (!rafId && needLoop()) {
      lastFrame = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  }
  function loop(now) {
    rafId = 0;
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (state.screen === 'calibrate' && !state.calibFactory) calUpdate(dt);
    else if (state.screen === 'calibrate' && mounted && mounted.update) mounted.update(dt);
    // Previews at ~30 fps keep the main thread free for tracking and rendering.
    if (now - lastDraw > 32) {
      lastDraw = now;
      root.querySelectorAll('canvas[data-preview]').forEach((cv) => {
        if (isVisible(cv)) drawPreview(cv);
      });
      if (state.screen === 'play') syncTracking(now);
      const tag = layerHud.querySelector('.pip .track-dot');
      if (tag) {
        const live = state.skeleton && now - state.skeletonAt < 600;
        tag.dataset.state = live ? 'ok' : state.preview ? 'warn' : 'off';
        setText(layerHud.querySelector('.pip-text'), live ? 'Tracking' : state.preview ? 'No body found' : 'Camera off');
      }
    }
    // Clean HUD: the feedback line (hold while the ball comes) and the play-region guard follow every frame.
    if (state.screen === 'play') {
      renderFeed();
      guardRegion();
    }
    if (needLoop()) rafId = requestAnimationFrame(loop);
  }

  // ---- Resize & fonts -----------------------------------------------------------------
  const onResize = () => {
    updatePreviewSize();
    if (mounted && mounted.redraw) mounted.redraw();
  };
  window.addEventListener('resize', onResize);
  if (document.fonts && document.fonts.ready) {
    Promise.all([
      document.fonts.load("800 20px 'Big Shoulders Display'"),
      document.fonts.load("600 20px 'Barlow Semi Condensed'"),
      document.fonts.load("700 20px 'Barlow Semi Condensed'"),
    ]).catch(() => {}).then(() => { if (mounted && mounted.redraw) mounted.redraw(); });
  }

  const api = {
    show,
    hud,
    shotCard,
    banner,
    toast,
    results,
    setLoading,
    setCameraPreview,
    setSkeleton,
    setCursor,
    setTitleHandHint,
    setInstall,
    updateReady,
    calibration,
    settings,
    ballIndicator,
    missCard,
    timingCue,
    // Round 4: arcade / career presentation.
    partnerCall,
    /**
     * Round 6: live-play state for the clean HUD (app/wiring.js): { incoming(): the ball is coming to
     * the player (the feedback line waits), live(): a ball is live (the play-region guard is on) } or null.
     */
    bindPlay(b) {
      playBinding = b && typeof b === 'object' ? b : null;
      renderFeed();
      guardRegion();
    },
    /** Round 6: the feedback line's current message (tests / screenshots), or null. */
    get feedLine() {
      const el = layerHud.querySelector('.hud-feed');
      if (!el || el.hidden) return null;
      const pw = el.querySelector('.hf-pow');
      return { text: el.querySelector('.hf-text').textContent, tags: Array.from(el.querySelectorAll('.hf-tag')).map((t) => t.textContent), sub: el.querySelector('.hf-sub').textContent, kind: el.dataset.kind, power: pw && !pw.hidden ? pw.querySelectorAll('i.on').length : null };
    },
    get hudMode() { return hudMode(); },
    /**
     * Round 6: screen rects (0..1, y down) of the visible play-HUD blocks — the clean bar's corner
     * groups and feedback line included — for the 3D zone-label layout (effects.setLabelOccluders).
     */
    hudRects() {
      const W = window.innerWidth || 1, H = window.innerHeight || 1;
      const out = [];
      if (layerHud.hidden) return out;
      for (const el of layerHud.querySelectorAll('.hb-left, .hb-right, .hud-feed, .hud-tl > *, .hud-tr > *, .shotcard, .hud-prompt, .hud-timing, .hud-clock, .hud-partner')) {
        if (el.hidden || el.closest('[hidden]') || el.classList.contains('in-play-region')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        out.push([r.left / W, r.top / H, r.right / W, r.bottom / H]);
      }
      return out;
    },
    achievement,
    perfect,
    streak,
    callout,
    /**
     * Calibration hook: an external calibration screen (e.g. src/ui/calibrate.js) replaces the
     * built-in one. factory(data, ctx) -> { el, mount?, unmount?, redraw?, onControl? }; ctx gives
     * { settings, changeSetting(key, value), goto(screen, data), back(), finish(), call(handler, ...args),
     * toast(text), status() (last ui.calibration() status) }. Pass null to restore the built-in screen.
     */
    setCalibrationScreen(factory) {
      state.calibFactory = typeof factory === 'function' ? factory : null;
    },
    /** Registers (or replaces) any screen renderer: render(data, ctx) -> { el, mount?, unmount?, redraw?, onControl? }. */
    registerScreen(name, render) {
      if (typeof render !== 'function') return;
      RENDER[name] = (data) => render(data, screenCtx());
    },
    copyDiagnostics,
    get diagnosticsText() { return state.lastDiagnostics || null; },
    get screen() { return state.screen; },
    get currentSettings() { return { ...state.settings, volumes: { ...state.settings.volumes } }; },
    focusDefault() { focusEl(defaultFocus()); },
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('resize', onResize);
      root.innerHTML = '';
    },
  };
  // Test / audit hook (dev pages, tools): the UI API on its root element.
  root.viboraUi = api;
  return api;
}
