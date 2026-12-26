// api.js — API pública "TikTok-ready" da Corrida das Bolinhas.
//
// Expõe window.Bolinhas e escuta postMessage, delegando tudo para o `app`
// (js/app.js, coordenador). NÃO há integração com TikTok aqui: nenhum
// scraping, nenhuma API inventada, nada ativado. Um conector futuro oficial
// (ver docs/tiktok.md) falaria com o jogo só por esta superfície.
//
// Contrato esperado do app (todos opcionais na prática: método ausente
// devolve { ok:false, reason:'not-implemented' } em vez de lançar):
//   app.start() app.pause() app.resume() app.reset()
//   app.spawn({ name, img?, id? })   -> id/resultado qualquer
//   app.eliminate(name) app.boost(name)
//   app.setStage(stage)              -> stage já sanitizado (formato REBUILD2)
//   app.getState()                   -> objeto de estado (somente leitura)
//   app.on(event, cb)                -> opcional; eventos de domínio do jogo:
//        'started' 'paused' 'resumed' 'reset' 'tournament-start'
//        'stage-start' 'stage-end' 'finished' 'eliminated' 'champion'
//        'spawn' 'boost'
//     Se app.on existir, a API só repassa esses eventos (sem sintetizar
//     duplicados). Sem app.on, a API sintetiza started/paused/resumed/reset/
//     spawn/boost/eliminated após cada ação bem-sucedida.
//
// Segurança (o postMessage antigo aceitava qualquer origem sem teto):
//   - allowlist de origem: mesma origem + ?allowOrigin=https://host
//     (repetível ou separado por vírgula; origem exata, sem '*', sem path;
//     http só para localhost). Em file:// aceita origem 'null' (contexto
//     local) — em https, 'null' nunca é aceito.
//   - rate-limit por ação (token bucket), compartilhado entre chamadas
//     diretas e postMessage, para um iframe não furar o teto.
//   - validação/sanitize de toda entrada antes de delegar (ver LIMITS).
//   - eventos de saída só para origens allowlistadas ou que já mandaram uma
//     mensagem válida (handshake: mande {type:'bolinhas',action:'ping'}
//     antes para se registrar). Nunca '*' em https.
//
// postMessage de entrada:
//   { type:'bolinhas', action:'start'|'pause'|'resume'|'reset'|'spawn'|
//     'eliminate'|'boost'|'setStage'|'getState'|'ping',
//     entry?, name?, stage?, requestId? }
//   spawn aceita { entry:{name,img} } ou { name, img } direto;
//   setStage aceita { stage:{...} } ou { stage:'<json>' }.
//   Com requestId, responde { type:'bolinhas-ack', requestId, ok,
//   result?, reason? } para a origem que mandou. requestId repetido na
//   mesma origem em 60s não reexecuta (ack com duplicate:true).
// postMessage de saída:
//   { type:'bolinhas-event', event, data }

export const API_EVENTS = Object.freeze([
  'started', 'paused', 'resumed', 'reset', 'tournament-start',
  'stage-start', 'stage-end', 'finished', 'eliminated', 'champion',
  'spawn', 'boost',
]);

export const LIMITS = Object.freeze({
  nameMax: 40,          // caracteres (code points) do nome da bolinha
  idMax: 64,
  imgUrlMax: 2048,      // caracteres da URL https
  imgDataMax: 700_000,  // caracteres do dataURL (~512 KB decodificados)
  stageJsonMax: 262_144,
  stageObjectsMax: 500,
  stagePointsMax: 64,
  listenersPerEvent: 50,
});

// Token bucket por ação: [burst, recarga por segundo].
const RATE = {
  spawn: [30, 10],
  eliminate: [10, 5],
  boost: [10, 5],
  start: [5, 1],
  pause: [10, 2],
  resume: [10, 2],
  reset: [5, 1],
  setStage: [3, 0.5],
  getState: [30, 20],
  ping: [10, 5],
};

const STAGE_TYPES = new Set(['poly', 'rect', 'circle', 'bar', 'zone', 'spawn']);
const COLOR_RE = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/;
const DATA_IMG_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const fail = (reason) => ({ ok: false, reason });
const isPlainObject = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const finiteIn = (v, min, max) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

