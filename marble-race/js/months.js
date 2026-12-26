// months.js — the "Months" marble look: 12 marbles, one per month, each with its own festive
// design drawn with canvas shapes (no images, no emoji). Pure: no DOM at import time.
//
// Month marbles reuse the flag pipeline: their codes ('M01'..'M12') are registered in flags.js,
// so juice.drawMarble, the race focus label and every flag ball in the UI paint them like a flag
// (the design fills the whole sphere, plus the usual gloss and a long trail in the month's color).
//
// export MONTHS: [{ code, name, short, color, trail, season }]
// export MONTH_PAINTERS: { [code]: (g, w, h) => void }   // draw into the rect (0,0,w,h); the visible
//                                                       // circle is centered, radius ≈ min(w,h)/2.08
// export isMonthCode(code), monthByCode(code)
// export SEASONS, monthTeams(teamCount), MONTH_TEAM_COUNTS

const TAU = Math.PI * 2;
const INK = '#1d2b53';

export const MONTHS = [
  { code: 'M01', name: 'January',   short: 'JAN', color: '#1c2a6e', trail: '#5b6cff', season: 0 },
  { code: 'M02', name: 'February',  short: 'FEB', color: '#ffc2dc', trail: '#ff3d7f', season: 0 },
  { code: 'M03', name: 'March',     short: 'MAR', color: '#a8ef7e', trail: '#22b04a', season: 1 },
  { code: 'M04', name: 'April',     short: 'APR', color: '#9fdcff', trail: '#7cc8ff', season: 1 },
  { code: 'M05', name: 'May',       short: 'MAY', color: '#7fe0a0', trail: '#a76bff', season: 1 },
  { code: 'M06', name: 'June',      short: 'JUN', color: '#5cc8ff', trail: '#ffc61a', season: 2 },
  { code: 'M07', name: 'July',      short: 'JUL', color: '#1fd6f0', trail: '#12c6e6', season: 2 },
  { code: 'M08', name: 'August',    short: 'AUG', color: '#ff4d5e', trail: '#ff5f6d', season: 2 },
  { code: 'M09', name: 'September', short: 'SEP', color: '#ffcc4d', trail: '#d9541f', season: 3 },
  { code: 'M10', name: 'October',   short: 'OCT', color: '#3b1f5c', trail: '#ff8a1f', season: 3 },
  { code: 'M11', name: 'November',  short: 'NOV', color: '#f4c27a', trail: '#9a5b2b', season: 3 },
  { code: 'M12', name: 'December',  short: 'DEC', color: '#d81f3a', trail: '#1d9a4a', season: 0 },
];

const BY_CODE = new Map(MONTHS.map((m) => [m.code, m]));
export function isMonthCode(code) { return BY_CODE.has(String(code || '').toUpperCase()); }
export function monthByCode(code) { return BY_CODE.get(String(code || '').toUpperCase()) || null; }

// ---------------------------------------------------------------- teams
export const SEASONS = [
  { name: 'Winter', color: '#3d8bff', months: [11, 0, 1] },  // Dec, Jan, Feb
  { name: 'Spring', color: '#3ccf4e', months: [2, 3, 4] },   // Mar, Apr, May
  { name: 'Summer', color: '#ffc61a', months: [5, 6, 7] },   // Jun, Jul, Aug
  { name: 'Autumn', color: '#ff8a1f', months: [8, 9, 10] },  // Sep, Oct, Nov
];
/** 12 months split evenly: only these team counts work. */
export const MONTH_TEAM_COUNTS = [2, 3, 4, 6];

const SPLIT_COLORS = ['#ff4f5e', '#3d8bff', '#3ccf4e', '#ffc61a', '#a259ff', '#ff9a1f'];
/**
 * Teams for the Months look: [{ name, color, months: [monthIndex…] }].
 * 4 = the seasons; 2 = cold / warm half; 3 = thirds of the year; 6 = pairs.
 */
