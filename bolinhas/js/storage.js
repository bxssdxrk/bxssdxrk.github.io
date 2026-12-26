// storage.js — persistência do Corrida das Bolinhas (REBUILD2)
// localStorage (prefixo 'bolinhas2:'): settings, stages custom, roster custom, histórico.
// IndexedDB ('bolinhas2' / store 'images'): imagens grandes das bolinhas, com
// fallback em memória quando IndexedDB não existe/falha (Node, modo privado etc.).
// Regra geral: nada aqui lança exceção por quota/corrupção — retorna
// padrão/null/false e registra o erro em getLastStorageError().

export const PREFIX = 'bolinhas2:';
export const KEYS = Object.freeze({
  settings: PREFIX + 'settings',
  stages: PREFIX + 'stages',
  roster: PREFIX + 'roster',
  history: PREFIX + 'history',
});
export const CAPS = Object.freeze({
  stages: 50,        // stages custom salvas
  history: 50,       // campeões no histórico
  roster: 100,       // bolinhas custom (teto do torneio)
  objectsPerStage: 500,
  pointsPerPoly: 200,
  inlineImageChars: 32 * 1024, // dataURL até aqui pode ir no localStorage; acima, IndexedDB
  imageChars: 12 * 1024 * 1024, // teto p/ imagem no IndexedDB/backup
});

export const DEFAULT_SETTINGS = Object.freeze({
  sound: true,
  volume: 0.8,        // 0..1
  speed: 1,           // 0.25..8
  quality: 'media',   // 'alta' | 'media' | 'baixa'  (DPR 2 / 1.5 / 1)
  labels: false,      // nomes sobre as bolinhas (referência: sem nomes)
  vibrate: true,
  mode: 'classico',   // 'classico' | 'sprint' | 'rapido'
  count: 50,          // bolinhas no torneio, 2..100
});

// ---------------------------------------------------------------- utilidades
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => {
  try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
};
let uidSeq = 0;
function makeId(prefix) {
  uidSeq = (uidSeq + 1) % 46656;
  return prefix + Date.now().toString(36) + uidSeq.toString(36) +
    Math.random().toString(36).slice(2, 8);
}
const safeId = (v) =>
  (typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v)) ? v : null;

function cleanName(v, max = 40) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return s || null;
}
function cleanColor(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  const m3 = s.match(/^#([0-9a-f]{3})$/);
  if (m3) return '#' + [...m3[1]].map((c) => c + c).join('');
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s) ? s : null;
}
const PALETTE = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6',
  '#e67e22', '#1abc9c', '#fd79a8', '#00cec9', '#fdcb6e'];
