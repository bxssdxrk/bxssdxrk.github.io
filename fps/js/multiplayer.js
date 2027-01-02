// Multiplayer 1v1 P2P do FPS via PeerJS (dados + voz na mesma lib).
//
// DECISÃO (pedido do bx, 2027-01-02): trocar o Trystero (sistema do
// /vampiro: 3 estratégias de sinalização MQTT/BitTorrent/Nostr em
// paralelo, lobby por sala conhecida) por PeerJS + broker público
// PeerJS Cloud. Comparação honesta:
//  + PeerJS: API muito mais simples (connect/call), mídia (voz) nativa
//    na mesma conexão, sinalização central rápida e previsível, ID do
//    host derivado do código da sala ('fps-bx-<CODIGO>') dispensa
//    descoberta: guest conecta direto.
//  - PeerJS: broker é PONTO ÚNICO de falha (0.peerjs.com fora do ar ou
//    bloqueado na rede = ninguém conecta; no Trystero, uma estratégia
//    cair ainda deixava outras duas). ID previsível: quem sabe/adivinha
//    o código de 6 chars pode tentar entrar/ocupar o ID do host
//    (mitigado pelo handshake hello/ack com papel/versão e por travar
//    no primeiro oponente; terceiro é ignorado). Sem lobby nativo:
//    lista pública aqui é um peer-lobby conhecido (ver Lobby abaixo),
//    que é um navegador de jogador — pode cair/censurar a lista;
//    entrar por código NÃO depende do lobby.
//  = NAT: igual nos dois (WebRTC puro). PeerJS default só traz STUN do
//    Google; aqui passamos iceServers próprios reaproveitando o TURN
//    static-auth/freeturn do sistema anterior (essencial em NAT
//    simétrico de operadora). TURN público compartilhado pode limitar.
//  = Privacidade: broker vê IDs/IPs de sinalização; lobby vê código/
//    nick/opções de quem anuncia (sala pública). Sala privada = não
//    anunciar, só passar o código.
//
// API pública mantida p/ main.js não mudar: Coop (connect/on/send/
// leave/addStream/removeStream/roomOptions/connected/peerId) e Lobby
// (startBrowser/announce/close/list/on('rooms')). Eventos Coop:
// 'status','diag','hello','peerJoin','peerLeave','peerStream' e as
// ações state/shot/hit/round/buy/evt já validadas/sanitizadas.
//
// Loader injetável p/ testes: new Coop({ Peer }) / { peerFactory } /
// { loadPeerJs }, idem Lobby. Sem injeção: carrega peerjs.min.js de
// CDN (jsdelivr, fallback unpkg) e usa o global Peer.
export const GAME_VERSION = 'fps-v1';
export const HOST_TIMEOUT_MS = 5 * 60 * 1000;
export const GUEST_TIMEOUT_MS = 120 * 1000;
export const PEER_PREFIX = 'fps-bx-';
export const LOBBY_PEER_ID = 'fps-bx-lobby-v1';
export const PEERJS_CDNS = [
  'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js',
  'https://unpkg.com/peerjs@1.5.5/dist/peerjs.min.js',
];
const ACTIONS = ['hello', 'state', 'shot', 'hit', 'round', 'buy', 'evt', 'bye'];
export const hostPeerId = code => PEER_PREFIX + String(code ?? '').toUpperCase().trim();

export function makeRoomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function sanitizeNickNet(raw) {
  const clean = String(raw ?? '')
    .replace(/[<>&"'`\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 16);
  return clean || 'Jogador';
}

function sanitizeShortText(raw, max = 32) {
  return String(raw ?? '')
    .replace(/[<>&"'`\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// Opções da sala que o host manda no hello; guest adota as do host.
// Defaults: sem bhop, money 800, mapa 'arena', primeiro a 5 rounds.
export function sanitizeRoomOptions(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    bhop: o.bhop === true || o.bhop === 1 || o.bhop === 'true',
    bodycam: o.bodycam === true || o.bodycam === 1 || o.bodycam === 'true',
    // voz: default LIGADA (host desliga no menu/pausa); modo global|proximity
    voice: o.voice === undefined ? true : (o.voice === true || o.voice === 1 || o.voice === 'true'),
    voiceMode: o.voiceMode === 'proximity' ? 'proximity' : 'global',
    money: clampInt(o.money, 0, 100000, 800),
    map: sanitizeShortText(o.map, 32) || 'arena',
    roundsToWin: clampInt(o.roundsToWin, 1, 30, 5),
    difficulty: sanitizeShortText(o.difficulty, 16) || 'normal',
  };
}

// Aceita opções flat ({bhop, money, ...}) ou aninhadas
// ({roomOptions:{...}} / {options:{...}}); retorna null se nada veio.
function pickRoomOptions(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.roomOptions && typeof input.roomOptions === 'object') return input.roomOptions;
  if (input.options && typeof input.options === 'object') return input.options;
  const flat = {};
  let found = false;
  for (const k of ['bhop', 'bodycam', 'voice', 'voiceMode', 'money', 'map', 'roundsToWin', 'difficulty']) {
    if (k in input) { flat[k] = input[k]; found = true; }
  }
  return found ? flat : null;
}

// Valida um anúncio do lobby. Retorna entrada limpa ou null.
// Nada daqui vai para innerHTML na UI (só textContent), mas sanitizamos
// mesmo assim: payload de estranho não é confiável.
export function sanitizeAnnounce(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const code = String(data.code ?? '').toUpperCase().trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  const opts = sanitizeRoomOptions(data);
  const createdAt = Number(data.createdAt);
  return {
    code,
    nick: sanitizeNickNet(data.nick),
    map: opts.map,
    bhop: opts.bhop,
    bodycam: opts.bodycam,
    voice: opts.voice,
    voiceMode: opts.voiceMode,
    money: opts.money,
    roundsToWin: opts.roundsToWin,
    difficulty: opts.difficulty,
    players: Math.min(2, Math.max(1, Math.floor(Number(data.players) || 1))),
    version: sanitizeShortText(data.version, 12),
    compatible: data.version === GAME_VERSION,
    createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : nowMs,
    lastSeen: nowMs,
  };
}

// Voz por proximidade: ganho cheio até `full` m, zero a partir de `zero` m
// (curva suave); pan = componente lateral normalizada (-1 esq .. 1 dir).
export function proximityAudio(distance, lateral = 0, { full = 4, zero = 22 } = {}) {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : zero;
  const t = Math.min(1, Math.max(0, (d - full) / Math.max(1, zero - full)));
  const gain = Math.pow(1 - t, 1.5);
  const pan = Math.min(1, Math.max(-1, Number.isFinite(lateral) ? lateral : 0)) * 0.85;
  return { gain, pan };
}

// ---------- Validação de payload de estranho ----------
// O oponente é um estranho com o código da sala: nada que ele manda é
// confiável. Teto de tamanho, profundidade, strings e arrays; chaves
// perigosas fora; campos numéricos conhecidos têm que ser número finito
// quando presentes. Retorna cópia limpa ou null (descarta a mensagem).
const MAX_PAYLOAD_CHARS = 8192;
const NUMERIC_FIELDS = new Set([
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll', 'hp', 'armor',
  'dmg', 'damage', 'amount', 'price', 'money', 'round', 'score', 't',
  'time', 'speed', 'ammo', 'health', 'dirX', 'dirY', 'dirZ',
]);

function cleanValue(value, depth) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return value.length <= 512 ? value : undefined;
  if (depth > 3) return undefined;
  if (Array.isArray(value)) {
    if (value.length > 64) return undefined;
    const out = [];
    for (const item of value) {
      const clean = cleanValue(item, depth + 1);
      if (clean === undefined) return undefined;
      out.push(clean);
    }
    return out;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length > 64) return undefined;
    const out = {};
    for (const key of keys) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (key.length > 64) return undefined;
      const clean = cleanValue(value[key], depth + 1);
      if (clean === undefined) return undefined;
      out[key] = clean;
    }
    return out;
  }
  return undefined; // function/symbol/undefined/bigint
}

