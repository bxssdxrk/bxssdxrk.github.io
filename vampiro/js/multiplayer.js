// Multiplayer cooperativo P2P opcional (Trystero 0.27) + lobby público.
//
// Lições do teste ao vivo de 2026-12-20 (bx no Brave Android x Muse no
// Chromium na nuvem): guest deu timeout em todas as salas do host, salas
// do host expiraram em 30s sem ver parceiro, e a UI mostrou "conectado"
// sem partida começar. Causas prováveis combinadas:
//  1) Timeout de 30s curto demais dos dois lados (humano recebendo código
//     + sinalização/ICE lentos estouravam a janela; as salas "expiravam"
//     antes de o parceiro sequer tentar).
//  2) Uma única estratégia de sinalização (MQTT): se os brokers públicos
//     estavam inacessíveis/lentos numa das redes (VPN, firewall, rede da
//     nuvem), os peers nunca se descobriam — falha de SINALIZAÇÃO, não
//     necessariamente de NAT/ICE (o host nem via o parceiro chegar).
//  3) Estado desonesto: "conectado" era declarado no evento de peer-join,
//     sem confirmar que o canal de dados trocava mensagens (hello).
//
// Correções v8 (teste ao vivo: relays abertos dos dois lados, descoberta
// nunca acontecia, lista pública vazia):
//  - Lobby: browser+announcer compartilham UMA sala por estratégia
//    (antes o segundo joinRoom lançava "already joined room" e o
//    anúncio nunca saía).
//  - Sem relayConfig.urls explícito: defaults de cada estratégia
//    (relays Nostr famosos rejeitam o kind efêmero do Trystero).
//  - trickleIce por estratégia: torrent=false (default dele; tracker
//    não entrega candidatos trickle), mqtt/nostr=true.
//  - identity:'none' (sem depender de IndexedDB) e room.onError
//    registrado no diagnóstico (relay/decrypt/peer-connect-failed).
//  - Diagnóstico mostra o hash do tópico da sala p/ comparar lados.
//
// Correções v10 (teste dois agentes v9: descoberta OK, ICE falhava e o
// diagnóstico ICE não logava nada — getPeers() nunca expunha as
// RTCPeerConnections antes do peer-connect-failed):
//  - Diagnóstico ICE via wrapper de window.RTCPeerConnection instalado
//    na importação deste módulo (antes de o Trystero carregar/juntar):
//    toda PC criada ganha listeners de icecandidate (tipo/protocolo,
//    sem IPs), icecandidateerror, iceconnectionstatechange e
//    connectionstatechange, com resumo de candidatos em failed/connected.
//  - TURN ampliado: variante legada do Open Relay (openrelay.metered.ca,
//    credenciais públicas de demonstração) junto do static-auth.
//
// Correções v14 (bx + amigo, dois celulares reais, sem VPN: parceiro
// encontrado mas ICE não abriu — NAT simétrico de operadora dos dois
// lados exige TURN relay de verdade):
//  - Host legado openrelay.metered.ca REMOVIDO: pesquisa 2026-10/12
//    mostrou DNS estacionado em 192.0.2.1 (RFC 5737), portas fechadas;
//    credencial legada openrelayproject não é mais documentada.
//  - TURN agora: static-auth (documentado, portas 80/443) nos hosts
//    staticauth.openrelay.metered.ca E relay.metered.ca (sucessor) com
//    a mesma credencial HMAC, + freeturn.net (free/free, UDP/TCP/TLS;
//    relatos recentes de DNS instável — é rota extra, não dependência).
//    anyfirewall/viagenie/bistri: sem DNS em teste recente, fora.
//    Cloudflare/Twilio/Xirsys/Metered API: exigem conta/chave.
//  - Guest espera 120s e, se TODAS as estratégias derem
//    peer-connect-failed sem candidato, refaz a tentativa inteira uma
//    vez (novas ofertas ICE) dentro do mesmo prazo.
//  - Corrida multi-candidata: hello/ack em qualquer estratégia vence;
//    uma estratégia negociando não bloqueia outra que conectou.
//
// Correções v6:
//  - Host espera 5 min (com contagem regressiva), guest 120s.
//  - Três estratégias de sinalização EM PARALELO (MQTT, BitTorrent,
//    Nostr): a primeira que completar o handshake vence, as outras são
//    encerradas. Relays default de cada estratégia (ver v8 acima).
//  - rtcConfig com vários STUN + TURN público do Open Relay Project via
//    static-auth (segredo público documentado em metered.ca/tools/openrelay;
//    credencial HMAC-SHA1 de curta duração calculada no cliente). TURN é
//    o que salva NAT simétrico/firewall restritivo quando STUN não basta.
//  - Handshake hello/ack com nick + versão do jogo: "conectado" SÓ depois
//    do ack dos dois lados. Versão diferente = erro claro pedindo reload.
//  - Máquina de estados honesta com fases (sinalização -> negociando ->
//    handshake -> conectado) e erro dizendo onde travou.
//  - Diagnóstico: linhas com timestamp (estratégia, relays, peer, ICE,
//    handshake, erros) via evento 'diag' + console prefixado [coop].
//  - Lobby público opcional (classe Lobby): hosts anunciam a sala numa
//    sala-lobby conhecida; quem abre a tela coop vê a lista e entra com
//    um toque, sem digitar código. Quem lista a sala fica visível para
//    qualquer pessoa com o link do jogo.
//
// API do Trystero 0.27:
//   const room = joinRoom({ appId, password, relayConfig, rtcConfig,
//                           turnConfig, trickleIce }, roomName)
//   const action = room.makeAction(name)   // OBJETO {send, onMessage}
//   room.onUserJoin(({ userId }) => ...) / room.onUserLeave(...)
//   room.getPeers()                        // objeto-mapa { [peerId]: conn }
// O adaptador aceita também o formato legado ([send, get], onPeerJoin)
// para uma troca de versão no CDN não quebrar o coop de novo.
//
// Solo nunca depende disto: qualquer falha vira erro tratado em pt-BR,
// send() nunca lança e leave() é idempotente.

export const GAME_VERSION = 'v22';
export const HOST_TIMEOUT_MS = 5 * 60 * 1000;
export const GUEST_TIMEOUT_MS = 120 * 1000;

const APP_ID = 'noite-eterna-bx-v1';
const ACTIONS = ['hello', 'state', 'snap', 'dmg', 'evt', 'proj', 'bye'];
const LOBBY_ROOM = 'lobby-publico-v6'; // nome mantido: trocar isolaria versões
const LOBBY_PASSWORD = 'lobby-publico';
const LOBBY_ACTIONS = ['announce', 'close'];


