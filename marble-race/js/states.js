// states.js — the "US States" marble look: 50 marbles, one per state, each wearing its real flag.
//
// Flags are the SAME verified set as the liam-states game (~/Desktop/Projects/liam-states/dev/flags-check: current
// Wikimedia Commons "Flag of <State>.svg" files, checked by hand 2026-12-19), rendered by Wikimedia's own renderer at
// 640 px tall, true aspect ratio (no stretching; Ohio keeps its transparent swallowtail), WebP base64 text in flags/us/<abbr>.webp.b64.txt (adapted for text-only GitHub push)
// (~1.5 MB total, crisp up to the winner-screen size), precached by sw.js for offline play.
// Many state flags are "seal on blue", which reads as a plain blue blob at marble size, so every state
// marble also gets its 2-letter code (CA, TX, NY…) as a small bold badge.
//
// Codes are 'US-XX'. They are registered in flags.js's table, so anything that paints a flag
// (juice marbles, race labels, UI flag balls) paints a state for those codes.
//
// export STATES: [{ code, abbr, name, trail, region }]
// export STATE_PAINTERS: { [code]: (g, w, h) => void }
// export loadStateFlags(): Promise   // decode all 50 images; call (and await) before showing state marbles
// export statesReady(), onStatesLoaded(fn), isStateCode(code), stateByCode(code)
// export REGIONS, stateTeams(teamCount), STATE_TEAM_COUNTS

const INK = '#1d2b53';

// region: 0 Northeast, 1 Midwest, 2 South, 3 West (US Census regions)
const RAW = [
  ['AL', 'Alabama', '#b10021', 2], ['AK', 'Alaska', '#0f204b', 3], ['AZ', 'Arizona', '#bf0a30', 3],
  ['AR', 'Arkansas', '#bf0a30', 2], ['CA', 'California', '#b8862f', 3], ['CO', 'Colorado', '#002868', 3],
  ['CT', 'Connecticut', '#0c2d83', 0], ['DE', 'Delaware', '#669ca4', 2], ['FL', 'Florida', '#c60013', 2],
  ['GA', 'Georgia', '#b50027', 2], ['HI', 'Hawaii', '#c9112e', 3], ['ID', 'Idaho', '#003776', 3],
  ['IL', 'Illinois', '#8a9ba8', 1], ['IN', 'Indiana', '#000f5d', 1], ['IA', 'Iowa', '#0a1f62', 1],
  ['KS', 'Kansas', '#002569', 1], ['KY', 'Kentucky', '#000066', 2], ['LA', 'Louisiana', '#01447b', 2],
  ['ME', 'Maine', '#002664', 0], ['MD', 'Maryland', '#dfa208', 2], ['MA', 'Massachusetts', '#1e2a55', 0],
  ['MI', 'Michigan', '#00287e', 1], ['MN', 'Minnesota', '#52c9e8', 1], ['MS', 'Mississippi', '#ba0c2f', 2],
  ['MO', 'Missouri', '#002768', 1], ['MT', 'Montana', '#002a86', 3], ['NE', 'Nebraska', '#002a86', 1],
  ['NV', 'Nevada', '#0033ab', 3], ['NH', 'New Hampshire', '#002a86', 0], ['NJ', 'New Jersey', '#ffca66', 0],
  ['NM', 'New Mexico', '#ffc400', 3], ['NY', 'New York', '#002d72', 0], ['NC', 'North Carolina', '#bf0a30', 2],
  ['ND', 'North Dakota', '#003a70', 1], ['OH', 'Ohio', '#c3133e', 1], ['OK', 'Oklahoma', '#0073cf', 2],
  ['OR', 'Oregon', '#01017f', 3], ['PA', 'Pennsylvania', '#0a3161', 0], ['RI', 'Rhode Island', '#dec150', 0],
  ['SC', 'South Carolina', '#041e42', 2], ['SD', 'South Dakota', '#0074a8', 1], ['TN', 'Tennessee', '#cc0000', 2],
  ['TX', 'Texas', '#bf0d3e', 2], ['UT', 'Utah', '#89060e', 3], ['VT', 'Vermont', '#003366', 0],
  ['VA', 'Virginia', '#00297b', 2], ['WA', 'Washington', '#008457', 3], ['WV', 'West Virginia', '#1a2d59', 2],
  ['WI', 'Wisconsin', '#002986', 1], ['WY', 'Wyoming', '#002868', 3],
];

export const STATES = RAW.map(([abbr, name, trail, region]) => ({ code: 'US-' + abbr, abbr, name, trail, region }));
const BY_CODE = new Map(STATES.map((s) => [s.code, s]));
export function isStateCode(code) { return BY_CODE.has(String(code || '').toUpperCase()); }
export function stateByCode(code) { return BY_CODE.get(String(code || '').toUpperCase()) || null; }

// ---------------------------------------------------------------- images
const IMGS = new Map();     // code -> HTMLImageElement (decoded)
let loading = null;
const listeners = new Set();
let ready = false;