function validatePayload(name, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  try {
    if (JSON.stringify(data).length > MAX_PAYLOAD_CHARS) return null;
  } catch (e) { return null; }
  if ('_seq' in data && (!Number.isInteger(data._seq) || data._seq < 0)) return null;
  const clean = cleanValue(data, 0);
  if (!clean) return null;
  for (const key of Object.keys(clean)) {
    if (NUMERIC_FIELDS.has(key) && typeof clean[key] !== 'number') return null;
  }
  return clean;
}

// Ritmo máximo por ação (janela de 1s): state é o mais frequente.
const RATE_CAPS = { state: 240, shot: 120 };
const RATE_CAP_DEFAULT = 60;

// ---------- Diagnóstico ICE (wrapper de RTCPeerConnection) ----------
const iceDiagSinks = new Map(); // chave -> { fn, refs }
export function addIceDiagSink(fn, key = fn) {
  if (typeof fn !== 'function') return () => {};
  const existing = iceDiagSinks.get(key);
  if (existing) existing.refs++;
  else iceDiagSinks.set(key, { fn, refs: 1 });
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const entry = iceDiagSinks.get(key);
    if (!entry) return;
    if (--entry.refs <= 0) iceDiagSinks.delete(key);
  };
}
function emitIceDiag(msg) {
  if (!iceDiagSinks.size) {
    try { console.log(`[coop ice] ${msg}`); } catch (e) {}
    return;
  }
  // Só o sink mais recente: Coop e Lobby renderizam no mesmo painel, e
  // entregar para todos duplicaria cada linha.
  const { fn } = [...iceDiagSinks.values()].at(-1);
  try { fn(msg); } catch (e) {}
}

let icePcCounter = 0;
function parseCandidate(event) {
  const c = event?.candidate;
  if (!c) return null; // fim da coleta
  let type = c.type || null;
  let protocol = c.protocol || null;
  const text = typeof c.candidate === 'string' ? c.candidate : '';
  if (!type) type = text.match(/\btyp\s+(\S+)/)?.[1] || 'desconhecido';
  if (!protocol) protocol = text.match(/^candidate:\S+\s+\d+\s+(\S+)/)?.[1]?.toLowerCase() || '?';
  return { type, protocol };
}
function describeIceServers(config) {
  try {
    const urls = (config?.iceServers || []).flatMap(e => Array.isArray(e?.urls) ? e.urls : [e?.urls]).filter(Boolean);
    if (!urls.length) return 'sem iceServers';
    const counts = {};
    for (const u of urls) {
      const kind = String(u).split(':')[0];
      counts[kind] = (counts[kind] || 0) + 1;
    }
    return `iceServers: ${Object.entries(counts).map(([k, n]) => `${n}x ${k}`).join(', ')}`;
  } catch (e) { return 'iceServers: ?'; }
}
function attachIceDiagnostics(pc, config) {
  const id = ++icePcCounter;
  const counts = new Map(); // "tipo/protocolo" -> n
  const seenCombos = new Set();
  const seenErrors = new Map(); // "código|url" -> repetições suprimidas
  let summaryLoggedFor = null;
  const summary = reason => {
    const parts = [...counts.entries()].map(([k, n]) => `${k}=${n}`);
    const suppressed = [...seenErrors.values()].reduce((a, b) => a + b, 0);
    emitIceDiag(`ICE pc#${id} resumo (${reason}): candidatos ${parts.length ? parts.join(' ') : 'NENHUM'}; estado=${pc.iceConnectionState || '?'}/${pc.connectionState || '?'}${suppressed ? `; erros de candidato repetidos suprimidos: ${suppressed}` : ''}`);
    try {
      pc.getStats?.().then(stats => {
        let selected = null;
        stats.forEach(r => {
          if (r.type === 'candidate-pair' && (r.selected || r.state === 'succeeded')) selected = r;
        });
        if (selected) {
          const local = stats.get(selected.localCandidateId);
          emitIceDiag(`ICE pc#${id} par selecionado: local=${local?.candidateType || '?'} protocolo=${local?.protocol || '?'}`);
        }
      }).catch(() => {});
    } catch (e) {}
  };
  emitIceDiag(`ICE pc#${id} criada (${describeIceServers(config)})`);
  const on = (name, fn) => {
    try {
      if (typeof pc.addEventListener === 'function') pc.addEventListener(name, fn);
      else {
        const prop = 'on' + name;
        const prev = pc[prop];
        pc[prop] = e => { try { prev?.call(pc, e); } catch (err) {} fn(e); };
      }
    } catch (e) {}
  };
  on('icecandidate', event => {
    const parsed = parseCandidate(event);
    if (!parsed) { summary('fim da coleta'); return; }
    const combo = `${parsed.type}/${parsed.protocol}`;
    counts.set(combo, (counts.get(combo) || 0) + 1);
    if (!seenCombos.has(combo)) {
      seenCombos.add(combo);
      emitIceDiag(`ICE pc#${id} candidato ${combo}`);
    }
  });
  on('icecandidateerror', event => {
    const key = `${event?.errorCode || '?'}|${event?.url || '?'}`;
    if (seenErrors.has(key)) { seenErrors.set(key, seenErrors.get(key) + 1); return; }
    seenErrors.set(key, 0);
    emitIceDiag(`ICE pc#${id} erro de candidato: código=${event?.errorCode || '?'} ${event?.errorText || ''} url=${event?.url || '?'}`);
  });
  on('iceconnectionstatechange', () => {
    const state = pc.iceConnectionState || '?';
    emitIceDiag(`ICE pc#${id} iceConnectionState=${state}`);
    if (['failed', 'connected', 'completed'].includes(state) && summaryLoggedFor !== state) {
      summaryLoggedFor = state;
      summary(state);
    }
  });
  on('connectionstatechange', () => {
    emitIceDiag(`ICE pc#${id} connectionState=${pc.connectionState || '?'}`);
  });
  return pc;
}