// Nome: string, sem caracteres de controle, espaços colapsados, 1..40.
// Rejeita (não trunca) para eliminate/boost nunca acertarem outra bolinha.
function sanitizeName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  return len >= 1 && len <= LIMITS.nameMax ? name : null;
}

function sanitizeId(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const id = String(raw).trim();
  return id.length >= 1 && id.length <= LIMITS.idMax &&
    !/[\u0000-\u001f\u007f]/.test(id) ? id : null;
}

// Imagem: só https pública (sem credenciais embutidas) ou dataURL
// png/jpeg/webp pequeno. Sem http, javascript:, blob: nem SVG (script).
function sanitizeImg(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') return null;
  if (raw.startsWith('data:')) {
    return raw.length <= LIMITS.imgDataMax && DATA_IMG_RE.test(raw)
      ? raw : null;
  }
  if (raw.length > LIMITS.imgUrlMax) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return url.href;
}

// entry de spawn -> { name, img?, id? } limpo, ou null se inválido.
function sanitizeEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const name = sanitizeName(raw.name);
  if (!name) return null;
  const img = sanitizeImg(raw.img ?? raw.image);
  if (img === null) return null;
  const id = sanitizeId(raw.id ?? raw.userId);
  if (id === null) return null;
  const entry = { name };
  if (img !== undefined) entry.img = img;
  if (id !== undefined) entry.id = id;
  return entry;
}

// --- Stage: validação estrutural rasa + cópia limpa (só campos conhecidos).
// Validação semântica (spawn/finish jogáveis etc.) é de stages.js/app.
function sanitizeMoveSpin(obj, out) {
  if (obj.move !== undefined) {
    const m = obj.move;
    if (!isPlainObject(m) ||
        !finiteIn(m.dx ?? 0, -1600, 1600) || !finiteIn(m.dy ?? 0, -900, 900) ||
        !finiteIn(m.period ?? 1, 0.1, 120) || !finiteIn(m.phase ?? 0, -100, 100)) {
      return false;
    }
    out.move = { dx: m.dx ?? 0, dy: m.dy ?? 0, period: m.period ?? 1, phase: m.phase ?? 0 };
  }
  if (obj.spin !== undefined) {
    const s = obj.spin;
    if (!isPlainObject(s) ||
        (s.cx !== undefined && !finiteIn(s.cx, -800, 2400)) ||
        (s.cy !== undefined && !finiteIn(s.cy, -450, 1350)) ||
        !finiteIn(s.speed ?? 0, -20, 20) || !finiteIn(s.angle ?? 0, -100, 100)) {
      return false;
    }
    out.spin = { speed: s.speed ?? 0, angle: s.angle ?? 0 };
    if (s.cx !== undefined) out.spin.cx = s.cx;
    if (s.cy !== undefined) out.spin.cy = s.cy;
  }
  return true;
}