// ---------- Diagnóstico ICE (wrapper de RTCPeerConnection) ----------
// O polling de getPeers() da v9 nunca viu conexão alguma antes do
// peer-connect-failed (o core só expõe o peer depois que o canal abre),
// então o diagnóstico ICE ficou mudo justamente quando importava.
// Correção: envolver window.RTCPeerConnection NA IMPORTAÇÃO deste módulo
// — o Trystero só é carregado depois (import dinâmico no connect/lobby),
// logo toda PC que ele criar passa pelo wrapper e ganha listeners de
// icecandidate/icecandidateerror/estados. Custo: poucos listeners por PC.
// Loga só tipo/protocolo do candidato (sem IPs) e URL do erro (sem
// credenciais). Sinks: Coop e Lobby registram o seu; sem sink, console.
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
  // entregar para todos duplicaria cada linha. Durante uma tentativa o
  // sink do Coop (registrado no connect) vence; fora dela, o do Lobby.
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
    // Par selecionado via getStats, quando disponível (prova relay ou não).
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
    if (Original.__noiteEternaIceDiag) return true;
    class InstrumentedRTCPeerConnection extends Original {
      constructor(...args) {
        super(...args);
        try { attachIceDiagnostics(this, args[0]); } catch (e) {}
      }
    }
    Object.defineProperty(InstrumentedRTCPeerConnection, 'name', { value: 'RTCPeerConnection' });
    InstrumentedRTCPeerConnection.__noiteEternaIceDiag = true;
    InstrumentedRTCPeerConnection.__original = Original;
    target.RTCPeerConnection = InstrumentedRTCPeerConnection;
    return target.RTCPeerConnection === InstrumentedRTCPeerConnection;
  } catch (e) {
    return false;
  }
}
// Antes de qualquer joinRoom: o Trystero é import dinâmico posterior.
installIceDiagnostics();

// Estratégias de sinalização (CDNs verificados: HTTP 200 + export joinRoom).
// v8: SEM relayConfig.urls explícito — usa as listas default de cada
// pacote @trystero-p2p/*@0.27.0 (verificado na fonte: getRelays usa
// relayConfig.urls se presente, senão defaults.slice(0, redundancy);
// nostr embaralha os defaults com seed do appId). As listas explícitas
// da v6/v7 quebravam a descoberta: relays Nostr famosos rejeitam o kind
// efêmero, e sockets "abertos" não significam anúncio aceito.
export const STRATEGIES = [
  {
    name: 'mqtt',
    label: 'MQTT',
    url: 'https://cdn.jsdelivr.net/npm/@trystero-p2p/mqtt@0.27.0/+esm',
    redundancy: 4, // default da estratégia (emqx/shiftr/hivemq/mosquitto)
    trickleIce: true,
  },
  {
    name: 'torrent',
    label: 'BitTorrent',
    url: 'https://cdn.jsdelivr.net/npm/@trystero-p2p/torrent@0.27.0/+esm',
    redundancy: 5, // todos os trackers default
    // CRÍTICO: o default da estratégia torrent é trickleIce:false — o
    // tracker só troca offer/answer, não há canal para candidatos ICE
    // trickle. Forçar true (v6/v7) manda offer sem candidatos e a
    // conexão nunca fecha, com a UI presa em "sinalização".
    trickleIce: false,
  },
  {
    name: 'nostr',
    label: 'Nostr',
    url: 'https://cdn.jsdelivr.net/npm/@trystero-p2p/nostr@0.27.0/+esm',
    // Defaults da lib: ~30 relays obscuros/permissivos, embaralhados por
    // appId; redundancy escolhe o subconjunto. Relays famosos explícitos
    // (damus etc., v6/v7) rejeitam o kind efêmero do Trystero.
    redundancy: 8,
    trickleIce: true,
  },
];

// 3 STUN + 9 TURN (abaixo) = 12 iceServers no total.
const STUN_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.metered.ca:80',
];