export function monthTeams(teamCount) {
  const k = MONTH_TEAM_COUNTS.includes(teamCount) ? teamCount : 4;
  if (k === 4) return SEASONS.map((s) => ({ ...s, months: s.months.slice() }));
  if (k === 2) {
    return [
      { name: 'Cold Months', color: '#3d8bff', months: [9, 10, 11, 0, 1, 2] },  // Oct–Mar
      { name: 'Warm Months', color: '#ff9a1f', months: [3, 4, 5, 6, 7, 8] },    // Apr–Sep
    ];
  }
  const size = 12 / k;
  const out = [];
  for (let t = 0; t < k; t++) {
    const months = [];
    for (let i = 0; i < size; i++) months.push(t * size + i);
    const a = MONTHS[months[0]].short, b = MONTHS[months[months.length - 1]].short;
    const cap = (s) => s[0] + s.slice(1).toLowerCase();
    out.push({ name: size === 2 ? `${cap(a)} & ${cap(b)}` : `${cap(a)}–${cap(b)}`, color: SPLIT_COLORS[t % SPLIT_COLORS.length], months });
  }
  return out;
}

// ---------------------------------------------------------------- drawing helpers
function frame(w, h) {
  const R = Math.min(w, h) / 2.08;
  return { cx: w / 2, cy: h / 2, R };
}
function bg(g, w, h, inner, outer) {
  const { cx, cy, R } = frame(w, h);
  const gr = g.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.1, cx, cy, Math.max(w, h) * 0.6);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}
function circle(g, x, y, r, fill, stroke, lw) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
}
function heartPath(g, x, y, s) {
  // heart centered at (x, y), about 2s wide
  g.beginPath();
  g.moveTo(x, y + s * 0.95);
  g.bezierCurveTo(x - s * 1.25, y + s * 0.1, x - s * 1.05, y - s * 1.05, x, y - s * 0.4);
  g.bezierCurveTo(x + s * 1.05, y - s * 1.05, x + s * 1.25, y + s * 0.1, x, y + s * 0.95);
  g.closePath();
}
function sparkle(g, x, y, s, fill) {
  // 4-point star
  g.beginPath();
  g.moveTo(x, y - s);
  g.quadraticCurveTo(x, y, x + s, y);
  g.quadraticCurveTo(x, y, x, y + s);
  g.quadraticCurveTo(x, y, x - s, y);
  g.quadraticCurveTo(x, y, x, y - s);
  g.fillStyle = fill;
  g.fill();
}
function star5(g, x, y, r, fill, stroke, lw) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
}
function snowflake(g, x, y, s, color, lw) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    const dx = Math.cos(a) * s, dy = Math.sin(a) * s;
    g.beginPath();
    g.moveTo(x - dx, y - dy);
    g.lineTo(x + dx, y + dy);
    g.stroke();
  }
}
function burst(g, x, y, r, rays, color, lw) {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU + 0.2;
    const c = Math.cos(a), s = Math.sin(a);
    g.beginPath();
    g.moveTo(x + c * r * 0.28, y + s * r * 0.28);
    g.lineTo(x + c * r * 0.82, y + s * r * 0.82);
    g.stroke();
    g.beginPath();
    g.arc(x + c * r, y + s * r, lw * 0.85, 0, TAU);
    g.fill();
  }
}

// ---------------------------------------------------------------- the 12 designs
const P = {};

// January: New Year fireworks over a night sky
P.M01 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#33449c', '#0f1747');
  burst(g, cx - R * 0.12, cy - R * 0.1, R * 0.62, 12, '#ffd23f', R * 0.085);
  burst(g, cx + R * 0.48, cy + R * 0.42, R * 0.3, 8, '#ff6fb5', R * 0.06);
  burst(g, cx - R * 0.52, cy + R * 0.5, R * 0.22, 7, '#7cf5ff', R * 0.05);
  circle(g, cx - R * 0.12, cy - R * 0.1, R * 0.11, '#fff6c2');
  sparkle(g, cx + R * 0.5, cy - R * 0.5, R * 0.14, '#ffffff');
  sparkle(g, cx - R * 0.62, cy - R * 0.42, R * 0.09, '#ffffff');
};

// February: Valentine hearts
P.M02 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#ffe0ee', '#ff9cc6');
  heartPath(g, cx + R * 0.52, cy - R * 0.5, R * 0.16); g.fillStyle = '#ffffff'; g.fill();
  heartPath(g, cx - R * 0.58, cy + R * 0.5, R * 0.13); g.fillStyle = '#ff6fa5'; g.fill();
  heartPath(g, cx, cy + R * 0.02, R * 0.58);
  g.fillStyle = '#ff2e63';
  g.fill();
  g.strokeStyle = '#b3003a';
  g.lineWidth = R * 0.05;
  g.lineJoin = 'round';
  g.stroke();
  // shine on the heart
  g.beginPath();
  g.ellipse(cx - R * 0.28, cy - R * 0.2, R * 0.12, R * 0.07, -0.7, 0, TAU);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fill();
};