function paletteColor(seed) {
  let h = 0;
  for (const c of String(seed || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
const finite = (v) => (typeof v === 'number' && Number.isFinite(v)) ? v
  : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v)) ? +v : null;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// ------------------------------------------------------- localStorage seguro
let lastError = null;
export function getLastStorageError() { return lastError; }
const memoryStore = new Map(); // fallback quando não há localStorage utilizável

function ls() {
  try {
    const s = globalThis.localStorage;
    return (s && typeof s.getItem === 'function' && typeof s.setItem === 'function') ? s : null;
  } catch (e) { lastError = e; return null; } // acesso pode lançar (cookies bloqueados)
}
export function storageAvailable() { return !!ls(); }

function readJSON(key) {
  const s = ls();
  if (!s) {
    const raw = memoryStore.get(key);
    return raw == null ? null : JSON.parse(raw);
  }
  try {
    const raw = s.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch (e) { lastError = e; return null; } // corrompido/bloqueado => padrão
}
// Retorna true se persistiu (ou caiu no fallback de memória sem localStorage).
// Quota estourada com localStorage presente => false (não finge que salvou).
function writeJSON(key, value) {
  let raw;
  try { raw = JSON.stringify(value); } catch (e) { lastError = e; return false; }
  const s = ls();
  if (!s) { memoryStore.set(key, raw); return true; }
  try { s.setItem(key, raw); lastError = null; return true; }
  catch (e) { lastError = e; return false; }
}
function removeKey(key) {
  memoryStore.delete(key);
  const s = ls();
  if (!s) return true;
  try { s.removeItem(key); return true; } catch (e) { lastError = e; return false; }
}
// Aceita envelope {v:1, items:[...]} ou array puro (legado/backup manual).
function readList(key) {
  const v = readJSON(key);
  if (Array.isArray(v)) return v;
  if (isObj(v) && Array.isArray(v.items)) return v.items;
  return [];
}
const writeList = (key, items) =>
  writeJSON(key, { v: 1, savedAt: new Date().toISOString(), items });

// ------------------------------------------------------------------ settings
function cleanBool(v, fallback) {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === '1' || v === 'true') return true;
  if (v === 0 || v === '0' || v === 'false') return false;
  return fallback;
}
const QUALITIES = { alta: 'alta', high: 'alta', 2: 'alta', media: 'media', 'média': 'media',
  medium: 'media', 1.5: 'media', baixa: 'baixa', low: 'baixa', 1: 'baixa' };
const MODES = { classico: 'classico', 'clássico': 'classico', classic: 'classico',
  sprint: 'sprint', rapido: 'rapido', 'rápido': 'rapido', fast: 'rapido' };

/** Saneia settings (parcial ou completo) sobre `base`/padrões. Nunca lança. */
export function sanitizeSettings(input, base) {
  const out = { ...DEFAULT_SETTINGS, ...(isObj(base) ? sanitizeSettingsShallow(base) : {}) };
  if (!isObj(input)) return out;
  const src = isObj(input.settings) ? input.settings : input; // aceita envelope
  out.sound = cleanBool(src.sound, out.sound);
  out.labels = cleanBool(src.labels, out.labels);
  out.vibrate = cleanBool(src.vibrate, out.vibrate);
  const vol = finite(src.volume);
  if (vol != null) out.volume = clamp(vol > 1 && vol <= 100 ? vol / 100 : vol, 0, 1);
  const speed = finite(src.speed);
  if (speed != null) out.speed = clamp(speed, 0.25, 8);
  const q = QUALITIES[typeof src.quality === 'string' ? src.quality.trim().toLowerCase() : src.quality];
  if (q) out.quality = q;
  const m = MODES[typeof src.mode === 'string' ? src.mode.trim().toLowerCase() : src.mode];
  if (m) out.mode = m;
  const count = finite(src.count ?? src.qty);
  if (count != null) out.count = clamp(Math.round(count), 2, 100);
  return out;
}
function sanitizeSettingsShallow(base) { // base já saneada: só copia campos conhecidos
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in base) out[k] = base[k];
  return out;
}

export function loadSettings() {
  return sanitizeSettings(readJSON(KEYS.settings));
}
/** Mescla `patch` sobre as settings atuais, saneia, persiste e devolve o resultado.
 *  Se a gravação falhar (quota), devolve mesmo assim e getLastStorageError() != null. */
export function saveSettings(patch) {
  const next = sanitizeSettings(patch, loadSettings());
  writeJSON(KEYS.settings, { v: 1, ...next });
  return next;
}

// ------------------------------------------------------------ stages custom
const OBJECT_TYPES = new Set(['poly', 'rect', 'circle', 'bar', 'zone', 'spawn']);
const SOLID = '#4a4a4a', FINISH = '#76fc4d', DANGER = '#ea3323';