/** Resolves when every state flag image is decoded (failures resolve too and use the fallback). */
export function loadStateFlags() {
  if (loading) return loading;
  if (typeof Image === 'undefined') return (loading = Promise.resolve());
  const base = new URL('../flags/us/', import.meta.url);
  loading = Promise.all(STATES.map((s) => new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const done = () => { IMGS.set(s.code, img); resolve(); };
      if (img.decode) img.decode().then(done, done); else done();
    };
    let tries = 0;
    const fail = () => { if (++tries <= 2) setTimeout(load, 250 * tries); else resolve(); };
    img.onerror = fail;
    function load() {
      // Adapted for bxssdxrk.github.io/marble-race: push is UTF-8 text only, so WebP ships as base64 text.
      fetch(new URL(s.abbr.toLowerCase() + '.webp.b64.txt', base).href)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then((t) => { img.src = 'data:image/webp;base64,' + t.replace(/\s+/g, ''); })
        .catch(fail);
    }
    load();
  }))).then(() => {
    ready = true;
    for (const fn of listeners) { try { fn(); } catch (e) { /* ignore */ } }
  });
  return loading;
}
export function statesReady() { return ready; }
/** Called once all images are in (flags.js uses it to drop cached bitmaps painted with the fallback). */
export function onStatesLoaded(fn) { listeners.add(fn); if (ready) fn(); }

// ---------------------------------------------------------------- painting
function badge(g, w, h, abbr) {
  const R = Math.min(w, h) / 2.08;
  const cx = w / 2, cy = h / 2 + R * 0.5;
  const bh = R * 0.44, bw = R * 0.84;
  const x = cx - bw / 2, y = cy - bh / 2, r = bh / 2;
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + bw - r, y);
  g.arc(x + bw - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  g.lineTo(x + r, y + bh);
  g.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5);
  g.closePath();
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = Math.max(1, R * 0.06);
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = INK;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${Math.round(bh * 0.78 * 100) / 100}px 'Lilita One', 'Nunito', system-ui, sans-serif`;
  g.fillText(abbr, cx, cy + bh * 0.04);
}

// Horizontal point of the flag to center on the marble (0 = hoist, 1 = fly); default 0.5.
const FOCUS = { TX: 0.3, NC: 0.3, GA: 0.33, AK: 0.4, NV: 0.25 };

function painter(s) {
  return (g, w, h) => {
    const img = IMGS.get(s.code);
    if (img) {
      // keep the flag's real proportions (Hawaii 1:2, Ohio's burgee…): cover the rect, centered
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * k, dh = img.naturalHeight * k;
      g.fillStyle = s.trail;
      g.fillRect(0, 0, w, h);
      // Marbles show a centered circle; flags whose emblem sits at the hoist (Texas star, NC, Georgia)
      // slide over so the emblem is on the marble, while the circle stays fully covered.
      const R = Math.min(w, h) / 2.08;
      const fx = FOCUS[s.abbr] == null ? 0.5 : FOCUS[s.abbr];
      const x = Math.min(w / 2 - R, Math.max(w / 2 + R - dw, w / 2 - fx * dw));
      g.drawImage(img, x, (h - dh) / 2, dw, dh);
    } else {
      // not decoded yet: the state's main color with a soft gradient
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, s.trail);
      gr.addColorStop(1, INK);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    }
    badge(g, w, h, s.abbr);
  };
}

export const STATE_PAINTERS = Object.fromEntries(STATES.map((s) => [s.code, painter(s)]));

// ---------------------------------------------------------------- teams
export const REGIONS = [
  { name: 'Northeast', color: '#3d8bff' },
  { name: 'Midwest', color: '#3ccf4e' },
  { name: 'South', color: '#ff4f5e' },
  { name: 'West', color: '#ff9a1f' },
];
/** 50 states: 2 (East / West, 25 each), 4 (the census regions, uneven), 5 (×10) or 10 (×5). */
export const STATE_TEAM_COUNTS = [2, 4, 5, 10];
const TEN_COLORS = [
  ['Red', '#ff4f5e'], ['Blue', '#3d8bff'], ['Green', '#3ccf4e'], ['Yellow', '#ffd23f'], ['Purple', '#a259ff'],
  ['Orange', '#ff9a1f'], ['Pink', '#ff6ec7'], ['Teal', '#2ad4d4'], ['Brown', '#a0582d'], ['Gray', '#8a9bb0'],
];

/** Teams for the US States look: [{ name, color, states: [index into STATES…] }]. */
export function stateTeams(teamCount) {
  const k = STATE_TEAM_COUNTS.includes(teamCount) ? teamCount : 4;
  const idx = STATES.map((_, i) => i);
  if (k === 4) return REGIONS.map((r, ri) => ({ ...r, states: idx.filter((i) => STATES[i].region === ri) }));
  if (k === 2) {
    // East = Northeast + South (25), West = Midwest + West (25)
    return [
      { name: 'East', color: '#3d8bff', states: idx.filter((i) => STATES[i].region === 0 || STATES[i].region === 2) },
      { name: 'West', color: '#ff9a1f', states: idx.filter((i) => STATES[i].region === 1 || STATES[i].region === 3) },
    ];
  }
  // 5 or 10: alphabetical slices, named by color
  const size = STATES.length / k;
  return Array.from({ length: k }, (_, t) => ({
    name: TEN_COLORS[t][0] + ' Team', color: TEN_COLORS[t][1],
    states: idx.slice(t * size, (t + 1) * size),
  }));
}