function sanitizeStageObject(obj) {
  if (!isPlainObject(obj) || !STAGE_TYPES.has(obj.type)) return null;
  const out = { type: obj.type };
  const X = (v) => finiteIn(v, -800, 2400);
  const Y = (v) => finiteIn(v, -450, 1350);
  switch (obj.type) {
    case 'poly': {
      if (!Array.isArray(obj.points) || obj.points.length < 3 ||
          obj.points.length > LIMITS.stagePointsMax) return null;
      out.points = [];
      for (const p of obj.points) {
        if (!Array.isArray(p) || p.length !== 2 || !X(p[0]) || !Y(p[1])) return null;
        out.points.push([p[0], p[1]]);
      }
      break;
    }
    case 'rect':
    case 'zone': {
      if (!X(obj.x) || !Y(obj.y) ||
          !finiteIn(obj.w, 1, 3200) || !finiteIn(obj.h, 1, 1800)) return null;
      Object.assign(out, { x: obj.x, y: obj.y, w: obj.w, h: obj.h });
      if (obj.type === 'rect') {
        if (obj.angle !== undefined && !finiteIn(obj.angle, -100, 100)) return null;
        if (obj.angle !== undefined) out.angle = obj.angle;
      } else {
        if (obj.kind !== 'finish' && obj.kind !== 'danger') return null;
        out.kind = obj.kind;
      }
      break;
    }
    case 'circle':
      if (!X(obj.x) || !Y(obj.y) || !finiteIn(obj.r, 1, 900)) return null;
      Object.assign(out, { x: obj.x, y: obj.y, r: obj.r });
      break;
    case 'bar':
      if (!X(obj.x1) || !Y(obj.y1) || !X(obj.x2) || !Y(obj.y2) ||
          !finiteIn(obj.thick ?? 12, 1, 200)) return null;
      Object.assign(out, {
        x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2, thick: obj.thick ?? 12,
      });
      break;
    case 'spawn':
      if (!X(obj.x) || !Y(obj.y) || !finiteIn(obj.w ?? 200, 1, 1600)) return null;
      Object.assign(out, { x: obj.x, y: obj.y, w: obj.w ?? 200 });
      break;
  }
  if (obj.color !== undefined) {
    if (typeof obj.color !== 'string' || !COLOR_RE.test(obj.color)) return null;
    out.color = obj.color;
  }
  if (obj.type !== 'zone' && obj.type !== 'spawn' && !sanitizeMoveSpin(obj, out)) {
    return null;
  }
  return out;
}

// Aceita objeto ou string JSON. -> { stage } ou { error }.
function sanitizeStage(raw) {
  let stage = raw;
  if (typeof raw === 'string') {
    if (raw.length > LIMITS.stageJsonMax) return { error: 'stage-too-large' };
    try { stage = JSON.parse(raw); } catch { return { error: 'stage-invalid-json' }; }
  }
  if (!isPlainObject(stage)) return { error: 'stage-invalid' };
  if (stage.version !== undefined && stage.version !== 1) {
    return { error: 'stage-version-unsupported' };
  }
  if (!Array.isArray(stage.objects) || stage.objects.length < 1 ||
      stage.objects.length > LIMITS.stageObjectsMax) {
    return { error: 'stage-objects-invalid' };
  }
  const out = { version: 1, objects: [] };
  if (stage.name !== undefined) {
    if (typeof stage.name !== 'string' || [...stage.name].length > 60 ||
        /[\u0000-\u001f\u007f]/.test(stage.name)) {
      return { error: 'stage-name-invalid' };
    }
    out.name = stage.name.trim();
  }
  if (stage.gravity !== undefined) {
    if (!finiteIn(stage.gravity, 0, 6000)) return { error: 'stage-gravity-invalid' };
    out.gravity = stage.gravity;
  }
  for (let i = 0; i < stage.objects.length; i++) {
    const clean = sanitizeStageObject(stage.objects[i]);
    if (!clean) return { error: `stage-object-invalid:${i}` };
    out.objects.push(clean);
  }
  return { stage: out };
}

// Cópia JSON-segura com tetos, para estado/eventos saírem por postMessage
// sem funções, ciclos nem payload gigante.
function safeClone(value, depth = 0) {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') return value.slice(0, 2000);
  if (depth >= 5 || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, 250).map((v) => safeClone(v, depth + 1));
  }
  const out = {};
  for (const key of Object.keys(value).slice(0, 50)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const v = safeClone(value[key], depth + 1);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

// Origem allowlistada a partir de ?allowOrigin=: origem exata https
// (http só localhost), sem path/query/credencial, nunca '*'.
function parseAllowOrigin(raw) {
  if (typeof raw !== 'string' || raw === '*' || raw === 'null') return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    return null;
  }
  return url.origin;
}

let uninstallCurrent = null;