function cleanMove(v) {
  if (!isObj(v)) return null;
  const dx = finite(v.dx) ?? 0, dy = finite(v.dy) ?? 0;
  if (!dx && !dy) return null;
  return { dx: clamp(dx, -1600, 1600), dy: clamp(dy, -1600, 1600),
    period: clamp(finite(v.period) ?? 4, 0.1, 120),
    phase: clamp(finite(v.phase) ?? 0, -Math.PI * 4, Math.PI * 4) };
}
function cleanSpin(v) {
  if (!isObj(v)) return null;
  const speed = finite(v.speed) ?? 0;
  let swing = null;
  if (isObj(v.swing)) {
    const amp = finite(v.swing.amp), period = finite(v.swing.period);
    if (amp && period && period > 0)
      swing = { amp: clamp(amp, -Math.PI, Math.PI), period: clamp(period, 0.1, 120),
        phase: clamp(finite(v.swing.phase) ?? 0, -Math.PI * 4, Math.PI * 4) };
  }
  if (!speed && !swing) return null;
  const out = { speed: clamp(speed, -20, 20), angle: finite(v.angle) ?? 0 };
  if (swing) out.swing = swing;
  const cx = finite(v.cx), cy = finite(v.cy);
  if (cx != null) out.cx = clamp(cx, -10000, 10000);
  if (cy != null) out.cy = clamp(cy, -10000, 10000);
  return out;
}
const coord = (v) => { const n = finite(v); return n == null ? null : clamp(n, -10000, 10000); };
const size = (v, max = 4000) => { const n = finite(v); return (n == null || n <= 0) ? null : clamp(n, 1, max); };

function cleanObject(o, errors, i) {
  const bad = (msg) => { errors.push(`objeto ${i}: ${msg}`); return null; };
  if (!isObj(o) || !OBJECT_TYPES.has(o.type)) return bad('tipo inválido');
  const out = { type: o.type };
  const need = (fields) => fields.every((f) => out[f] != null);
  if (o.type === 'poly') {
    if (!Array.isArray(o.points) || o.points.length < 3) return bad('poly precisa de 3+ pontos');
    out.points = [];
    for (const p of o.points.slice(0, CAPS.pointsPerPoly)) {
      const x = Array.isArray(p) ? coord(p[0]) : coord(p?.x);
      const y = Array.isArray(p) ? coord(p[1]) : coord(p?.y);
      if (x == null || y == null) return bad('ponto inválido');
      out.points.push([x, y]);
    }
  } else if (o.type === 'rect' || o.type === 'zone') {
    out.x = coord(o.x); out.y = coord(o.y); out.w = size(o.w); out.h = size(o.h);
    if (!need(['x', 'y', 'w', 'h'])) return bad('x/y/w/h inválidos');
    if (o.type === 'rect') out.angle = finite(o.angle) ?? 0;
    if (o.type === 'zone') {
      if (o.kind !== 'finish' && o.kind !== 'danger') return bad('zone.kind deve ser finish|danger');
      out.kind = o.kind;
    }
  } else if (o.type === 'circle') {
    out.x = coord(o.x); out.y = coord(o.y); out.r = size(o.r, 2000);
    if (!need(['x', 'y', 'r'])) return bad('x/y/r inválidos');
  } else if (o.type === 'bar') {
    out.x1 = coord(o.x1); out.y1 = coord(o.y1); out.x2 = coord(o.x2); out.y2 = coord(o.y2);
    out.thick = size(o.thick, 400) ?? 16;
    if (!need(['x1', 'y1', 'x2', 'y2'])) return bad('x1/y1/x2/y2 inválidos');
  } else if (o.type === 'spawn') {
    out.x = coord(o.x); out.y = coord(o.y); out.w = size(o.w) ?? 600;
    if (!need(['x', 'y'])) return bad('x/y inválidos');
  }
  if (o.type !== 'spawn') {
    out.color = cleanColor(o.color) ||
      (o.type === 'zone' ? (out.kind === 'finish' ? FINISH : DANGER) : SOLID);
  }
  const move = cleanMove(o.move); if (move) out.move = move;
  const spin = cleanSpin(o.spin); if (spin && o.type !== 'spawn') out.spin = spin;
  return out;
}

/** Valida/saneia o shape básico de uma stage (formato REBUILD2, 1600x900).
 *  -> { ok, errors:[], warnings:[], stage|null }  (stage saneada, sem id/timestamps) */