// March: lucky shamrock
P.M03 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#d4ffb8', '#7ad957');
  // stem
  g.strokeStyle = '#137a35';
  g.lineWidth = R * 0.1;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx, cy + R * 0.05);
  g.quadraticCurveTo(cx + R * 0.1, cy + R * 0.45, cx + R * 0.32, cy + R * 0.7);
  g.stroke();
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 3;
    const lx = cx + Math.cos(a) * R * 0.3, ly = cy - R * 0.08 + Math.sin(a) * R * 0.3;
    g.save();
    g.translate(lx, ly);
    g.rotate(a + Math.PI / 2);
    heartPath(g, 0, 0, R * 0.3);
    g.restore();
    g.fillStyle = '#18a843';
    g.fill();
    g.strokeStyle = '#0d6b2c';
    g.lineWidth = R * 0.04;
    g.stroke();
  }
  circle(g, cx, cy - R * 0.08, R * 0.08, '#0d6b2c');
  sparkle(g, cx - R * 0.55, cy + R * 0.48, R * 0.1, '#ffd23f');
  sparkle(g, cx + R * 0.58, cy - R * 0.55, R * 0.08, '#ffffff');
};

// April: painted Easter egg
P.M04 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#d6f0ff', '#7cc8ff');
  const ex = cx, ey = cy + R * 0.04, ew = R * 0.5, eh = R * 0.66;
  g.save();
  g.beginPath();
  g.ellipse(ex, ey, ew, eh, 0, 0, TAU);
  g.fillStyle = '#ffe066';
  g.fill();
  g.clip();
  // zigzag band
  g.beginPath();
  const top = ey - R * 0.08, amp = R * 0.11, n = 6;
  g.moveTo(ex - ew, top);
  for (let i = 0; i <= n; i++) g.lineTo(ex - ew + (i * 2 * ew) / n, top + (i % 2 ? amp : -amp));
  for (let i = n; i >= 0; i--) g.lineTo(ex - ew + (i * 2 * ew) / n, top + R * 0.2 + (i % 2 ? amp : -amp));
  g.closePath();
  g.fillStyle = '#ff6fae';
  g.fill();
  // stripes and dots
  g.fillStyle = '#8a5cff';
  g.fillRect(ex - ew, ey - eh * 0.62, ew * 2, R * 0.08);
  g.fillRect(ex - ew, ey + eh * 0.55, ew * 2, R * 0.08);
  for (let i = -1; i <= 1; i++) circle(g, ex + i * R * 0.24, ey + R * 0.34, R * 0.06, '#2fd0c0');
  g.restore();
  g.beginPath();
  g.ellipse(ex, ey, ew, eh, 0, 0, TAU);
  g.strokeStyle = INK;
  g.lineWidth = R * 0.045;
  g.stroke();
  g.beginPath();
  g.ellipse(ex - ew * 0.42, ey - eh * 0.45, R * 0.06, R * 0.11, -0.4, 0, TAU);
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.fill();
};

// May: big spring flower
P.M05 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#c9f7d6', '#5fcf86');
  // little daisies
  for (const [dx, dy, s] of [[-0.6, 0.48, 0.13], [0.62, -0.5, 0.11], [0.6, 0.55, 0.09]]) {
    const x = cx + dx * R, y = cy + dy * R;
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      circle(g, x + Math.cos(a) * s * R, y + Math.sin(a) * s * R, s * R * 0.62, '#ffffff');
    }
    circle(g, x, y, s * R * 0.5, '#ffd23f');
  }
  // the big flower
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6 + 0.25;
    g.beginPath();
    g.ellipse(cx + Math.cos(a) * R * 0.33, cy + Math.sin(a) * R * 0.33, R * 0.27, R * 0.19, a, 0, TAU);
    g.fillStyle = '#a76bff';
    g.fill();
    g.strokeStyle = '#6a35c9';
    g.lineWidth = R * 0.035;
    g.stroke();
  }
  circle(g, cx, cy, R * 0.21, '#ffd23f', '#e09a00', R * 0.04);
  circle(g, cx - R * 0.06, cy - R * 0.06, R * 0.06, 'rgba(255,255,255,0.7)');
};