// Instala o wrapper (idempotente). Subclasse preserva instanceof tanto
// da classe original quanto da nova; statics são herdados. Se o
// navegador recusar a subclasse, volta ao original sem quebrar nada.
export function installIceDiagnostics(target = globalThis) {
  try {
    const Original = target?.RTCPeerConnection;
    if (typeof Original !== 'function') return false;
    if (Original.__fpsIceDiag) return true;
    class InstrumentedRTCPeerConnection extends Original {
      constructor(...args) {
        super(...args);
        try { attachIceDiagnostics(this, args[0]); } catch (e) {}
      }
    }
    Object.defineProperty(InstrumentedRTCPeerConnection, 'name', { value: 'RTCPeerConnection' });
    InstrumentedRTCPeerConnection.__fpsIceDiag = true;
    InstrumentedRTCPeerConnection.__original = Original;
    target.RTCPeerConnection = InstrumentedRTCPeerConnection;
    return target.RTCPeerConnection === InstrumentedRTCPeerConnection;
  } catch (e) {
    return false;
  }
}
// Antes de qualquer Peer: o PeerJS é carregado depois (CDN).
installIceDiagnostics();

// 3 STUN + 9 TURN (abaixo) = 12 iceServers no total.
const STUN_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.metered.ca:80',
];

// Open Relay Project (Metered): TURN gratuito via static-auth público e
// documentado (metered.ca/tools/openrelay): segredo
// "openrelayprojectsecret", username "<expiração-unix>:<rótulo>",
// credential = base64(HMAC-SHA1(segredo, username)). Sem cadastro.
// Dois hosts (staticauth + relay sucessor) nas portas 80/443, +
// freeturn.net (free/free; DNS instável em relatos — rota extra).
const TURN_STATIC_AUTH = {
  host: 'staticauth.openrelay.metered.ca',
  secret: 'openrelayprojectsecret',
};
const TURN_EXTRA_HOSTS = ['relay.metered.ca'];
const TURN_FREETURN = [
  'turn:freeturn.net:3478',
  'turn:freeturn.net:3478?transport=tcp',
  'turns:freeturn.net:5349?transport=tcp',
].map(urls => ({ urls, username: 'free', credential: 'free' }));
let turnConfigCache = null;
let turnConfigPromise = null;

export async function buildTurnConfig(nowMs = Date.now(), force = false) {
  if (!force && turnConfigCache && turnConfigCache.expiresAt > nowMs + 60_000) {
    return turnConfigCache.config;
  }
  if (turnConfigPromise) return turnConfigPromise;
  turnConfigPromise = (async () => {
    const expiresAt = nowMs + 12 * 3600 * 1000;
    let staticAuth = [];
    try {
      const subtle = globalThis.crypto?.subtle;
      if (subtle) {
        const username = `${Math.floor(expiresAt / 1000)}:fps-duelo`;
        const key = await subtle.importKey(
          'raw', new TextEncoder().encode(TURN_STATIC_AUTH.secret),
          { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'],
        );
        const sig = await subtle.sign('HMAC', key, new TextEncoder().encode(username));
        const credential = btoa(String.fromCharCode(...new Uint8Array(sig)));
        staticAuth = [TURN_STATIC_AUTH.host, ...TURN_EXTRA_HOSTS].flatMap(host => [
          `turn:${host}:80`,
          `turn:${host}:443?transport=tcp`,
          `turns:${host}:443?transport=tcp`,
        ]).map(urls => ({ urls, username, credential }));
      }
    } catch (e) {
      staticAuth = []; // static-auth é bônus; o freeturn abaixo continua
    }
    const config = [...staticAuth, ...TURN_FREETURN];
    turnConfigCache = { config, expiresAt };
    turnConfigPromise = null;
    return config;
  })();
  return turnConfigPromise;
}



// ---------- PeerJS: loader + iceServers ----------
let peerJsPromise = null;
export function loadPeerJs(injected) {
  if (injected) return Promise.resolve(injected);
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  if (peerJsPromise) return peerJsPromise;
  peerJsPromise = (async () => {
    let lastErr = null;
    for (const url of PEERJS_CDNS) {
      try {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = url; s.async = true;
          s.onload = resolve;
          s.onerror = () => reject(new Error('falha ao carregar ' + url));
          document.head.appendChild(s);
        });
        if (globalThis.Peer) return globalThis.Peer;
        lastErr = new Error('PeerJS carregou sem expor Peer global');
      } catch (e) { lastErr = e; }
    }
    peerJsPromise = null;
    throw lastErr || new Error('PeerJS indisponível (CDN/internet)');
  })();
  return peerJsPromise;
}
function peerFactoryOf(options = {}) {
  if (typeof options.peerFactory === 'function') return options.peerFactory;
  if (typeof options.Peer === 'function') {
    const P = options.Peer;
    return (id, opts) => (id ? new P(id, opts) : new P(opts));
  }
  return null;
}
export async function buildIceServers() {
  const turn = await buildTurnConfig();
  return [...STUN_SERVERS.map(urls => ({ urls })), ...turn];
}
export async function buildPeerOptions(extra = {}) {
  return { debug: 0, config: { iceServers: await buildIceServers() }, ...extra };
}
// compat: nome antigo devolvia config do Trystero; agora opções PeerJS
export const buildJoinConfig = () => buildPeerOptions();