export function validateCustomStage(input) {
  const errors = [], warnings = [];
  if (!isObj(input)) return { ok: false, errors: ['stage não é um objeto'], warnings, stage: null };
  if (input.version != null && input.version !== 1) errors.push('version deve ser 1');
  const name = cleanName(input.name, 60);
  if (!name) errors.push('name vazio');
  if (!Array.isArray(input.objects) || input.objects.length === 0) {
    errors.push('objects vazio');
  }
  const objects = [];
  if (Array.isArray(input.objects)) {
    if (input.objects.length > CAPS.objectsPerStage) {
      warnings.push(`objects cortado em ${CAPS.objectsPerStage}`);
    }
    input.objects.slice(0, CAPS.objectsPerStage).forEach((o, i) => {
      const c = cleanObject(o, errors, i);
      if (c) objects.push(c);
    });
  }
  if (objects.length && !objects.some((o) => o.type === 'spawn')) warnings.push('sem spawn');
  if (objects.length && !objects.some((o) => o.type === 'zone' && o.kind === 'finish')) {
    warnings.push('sem zona finish');
  }
  if (errors.length) return { ok: false, errors, warnings, stage: null };
  const gravity = finite(input.gravity);
  return { ok: true, errors, warnings, stage: {
    version: 1, name,
    gravity: gravity == null ? 1800 : clamp(gravity, 0, 6000),
    objects,
  } };
}
export const validateStageShape = validateCustomStage;
export function sanitizeStage(input) { return validateCustomStage(input).stage; }

export function listCustomStages() {
  const seen = new Set(), out = [];
  for (const raw of readList(KEYS.stages)) {
    const { ok, stage } = validateCustomStage(raw);
    if (!ok || out.length >= CAPS.stages) continue;
    stage.id = safeId(raw.id) && !seen.has(raw.id) ? raw.id : makeId('stage-');
    seen.add(stage.id);
    stage.custom = true;
    if (typeof raw.createdAt === 'string') stage.createdAt = raw.createdAt;
    if (typeof raw.updatedAt === 'string') stage.updatedAt = raw.updatedAt;
    out.push(stage);
  }
  return clone(out);
}

/** Upsert por id (ou por name, se sem id). Devolve a stage salva ou null se
 *  inválida, se estourou o cap de 50 (stage nova) ou se a gravação falhou. */
export function saveCustomStage(input) {
  const { ok, stage } = validateCustomStage(input);
  if (!ok) return null;
  const list = listCustomStages();
  const id = safeId(input.id);
  const idx = list.findIndex((s) => (id && s.id === id) || (!id && s.name === stage.name));
  const now = new Date().toISOString();
  if (idx >= 0) {
    stage.id = list[idx].id;
    stage.createdAt = list[idx].createdAt || now;
    list[idx] = { ...stage, custom: true, updatedAt: now };
  } else {
    if (list.length >= CAPS.stages) return null;
    stage.id = id && !list.some((s) => s.id === id) ? id : makeId('stage-');
    list.push({ ...stage, custom: true, createdAt: now, updatedAt: now });
  }
  const saved = list.find((s) => s.id === stage.id);
  return writeList(KEYS.stages, list) ? clone(saved) : null;
}

/** Apaga por id ou name. -> true se apagou algo. */
export function deleteCustomStage(idOrName) {
  const list = listCustomStages();
  const next = list.filter((s) => s.id !== idOrName && s.name !== idOrName);
  if (next.length === list.length) return false;
  return writeList(KEYS.stages, next);
}
export const listStages = listCustomStages;
export const loadCustomStages = listCustomStages;
export const saveStage = saveCustomStage;
export const deleteStage = deleteCustomStage;

