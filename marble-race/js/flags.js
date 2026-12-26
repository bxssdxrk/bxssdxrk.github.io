// Country flags (owner: E). The CURRENT official flags from Wikimedia Commons ("Flag of <country>.svg", public
// domain / free), at their real proportions and colors, svgo-optimized into /flags/world/<code>.svg and precached by
// sw.js for offline play. No CDN, no emoji. Each flag is framed for a round marble (FRAME below).
//
// export COUNTRIES: [{ code, name, trail }]          // trail = the flag's main color
// export paintFlag(ctx, code, x, y, w, h)              // draw the flag into a rect (caller clips to a circle)
// export loadCountryFlags(), loadStateFlags()          // decode the images; await before drawing flags into DOM canvases
// Extras: countryByCode(code), flagEmoji(code), hasFlag(code), drawFlagVector(ctx, code, x, y, w, h), flagsRev()
//
// Every flag code is painted by a painter (g, w, h) in the FLAGS table: countries ('JP'), months ('M01'..'M12',
// months.js) and US states ('US-TX', states.js). The design covers the centered circle of radius ≈ min(w,h)/2.08.
// Images are vectors, so a painter rasterizes at whatever pixel size it is asked for; paintFlag caches one bitmap
// per (code, device-pixel size bucket), so after the first call it is a single drawImage.

import { MONTH_PAINTERS } from './months.js';
import { STATE_PAINTERS, onStatesLoaded, loadStateFlags } from './states.js';

export { loadStateFlags };

export const COUNTRIES = [
  { code: 'JP', name: 'Japan', trail: '#e60026' },
  { code: 'PH', name: 'Philippines', trail: '#0038a8' },
  { code: 'BR', name: 'Brazil', trail: '#009c3b' },
  { code: 'US', name: 'USA', trail: '#b22234' },
  { code: 'CN', name: 'China', trail: '#de2910' },
  { code: 'SE', name: 'Sweden', trail: '#006aa7' },
  { code: 'DE', name: 'Germany', trail: '#dd0000' },
  { code: 'FR', name: 'France', trail: '#0055a4' },
  { code: 'IT', name: 'Italy', trail: '#009246' },
  { code: 'GB', name: 'United Kingdom', trail: '#012169' },
  { code: 'KR', name: 'South Korea', trail: '#cd2e3a' },
  { code: 'IN', name: 'India', trail: '#ff9933' },
  { code: 'CA', name: 'Canada', trail: '#d52b1e' },
  { code: 'MX', name: 'Mexico', trail: '#006847' },
  { code: 'AR', name: 'Argentina', trail: '#74acdf' },
  { code: 'ES', name: 'Spain', trail: '#f1bf00' },
  { code: 'PT', name: 'Portugal', trail: '#da291c' },
  { code: 'NL', name: 'Netherlands', trail: '#ff7f00' },
  { code: 'BE', name: 'Belgium', trail: '#fdda24' },
  { code: 'CH', name: 'Switzerland', trail: '#da291c' },
  { code: 'AT', name: 'Austria', trail: '#ed2939' },
  { code: 'PL', name: 'Poland', trail: '#dc143c' },
  { code: 'UA', name: 'Ukraine', trail: '#0057b7' },
  { code: 'RU', name: 'Russia', trail: '#0039a6' },
  { code: 'NO', name: 'Norway', trail: '#ba0c2f' },
  { code: 'DK', name: 'Denmark', trail: '#c8102e' },
  { code: 'FI', name: 'Finland', trail: '#002f6c' },
  { code: 'IS', name: 'Iceland', trail: '#02529c' },
  { code: 'IE', name: 'Ireland', trail: '#169b62' },
  { code: 'GR', name: 'Greece', trail: '#0d5eaf' },
  { code: 'TR', name: 'Türkiye', trail: '#e30a17' },
  { code: 'EG', name: 'Egypt', trail: '#ce1126' },
  { code: 'ZA', name: 'South Africa', trail: '#007749' },
  { code: 'NG', name: 'Nigeria', trail: '#008751' },
  { code: 'KE', name: 'Kenya', trail: '#006600' },
  { code: 'GH', name: 'Ghana', trail: '#fcd116' },
  { code: 'MA', name: 'Morocco', trail: '#c1272d' },
  { code: 'SA', name: 'Saudi Arabia', trail: '#006c35' },
  { code: 'IL', name: 'Israel', trail: '#0038b8' },
  { code: 'AU', name: 'Australia', trail: '#00247d' },
  { code: 'NZ', name: 'New Zealand', trail: '#1a3a8f' },
  { code: 'ID', name: 'Indonesia', trail: '#ce1126' },
  { code: 'TH', name: 'Thailand', trail: '#2d2a8a' },
  { code: 'VN', name: 'Vietnam', trail: '#da251d' },
  { code: 'MY', name: 'Malaysia', trail: '#cc0001' },
  { code: 'SG', name: 'Singapore', trail: '#ef3340' },
  { code: 'PK', name: 'Pakistan', trail: '#01411c' },
  { code: 'BD', name: 'Bangladesh', trail: '#006a4e' },
  { code: 'CL', name: 'Chile', trail: '#d52b1e' },
  { code: 'CO', name: 'Colombia', trail: '#fcd116' },
  { code: 'PE', name: 'Peru', trail: '#d91023' },
  { code: 'UY', name: 'Uruguay', trail: '#5b8fd8' },
  { code: 'JM', name: 'Jamaica', trail: '#009b3a' },
  { code: 'CU', name: 'Cuba', trail: '#002a8f' },
  { code: 'HR', name: 'Croatia', trail: '#171796' },
  { code: 'CZ', name: 'Czechia', trail: '#11457e' },
  { code: 'HU', name: 'Hungary', trail: '#436f4d' },
  { code: 'RO', name: 'Romania', trail: '#002b7f' },
  { code: 'QA', name: 'Qatar', trail: '#8a1538' },
  { code: 'AE', name: 'UAE', trail: '#00732f' },
  { code: 'CR', name: 'Costa Rica', trail: '#002b7f' },
  { code: 'ET', name: 'Ethiopia', trail: '#078930' },
  { code: 'SN', name: 'Senegal', trail: '#00853f' },
  { code: 'CM', name: 'Cameroon', trail: '#007a5e' },
  { code: 'CI', name: 'Côte d\'Ivoire', trail: '#f77f00' },
  { code: 'EE', name: 'Estonia', trail: '#0072ce' },
  { code: 'LT', name: 'Lithuania', trail: '#fdb913' },
  { code: 'TN', name: 'Tunisia', trail: '#e70013' },
  { code: 'DZ', name: 'Algeria', trail: '#006233' },
  { code: 'BG', name: 'Bulgaria', trail: '#00966e' },
  { code: 'KZ', name: 'Kazakhstan', trail: '#00afca' },
  { code: 'GE', name: 'Georgia', trail: '#ff0000' },
  { code: 'TT', name: 'Trinidad & Tobago', trail: '#da1a35' },
  { code: 'PA', name: 'Panama', trail: '#005293' },
];

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
export function countryByCode(code) { return BY_CODE.get(String(code || '').toUpperCase()) || null; }
export function hasFlag(code) { return FLAGS[String(code || '').toUpperCase()] !== undefined; }