// June: smiling summer sun
P.M06 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#a8e4ff', '#2fa8f0');
  // rays
  g.fillStyle = '#ffb21a';
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    g.beginPath();
    g.moveTo(cx + Math.cos(a - 0.17) * R * 0.42, cy + Math.sin(a - 0.17) * R * 0.42);
    g.lineTo(cx + Math.cos(a) * R * 0.8, cy + Math.sin(a) * R * 0.8);
    g.lineTo(cx + Math.cos(a + 0.17) * R * 0.42, cy + Math.sin(a + 0.17) * R * 0.42);
    g.closePath();
    g.fill();
  }
  circle(g, cx, cy, R * 0.46, '#ffd23f', '#f08c00', R * 0.05);
  // face
  circle(g, cx - R * 0.16, cy - R * 0.08, R * 0.06, INK);
  circle(g, cx + R * 0.16, cy - R * 0.08, R * 0.06, INK);
  g.beginPath();
  g.arc(cx, cy + R * 0.04, R * 0.2, 0.2 * Math.PI, 0.8 * Math.PI);
  g.strokeStyle = INK;
  g.lineWidth = R * 0.055;
  g.lineCap = 'round';
  g.stroke();
  circle(g, cx - R * 0.27, cy + R * 0.1, R * 0.06, 'rgba(255,110,90,0.55)');
  circle(g, cx + R * 0.27, cy + R * 0.1, R * 0.06, 'rgba(255,110,90,0.55)');
};

// July: beach ball
P.M07 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#7cecff', '#12b8dc');
  const cols = ['#ff3b3b', '#ffffff', '#2f7bff', '#ffd23f', '#ffffff', '#2fd05a'];
  const rr = Math.max(w, h);
  for (let i = 0; i < 6; i++) {
    const a0 = (i * TAU) / 6 - Math.PI / 2, a1 = a0 + TAU / 6;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, rr, a0, a1);
    g.closePath();
    g.fillStyle = cols[i];
    g.fill();
  }
  g.strokeStyle = 'rgba(29,43,83,0.35)';
  g.lineWidth = R * 0.03;
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6 - Math.PI / 2;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    g.stroke();
  }
  circle(g, cx, cy, R * 0.17, '#ffffff', 'rgba(29,43,83,0.45)', R * 0.035);
};

// August: watermelon slice (the whole marble is the melon)
P.M08 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  g.fillStyle = '#1d8a3a';
  g.fillRect(0, 0, w, h);
  circle(g, cx, cy, R * 0.9, '#b9f28c');
  circle(g, cx, cy, R * 0.8, '#ff4d5e');
  const fl = g.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.1, cx, cy, R * 0.8);
  fl.addColorStop(0, 'rgba(255,170,170,0.6)');
  fl.addColorStop(1, 'rgba(255,170,170,0)');
  g.fillStyle = fl;
  g.beginPath(); g.arc(cx, cy, R * 0.8, 0, TAU); g.fill();
  // seeds: two rings of teardrops pointing to the center
  g.fillStyle = '#2b1a1a';
  const seeds = [[0.5, 0], [0.5, 1], [0.5, 2], [0.5, 3], [0.5, 4], [0.5, 5], [0.5, 6], [0.24, 0.5], [0.24, 2.6], [0.24, 4.7]];
  for (const [d, k] of seeds) {
    const a = k * (TAU / 7) + 0.3;
    const x = cx + Math.cos(a) * R * d, y = cy + Math.sin(a) * R * d;
    g.save();
    g.translate(x, y);
    g.rotate(a + Math.PI / 2);
    g.beginPath();
    g.ellipse(0, 0, R * 0.045, R * 0.085, 0, 0, TAU);
    g.fill();
    g.restore();
  }
};