// ------------------------------------------------------------- roster custom
function cleanImageRef(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (/^data:image\/(png|jpeg|webp|gif);base64,/.test(s)) {
    return s.length <= CAPS.inlineImageChars ? s : ''; // grande: vai pro IndexedDB
  }
  if (/^https:\/\//.test(s) && s.length <= 2048) return s;
  return '';
}
function cleanBall(raw, seen) {
  if (!isObj(raw)) return null;
  const name = cleanName(raw.name, 32);
  if (!name) return null;
  let id = safeId(raw.id);
  if (!id || seen.has(id)) id = makeId('ball-');
  seen.add(id);
  const out = { id, name, color: cleanColor(raw.color) || paletteColor(name),
    image: cleanImageRef(raw.image), custom: true };
  const imageId = safeId(raw.imageId ?? raw.imageKey);
  if (imageId) out.imageId = imageId;
  if (typeof raw.code === 'string' && /^[A-Za-z0-9]{1,3}$/.test(raw.code)) {
    out.code = raw.code.toUpperCase();
  }
  return out;
}
function cleanRoster(list) {
  const seen = new Set(), out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= CAPS.roster) break;
    const b = cleanBall(raw, seen);
    if (b) out.push(b);
  }
  return out;
}

export function loadCustomRoster() { return clone(cleanRoster(readList(KEYS.roster))); }
export const listCustomRoster = loadCustomRoster;
export const loadRoster = loadCustomRoster;

/** Salva o roster (nomes/cores/refs). DataURLs grandes são removidas daqui —
 *  use saveCustomRosterWithImages() ou idbPutImage()+imageId. Devolve o salvo. */
export function saveCustomRoster(list) {
  const clean = cleanRoster(list);
  return writeList(KEYS.roster, clean) ? clone(clean) : null;
}
export const saveRoster = saveCustomRoster;

/** Upsert de uma bolinha por id. Devolve a bolinha salva ou null (inválida/cap/quota). */
export function upsertCustomBall(ball) {
  const list = loadCustomRoster();
  const idx = safeId(ball?.id) ? list.findIndex((b) => b.id === ball.id) : -1;
  if (idx < 0 && list.length >= CAPS.roster) return null;
  const seen = new Set(list.filter((_, i) => i !== idx).map((b) => b.id));
  const clean = cleanBall(ball, seen);
  if (!clean) return null;
  if (idx >= 0) list[idx] = clean; else list.push(clean);
  return writeList(KEYS.roster, list) ? clone(clean) : null;
}
export function deleteCustomBall(id) {
  const list = loadCustomRoster();
  const next = list.filter((b) => b.id !== id);
  if (next.length === list.length) return false;
  return writeList(KEYS.roster, next);
}

/** Como saveCustomRoster, mas dataURLs grandes vão pro IndexedDB (imageId=id da bolinha). */
export async function saveCustomRosterWithImages(list) {
  const prepared = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!isObj(raw)) continue;
    const entry = { ...raw };
    if (typeof entry.image === 'string' && entry.image.length > CAPS.inlineImageChars &&
        entry.image.startsWith('data:image/')) {
      entry.id = safeId(entry.id) || makeId('ball-');
      if (await idbPutImage(entry.id, entry.image)) {
        entry.imageId = entry.id;
        entry.image = '';
      }
    }
    prepared.push(entry);
  }
  return saveCustomRoster(prepared);
}
/** Roster com image resolvida do IndexedDB (imageId -> image dataURL). */
export async function loadCustomRosterWithImages() {
  const list = loadCustomRoster();
  for (const b of list) {
    if (!b.image && b.imageId) {
      const img = await idbGetImage(b.imageId);
      if (typeof img === 'string') b.image = img;
    }
  }
  return list;
}