/** Regional-indicator flag emoji for a 2-letter code ('JP' -> 🇯🇵). */
export function flagEmoji(code) {
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return '🏳️';
  return String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65, 0x1f1e6 + c.charCodeAt(1) - 65);
}

// ------------------------------------------------------------------------------------ country images
const IMGS = new Map();     // code -> decoded HTMLImageElement (SVG)
let countriesLoading = null;
let countriesReady = false;
const countryListeners = new Set();

/** Decode every country flag SVG. Resolves when all are in (a failed one keeps the color fallback). */
export function loadCountryFlags() {
  if (countriesLoading) return countriesLoading;
  if (typeof Image === 'undefined') return (countriesLoading = Promise.resolve());
  const base = new URL('../flags/world/', import.meta.url);
  countriesLoading = Promise.all(COUNTRIES.map((c) => new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const done = () => { IMGS.set(c.code, img); resolve(); };
      if (img.decode) img.decode().then(done, done); else done();
    };
    let tries = 0;
    img.onerror = () => { if (++tries <= 2) setTimeout(() => { img.src = img.src.split('?')[0] + '?r=' + tries; }, 250 * tries); else resolve(); };
    img.src = new URL(c.code.toLowerCase() + '.svg', base).href;
  }))).then(() => {
    countriesReady = true;
    for (const fn of countryListeners) { try { fn(); } catch (e) { /* ignore */ } }
  });
  return countriesLoading;
}
export function countryFlagsReady() { return countriesReady; }

// How each flag sits on a round marble. Flags keep their real proportions; by default the flag's height
// fills the marble and its middle shows. fx = which point of the width to center (0 = hoist, 1 = fly;
// clamped so the marble stays covered). zoom < 1 shrinks the flag so a wide emblem fits, and bg fills
// the bands above/below (only used where the flag's top and bottom edges are that one color).
const FRAME = {
  US: { fx: 0 }, CL: { fx: 0 }, MY: { fx: 0 }, GR: { fx: 0 }, UY: { fx: 0.1 }, CN: { fx: 0.1 },
  CU: { fx: 0.12 }, CZ: { fx: 0.2 }, PH: { fx: 0.16 }, QA: { fx: 0.36 }, AE: { fx: 0.25 },
  PK: { fx: 0.62 }, TR: { fx: 0.4 }, SE: { fx: 0.42 }, NO: { fx: 0.4 }, DK: { fx: 0.4 }, FI: { fx: 0.42 },
  IS: { fx: 0.4 }, ZA: { fx: 0.4 },
  // wide emblems / stars: shrink to fit, fill above and below with the field color
  SA: { zoom: 0.7, bg: '#005430' },
  KZ: { zoom: 0.66, fx: 0.36, bg: '#00abc2' },
  AU: { zoom: 0.8, fx: 0.42, bg: '#00008b' },
  NZ: { zoom: 0.66, fx: 0.48, bg: '#012169' },
  // 2:1 vertical tricolors: shrink to show all three bands; the bands simply continue above and below
  IE: { zoom: 0.75, bg: 'stretch' }, NG: { zoom: 0.75, bg: 'stretch' },
};