// September: autumn maple leaf
P.M09 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#ffe28a', '#ffb53a');
  // a simplified maple leaf (symmetric polygon), y up = negative
  const pts = [
    [0, -0.78], [0.12, -0.5], [0.3, -0.58], [0.26, -0.3], [0.58, -0.4], [0.48, -0.18], [0.7, -0.05],
    [0.4, 0.12], [0.46, 0.3], [0.16, 0.22], [0.06, 0.42],
  ];
  const s = R * 0.92;
  const oy = cy - R * 0.02;
  g.beginPath();
  g.moveTo(cx + pts[0][0] * s, oy + pts[0][1] * s);
  for (let i = 1; i < pts.length; i++) g.lineTo(cx + pts[i][0] * s, oy + pts[i][1] * s);
  for (let i = pts.length - 1; i >= 1; i--) g.lineTo(cx - pts[i][0] * s, oy + pts[i][1] * s);
  g.closePath();
  g.fillStyle = '#e8532a';
  g.fill();
  g.strokeStyle = '#a3300f';
  g.lineWidth = R * 0.045;
  g.lineJoin = 'round';
  g.stroke();
  // stem and veins
  g.strokeStyle = '#a3300f';
  g.lineWidth = R * 0.05;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx, oy + 0.62 * s);
  g.lineTo(cx, oy - 0.5 * s);
  g.moveTo(cx, oy + 0.05 * s);
  g.lineTo(cx + 0.42 * s, oy - 0.25 * s);
  g.moveTo(cx, oy + 0.05 * s);
  g.lineTo(cx - 0.42 * s, oy - 0.25 * s);
  g.stroke();
};

// October: jack-o'-lantern
P.M10 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#5a3290', '#2a1245');
  // stars in the night
  sparkle(g, cx - R * 0.6, cy - R * 0.5, R * 0.08, '#ffe9a8');
  sparkle(g, cx + R * 0.62, cy - R * 0.38, R * 0.06, '#ffe9a8');
  const py = cy + R * 0.1;
  // stem
  g.fillStyle = '#3f8f2a';
  g.beginPath();
  g.moveTo(cx - R * 0.07, py - R * 0.4);
  g.lineTo(cx - R * 0.03, py - R * 0.66);
  g.lineTo(cx + R * 0.12, py - R * 0.62);
  g.lineTo(cx + R * 0.08, py - R * 0.4);
  g.closePath();
  g.fill();
  // body: three overlapping lobes
  const lobe = (x, rx, col) => {
    g.beginPath();
    g.ellipse(x, py, rx, R * 0.48, 0, 0, TAU);
    g.fillStyle = col;
    g.fill();
    g.strokeStyle = '#b85400';
    g.lineWidth = R * 0.035;
    g.stroke();
  };
  lobe(cx - R * 0.3, R * 0.32, '#ff8a1f');
  lobe(cx + R * 0.3, R * 0.32, '#ff8a1f');
  lobe(cx, R * 0.36, '#ff9a2e');
  // face
  g.fillStyle = '#ffe14d';
  const tri = (x, y, s) => { g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y + s * 0.7); g.lineTo(x - s, y + s * 0.7); g.closePath(); g.fill(); };
  tri(cx - R * 0.2, py - R * 0.12, R * 0.11);
  tri(cx + R * 0.2, py - R * 0.12, R * 0.11);
  g.beginPath();
  const my = py + R * 0.16, mw = R * 0.36;
  g.moveTo(cx - mw, my);
  const teeth = 5;
  for (let i = 1; i <= teeth; i++) g.lineTo(cx - mw + (i * 2 * mw) / teeth, my + (i % 2 ? R * 0.07 : 0));
  g.quadraticCurveTo(cx, my + R * 0.34, cx - mw, my);
  g.closePath();
  g.fill();
};