// ------------------------------------------------------- IndexedDB (imagens)
const IDB_NAME = 'bolinhas2', IDB_STORE = 'images';
const memoryImages = new Map();
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let idb;
    try { idb = globalThis.indexedDB; } catch (e) { lastError = e; }
    if (!idb || typeof idb.open !== 'function') return resolve(null);
    let settled = false;
    const done = (db) => { if (!settled) { settled = true; resolve(db); } };
    let req;
    try { req = idb.open(IDB_NAME, 1); } catch (e) { lastError = e; return done(null); }
    const timer = setTimeout(() => { dbPromise = null; done(null); }, 3000);
    req.onupgradeneeded = () => {
      try { req.result.createObjectStore(IDB_STORE); } catch { /* já existe */ }
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      if (settled) { try { req.result.close(); } catch { /* noop */ } return; }
      const db = req.result;
      db.onclose = () => { dbPromise = null; };
      done(db);
    };
    req.onerror = () => { clearTimeout(timer); lastError = req.error; dbPromise = null; done(null); };
    req.onblocked = () => { clearTimeout(timer); dbPromise = null; done(null); };
  });
  return dbPromise;
}
function idbOp(mode, run) {
  return openDB().then((db) => {
    if (!db) return { ok: false, value: null };
    return new Promise((resolve) => {
      let value = null, failed = false;
      try {
        const tx = db.transaction(IDB_STORE, mode);
        const req = run(tx.objectStore(IDB_STORE));
        if (req) {
          req.onsuccess = () => { value = req.result ?? null; };
          req.onerror = () => { failed = true; lastError = req.error; };
        }
        tx.oncomplete = () => resolve({ ok: !failed, value });
        tx.onerror = () => { lastError = tx.error; resolve({ ok: false, value: null }); };
        tx.onabort = () => resolve({ ok: false, value: null });
      } catch (e) { lastError = e; resolve({ ok: false, value: null }); }
    });
  });
}
const validImageId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 128;
function imageTooBig(data) {
  if (typeof data === 'string') return data.length > CAPS.imageChars;
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.size > CAPS.imageChars;
  if (data instanceof ArrayBuffer) return data.byteLength > CAPS.imageChars;
  return true; // tipo não suportado
}

/** Guarda imagem (dataURL string, Blob ou ArrayBuffer). -> true se guardou
 *  (IndexedDB ou, sem ele, memória da sessão). */
export async function idbPutImage(id, data) {
  if (!validImageId(id) || data == null || imageTooBig(data)) return false;
  const { ok } = await idbOp('readwrite', (store) => store.put(data, id));
  if (ok) { memoryImages.delete(id); return true; }
  memoryImages.set(id, data); // fallback: pelo menos vive na sessão
  return true;
}
export async function idbGetImage(id) {
  if (!validImageId(id)) return null;
  if (memoryImages.has(id)) return memoryImages.get(id);
  const { ok, value } = await idbOp('readonly', (store) => store.get(id));
  return ok ? value : null;
}
/** Apaga dos dois lugares. Idempotente: true se não houve erro. */
export async function idbDeleteImage(id) {
  if (!validImageId(id)) return false;
  memoryImages.delete(id);
  const { ok } = await idbOp('readwrite', (store) => store.delete(id));
  return ok || !globalThis.indexedDB; // sem IDB, memória já resolveu
}
export async function idbListImageIds() {
  const ids = new Set(memoryImages.keys());
  const { ok, value } = await idbOp('readonly', (store) => store.getAllKeys());
  if (ok && Array.isArray(value)) for (const k of value) if (typeof k === 'string') ids.add(k);
  return [...ids];
}