/** A country painter: the official flag at its real proportions, framed for the marble (see FRAME). */
function countryPainter(c) {
  const fr = FRAME[c.code] || {};
  return (g, w, h) => {
    const img = IMGS.get(c.code);
    g.fillStyle = (img && fr.bg && fr.bg !== 'stretch' && fr.bg) || c.trail;
    g.fillRect(0, 0, w, h);
    if (!img) return;
    const R = Math.min(w, h) / 2.08;                       // the marble circle, centered in the rect
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const dh = Math.min(w, h) * (fr.zoom || 1);
    const dw = dh * (iw / ih);
    const fx = fr.fx == null ? 0.5 : fr.fx;
    const x = Math.min(w / 2 - R, Math.max(w / 2 + R - dw, w / 2 - fx * dw));
    if (fr.bg === 'stretch') g.drawImage(img, x, 0, dw, h);   // vertical bands continue (no distortion of bands)
    g.drawImage(img, x, (h - dh) / 2, dw, dh);
  };
}

const FLAGS = {};
for (const c of COUNTRIES) FLAGS[c.code] = countryPainter(c);
Object.assign(FLAGS, MONTH_PAINTERS, STATE_PAINTERS);

/** Unknown code: a plain neutral disc color. */
function fallback(g, w, h) {
  g.fillStyle = '#8a9bb0';
  g.fillRect(0, 0, w, h);
}

/** Draw the flag (no cache). */
export function drawFlagVector(ctx, code, x, y, w, h) {
  const c = String(code || '').toUpperCase();
  const fn = FLAGS[c];
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  try {
    if (fn) fn(ctx, w, h); else fallback(ctx, w, h);
  } catch (e) {
    fallback(ctx, w, h);
  }
  ctx.restore();
}

// ------------------------------------------------------------------------------------ cache
const cache = new Map();
const MAX_CACHE = 300;
// Bumps when flag images finish loading (countries, US states): cached bitmaps painted before that used
// the color fallback, so the cache is dropped and juice.js rebuilds its sprites (flagsRev is in its key).
let rev = 0;
export function flagsRev() { return rev; }
const bump = () => { cache.clear(); rev++; };
onStatesLoaded(bump);
countryListeners.add(bump);
// Countries are the default look: start decoding right away (local files, ~390 KB).
if (typeof window !== 'undefined') loadCountryFlags();
const hasDOM = typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined';
function bucket(px) {
  px = Math.max(8, Math.min(1024, px));
  if (px <= 64) return Math.ceil(px / 8) * 8;
  if (px <= 160) return Math.ceil(px / 16) * 16;
  return Math.ceil(px / 32) * 32;
}
function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    return cv;
  }
  return new OffscreenCanvas(w, h);
}
/** Cached offscreen canvas of the flag at a pixel size (extra export). */
export function flagCanvas(code, pw, ph) {
  const c = String(code || '').toUpperCase();
  const key = c + ':' + pw + 'x' + ph;
  let cv = cache.get(key);
  if (cv) return cv;
  if (!hasDOM) return null;
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cv = makeCanvas(pw, ph);
  const g = cv.getContext('2d');
  drawFlagVector(g, c, 0, 0, pw, ph);
  cache.set(key, cv);
  return cv;
}

/**
 * paintFlag(ctx, code, x, y, w, h): draw the flag into the rect (caller clips to a circle).
 * Uses a cached bitmap sized to the current transform, so repeated calls are one drawImage.
 */
export function paintFlag(ctx, code, x, y, w, h) {
  if (!(w > 0 && h > 0)) return;
  let s = 1;
  try {
    const m = ctx.getTransform();
    s = Math.hypot(m.a, m.b) || 1;
  } catch (e) { /* old browsers: no getTransform */ }
  const pw = bucket(w * s), ph = bucket(h * s);
  const cv = flagCanvas(code, pw, ph);
  if (cv) ctx.drawImage(cv, x, y, w, h);
  else drawFlagVector(ctx, code, x, y, w, h);
}