// November: harvest acorn with falling leaves
P.M11 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#ffe2b0', '#e8a85a');
  // small leaves
  const leaf = (x, y, a, s, col) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, -s);
    g.quadraticCurveTo(s * 0.7, 0, 0, s);
    g.quadraticCurveTo(-s * 0.7, 0, 0, -s);
    g.fillStyle = col;
    g.fill();
    g.restore();
  };
  leaf(cx - R * 0.55, cy - R * 0.45, -0.6, R * 0.17, '#d9541f');
  leaf(cx + R * 0.6, cy + R * 0.42, 0.8, R * 0.15, '#c7401a');
  leaf(cx + R * 0.58, cy - R * 0.52, 0.3, R * 0.11, '#e8a21f');
  // nut
  const ny = cy + R * 0.12;
  g.beginPath();
  g.moveTo(cx - R * 0.36, ny - R * 0.1);
  g.bezierCurveTo(cx - R * 0.38, ny + R * 0.35, cx - R * 0.1, ny + R * 0.56, cx, ny + R * 0.62);
  g.bezierCurveTo(cx + R * 0.1, ny + R * 0.56, cx + R * 0.38, ny + R * 0.35, cx + R * 0.36, ny - R * 0.1);
  g.closePath();
  g.fillStyle = '#c8773a';
  g.fill();
  g.strokeStyle = '#7a4318';
  g.lineWidth = R * 0.04;
  g.stroke();
  g.beginPath();
  g.ellipse(cx - R * 0.15, ny + R * 0.1, R * 0.06, R * 0.14, 0.2, 0, TAU);
  g.fillStyle = 'rgba(255,255,255,0.4)';
  g.fill();
  // cap
  g.beginPath();
  g.moveTo(cx - R * 0.46, ny - R * 0.08);
  g.quadraticCurveTo(cx - R * 0.44, ny - R * 0.48, cx, ny - R * 0.5);
  g.quadraticCurveTo(cx + R * 0.44, ny - R * 0.48, cx + R * 0.46, ny - R * 0.08);
  g.closePath();
  g.fillStyle = '#7a4a1f';
  g.fill();
  g.strokeStyle = '#4e2c10';
  g.stroke();
  // cap texture
  g.strokeStyle = 'rgba(255,220,170,0.35)';
  g.lineWidth = R * 0.025;
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.moveTo(cx + i * R * 0.17 - R * 0.08, ny - R * 0.1);
    g.lineTo(cx + i * R * 0.17 + R * 0.08, ny - R * 0.42);
    g.stroke();
  }
  // stem
  g.strokeStyle = '#4e2c10';
  g.lineWidth = R * 0.07;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx, ny - R * 0.5);
  g.quadraticCurveTo(cx + R * 0.04, ny - R * 0.64, cx + R * 0.12, ny - R * 0.68);
  g.stroke();
};

// December: Christmas tree in the snow
P.M12 = (g, w, h) => {
  const { cx, cy, R } = frame(w, h);
  bg(g, w, h, '#ff4a5f', '#a3001f');
  // snowflakes
  snowflake(g, cx - R * 0.6, cy - R * 0.35, R * 0.1, 'rgba(255,255,255,0.9)', R * 0.03);
  snowflake(g, cx + R * 0.6, cy - R * 0.05, R * 0.09, 'rgba(255,255,255,0.9)', R * 0.03);
  snowflake(g, cx - R * 0.55, cy + R * 0.35, R * 0.07, 'rgba(255,255,255,0.8)', R * 0.025);
  // snow ground
  g.beginPath();
  g.ellipse(cx, cy + R * 0.95, R * 1.1, R * 0.35, 0, 0, TAU);
  g.fillStyle = '#ffffff';
  g.fill();
  // trunk
  g.fillStyle = '#7a4318';
  g.fillRect(cx - R * 0.08, cy + R * 0.42, R * 0.16, R * 0.18);
  // tree: three stacked triangles
  const tier = (top, bottom, halfW) => {
    g.beginPath();
    g.moveTo(cx, top);
    g.lineTo(cx + halfW, bottom);
    g.lineTo(cx - halfW, bottom);
    g.closePath();
    g.fillStyle = '#1d9a4a';
    g.fill();
    g.strokeStyle = '#0d5e2b';
    g.lineWidth = R * 0.04;
    g.lineJoin = 'round';
    g.stroke();
  };
  tier(cy - R * 0.1, cy + R * 0.46, R * 0.44);
  tier(cy - R * 0.36, cy + R * 0.18, R * 0.34);
  tier(cy - R * 0.6, cy - R * 0.1, R * 0.24);
  // ornaments
  circle(g, cx - R * 0.18, cy + R * 0.32, R * 0.055, '#ffd23f');
  circle(g, cx + R * 0.2, cy + R * 0.28, R * 0.055, '#2f7bff');
  circle(g, cx + R * 0.06, cy + R * 0.02, R * 0.05, '#ff4f9a');
  circle(g, cx - R * 0.12, cy - R * 0.2, R * 0.045, '#ffffff');
  // star
  star5(g, cx, cy - R * 0.62, R * 0.15, '#ffd23f', '#c98a00', R * 0.03);
};

export const MONTH_PAINTERS = P;