const fmtCountdown = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const emptyStream = () => {
  try { return new MediaStream(); } catch (e) { return null; }
};

// ---------- Coop (duelo 1v1) ----------
export class Coop {
  constructor(options = {}) {
    this._ctorOptions = options;
    this.nick = sanitizeNickNet(options.nick);
    this.roomOptions = sanitizeRoomOptions(pickRoomOptions(options));
    this.peer = null;
    this.conn = null;
    this.mediaConn = null;
    this.isHost = false;
    this.code = null;
    this.peerId = null;
    this.peerNick = null;
    this.handlers = {};
    this.connected = false;
    this.phase = 'idle';
    this.diagnostics = [];
    this._pending = null;
    this._generation = 0;
    this._statusTimer = null;
    this._retryTimer = null;
    this._sendSeq = 0;
    this._seenSeq = new Set();
    this._lastSeq = {};
    this._rate = new Map();
    this._helloEmitted = false;
    this._localStream = null;
    this._remoteStreamSeen = false;
    this._removeIceSink = null;
  }
  get state() {
    if (this.connected) return 'connected';
    if (this._pending && !this._pending.settled) return 'connecting';
    if (this.peer) return 'waiting';
    return 'idle';
  }
  on(name, fn) { this.handlers[name] = fn; return this; }
  emit(name, data) { try { this.handlers[name]?.(data); } catch (e) { console.warn(e); } }
  diag(msg) {
    let time = '';
    try { time = new Date().toLocaleTimeString('pt-BR'); } catch (e) {}
    const line = `[coop ${time}] ${msg}`;
    this.diagnostics.push(line);
    if (this.diagnostics.length > 240) this.diagnostics.shift();
    try { console.log(line); } catch (e) {}
    this.emit('diag', line);
  }
  _setPhase(phase, message) {
    this.phase = phase;
    this._statusMessage = message;
    this._emitStatus();
  }
  _emitStatus() {
    const pending = this._pending;
    const remainingMs = pending && !pending.settled
      ? Math.max(0, pending.deadline - Date.now()) : null;
    this.emit('status', {
      phase: this.phase, message: this._statusMessage || '', code: this.code,
      isHost: this.isHost, remainingMs,
      countdown: remainingMs != null ? fmtCountdown(remainingMs) : null,
      strategy: 'peerjs', peerNick: this.peerNick,
      roomOptions: { ...this.roomOptions }, relays: this.relayStatus(),
    });
  }
  relayStatus() {
    return [{ name: 'peerjs', open: this.peer && !this.peer.disconnected && !this.peer.destroyed ? 1 : 0, total: 1 }];
  }
  _phaseMessage() {
    const pending = this._pending;
    const left = pending ? fmtCountdown(pending.deadline - Date.now()) : '';
    switch (this.phase) {
      case 'loading': return '⏳ Carregando PeerJS...';
      case 'signaling': return this.isHost
        ? `⏳ Sala ${this.code} criada no broker PeerJS. Aguardando oponente até ${left}. Passe o código ou espere alguém entrar pela lista pública.`
        : `⏳ Procurando sala ${this.code} no broker PeerJS... até ${left}.`;
      case 'negotiating': return '🤝 Oponente encontrado! Negociando conexão P2P...';
      case 'handshaking': return '🤝 Conexão P2P aberta. Confirmando handshake...';
      case 'connected': return `✅ Conectado com ${this.peerNick || 'oponente'}! Iniciando...`;
      default: return this._statusMessage || '';
    }
  }