// installAPI(app, opts?) -> api (também window.Bolinhas no navegador).
// opts só para teste/coordenador: { window, now } injetáveis.
export function installAPI(app, opts = {}) {
  if (!app || typeof app !== 'object') {
    throw new TypeError('installAPI: app inválido');
  }
  if (uninstallCurrent) uninstallCurrent();

  const win = opts.window ??
    (typeof window !== 'undefined' ? window : null);
  const now = opts.now ?? (() => Date.now());

  // --- allowlist de origens
  const allowedOrigins = new Set();
  let fileProtocol = false;
  if (win?.location) {
    fileProtocol = win.location.protocol === 'file:';
    if (win.location.origin && win.location.origin !== 'null') {
      allowedOrigins.add(win.location.origin);
    }
    try {
      const params = new URLSearchParams(win.location.search ?? '');
      for (const raw of params.getAll('allowOrigin')) {
        for (const part of raw.split(',')) {
          const origin = parseAllowOrigin(part.trim());
          if (origin) allowedOrigins.add(origin);
        }
      }
    } catch { /* search malformada: só mesma origem */ }
  }
  const originAllowed = (origin) =>
    allowedOrigins.has(origin) || (fileProtocol && origin === 'null');

  // Origens que já mandaram mensagem válida: recebem eventos de saída.
  const trustedPeers = new Map(); // origin -> source window

  // --- rate-limit (token bucket por ação)
  const buckets = new Map();
  function takeToken(action) {
    const [burst, perSec] = RATE[action] ?? [10, 5];
    const t = now();
    let b = buckets.get(action);
    if (!b) { b = { tokens: burst, last: t }; buckets.set(action, b); }
    b.tokens = Math.min(burst, b.tokens + ((t - b.last) / 1000) * perSec);
    b.last = t;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  // --- eventos locais
  const listeners = new Map(); // event -> Set<cb>
  function emitLocal(event, data) {
    for (const key of [event, '*']) {
      const set = listeners.get(key);
      if (!set) continue;
      for (const cb of [...set]) {
        try { cb(data, event); } catch { /* listener quebrado não derruba o jogo */ }
      }
    }
  }
  function broadcast(event, data) {
    emitLocal(event, data);
    if (!win?.parent || win.parent === win) return;
    const msg = { type: 'bolinhas-event', event, data: safeClone(data) };
    const targets = new Set(allowedOrigins);
    for (const origin of trustedPeers.keys()) targets.add(origin);
    // targetOrigin exato: só entrega se o pai for mesmo daquela origem.
    for (const origin of targets) {
      try {
        win.parent.postMessage(msg, origin === 'null' ? '*' : origin);
      } catch { /* pai fechado/origem trocou: ignora */ }
    }
  }

  const appHasEvents = typeof app.on === 'function';
  const appUnsubscribes = [];
  if (appHasEvents) {
    for (const event of API_EVENTS) {
      try {
        const off = app.on(event, (data) => broadcast(event, data));
        if (typeof off === 'function') appUnsubscribes.push(off);
      } catch { /* app sem esse evento: segue */ }
    }
  }
  // Sem app.on, sintetiza o evento da ação; com app.on, o app é a fonte.
  const synth = (event, data) => { if (!appHasEvents) broadcast(event, data); };

  // --- delegação com validação + rate-limit. Toda ação devolve
  // { ok:true, result? } | { ok:false, reason }.
  function delegate(action, fn, synthEvent, synthData) {
    if (!takeToken(action)) return fail('rate-limited');
    if (typeof app[action] !== 'function') return fail('not-implemented');
    let result;
    try {
      result = fn();
    } catch {
      return fail('app-error');
    }
    if (isPlainObject(result) && result.ok === false) {
      return fail(typeof result.reason === 'string' ? result.reason : 'rejected');
    }
    if (synthEvent) synth(synthEvent, synthData);
    return result === undefined ? { ok: true } : { ok: true, result: safeClone(result) };
  }

  function readState() {
    if (!takeToken('getState')) return fail('rate-limited');
    if (typeof app.getState !== 'function') return fail('not-implemented');
    try {
      const state = safeClone(app.getState());
      return state === undefined || state === null
        ? fail('state-unavailable') : { ok: true, result: state };
    } catch {
      return fail('app-error');
    }
  }

  const api = {
    start() {
      return delegate('start', () => app.start(), 'started', {});
    },
    pause() {
      return delegate('pause', () => app.pause(), 'paused', {});
    },
    resume() {
      return delegate('resume', () => app.resume(), 'resumed', {});
    },
    reset() {
      return delegate('reset', () => app.reset(), 'reset', {});
    },
    spawn(entry) {
      const clean = sanitizeEntry(entry);
      if (!clean) return fail('entry-invalid');
      return delegate('spawn', () => app.spawn(clean), 'spawn', { entry: clean });
    },
    eliminate(name) {
      const clean = sanitizeName(name);
      if (!clean) return fail('name-invalid');
      return delegate('eliminate', () => app.eliminate(clean),
        'eliminated', { name: clean });
    },
    boost(name) {
      const clean = sanitizeName(name);
      if (!clean) return fail('name-invalid');
      return delegate('boost', () => app.boost(clean), 'boost', { name: clean });
    },
    setStage(stageJson) {
      const { stage, error } = sanitizeStage(stageJson);
      if (error) return fail(error);
      return delegate('setStage', () => app.setStage(stage));
    },
    getState() {
      const r = readState();
      return r.ok ? r.result : null;
    },
    on(event, cb) {
      if (typeof event !== 'string' || event.length < 1 || event.length > 40 ||
          typeof cb !== 'function') {
        return () => {};
      }
      let set = listeners.get(event);
      if (!set) { set = new Set(); listeners.set(event, set); }
      if (set.size >= LIMITS.listenersPerEvent) return () => {};
      set.add(cb);
      return () => set.delete(cb);
    },
  };

  // --- postMessage
  const seenRequests = new Map(); // `${origin}|${requestId}` -> timestamp
  function onMessage(ev) {
    if (!ev || !originAllowed(ev.origin)) return;
    const data = ev.data;
    if (!isPlainObject(data) || data.type !== 'bolinhas') return;
    const action = data.action;
    if (typeof action !== 'string' || !(action in RATE)) return;

    if (ev.source) trustedPeers.set(ev.origin, ev.source);

    const requestId = sanitizeId(data.requestId);
    const ack = (payload) => {
      if (requestId === undefined || requestId === null || !ev.source) return;
      try {
        ev.source.postMessage(
          { type: 'bolinhas-ack', requestId, ...payload },
          ev.origin === 'null' ? '*' : ev.origin,
        );
      } catch { /* remetente sumiu */ }
    };

    if (requestId !== undefined && requestId !== null) {
      const key = `${ev.origin}|${requestId}`;
      const seenAt = seenRequests.get(key);
      if (seenAt !== undefined && now() - seenAt < 60_000) {
        ack({ ok: true, duplicate: true });
        return;
      }
      seenRequests.set(key, now());
      if (seenRequests.size > 256) {
        for (const [k, t] of seenRequests) {
          if (now() - t >= 60_000) seenRequests.delete(k);
        }
        while (seenRequests.size > 256) {
          seenRequests.delete(seenRequests.keys().next().value);
        }
      }
    }

    let result;
    switch (action) {
      case 'ping':
        result = takeToken('ping') ? { ok: true, result: 'pong' }
          : fail('rate-limited');
        break;
      case 'spawn':
        result = api.spawn(data.entry ?? { name: data.name, img: data.img ?? data.image, id: data.id });
        break;
      case 'eliminate':
        result = api.eliminate(data.name);
        break;
      case 'boost':
        result = api.boost(data.name);
        break;
      case 'setStage':
        result = api.setStage(data.stage ?? data.stageJson);
        break;
      case 'getState':
        result = readState();
        break;
      default: // start | pause | resume | reset
        result = api[action]();
    }
    ack(result);
  }

  if (win?.addEventListener) win.addEventListener('message', onMessage);
  if (win) win.Bolinhas = api;

  uninstallCurrent = () => {
    if (win?.removeEventListener) win.removeEventListener('message', onMessage);
    for (const off of appUnsubscribes) { try { off(); } catch { /* idem */ } }
    listeners.clear();
    if (win && win.Bolinhas === api) delete win.Bolinhas;
    uninstallCurrent = null;
  };

  return api;
}