// ------------------------------------------------------ histórico / campeões
function cleanHistoryEntry(raw, seen) {
  if (!isObj(raw)) return null;
  const champRaw = isObj(raw.champion) ? raw.champion
    : isObj(raw.winner) ? raw.winner
    : { name: raw.champion ?? raw.winner ?? raw.name, color: raw.color, imageId: raw.imageId };
  const name = cleanName(champRaw.name, 32);
  if (!name) return null;
  let id = safeId(raw.id);
  if (!id || seen.has(id)) id = makeId('hist-');
  seen.add(id);
  const when = finite(raw.at ?? raw.date ?? raw.timestamp) ??
    (typeof (raw.at ?? raw.date) === 'string' ? Date.parse(raw.at ?? raw.date) : NaN);
  const count = finite(raw.count);
  const stages = finite(raw.stages ?? raw.stageCount);
  const podium = (Array.isArray(raw.podium) ? raw.podium : [])
    .map((p) => cleanName(isObj(p) ? p.name : p, 32)).filter(Boolean).slice(0, 10);
  const champion = { name, color: cleanColor(champRaw.color) || paletteColor(name) };
  const imageId = safeId(champRaw.imageId);
  if (imageId) champion.imageId = imageId;
  return {
    id,
    at: Number.isFinite(when) ? new Date(when).toISOString() : new Date().toISOString(),
    champion,
    mode: MODES[String(raw.mode || '').trim().toLowerCase()] || 'classico',
    count: count == null ? null : clamp(Math.round(count), 2, 100),
    stages: stages == null ? null : clamp(Math.round(stages), 1, 1000),
    ...(podium.length ? { podium } : {}),
  };
}
function cleanHistory(list) {
  const seen = new Set(), out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= CAPS.history) break;
    const e = cleanHistoryEntry(raw, seen);
    if (e) out.push(e);
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)); // mais recente primeiro
}

export function loadHistory() { return clone(cleanHistory(readList(KEYS.history))); }
export const listHistory = loadHistory;
export function saveHistory(list) {
  const clean = cleanHistory(list);
  if (writeList(KEYS.history, clean)) return clone(clean);
  // quota: tenta com metade do histórico antes de desistir
  const half = clean.slice(0, Math.ceil(clean.length / 2));
  return writeList(KEYS.history, half) ? clone(half) : null;
}
/** Registra um campeão no topo do histórico (cap 50, mais velho sai).
 *  Aceita {champion:{name,color,imageId}, mode, count, stages, podium} ou {name,...}.
 *  Devolve a entrada salva ou null. */
export function addHistory(entry) {
  const seen = new Set();
  const clean = cleanHistoryEntry(entry, seen);
  if (!clean) return null;
  const list = [clean, ...loadHistory().filter((e) => e.id !== clean.id)]
    .slice(0, CAPS.history);
  return saveHistory(list) ? clone(clean) : null;
}
export const recordChampion = addHistory;
export const addChampion = addHistory;
export function clearHistory() { return removeKey(KEYS.history); }

/** Ranking agregado de títulos: [{name, color, titles, lastAt}] desc. */
export function listChampions() {
  const byName = new Map();
  for (const e of loadHistory()) {
    const cur = byName.get(e.champion.name) ||
      { name: e.champion.name, color: e.champion.color, titles: 0, lastAt: e.at };
    cur.titles++;
    if (e.at > cur.lastAt) { cur.lastAt = e.at; cur.color = e.champion.color; }
    byName.set(e.champion.name, cur);
  }
  return [...byName.values()].sort((a, b) => b.titles - a.titles || b.lastAt.localeCompare(a.lastAt));
}
export const getChampionStats = listChampions;

// ------------------------------------------------------------ backup JSON
/** Backup síncrono (sem imagens do IndexedDB; refs imageId vão no roster). */
export function createBackup() {
  return {
    app: 'bolinhas', kind: 'backup', version: 1,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    stages: listCustomStages(),
    roster: loadCustomRoster(),
    history: loadHistory(),
    images: {},
  };
}
async function imageToDataURL(data) {
  if (typeof data === 'string') return data.startsWith('data:image/') ? data : null;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const bytes = new Uint8Array(await data.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return `data:${data.type || 'image/png'};base64,${btoa(bin)}`;
    } catch (e) { lastError = e; return null; }
  }
  return null;
}
/** Backup completo, com imagens do IndexedDB embutidas como dataURL. */
export async function exportBackup() {
  const backup = createBackup();
  for (const id of await idbListImageIds()) {
    const url = await imageToDataURL(await idbGetImage(id));
    if (url && url.length <= CAPS.imageChars) backup.images[id] = url;
  }
  return backup;
}
export async function exportBackupJSON() {
  return JSON.stringify(await exportBackup(), null, 2);
}