  // connect(code, isHost, options?) — host registra id 'fps-bx-<CODIGO>';
  // guest conecta direto nesse id (retry até o host aparecer/timeout).
  // Resolve com peerId SÓ após handshake hello/ack dos dois lados.
  connect(code, isHost, optionsOrTimeout, maybeOptions = {}) {
    let options = maybeOptions;
    let timeoutMs = null;
    if (typeof optionsOrTimeout === 'number') timeoutMs = optionsOrTimeout;
    else if (optionsOrTimeout && typeof optionsOrTimeout === 'object') options = optionsOrTimeout;
    timeoutMs = timeoutMs ?? options.timeoutMs ?? (isHost ? HOST_TIMEOUT_MS : GUEST_TIMEOUT_MS);
    const normalized = String(code ?? '').toUpperCase().trim();
    if (!normalized) return Promise.reject(new Error('Digite o código da sala para conectar.'));
    if (this.connected) return Promise.resolve(this.peerId);
    if (this._pending && !this._pending.settled) return this._pending.promise;
    if (options.nick) this.nick = sanitizeNickNet(options.nick);
    const picked = pickRoomOptions(options);
    if (picked) this.roomOptions = sanitizeRoomOptions(picked);
    this.code = normalized;
    this.isHost = !!isHost;
    const generation = ++this._generation;
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const pending = {
      generation, deadline: Date.now() + timeoutMs, promise, resolve, reject,
      settled: false, timer: null,
    };
    pending.timer = setTimeout(() => {
      if (pending.settled || generation !== this._generation) return;
      this.diag(`timeout na fase ${this.phase}`);
      this._teardown({ pendingError: this._timeoutError() });
    }, timeoutMs);
    this._pending = pending;
    clearInterval(this._statusTimer);
    this._statusTimer = setInterval(() => {
      if (pending.settled || this._pending !== pending) { clearInterval(this._statusTimer); return; }
      this._statusMessage = this._phaseMessage();
      this._emitStatus();
    }, 1000);
    this._statusTimer?.unref?.();
    this._removeIceSink = addIceDiagSink(line => this.diag(line), this);
    this._startPeer(options, generation).catch(err => {
      if (generation !== this._generation || pending.settled) return;
      this._teardown({ pendingError: err instanceof Error ? err : new Error(String(err)) });
    });
    return promise;
  }
  _timeoutError() {
    const stuck = {
      loading: 'carregando o PeerJS (CDN/internet)',
      signaling: this.isHost
        ? 'esperando oponente entrar (ninguém conectou no código)'
        : 'procurando a sala (host não apareceu no broker — confira o código e se ele ainda está esperando)',
      negotiating: 'oponente encontrado, mas a conexão P2P não abriu (NAT/firewall/VPN pode bloquear)',
      handshaking: 'conexão abriu, mas o handshake não completou (versões diferentes ou rede instável)',
    }[this.phase] || this.phase;
    return new Error(`${this.isHost ? 'Ninguém entrou na sala' : 'Não foi possível conectar à sala'}. Travou em: ${stuck}. Dica: desligar VPN e usar a mesma rede/Wi-Fi costuma resolver.`);
  }
  async _startPeer(options, generation) {
    this._setPhase('loading', this._phaseMessage());
    const factory = peerFactoryOf(options) || peerFactoryOf(this._ctorOptions)
      || peerFactoryOf({ Peer: await loadPeerJs(options.loadPeerJs || this._ctorOptions.loadPeerJs) });
    if (generation !== this._generation) return;
    const peerOpts = options.peerOptions || this._ctorOptions.peerOptions || await buildPeerOptions();
    if (generation !== this._generation) return;
    const myId = this.isHost ? hostPeerId(this.code) : undefined;
    const peer = factory(myId, peerOpts);
    this.peer = peer;
    this.diag(`PeerJS: ${this.isHost ? 'registrando id ' + myId : 'guest (id aleatório)'} via broker público`);
    peer.on('open', id => {
      if (generation !== this._generation) return;
      this.diag(`PeerJS: broker ok, meu id=${id}`);
      this._setPhase('signaling', this._phaseMessage());
      if (!this.isHost) this._connectToHost(generation);
    });
    peer.on('connection', conn => {
      if (generation !== this._generation) return;
      if (this.conn && (this.connected || this.conn.open)) {
        this.diag('terceiro peer ignorado (sala 1v1 já tem oponente)');
        try { conn.close(); } catch (e) {}
        return;
      }
      this._setupConn(conn, generation);
    });
    peer.on('call', call => {
      if (generation !== this._generation) return;
      if (this.peerId && call.peer && call.peer !== this.peerId) { try { call.close(); } catch (e) {} return; }
      this.diag('voz: chamada recebida, atendendo');
      try { call.answer(this._localStream || emptyStream() || undefined); } catch (e) {}
      this._setupMedia(call, generation);
    });
    peer.on('disconnected', () => {
      if (generation !== this._generation) return;
      this.diag('PeerJS: broker desconectou, tentando reconectar (P2P pode sobreviver)');
      try { peer.reconnect?.(); } catch (e) {}
    });
    peer.on('error', err => this._onPeerError(err, generation));
    peer.on('close', () => {
      if (generation !== this._generation) return;
      this.diag('PeerJS: peer fechado');
    });
  }
  _onPeerError(err, generation) {
    if (generation !== this._generation) return;
    const type = err?.type || 'erro';
    this.diag(`erro PeerJS: ${type} — ${err?.message || err}`);
    if (type === 'unavailable-id' && this.isHost && !this.connected) {
      this._teardown({ pendingError: new Error(`O código ${this.code} já está em uso no broker (outra sala com o mesmo código ou sala anterior ainda registrada). Cria outra sala.`) });
      return;
    }
    if (type === 'peer-unavailable' && !this.isHost && !this.connected) {
      // host ainda não registrou: retry até o timeout do connect
      this._scheduleGuestRetry(generation);
      return;
    }
    if (['browser-incompatible', 'invalid-id', 'ssl-unavailable'].includes(type) && !this.connected) {
      this._teardown({ pendingError: new Error(`PeerJS não rolou neste navegador/rede (${type}).`) });
    }
    // network/server-error/socket-error: broker instável; timeout decide
  }
  _scheduleGuestRetry(generation) {
    if (this._retryTimer) return;
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      if (generation !== this._generation || this.connected || this.isHost) return;
      this._connectToHost(generation);
    }, 3000);
    this._retryTimer?.unref?.();
  }
  _connectToHost(generation) {
    if (!this.peer || this.connected) return;
    if (this.conn && !this.conn.open) { try { this.conn.close(); } catch (e) {} }
    const target = hostPeerId(this.code);
    this.diag(`PeerJS: conectando em ${target}`);
    let conn;
    try {
      conn = this.peer.connect(target, { reliable: true, serialization: 'json' });
    } catch (e) {
      this._scheduleGuestRetry(generation);
      return;
    }
    if (!conn) { this._scheduleGuestRetry(generation); return; }
    this._setupConn(conn, generation);
    // se não abrir em 8s, tenta de novo (host pode ter entrado depois)
    setTimeout(() => {
      if (generation === this._generation && !this.connected && this.conn === conn && !conn.open) {
        this._scheduleGuestRetry(generation);
      }
    }, 8000)?.unref?.();
  }
  _helloPayload(kind) {
    return {
      kind, nick: this.nick, version: GAME_VERSION, host: this.isHost,
      options: {
        bhop: this.roomOptions.bhop, bodycam: this.roomOptions.bodycam,
        voice: this.roomOptions.voice, voiceMode: this.roomOptions.voiceMode,
        money: this.roomOptions.money, map: this.roomOptions.map,
        roundsToWin: this.roomOptions.roundsToWin, difficulty: this.roomOptions.difficulty,
      },
    };
  }
  _setupConn(conn, generation) {
    this.conn = conn;
    this.peerId = conn.peer || this.peerId;
    this._setPhase('negotiating', this._phaseMessage());
    conn.on('open', () => {
      if (generation !== this._generation || this.conn !== conn) return;
      this._setPhase('handshaking', this._phaseMessage());
      this._sendRaw('hello', this._helloPayload('hello'));
    });
    conn.on('data', envelope => {
      if (generation !== this._generation || this.conn !== conn) return;
      const name = envelope?.action;
      if (!ACTIONS.includes(name)) return;
      const clean = validatePayload(name, envelope.data);
      if (!clean) { this.diag(`payload inválido descartado (${name})`); return; }
      if (name === 'hello') { this._handleHello(clean, conn.peer); return; }
      if (!this.connected) return;
      if (this.peerId && conn.peer && conn.peer !== this.peerId) return;
      if (name === 'bye') { this._handlePeerLeave(conn.peer); return; }
      if (typeof clean._seq === 'number') {
        if (name === 'state') {
          if (clean._seq <= (this._lastSeq.state || 0)) return;
          this._lastSeq.state = clean._seq;
        }
        const key = name + ':' + clean._seq;
        if (this._seenSeq.has(key)) return;
        this._seenSeq.add(key);
        if (this._seenSeq.size > 2000) this._seenSeq = new Set([...this._seenSeq].slice(-1000));
      }
      if (!this._rateOk(name)) return;
      const { _seq, ...rest } = clean;
      this.emit(name, { data: rest, peerId: conn.peer });
    });
    conn.on('close', () => {
      if (generation !== this._generation || this.conn !== conn) return;
      if (this.connected) this._handlePeerLeave(conn.peer);
      else if (!this.isHost) this._scheduleGuestRetry(generation);
    });
    conn.on('error', err => this.diag(`erro na conexão de dados: ${err?.message || err}`));
    if (conn.open) {
      this._setPhase('handshaking', this._phaseMessage());
      this._sendRaw('hello', this._helloPayload('hello'));
    }
  }
  _handleHello(data, fromId) {
    if (data.version !== GAME_VERSION) {
      this._teardown({ pendingError: new Error(`Versão diferente do jogo (${data.version || '?'} ≠ ${GAME_VERSION}). Atualiza a página dos dois lados.`) });
      return;
    }
    if (data.host === this.isHost) {
      if (!this.connected) {
        this._teardown({ pendingError: new Error(this.isHost
          ? 'Outro host tentou entrar na sua sala. O oponente tem que entrar como guest pelo código.'
          : 'Você entrou numa sala sem host (ou os dois entraram como guest). Um cria a sala, o outro entra pelo código.') });
      }
      return;
    }
    this.peerNick = sanitizeNickNet(data.nick);
    this.peerId = fromId || this.peerId;
    if (!this.isHost && data.options) this.roomOptions = sanitizeRoomOptions(data.options);
    const helloEvent = { data: { ...data, nick: this.peerNick, options: { ...this.roomOptions } }, peerId: fromId };
    if (data.kind === 'hello') this._sendRaw('hello', this._helloPayload('ack'));
    if (!this._helloEmitted) {
      this._helloEmitted = true;
      this.emit('hello', helloEvent);
    }
    if (data.kind === 'ack' || data.kind === 'hello') this._maybeConnected();
  }
  _maybeConnected() {
    if (this.connected || !this.conn?.open) return;
    // conectado só com hello+ack trocados: quem mandou hello recebe ack;
    // quem recebeu hello já sabe que o outro está lá (ack a caminho).
    this.connected = true;
    this._seenSeq = new Set(); this._lastSeq = {}; this._rate.clear();
    this._setPhase('connected', this._phaseMessage());
    this.diag(`conectado via PeerJS com ${this.peerNick || this.peerId}`);
    const pending = this._pending;
    if (pending && !pending.settled) {
      pending.settled = true;
      clearTimeout(pending.timer);
      clearInterval(this._statusTimer);
      pending.resolve(this.peerId);
    }
    this.emit('peerJoin', this.peerId);
    this._emitStatus();
    // voz: host liga (mesmo sem mic ainda: stream vazia, guest responde
    // com o mic dele; mic tardio entra por replaceTrack/nova chamada)
    if (this.isHost && this.roomOptions.voice !== false) this._callPeer();
  }
  _handlePeerLeave(peerId) {
    if (!this.connected) return;
    const id = peerId || this.peerId;
    this.connected = false;
    this.peerId = null;
    this.peerNick = null;
    this._helloEmitted = false;
    this._remoteStreamSeen = false;
    try { this.mediaConn?.close(); } catch (e) {}
    this.mediaConn = null;
    this.conn = null;
    if (this._pending?.settled) this._pending = null;
    this.phase = 'waiting';
    this.diag('oponente desconectou; sala mantida aberta');
    this.emit('peerLeave', id);
  }
  _rateOk(name) {
    const cap = RATE_CAPS[name] ?? RATE_CAP_DEFAULT;
    const now = Date.now();
    const stamps = (this._rate.get(name) || []).filter(t => now - t < 1000);
    if (stamps.length >= cap) { this._rate.set(name, stamps); return false; }
    stamps.push(now);
    this._rate.set(name, stamps);
    return true;
  }
  _sendRaw(name, data) {
    try {
      if (!this.conn?.open) return false;
      this.conn.send({ action: name, data });
      return true;
    } catch (e) { return false; }
  }
  send(name, data) {
    try {
      if (!ACTIONS.includes(name)) return false;
      const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? { ...data, _seq: ++this._sendSeq }
        : { value: data ?? null, _seq: ++this._sendSeq };
      return this._sendRaw(name, payload);
    } catch (e) { return false; }
  }
  // ---- voz (peer.call) ----
  addStream(stream) {
    if (!stream) return 0;
    this._localStream = stream;
    if (!this.connected || !this.peerId) return 0; // entra ao conectar/atender
    if (this.mediaConn && this._replaceTrack(stream)) return 1;
    return this._callPeer() ? 1 : 0;
  }
  _replaceTrack(stream) {
    try {
      const pc = this.mediaConn?.peerConnection;
      const track = stream.getAudioTracks?.()[0];
      if (!pc || !track) return false;
      const sender = pc.getSenders?.().find(s => s.track?.kind === 'audio' || !s.track);
      if (!sender?.replaceTrack) return false;
      const r = sender.replaceTrack(track);
      if (r && typeof r.catch === 'function') r.catch(() => {});
      this.diag('voz: trilha local trocada na chamada existente');
      return true;
    } catch (e) { return false; }
  }
  _callPeer() {
    if (!this.peer || !this.peerId || !this.connected) return false;
    try {
      const call = this.peer.call(this.peerId, this._localStream || emptyStream() || undefined);
      if (!call) return false;
      this.diag('voz: ligando pro oponente');
      this._setupMedia(call, this._generation);
      return true;
    } catch (e) {
      this.diag(`voz: falha ao ligar (${e?.message || e})`);
      return false;
    }
  }
  _setupMedia(call, generation) {
    this.mediaConn = call;
    call.on('stream', stream => {
      if (generation !== this._generation) return;
      this._remoteStreamSeen = true;
      this.diag('voz: stream do oponente recebida');
      this.emit('peerStream', { stream, peerId: call.peer || this.peerId });
    });
    call.on('close', () => {
      if (this.mediaConn === call) { this.mediaConn = null; this._remoteStreamSeen = false; }
    });
    call.on('error', err => this.diag(`voz: erro na chamada (${err?.message || err})`));
  }
  removeStream(stream = this._localStream) {
    if (this._localStream === stream) this._localStream = null;
    try { this.mediaConn?.close(); } catch (e) {}
    this.mediaConn = null;
    this._remoteStreamSeen = false;
  }
  leave() {
    this._teardown({ sendBye: true, pendingError: new Error('Conexão cancelada.') });
  }
  _teardown({ sendBye = false, pendingError = null } = {}) {
    if (sendBye) this._sendRaw('bye', { _seq: ++this._sendSeq });
    this._generation++;
    clearTimeout(this._retryTimer); this._retryTimer = null;
    clearInterval(this._statusTimer);
    try { this.mediaConn?.close(); } catch (e) {}
    try { this.conn?.close(); } catch (e) {}
    try { this.peer?.destroy(); } catch (e) {}
    this.mediaConn = null; this.conn = null; this.peer = null;
    this.connected = false; this.peerId = null; this.peerNick = null;
    this.code = null; this.isHost = false;
    this._helloEmitted = false; this._localStream = null; this._remoteStreamSeen = false;
    this._removeIceSink?.(); this._removeIceSink = null;
    this.phase = 'idle';
    const pending = this._pending;
    this._pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      if (!pending.settled) {
        pending.settled = true;
        pending.reject(pendingError || new Error('Conexão cancelada.'));
      }
    }
  }
}