// Open Relay Project (Metered): TURN gratuito. O cadastro/API key é para
// credenciais próprias; o modo static-auth é público e documentado na
// página oficial (metered.ca/tools/openrelay): host
// staticauth.openrelay.metered.ca, segredo "openrelayprojectsecret",
// username "<expiração-unix>:<rótulo>", credential =
// base64(HMAC-SHA1(segredo, username)). Sem cadastro, sem chave nossa.
// É um serviço público compartilhado: pode limitar/revogar — por isso é
// só mais um candidato ICE, nunca dependência única.
const TURN_STATIC_AUTH = {
  host: 'staticauth.openrelay.metered.ca',
  secret: 'openrelayprojectsecret',
};
// Host legado openrelay.metered.ca (credenciais openrelayproject) foi
// REMOVIDO na v14: DNS estacionado em endereço de documentação
// (192.0.2.1) e a página oficial não documenta mais essa credencial —
// só static-auth sem cadastro, ou API key com conta gratuita.
// relay.metered.ca é o host sucessor do serviço; tentamos a mesma
// credencial static-auth nele (portas 80/443 documentadas).
// freeturn.net: TURN público free/free (UDP 3478, TCP 3478, TLS 5349),
// documentado em relatos/bug reports; relatos recentes dizem DNS
// instável, então é só rota extra. anyfirewall/viagenie/bistri sem DNS
// em teste recente — não entram. Cloudflare (1 TB/mês grátis), Twilio,
// Xirsys e Metered API exigem conta/chave: se o bx criar uma conta
// gratuita (Metered/Cloudflare), dá para plugar a chave aqui.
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
        const username = `${Math.floor(expiresAt / 1000)}:noite-eterna`;
        const key = await subtle.importKey(
          'raw', new TextEncoder().encode(TURN_STATIC_AUTH.secret),
          { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'],
        );
        const sig = await subtle.sign('HMAC', key, new TextEncoder().encode(username));
        const credential = btoa(String.fromCharCode(...new Uint8Array(sig)));
        // Portas documentadas do static-auth: 80 e 443 (TCP/TLS atravessam
        // firewall restritivo). Dois hosts: staticauth + relay sucessor.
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

export async function buildJoinConfig(code, strategy) {
  const turnConfig = await buildTurnConfig();
  return {
    appId: APP_ID,
    password: code,
    // Sem urls: defaults da estratégia. warnOnRelayFailure true para o
    // console mostrar rejeição de relay (antes era silenciado).
    relayConfig: {
      redundancy: strategy?.redundancy ?? 4,
      warnOnRelayFailure: true,
    },
    rtcConfig: { iceServers: STUN_SERVERS.map(urls => ({ urls })) },
    turnConfig,
    trickleIce: strategy?.trickleIce ?? true,
    // Identidade efêmera: evita depender de IndexedDB (Brave Shields /
    // aba privada podem bloquear e travar a resolução de identidade).
    identity: 'none',
  };
}

// Hash do tópico raiz da sala, mesma derivação do core 0.27:
// hashTopic(JSON.stringify(['Trystero', appId, roomId])) = base64url(SHA-256).
// Só para diagnóstico: host e guest devem mostrar o MESMO prefixo.
export async function roomTopicHash(roomId) {
  try {
    const data = new TextEncoder().encode(JSON.stringify(['Trystero', APP_ID, roomId]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (e) { return '?'; }
}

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
  return clean || 'Caçador';
}

function sanitizeShortText(raw, max = 32) {
  return String(raw ?? '')
    .replace(/[<>&"'`\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

// Valida um anúncio do lobby. Retorna entrada limpa ou null.
// Nada daqui vai para innerHTML na UI (só textContent), mas sanitizamos
// mesmo assim: payload de estranho não é confiável.
export function sanitizeAnnounce(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const code = String(data.code ?? '').toUpperCase().trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  const createdAt = Number(data.createdAt);
  return {
    code,
    nick: sanitizeNickNet(data.nick),
    stage: sanitizeShortText(data.stage) || 'Floresta Sombria',
    stageId: sanitizeShortText(data.stageId, 24),
    character: sanitizeShortText(data.character),
    players: Math.min(2, Math.max(1, Math.floor(Number(data.players) || 1))),
    difficulty: ['normal','pesadelo','inferno'].includes(data.difficulty) ? data.difficulty : 'normal',
    mode: ['classica','turbo','horda','extrema','sem_evolucao'].includes(data.mode) ? data.mode : 'classica',
    version: sanitizeShortText(data.version, 12),
    compatible: data.version === GAME_VERSION,
    createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : nowMs,
    lastSeen: nowMs,
  };
}

// Loader injetável para testes: construtor (new Coop({ loadTrystero }) /
// { joinRoom } / função), opção do connect() ou setTrysteroLoader().
// Com loader injetado usa-se UMA estratégia ("custom"); sem injeção,
// as três estratégias reais em paralelo.
let activeDefaultLoader = null;
export function setTrysteroLoader(loader) {
  const prev = activeDefaultLoader;
  activeDefaultLoader = normalizeLoader(loader);
  return prev;
}

function normalizeLoader(input) {
  if (!input) return null;
  if (typeof input === 'function') return input;
  if (typeof input === 'object') {
    if (typeof input.joinRoom === 'function') return async () => input;
    if (typeof input.loadTrystero === 'function') return input.loadTrystero;
    if (typeof input.loader === 'function') return input.loader;
    if (input.trystero) return normalizeLoader(input.trystero);
  }
  return null;
}

function resolveStrategies(options, ctorOptions) {
  const explicit = options?.strategies || ctorOptions?.strategies;
  if (Array.isArray(explicit) && explicit.length) {
    return explicit.map((s, i) => ({
      name: s.name || `custom-${i}`,
      label: s.label || s.name || `custom-${i}`,
      redundancy: s.redundancy,
      trickleIce: s.trickleIce,
      load: normalizeLoader(s) || s.load,
    })).filter(s => typeof s.load === 'function');
  }
  const injected = normalizeLoader(options) || normalizeLoader(ctorOptions) || activeDefaultLoader;
  if (injected) return [{ name: 'custom', label: 'custom', load: injected }];
  return STRATEGIES.map(s => ({
    ...s,
    load: () => import(/* @vite-ignore */ s.url),
  }));
}

function extractId(arg) {
  if (arg == null) return null;
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'number') return String(arg);
  if (typeof arg === 'object') {
    const id = arg.userId ?? arg.peerId ?? arg.id ?? null;
    return id == null ? null : String(id);
  }
  return null;
}

// Normaliza ação 0.27 ({send, onMessage}) e legada ([send, get]).
function normalizeAction(action, handler) {
  if (Array.isArray(action)) {
    const [sendFn, getFn] = action;
    if (typeof sendFn !== 'function') throw new Error('ação do Trystero sem função de envio');
    if (typeof getFn === 'function') getFn(handler);
    return data => sendFn(data);
  }
  if (action && typeof action === 'object') {
    if (typeof action.send !== 'function') throw new Error('ação do Trystero sem função de envio');
    if (typeof action.onMessage === 'function') action.onMessage(handler);
    else if ('onMessage' in action) action.onMessage = handler;
    else if (typeof action.get === 'function') action.get(handler);
    else throw new Error('ação do Trystero sem onMessage');
    return data => action.send(data);
  }
  throw new Error('makeAction retornou um formato desconhecido');
}

function registerEvent(room, names, handler) {
  let registered = false;
  for (const name of names) {
    if (typeof room[name] === 'function') {
      room[name](handler);
      registered = true;
    }
  }
  if (!registered) {
    for (const name of names) {
      if (name in room) {
        try { room[name] = handler; registered = true; break; } catch (e) {}
      }
    }
  }
  return registered;
}

function peerIdsOf(room) {
  try {
    const peers = typeof room.getPeers === 'function' ? room.getPeers() : null;
    if (!peers) return [];
    if (Array.isArray(peers)) return peers.map(p => extractId(p)).filter(Boolean);
    if (typeof peers === 'object') return Object.keys(peers);
  } catch (e) {}
  return [];
}

const fmtCountdown = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class Coop {
  constructor(options = {}) {
    this._ctorOptions = options;
    this.nick = sanitizeNickNet(options.nick);
    this.room = null;          // sala vencedora (compatibilidade)
    this.sessions = new Map(); // nome da estratégia -> sessão
    this.winner = null;
    this.candidate = null;
    this.isHost = false;
    this.code = null;
    this.peerId = null;
    this.peerNick = null;
    this.handlers = {};
    this.senders = {};
    this.connected = false;
    this.phase = 'idle'; // idle|loading|signaling|negotiating|handshaking|connected|error
    this.diagnostics = [];
    this._pending = null;
    this._generation = 0;
    this._statusTimer = null;
    this._attempt = null;
    this._retryTimer = null;
  }

  get state() {
    if (this.connected) return 'connected';
    if (this._pending && !this._pending.settled) return 'connecting';
    if (this.room) return 'waiting';
    return 'idle';
  }

  on(name, fn) { this.handlers[name] = fn; }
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
      phase: this.phase,
      message: this._statusMessage || '',
      code: this.code,
      isHost: this.isHost,
      remainingMs,
      countdown: remainingMs != null ? fmtCountdown(remainingMs) : null,
      strategy: this.winner?.name || this.candidate?.name || null,
      peerNick: this.peerNick,
      relays: this.relayStatus(),
    });
  }

  _phaseMessage() {
    const pending = this._pending;
    const left = pending ? fmtCountdown(pending.deadline - Date.now()) : '';
    switch (this.phase) {
      case 'loading': return '⏳ Carregando módulo multiplayer...';
      case 'signaling': return this.isHost
        ? `⏳ Sala ${this.code} criada. Procurando parceiro (sinalização)... aguardando até ${left}. Passe o código ou espere alguém entrar pela lista pública.`
        : `⏳ Procurando sala ${this.code} (sinalização)... até ${left}.`;
      case 'negotiating': return '🤝 Parceiro encontrado! Negociando conexão P2P...';
      case 'handshaking': return '🤝 Conexão P2P aberta. Confirmando handshake...';
      case 'connected': return `✅ Conectado com ${this.peerNick || 'parceiro'}! Iniciando...`;
      default: return this._statusMessage || '';
    }
  }

  _refreshStatus() {
    this._pollRelaySockets();
    if (this._pending && !this._pending.settled) {
      this._statusMessage = this._phaseMessage();
    }
    this._emitStatus();
  }

  // connect(code, isHost, timeoutMs?, options?)
  // Sem timeoutMs: host 5 min, guest 120s. options: { nick, timeoutMs,
  // loadTrystero|loader|joinRoom|strategies }.
  // Resolve com peerId SÓ após handshake hello/ack dos dois lados.
  connect(code, isHost, timeoutMs, options = {}) {
    if (timeoutMs && typeof timeoutMs === 'object') {
      options = timeoutMs;
      timeoutMs = options.timeoutMs;
    }
    const normalized = String(code ?? '').toUpperCase().trim();
    if (!normalized) {
      return Promise.reject(new Error('Digite o código da sala para conectar.'));
    }
    const hostFlag = !!isHost;
    if (options.nick) this.nick = sanitizeNickNet(options.nick);
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : (hostFlag ? HOST_TIMEOUT_MS : GUEST_TIMEOUT_MS);

    if (this.code === normalized && this.isHost === hostFlag) {
      if (this.connected) return this._pending?.promise ?? Promise.resolve(this.peerId);
      if (this._pending && !this._pending.settled) return this._pending.promise;
      if (this.winner?.room) {
        // Sala mantida aberta após o parceiro sair: volta a esperar nela.
        this._resetHandshake(this.winner);
        const pending = this._createPending(normalized, hostFlag, timeout, false);
        this._setPhase('signaling', this._phaseMessage());
        this.diag(`voltando a esperar parceiro na sala ${normalized} (${this.winner.name})`);
        this._scheduleExistingPeerCheck(this.winner, pending.generation);
        return pending.promise;
      }
    }

    if (this.sessions.size || this._pending) {
      this._teardown({
        sendBye: true,
        pendingError: new Error('Conexão cancelada para entrar em outra sala.'),
      });
    }

    this.code = normalized;
    this.isHost = hostFlag;
    this.peerNick = null;
    const pending = this._createPending(normalized, hostFlag, timeout, true);
    const generation = pending.generation;
    const strategies = resolveStrategies(options, this._ctorOptions);
    this._setPhase('loading', this._phaseMessage());
    installIceDiagnostics();
    this._removeIceSink?.();
    this._removeIceSink = addIceDiagSink(msg => this.diag(msg), this);
    buildTurnConfig().then(tc => this.diag(`TURN configurado: ${tc.length} urls (Open Relay static-auth + freeturn)`)).catch(() => {});
    this.diag(`connect sala=${normalized} papel=${hostFlag ? 'host' : 'guest'} nick=${this.nick} versao=${GAME_VERSION} estrategias=${strategies.map(s => s.name).join(',')} timeout=${Math.round(timeout / 1000)}s`);
    this._attempt = {
      code: normalized, isHost: hostFlag, strategies,
      retriesLeft: hostFlag ? 0 : 1, // guest refaz a tentativa 1x se ICE falhar em tudo
      opened: new Set(), failed: new Set(),
    };
    this._openStrategies(strategies, generation);
    return pending.promise;
  }

  _openStrategies(strategies, generation) {
    const normalized = this.code;
    let roomsOpened = 0;
    let failures = 0;
    for (const strategy of strategies) {
      (async () => {
        try {
          const mod = await strategy.load();
          if (generation !== this._generation) return;
          const joinRoom = typeof mod === 'function' ? mod : mod?.joinRoom;
          if (typeof joinRoom !== 'function') throw new Error('módulo sem joinRoom');
          const config = await buildJoinConfig(normalized, strategy);
          if (generation !== this._generation) return;
          const room = joinRoom(config, 'sala-' + normalized);
          if (generation !== this._generation) {
            try { room?.leave?.(); } catch (e) {}
            return;
          }
          if (!room || typeof room.makeAction !== 'function') {
            throw new Error('joinRoom retornou sala inválida');
          }
          roomsOpened++;
          const session = {
            name: strategy.name, label: strategy.label || strategy.name,
            room, mod, senders: {}, peerId: null,
            helloReceived: false, ackReceived: false, helloTimer: null, negotiating: false,
          };
          this.sessions.set(strategy.name, session);
          this._attempt?.opened.add(strategy.name);
          this._setupSession(session, generation);
          if (!this.candidate && !this.connected) {
            this._setPhase('signaling', this._phaseMessage());
          }
          this.diag(`sinalização aberta via ${strategy.name} (relays default, redundância ${strategy.redundancy ?? 4})`);
          roomTopicHash('sala-' + normalized).then(h => {
            if (generation === this._generation) this.diag(`tópico da sala (${strategy.name}): ${h.slice(0, 16)}… (host e guest têm que bater)`);
          });
          this._logRelaySockets(session);
          this._scheduleExistingPeerCheck(session, generation);
        } catch (e) {
          failures++;
          this.diag(`estratégia ${strategy.name} falhou ao abrir: ${e?.message || e}`);
          if (generation !== this._generation) return;
          if (failures >= strategies.length && roomsOpened === 0) {
            this._teardown({
              pendingError: new Error('Não foi possível carregar o módulo multiplayer. Verifique sua internet e tente de novo.'),
            });
          }
        }
      })();
    }
  }

  // Guest: todas as estratégias deram peer-connect-failed e nenhum canal
  // abriu. Em vez de esperar o timeout inteiro, fecha as salas e entra
  // de novo uma vez (ofertas ICE novas; o host vê um peer novo). O prazo
  // total (120s) e a promise são os mesmos.
  _maybeRetryGuest() {
    const attempt = this._attempt;
    const pending = this._pending;
    if (!attempt || attempt.isHost || attempt.retriesLeft <= 0) return;
    if (!pending || pending.settled || this.connected || this.candidate) return;
    if ([...this.sessions.values()].some(x => x.negotiating)) return;
    if (attempt.opened.size < attempt.strategies.length) return;
    if (![...attempt.opened].every(name => attempt.failed.has(name))) return;
    if (pending.deadline - Date.now() < 2000) return;
    attempt.retriesLeft--;
    attempt.opened.clear();
    attempt.failed.clear();
    this.diag('ICE falhou em todas as estratégias; refazendo a tentativa uma vez com ofertas novas...');
    this._setPhase('signaling', '🤝 Conexão direta falhou; tentando de novo com ofertas novas...');
    clearTimeout(this._retryTimer);
    this._retryTimer = setTimeout(() => {
      if (this._pending !== pending || pending.settled || this.connected) return;
      for (const session of [...this.sessions.values()]) {
        clearInterval(session.helloTimer);
        try { session.room?.leave?.()?.catch?.(() => {}); } catch (e) {}
      }
      this.sessions.clear();
      this.candidate = null;
      this.peerId = null;
      this._generation++;
      pending.generation = this._generation;
      this._openStrategies(attempt.strategies, this._generation);
    }, 800);
    this._retryTimer?.unref?.();
  }

  send(name, data) {
    try {
      if (data && typeof data === 'object') data = { ...data, _seq: ++this._sendSeq || (this._sendSeq = 1) };
      const targets = [...this.sessions.values()]; // v18: todas estrategias (dedupe no receptor)
      let sent = false;
      for (const session of targets) {
        const sender = session.senders[name];
        if (typeof sender !== 'function') continue;
        try {
          const result = sender(data);
          if (result && typeof result.catch === 'function') result.catch(() => {});
          sent = true;
        } catch (e) {}
      }
      return sent;
    } catch (e) {
      return false;
    }
  }

  leave() {
    this._teardown({
      sendBye: true,
      removeIceSink: true,
      pendingError: new Error('Conexão cancelada.'),
    });
  }

  // ---------- internos ----------

  _createPending(code, isHost, timeoutMs, newSession) {
    if (newSession) this._generation++;
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const pending = {
      code, isHost, timeoutMs,
      generation: this._generation,
      deadline: Date.now() + timeoutMs,
      promise, resolve, reject,
      settled: false, timer: null,
    };
    pending.timer = setTimeout(() => {
      if (pending.settled || pending.generation !== this._generation || this._pending !== pending) return;
      this.diag(`timeout na fase ${this.phase} após ${Math.round(timeoutMs / 1000)}s`);
      this._teardown({ pendingError: this._timeoutError() });
    }, timeoutMs);
    // Sem unref: este timer é o que garante rejeição no timeout.
    this._pending = pending;
    clearInterval(this._statusTimer);
    this._statusTimer = setInterval(() => {
      if (pending.settled || this._pending !== pending) {
        clearInterval(this._statusTimer);
        return;
      }
      this._refreshStatus();
    }, 1000);
    this._statusTimer?.unref?.();
    return pending;
  }

  _timeoutError() {
    const stuck = {
      loading: 'carregando o módulo multiplayer (CDN/internet)',
      signaling: this.isHost
        ? 'procurando parceiro (sinalização) — ninguém entrou na sala'
        : 'procurando a sala (sinalização) — nenhum parceiro encontrado. Confira o código e se o anfitrião ainda está esperando',
      negotiating: 'parceiro encontrado, mas a conexão P2P não abriu (NAT/firewall/VPN pode bloquear)',
      handshaking: 'conexão abriu, mas o handshake não completou (versões diferentes ou rede instável)',
    }[this.phase] || this.phase;
    const hint = ' Dica: desligar VPN e usar a mesma rede/Wi-Fi costuma resolver; redes muito restritivas podem bloquear P2P.';
    return new Error(this.isHost
      ? `Ninguém entrou na sala. Travou em: ${stuck}.${hint}`
      : `Não foi possível conectar à sala. Travou em: ${stuck}.${hint}`);
  }

  _setupSession(session, generation) {
    const { room } = session;
    for (const name of ACTIONS) {
      const handler = (data, meta) => {
        if (generation !== this._generation || !this.sessions.has(session.name)) return;
        if (!data || typeof data !== 'object') return;
        const fromId = extractId(meta) || session.peerId || this.peerId;
        if (name === 'hello') {
          this._handleHello(session, generation, data, fromId);
          return;
        }
        // v18: so aceita dados do parceiro travado, depois do handshake
        if (!this.connected) return;
        if (this.peerId && fromId && fromId !== this.peerId) return;
        if (name === 'bye') { this._handlePeerLeave(session, generation, fromId); return; }
        // dedupe por seq: mesma msg chegando por 2 estrategias
        if (typeof data._seq === 'number') {
          // v20: snap/state/proj fora de ordem são descartados (seq velho
          // chegando por estratégia lenta não sobrescreve o mundo novo)
          if (name === 'snap' || name === 'state' || name === 'proj') {
            this._lastSeq = this._lastSeq || {};
            if (data._seq <= (this._lastSeq[name] || 0)) return;
            this._lastSeq[name] = data._seq;
          }
          this._seenSeq = this._seenSeq || new Set();
          const key = name + ':' + data._seq;
          if (this._seenSeq.has(key)) return;
          this._seenSeq.add(key);
          if (this._seenSeq.size > 2000) this._seenSeq = new Set([...this._seenSeq].slice(-1000));
          const { _seq, ...clean } = data;
          this.emit(name, { data: clean, peerId: fromId });
          return;
        }
        this.emit(name, { data, peerId: fromId });
      };
      session.senders[name] = normalizeAction(room.makeAction(name), handler);
    }
    const onJoin = arg => this._handlePeerJoin(session, generation, extractId(arg), false);
    const onLeave = arg => this._handlePeerLeave(session, generation, extractId(arg));
    // Erros do Trystero (relay-failed, decrypt-failed, peer-connect-failed)
    // iam para o vazio nas v6/v7 — agora aparecem no diagnóstico.
    if (typeof room.onError === 'function') {
      try {
        room.onError(err => {
          if (generation !== this._generation || !this.sessions.has(session.name)) return;
          const code = err?.code || 'erro';
          this.diag(`erro Trystero (${session.name}): ${code} — ${err?.message || err}`);
          if (code === 'peer-connect-failed' && !this.connected) {
            if (this.phase === 'signaling') this._setPhase('negotiating', this._phaseMessage());
            this._attempt?.failed.add(session.name);
            this._maybeRetryGuest();
          }
        });
      } catch (e) {}
    }
    const joined = registerEvent(room, ['onUserJoin', 'onPeerJoin'], onJoin);
    registerEvent(room, ['onUserLeave', 'onPeerLeave'], onLeave);
    if (!joined) throw new Error('sala do Trystero sem evento de entrada de jogador');
  }

  // Contagem viva de sockets por estratégia (getRelaySockets do Trystero).
  relayStatus() {
    const out = [];
    for (const session of this.sessions.values()) {
      try {
        const sockets = session.mod?.getRelaySockets?.();
        if (!sockets || typeof sockets !== 'object') continue;
        const entries = Object.entries(sockets);
        const open = entries.filter(([, s]) => s && s.readyState === 1).length;
        out.push({ name: session.name, open, total: entries.length });
      } catch (e) {}
    }
    return out;
  }

  _logRelaySockets(session) {
    const st = this.relayStatus().find(r => r.name === session.name);
    if (st) this.diag(`relays ${st.name}: ${st.open}/${st.total} sockets abertos`);
  }

  // Chamado a cada 1s pelo timer de status: loga quando a contagem muda,
  // pra dar pra ver relay abrindo/fechando ao longo da espera.
  // (Diagnóstico ICE não é mais polling de getPeers — ver wrapper de
  // RTCPeerConnection no topo do arquivo; getPeers só expõe o peer
  // depois que o canal abre, tarde demais para diagnosticar a falha.)
  _pollRelaySockets() {
    const status = this.relayStatus();
    if (!status.length) return;
    const key = status.map(r => `${r.name}:${r.open}/${r.total}`).join(' ');
    if (key !== this._lastRelayKey) {
      this._lastRelayKey = key;
      this.diag(`relays agora: ${status.map(r => `${r.name} ${r.open}/${r.total}`).join(' · ')}`);
    }
  }

  _scheduleExistingPeerCheck(session, generation) {
    const check = () => {
      if (generation !== this._generation || !this.sessions.has(session.name) || this.connected) return;
      const ids = peerIdsOf(session.room);
      if (ids.length) this._handlePeerJoin(session, generation, ids[0], true);
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(check);
    else Promise.resolve().then(check);
  }

  _sendOn(session, name, data) {
    try {
      const sender = session.senders[name];
      if (typeof sender !== 'function') return false;
      const result = sender(data);
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  _helloPayload(kind) {
    return { kind, host: this.isHost, nick: this.nick, version: GAME_VERSION, t: Date.now() };
  }

  _startHelloLoop(session, generation) {
    this._sendOn(session, 'hello', this._helloPayload('hello'));
    clearInterval(session.helloTimer);
    session.helloTimer = setInterval(() => {
      if (generation !== this._generation || this.connected || !session.negotiating) {
        clearInterval(session.helloTimer);
        return;
      }
      this._sendOn(session, 'hello', this._helloPayload('hello'));
    }, 800);
    session.helloTimer?.unref?.();
  }

  _resetHandshake(session) {
    session.negotiating = false;
    session.helloReceived = false;
    session.ackReceived = false;
    session.peerId = null;
    clearInterval(session.helloTimer);
    session.helloTimer = null;
  }

  _handlePeerJoin(session, generation, peerId, synthesized) {
    if (generation !== this._generation || !this.sessions.has(session.name)) return;
    if (this.connected) {
      if (session === this.winner) this._sendOn(session, 'hello', this._helloPayload('hello'));
      return;
    }
    if (session.negotiating) {
      // Evento duplicado (dois nomes / detecção via getPeers): só reenvia hello.
      this._sendOn(session, 'hello', this._helloPayload('hello'));
      return;
    }
    // Corrida multi-candidata (v14): outra estratégia já negociando NÃO
    // bloqueia esta — quem completar hello/ack primeiro vence. Antes, a
    // primeira a anunciar peer travava as demais mesmo se o handshake
    // dela nunca completasse.
    const id = peerId || peerIdsOf(session.room)[0] || null;
    session.peerId = id;
    session.negotiating = true;
    if (!this.candidate) { this.candidate = session; this.peerId = id; }
    this._setPhase('negotiating', this._phaseMessage());
    this.diag(`parceiro encontrado via ${session.name}${synthesized ? ' (detectado na sala)' : ''}, enviando hello`);
    this._startHelloLoop(session, generation);
  }

  _handleHello(session, generation, data, fromId) {
    if (generation !== this._generation || !this.sessions.has(session.name)) return;
    if (data.version !== GAME_VERSION) {
      const msg = `Versões diferentes do jogo (você: ${GAME_VERSION}, parceiro: ${sanitizeShortText(data.version, 12) || 'antiga/desconhecida'}). Os dois precisam recarregar a página e tentar de novo.`;
      this.diag(`handshake recusado: ${msg}`);
      // estranho com versao errada nao mata a espera; so o candidato
      if (!this.connected && (session.negotiating || this.candidate === session))
        this._teardown({ pendingError: new Error(msg) });
      return;
    }
    if (typeof data.host === 'boolean' && data.host === this.isHost && !this.connected) {
      const msg = this.isHost
        ? 'Os dois entraram como anfitrião. Um precisa entrar pelo código como convidado.'
        : 'Os dois entraram como convidado. Um precisa criar a sala como anfitrião.';
      this.diag(`papel duplicado recusado: ${msg}`);
      // estranho com papel duplicado nao mata a espera; so o candidato
      if (session.negotiating || this.candidate === session)
        this._teardown({ pendingError: new Error(msg) });
      return;
    }
    if (this.connected && this.peerId && fromId && fromId !== this.peerId) return; // terceiro peer
    if (this.connected && session !== this.winner) return;
    if (!session.negotiating && !this.connected) {
      // Hello chegou antes do evento de peer-join: trata como negociação.
      session.peerId = fromId;
      session.negotiating = true;
      if (!this.candidate) { this.candidate = session; this.peerId = fromId; }
      this._setPhase('negotiating', this._phaseMessage());
      this._startHelloLoop(session, generation);
    }
    if (this.winner && session !== this.winner) return;
    this.peerNick = sanitizeNickNet(data.nick);
    if (data.kind === 'ack') {
      if (!session.ackReceived) {
        session.ackReceived = true;
        this.diag(`ack recebido via ${session.name} de ${this.peerNick}`);
      }
      this._maybeConnected(session, generation);
      return;
    }
    // kind === 'hello' (ou legado com versão): responde ack sempre.
    this._sendOn(session, 'hello', this._helloPayload('ack'));
    if (!session.helloReceived) {
      session.helloReceived = true;
      this.diag(`hello recebido via ${session.name} de ${this.peerNick} (${data.version}), ack enviado`);
      if (!this.connected) this._setPhase('handshaking', this._phaseMessage());
      this.emit('hello', { data, peerId: fromId || session.peerId });
    }
  }

  _maybeConnected(session, generation) {
    if (this.connected || generation !== this._generation) return;
    if (!session.ackReceived) return;
    // Ack recebido = parceiro recebeu nosso hello e o canal troca dados.
    this.winner = session;
    this.candidate = null;
    this.room = session.room;
    this.senders = session.senders;
    this.peerId = session.peerId || this.peerId;
    this.connected = true;
    this._seenSeq = new Set(); this._lastSeq = {}; // handshake novo: seq do parceiro recomeça
    clearInterval(session.helloTimer);
    // v18: NAO encerra perdedoras - vencedores divergentes entre os dois
    // lados fechavam o canal um do outro. Todas ficam abertas, send vai
    // por todas e o receptor dedupe.
    for (const other of this.sessions.values()) clearInterval(other.helloTimer);
    this._setPhase('connected', this._phaseMessage());
    this.diag(`conectado via ${session.name} com ${this.peerNick || this.peerId}`);
    const pending = this._pending;
    let resolve = null;
    if (pending && !pending.settled) {
      pending.settled = true;
      clearTimeout(pending.timer);
      clearInterval(this._statusTimer);
      resolve = pending.resolve;
    }
    this.emit('peerJoin', this.peerId);
    this._emitStatus();
    if (resolve) resolve(this.peerId);
  }

  _handlePeerLeave(session, generation, peerId) {
    if (generation !== this._generation || !this.sessions.has(session.name)) return;
    if (this.connected && this.peerId && peerId && peerId !== this.peerId) return; // terceiro saindo nao derruba
    if (this.connected) {
      const id = peerId || this.peerId;
      this.connected = false;
      this.peerId = null;
      this.peerNick = null;
      this._resetHandshake(session);
      if (this._pending?.settled) this._pending = null;
      this.phase = 'waiting';
      this.diag('parceiro desconectou; sala mantida aberta');
      this.emit('peerLeave', id);
      return;
    }
    if (session.negotiating) {
      this.diag(`parceiro saiu durante a negociação (${session.name})`);
      this._resetHandshake(session);
      const other = [...this.sessions.values()].find(x => x.negotiating);
      this.candidate = other || null;
      this.peerId = other?.peerId || null;
      if (!other && this._pending && !this._pending.settled) {
        this._setPhase('signaling', this._phaseMessage());
      }
    }
  }

  _teardown({ sendBye = false, pendingError = null, removeIceSink = false } = {}) {
    // Sink ICE sobrevive a timeout/falha: o resumo ICE pode chegar
    // depois do teardown e ainda precisa aparecer no painel.
    if (removeIceSink) {
      this._removeIceSink?.();
      this._removeIceSink = null;
    }
    const sessions = [...this.sessions.values()];
    const pending = this._pending;
    if (sendBye) {
      for (const session of sessions) this._sendOn(session, 'bye', {});
    }
    this._generation++;
    this.sessions.clear();
    this.winner = null;
    this.candidate = null;
    this.room = null;
    this.senders = {};
    this.connected = false;
    this.peerId = null;
    this.peerNick = null;
    this.code = null;
    this.isHost = false;
    this._pending = null;
    this._attempt = null;
    clearTimeout(this._retryTimer);
    this.phase = 'idle';
    clearInterval(this._statusTimer);
    if (pending) {
      clearTimeout(pending.timer);
      if (!pending.settled) {
        pending.settled = true;
        pending.reject(pendingError || new Error('Conexão cancelada.'));
      }
    }
    for (const session of sessions) {
      clearInterval(session.helloTimer);
      try {
        const result = session.room?.leave?.();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (e) {}
    }
  }
}

// ---------- Lobby público ("lista de servidores") ----------
// Hosts anunciam a sala numa sala-lobby conhecida (mesmas estratégias);
// quem abre a tela coop assina o lobby e vê as salas. Heartbeat a cada
// ~10s; entrada expira após ~30s sem heartbeat. Anúncio é validado e
// sanitizado, lista tem teto e rate-limit por código.
// Sessões do lobby COMPARTILHADAS entre instâncias (browser + announcer).
// BUG v6/v7: browser e announcer chamavam joinRoom com o mesmo
// appId+roomId no mesmo módulo de estratégia; o core 0.27 lança
// "already joined room" no segundo join, o erro era engolido e o
// anúncio NUNCA saía — lista pública sempre vazia. Agora há UMA sala
// de lobby por estratégia, com refcount e dispatch para os handlers
// de todas as instâncias interessadas.
const sharedLobbySessions = new Map(); // nome -> { promise, session, refs }
async function acquireLobbySession(strategy, onDiag) {
  let entry = sharedLobbySessions.get(strategy.name);
  if (!entry) {
    entry = { refs: 0, session: null, promise: null };
    entry.promise = (async () => {
      const mod = await strategy.load();
      const joinRoom = typeof mod === 'function' ? mod : mod?.joinRoom;
      if (typeof joinRoom !== 'function') throw new Error('módulo sem joinRoom');
      // MESMA config da sala do jogo (buildJoinConfig: sem relayConfig.urls,
      // redundancy da estratégia, mesmo TURN) — lobby não tem relays próprios.
      const config = await buildJoinConfig(LOBBY_PASSWORD, strategy);
      const room = joinRoom(config, LOBBY_ROOM);
      if (!room || typeof room.makeAction !== 'function') throw new Error('joinRoom retornou sala inválida');
      const session = { name: strategy.name, room, mod, senders: {}, handlers: new Set() };
      for (const name of LOBBY_ACTIONS) {
        const handler = (data, meta) => {
          for (const fn of [...session.handlers]) {
            try { fn(name, data, extractId(meta)); } catch (e) {}
          }
        };
        session.senders[name] = normalizeAction(room.makeAction(name), handler);
      }
      if (typeof room.onError === 'function') {
        const lastLobbyErrorAt = new Map(); // anti-spam: mesmo erro 1x/30s
        try { room.onError(err => {
          const key = err?.code || 'erro';
          const now = Date.now();
          if (now - (lastLobbyErrorAt.get(key) || 0) < 30000) return;
          lastLobbyErrorAt.set(key, now);
          onDiag?.(`erro Trystero lobby (${strategy.name}): ${key} — ${err?.message || err}`);
          if (key === 'peer-connect-failed') onDiag?.('peer do lobby descoberto mas canal P2P não abriu (ICE/TURN) — por isso a lista pode ficar vazia');
        }); } catch (e) {}
      }
      entry.session = session;
      return session;
    })();
    entry.promise.catch(() => {
      if (sharedLobbySessions.get(strategy.name) === entry) sharedLobbySessions.delete(strategy.name);
    });
    sharedLobbySessions.set(strategy.name, entry);
  }
  entry.refs++;
  try {
    return await entry.promise;
  } catch (e) {
    entry.refs--;
    throw e;
  }
}
function releaseLobbySession(name) {
  const entry = sharedLobbySessions.get(name);
  if (!entry) return;
  entry.refs--;
  if (entry.refs > 0) return;
  sharedLobbySessions.delete(name);
  try {
    const result = entry.session?.room?.leave?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (e) {}
}

export class Lobby {
  constructor(options = {}) {
    this._ctorOptions = options;
    this.entries = new Map(); // code -> entrada + lastSeen
    this._browserSessions = new Map();
    this._announcerSessions = new Map();
    this._onUpdate = null;
    this._announceInfo = null;
    this._heartbeatTimer = null;
    this._sweepTimer = null;
    this._generation = 0;
    this._lastAcceptedAt = new Map();
    this.heartbeatMs = options.heartbeatMs ?? 10_000;
    this.expireMs = options.expireMs ?? 30_000;
    this.maxEntries = options.maxEntries ?? 50;
    this.minAnnounceIntervalMs = options.minAnnounceIntervalMs ?? 2_000;
    // Diagnóstico ICE das PCs do lobby também (deduplicado pela
    // identidade do onDiag: browser+announcer com o mesmo callback
    // não duplicam as linhas).
    installIceDiagnostics();
    this._removeIceSink = addIceDiagSink(
      msg => this._diag(msg),
      options.onDiag || this,
    );
  }

  get list() {
    return [...this.entries.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen);
  }

  async _openSessions(kind, generation) {
    const strategies = resolveStrategies({}, this._ctorOptions);
    const sessions = kind === 'browser' ? this._browserSessions : this._announcerSessions;
    await Promise.all(strategies.map(async strategy => {
      try {
        const session = await acquireLobbySession(strategy, msg => this._diag(msg));
        if (generation !== this._generation) { releaseLobbySession(strategy.name); return; }
        if (!sessions.has(strategy.name)) {
          const handler = (name, data, fromId) => {
            if (generation !== this._generation) return;
            if (kind === 'browser') this._handleLobbyMessage(name, data, fromId);
          };
          session.handlers.add(handler);
          sessions.set(strategy.name, { session, handler });
        }
        if (kind === 'announcer' && this._announceInfo) {
          this._sendAnnounce(session);
        }
      } catch (e) {
        this._diag(`lobby ${kind} via ${strategy.name} falhou: ${e?.message || e}`);
      }
    }));
  }

  _closeSessions(kind) {
    const sessions = kind === 'browser' ? this._browserSessions : this._announcerSessions;
    for (const [name, { session, handler }] of [...sessions]) {
      session.handlers.delete(handler);
      releaseLobbySession(name);
    }
    sessions.clear();
  }

  startBrowser(onUpdate) {
    this._onUpdate = onUpdate;
    if (this._browserSessions.size) { onUpdate?.(this.list); return; }
    const generation = this._generation;
    this._openSessions('browser', generation);
    clearInterval(this._sweepTimer);
    this._sweepTimer = setInterval(() => this._sweep(), 5_000);
    this._sweepTimer?.unref?.();
    onUpdate?.(this.list);
  }

  stopBrowser() {
    this._closeSessions('browser');
    clearInterval(this._sweepTimer);
    this._sweepTimer = null;
    this._onUpdate = null;
  }

  // info: { code, nick, stage, stageId, character, players, createdAt }
  announce(info) {
    const entry = sanitizeAnnounce({ ...info, version: GAME_VERSION });
    if (!entry) return false;
    this._announceInfo = {
      code: entry.code, nick: entry.nick, stage: entry.stage,
      stageId: entry.stageId, character: entry.character,
      players: entry.players, difficulty: entry.difficulty, mode: entry.mode, version: GAME_VERSION,
      createdAt: entry.createdAt,
    };
    if (!this._announcerSessions.size) {
      this._openSessions('announcer', this._generation);
    } else {
      for (const { session } of this._announcerSessions.values()) this._sendAnnounce(session);
    }
    clearInterval(this._heartbeatTimer);
    this._heartbeatTimer = setInterval(() => {
      for (const { session } of this._announcerSessions.values()) this._sendAnnounce(session);
    }, this.heartbeatMs);
    this._heartbeatTimer?.unref?.();
    return true;
  }

  stopAnnounce() {
    if (this._announceInfo) {
      for (const { session } of this._announcerSessions.values()) {
        try { session.senders.close?.({ code: this._announceInfo.code }); } catch (e) {}
      }
    }
    this._announceInfo = null;
    clearInterval(this._heartbeatTimer);
    this._heartbeatTimer = null;
    this._closeSessions('announcer');
  }

  stop() {
    this._generation++;
    this._removeIceSink?.();
    this._removeIceSink = null;
    this.stopBrowser();
    this.stopAnnounce();
    this.entries.clear();
  }

  _diag(msg) {
    try { this._ctorOptions.onDiag?.(`[coop lobby] ${msg}`); } catch (e) {}
    try { console.log(`[coop lobby] ${msg}`); } catch (e) {}
  }

  _sendAnnounce(session) {
    if (!this._announceInfo) return;
    try {
      const result = session.senders.announce?.(this._announceInfo);
      if (result && typeof result.catch === 'function') result.catch(() => {});
      // Prova de que o anúncio sai: peers do lobby vistos por esta sessão.
      let peers = '?';
      try { peers = peerIdsOf(session.room).length; } catch (e) {}
      const key = `${session.name}:${peers}`;
      this._announceLog = this._announceLog || new Set();
      if (!this._announceLog.has(key)) {
        this._announceLog.add(key);
        this._diag(`anunciando sala ${this._announceInfo.code} via ${session.name} (peers no lobby: ${peers})`);
      }
    } catch (e) {}
  }

  _handleLobbyMessage(name, data, fromId) {
    const now = Date.now();
    if (name === 'close') {
      const code = String(data?.code ?? '').toUpperCase().trim();
      const bound = this.entries.get(code)?._from;
      if (bound && fromId && bound !== fromId) return; // só quem anunciou fecha
      if (/^[A-Z0-9]{6}$/.test(code) && this.entries.delete(code)) {
        this._lastAcceptedAt.delete(code);
        this._onUpdate?.(this.list);
      }
      return;
    }
    if (name !== 'announce') return;
    const entry = sanitizeAnnounce(data, now);
    if (!entry) return;
    if (this.ownCode && entry.code === this.ownCode && !this._ownSeen) {
      this._ownSeen = true;
      this._diag(`anúncio da própria sala ${entry.code} recebido de volta — lobby funcionando (ela é escondida da lista)`);
    }
    // Rate-limit por código (heartbeat legítimo é a cada ~10s).
    const last = this._lastAcceptedAt.get(entry.code) || 0;
    if (now - last < this.minAnnounceIntervalMs && this.entries.has(entry.code)) return;
    this._lastAcceptedAt.set(entry.code, now);
    const prev = this.entries.get(entry.code);
    if (prev?._from && fromId && prev._from !== fromId) return; // código preso ao 1º anunciante
    if (prev) entry.createdAt = prev.createdAt;
    entry._from = prev?._from || fromId || null;
    this.entries.set(entry.code, entry);
    if (this.entries.size > this.maxEntries) {
      const oldest = [...this.entries.values()]
        .sort((a, b) => a.lastSeen - b.lastSeen)[0];
      if (oldest) { this.entries.delete(oldest.code); this._lastAcceptedAt.delete(oldest.code); }
    }
    this._onUpdate?.(this.list);
  }

  _sweep() {
    const cutoff = Date.now() - this.expireMs;
    let changed = false;
    for (const [code, entry] of [...this.entries]) {
      if (entry.lastSeen < cutoff) {
        this.entries.delete(code);
        this._lastAcceptedAt.delete(code);
        changed = true;
      }
    }
    if (changed) this._onUpdate?.(this.list);
  }
}