/** Importa backup (objeto ou string JSON). mode 'replace' (padrão) substitui
 *  settings/stages/roster/history; 'merge' funde por id/name respeitando caps.
 *  Imagens são gravadas no IndexedDB (órfãs antigas não são apagadas).
 *  -> { ok, error?, imported:{settings,stages,roster,history,images}, skipped:{...} } */
export async function importBackup(data, opts = {}) {
  const fail = (error) => ({ ok: false, error, imported: {}, skipped: {} });
  let parsed = data;
  if (typeof data === 'string') {
    if (data.length > 32 * 1024 * 1024) return fail('backup grande demais');
    try { parsed = JSON.parse(data); } catch { return fail('JSON inválido'); }
  }
  if (!isObj(parsed)) return fail('backup não é um objeto');
  if (parsed.app != null && parsed.app !== 'bolinhas') return fail('backup de outro app');
  const merge = opts?.mode === 'merge';
  const imported = { settings: false, stages: 0, roster: 0, history: 0, images: 0 };
  const skipped = { stages: 0, roster: 0, history: 0, images: 0 };

  if (isObj(parsed.settings)) {
    // replace: objeto completo saneado (todos os campos) sobrescreve na mescla
    saveSettings(merge ? parsed.settings : sanitizeSettings(parsed.settings));
    imported.settings = true;
  }
  if (Array.isArray(parsed.stages)) {
    if (!merge) removeKey(KEYS.stages);
    for (const s of parsed.stages) {
      if (saveCustomStage(s)) imported.stages++; else skipped.stages++;
    }
  }
  if (Array.isArray(parsed.roster)) {
    const incoming = cleanRoster(parsed.roster);
    skipped.roster = parsed.roster.length - incoming.length;
    const final = merge
      ? cleanRoster([...loadCustomRoster().filter(
          (b) => !incoming.some((i) => i.id === b.id)), ...incoming])
      : incoming;
    if (saveCustomRoster(final)) imported.roster = final.length;
    else skipped.roster += final.length;
  }
  if (Array.isArray(parsed.history)) {
    const incoming = cleanHistory(parsed.history);
    skipped.history = parsed.history.length - incoming.length;
    const final = merge ? cleanHistory([...incoming, ...loadHistory()]) : incoming;
    if (saveHistory(final)) imported.history = final.length;
    else skipped.history += final.length;
  }
  if (isObj(parsed.images)) {
    for (const [id, url] of Object.entries(parsed.images)) {
      const okImg = validImageId(id) && typeof url === 'string' &&
        /^data:image\/(png|jpeg|webp|gif);base64,/.test(url) && url.length <= CAPS.imageChars;
      if (okImg && await idbPutImage(id, url)) imported.images++;
      else skipped.images++;
    }
  }
  return { ok: true, imported, skipped };
}

/** Apaga tudo do prefixo (e imagens, se includeImages). Uso: "resetar dados". */
export async function clearAllData({ includeImages = true } = {}) {
  for (const key of Object.values(KEYS)) removeKey(key);
  if (includeImages) {
    for (const id of await idbListImageIds()) await idbDeleteImage(id);
  }
  return true;
}

export default {
  PREFIX, KEYS, CAPS, DEFAULT_SETTINGS,
  getLastStorageError, storageAvailable,
  sanitizeSettings, loadSettings, saveSettings,
  validateCustomStage, validateStageShape, sanitizeStage,
  listCustomStages, saveCustomStage, deleteCustomStage,
  loadCustomRoster, saveCustomRoster, upsertCustomBall, deleteCustomBall,
  saveCustomRosterWithImages, loadCustomRosterWithImages,
  idbPutImage, idbGetImage, idbDeleteImage, idbListImageIds,
  loadHistory, saveHistory, addHistory, recordChampion, clearHistory, listChampions,
  createBackup, exportBackup, exportBackupJSON, importBackup, clearAllData,
};