// ---------- Lobby público via peer-lobby conhecido ----------
// PeerJS não tem lobby. Solução: um ID conhecido (LOBBY_PEER_ID). Quem
// abre o menu tenta registrar esse ID: se conseguir, vira o servidor
// da lista (no próprio navegador); se já houver dono, conecta nele
// como cliente (anuncia/assina). Hosts reanunciam por heartbeat; se o
// dono cair, clientes detectam o fechamento e tentam assumir o ID.
// Limites honestos: dono pode cair/censurar/falsificar (cliente
// sanitiza tudo); lista é conveniência — entrar por código não
// depende dela. Anunciar expõe código/nick/opções a quem abrir o jogo.
export class Lobby {
  constructor(options = {}) {
    this._ctorOptions = options;
    this.heartbeatMs = options.heartbeatMs ?? 10000;
    this.lobbyId = options.lobbyId || LOBBY_PEER_ID;
    this.list = [];
    this.handlers = {};
    this.peer = null;
    this.role = null; // 'server' | 'client'
    this.conn = null; // cliente -> servidor
    this._serverConns = new Map(); // conn -> {subscribed}
    this._rooms = new Map(); // code -> {entry, owner}
    this._browserCb = null;
    this._announceInfo = null;
    this._active = false;
    this._starting = false;
    this._heartbeat = null;
    this._sweep = null;
    this._reconnectTimer = null;
    this._generation = 0;
  }
  on(name, fn) { this.handlers[name] = fn; return this; }
  emit(name, data) { try { this.handlers[name]?.(data); } catch (e) {} }
  diag(msg) { try { console.log(`[coop lobby] ${msg}`); } catch (e) {} }

  startBrowser(cb) {
    this._browserCb = cb;
    this._active = true;
    this._ensure();
    this._pushList();
    return this;
  }
  announce(info) {
    this._announceInfo = info;
    this._active = true;
    this._ensure();
    this._sendAnnounce();
    return this;
  }
  close() {
    this._active = false;
    this._generation++;
    clearInterval(this._heartbeat); clearInterval(this._sweep);
    clearTimeout(this._reconnectTimer);
    if (this.role === 'client' && this._announceInfo?.code) {
      try { this.conn?.send({ t: 'close', code: this._announceInfo.code }); } catch (e) {}
    }
    if (this.role === 'server' && this._announceInfo?.code) {
      this._handleLobbyMessage('close', { code: this._announceInfo.code }, 'self');
    }
    this._announceInfo = null;
    this._browserCb = null;
    try { this.conn?.close(); } catch (e) {}
    for (const conn of this._serverConns.keys()) { try { conn.close(); } catch (e) {} }
    this._serverConns.clear();
    this._rooms.clear();
    try { this.peer?.destroy(); } catch (e) {}
    this.peer = null; this.conn = null; this.role = null; this.list = [];
  }
  async _ensure() {
    if (this.peer || this._starting || !this._active) return;
    this._starting = true;
    const generation = this._generation;
    try {
      const factory = peerFactoryOf(this._ctorOptions)
        || peerFactoryOf({ Peer: await loadPeerJs(this._ctorOptions.loadPeerJs) });
      const peerOpts = this._ctorOptions.peerOptions || await buildPeerOptions();
      if (!this._active || generation !== this._generation) return;
      this._claimLobby(factory, peerOpts, generation);
    } catch (e) {
      this.diag(`lobby indisponível: ${e?.message || e}`);
      this._scheduleReconnect(generation);
    } finally { this._starting = false; }
  }
  _claimLobby(factory, peerOpts, generation) {
    let peer;
    try { peer = factory(this.lobbyId, peerOpts); } catch (e) { this._joinLobby(factory, peerOpts, generation); return; }
    this.peer = peer;
    let settled = false;
    peer.on('open', () => {
      if (generation !== this._generation || !this._active) return;
      settled = true;
      this._reconnectDelay = 0;
      this.role = 'server';
      this.diag('virei o peer-lobby (servidor da lista pública)');
      this._setupServer(peer, generation);
      this._sendAnnounce();
      this._pushList();
    });
    peer.on('error', err => {
      if (generation !== this._generation) return;
      if (err?.type === 'unavailable-id' && !settled) {
        settled = true;
        try { peer.destroy(); } catch (e) {}
        if (this.peer === peer) this.peer = null;
        this._joinLobby(factory, peerOpts, generation);
      } else {
        this.diag(`erro no lobby: ${err?.type || ''} ${err?.message || err}`);
      }
    });
    peer.on('disconnected', () => { try { peer.reconnect?.(); } catch (e) {} });
  }
  _joinLobby(factory, peerOpts, generation) {
    let peer;
    try { peer = factory(undefined, peerOpts); } catch (e) { this._scheduleReconnect(generation); return; }
    this.peer = peer;
    this.role = 'client';
    peer.on('open', () => {
      if (generation !== this._generation || !this._active) return;
      const conn = peer.connect(this.lobbyId, { reliable: true, serialization: 'json' });
      this.conn = conn;
      conn.on('open', () => {
        if (generation !== this._generation) return;
        this._reconnectDelay = 0;
        this.diag('conectado ao peer-lobby');
        if (this._browserCb) { try { conn.send({ t: 'list' }); } catch (e) {} }
        this._sendAnnounce();
        this._startHeartbeat();
      });
      conn.on('data', msg => {
        if (generation !== this._generation) return;
        if (msg?.t === 'rooms' && Array.isArray(msg.list)) {
          this.list = msg.list.map(e => sanitizeAnnounce(e)).filter(Boolean).slice(0, 50);
          this._pushList();
        }
      });
      const drop = () => {
        if (generation !== this._generation || !this._active) return;
        this.diag('peer-lobby caiu; tentando assumir/reconectar');
        try { peer.destroy(); } catch (e) {}
        if (this.peer === peer) this.peer = null;
        this.conn = null; this.role = null;
        this._scheduleReconnect(generation);
      };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    peer.on('error', err => {
      if (generation !== this._generation) return;
      this.diag(`erro no lobby (cliente): ${err?.type || ''} ${err?.message || err}`);
      if (err?.type === 'peer-unavailable') {
        // dono caiu entre a tentativa e a conexão: tenta assumir
        try { peer.destroy(); } catch (e) {}
        if (this.peer === peer) this.peer = null;
        this.role = null;
        this._scheduleReconnect(generation);
      }
    });
    peer.on('disconnected', () => { try { peer.reconnect?.(); } catch (e) {} });
  }
  _scheduleReconnect(generation) {
    if (!this._active || this._reconnectTimer) return;
    // backoff: CDN/broker fora não vira loop de requisições a cada 2s
    this._reconnectDelay = Math.min(30000, (this._reconnectDelay || 1800) * 1.7);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this._active && generation === this._generation) this._ensure();
    }, this._reconnectDelay);
    this._reconnectTimer?.unref?.();
  }
  _startHeartbeat() {
    clearInterval(this._heartbeat);
    this._heartbeat = setInterval(() => this._sendAnnounce(), this.heartbeatMs);
    this._heartbeat?.unref?.();
  }
  _sendAnnounce() {
    if (!this._announceInfo) return;
    if (this.role === 'server') {
      this._handleLobbyMessage('announce', this._announceInfo, 'self');
      this._broadcastRooms();
    } else if (this.role === 'client' && this.conn?.open) {
      try { this.conn.send({ t: 'announce', info: this._announceInfo }); } catch (e) {}
    }
  }
  _setupServer(peer, generation) {
    peer.on('connection', conn => {
      if (generation !== this._generation) return;
      this._serverConns.set(conn, { subscribed: false });
      conn.on('data', msg => {
        if (generation !== this._generation) return;
        if (msg?.t === 'announce') {
          this._handleLobbyMessage('announce', msg.info, conn.peer);
          this._broadcastRooms();
        } else if (msg?.t === 'close') {
          this._handleLobbyMessage('close', { code: msg.code }, conn.peer);
          this._broadcastRooms();
        } else if (msg?.t === 'list') {
          const meta = this._serverConns.get(conn);
          if (meta) meta.subscribed = true;
          try { conn.send({ t: 'rooms', list: this._roomList() }); } catch (e) {}
        }
      });
      const drop = () => {
        this._serverConns.delete(conn);
        let changed = false;
        for (const [code, room] of this._rooms) {
          if (room.owner === conn.peer) { this._rooms.delete(code); changed = true; }
        }
        if (changed) this._broadcastRooms();
      };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    clearInterval(this._sweep);
    this._sweep = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [code, room] of this._rooms) {
        if (room.owner !== 'self' && now - room.entry.lastSeen > this.heartbeatMs * 3.2) {
          this._rooms.delete(code); changed = true;
        }
      }
      if (this._announceInfo) this._handleLobbyMessage('announce', this._announceInfo, 'self');
      if (changed) this._broadcastRooms();
      this._pushList();
    }, Math.min(this.heartbeatMs, 10000));
    this._sweep?.unref?.();
  }
  // Lógica do servidor da lista (também usada nos testes): código preso
  // ao dono; anúncio inválido/malicioso é sanitizado ou rejeitado.
  _handleLobbyMessage(action, info, ownerId) {
    if (action === 'announce') {
      const entry = sanitizeAnnounce(info);
      if (!entry) return;
      const existing = this._rooms.get(entry.code);
      if (existing && existing.owner !== ownerId) return; // código de outro
      this._rooms.set(entry.code, { entry, owner: ownerId });
    } else if (action === 'close') {
      const code = String(info?.code ?? '').toUpperCase().trim();
      const existing = this._rooms.get(code);
      if (existing && existing.owner === ownerId) this._rooms.delete(code);
    }
    this.list = this._roomList();
  }
  _roomList() {
    return [...this._rooms.values()].map(r => ({ ...r.entry }));
  }
  _broadcastRooms() {
    this.list = this._roomList();
    for (const [conn, meta] of this._serverConns) {
      if (!meta.subscribed) continue;
      try { conn.send({ t: 'rooms', list: this.list }); } catch (e) {}
    }
    this._pushList();
  }
  _pushList() {
    const own = this._announceInfo?.code;
    const visible = this.list.filter(e => e.code !== own);
    this._browserCb?.(visible);
    this.emit('rooms', visible);
  }
}
