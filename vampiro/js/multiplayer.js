// Multiplayer cooperativo P2P opcional (Trystero, estratégia MQTT).
// Solo nunca depende disto: qualquer falha aqui vira erro tratado em pt-BR.
// A estratégia padrão do pacote `trystero` é Nostr (relays instáveis);
// @trystero-p2p/mqtt usa brokers MQTT públicos, bem mais confiáveis.
//
// API do Trystero 0.27 (a que o CDN abaixo serve):
//   const room = joinRoom({ appId, password }, roomName)
//   const action = room.makeAction(name)   // OBJETO, não é iterável!
//   action.send(data, { target })          // sem target = broadcast na sala
//   action.onMessage((data, { userId, peerId }) => ...)
//   room.onUserJoin(({ userId }) => ...)   // não é onPeerJoin(peerId)
//   room.onUserLeave(({ userId }) => ...)
//   room.getPeers()                        // objeto-mapa { [peerId]: conn }
//   room.leave()
// O código antigo destruturava makeAction como [send, get] (API pré-0.27),
// o que lançava "object is not iterable" ao entrar na sala — e como a sala
// já tinha sido criada, a nova tentativa batia em "already joined".
//
// Mesmo assim o adaptador abaixo aceita os dois formatos de ação
// (objeto {send, onMessage} e array legado [send, get]) e os dois nomes de
// evento (onUserJoin/onUserLeave e onPeerJoin/onPeerLeave), para uma troca
// de versão no CDN não quebrar o coop de novo.
//
// Máquina de estados:
// - connect() na mesma sala (conectando ou conectado) devolve a promise
//   existente/resolvida, sem entrar na sala de novo e sem erro falso.
// - connect() em sala/papel diferente sai da atual e entra na nova.
// - Erro, timeout ou leave() resetam TUDO (room, senders, connected,
//   peerId, code, isHost, promise pendente) e chamam room.leave(), então
//   tentar de novo com o mesmo código (ou outro) sempre funciona.
// - Eventos atrasados de uma sala já abandonada são ignorados (geração),
//   inclusive um peer-join que chega depois do timeout.
// - Peer leave: limpa connected/peerId, mas MANTÉM a sala aberta e os
//   senders utilizáveis. Se o parceiro voltar com o mesmo código, o
//   peerJoin dispara de novo; connect() com o mesmo código só volta a
//   esperar (com timeout) na sala que já está aberta, sem re-entrar nela.
// - send() nunca lança; leave() é idempotente.
const CDN = 'https://cdn.jsdelivr.net/npm/@trystero-p2p/mqtt@0.27.0/+esm';
const APP_ID = 'noite-eterna-bx-v1';
const ACTIONS = ['hello', 'state', 'snap', 'dmg', 'evt', 'proj', 'bye'];

export function makeRoomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// Loader padrão: import dinâmico do CDN. Injetável para testes via
// construtor (new Coop({ loadTrystero }) / new Coop({ joinRoom }) /
// new Coop(fnLoader)), via opção do connect() ou via setTrysteroLoader().
// Um loader pode devolver o módulo { joinRoom }, a função joinRoom direto,
// ou uma promise de qualquer um dos dois.
const defaultLoader = () => import(/* @vite-ignore */ CDN);
let activeDefaultLoader = defaultLoader;

export function setTrysteroLoader(loader) {
  const prev = activeDefaultLoader;
  activeDefaultLoader = normalizeLoader(loader) || defaultLoader;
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

// Extrai o id do parceiro de qualquer formato de evento/mensagem:
// 'peerId' (legado), { userId } / { peerId } / { id } (0.27).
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

// Normaliza uma ação do Trystero para uma função send(data) e registra o
// handler de recebimento, aceitando o objeto 0.27 e o array legado.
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
    // Sem { target }: broadcast para a sala (são só 2 jogadores) e evita
    // depender de userId vs peerId como identificador de destino.
    return data => action.send(data);
  }
  throw new Error('makeAction retornou um formato desconhecido');
}

export class Coop {
  constructor(options = {}) {
    this.room = null;
    this.isHost = false;
    this.code = null;
    this.peerId = null;
    this.handlers = {};
    this.senders = {};
    this.connected = false;
    this._loader = normalizeLoader(options);
    this._pending = null;      // { code, isHost, generation, promise, resolve, reject, timer, settled }
    this._generation = 0;      // invalida eventos de salas abandonadas
    this._joinSynthesized = false;
  }

  get state() {
    if (this.connected) return 'connected';
    if (this._pending && !this._pending.settled) return 'connecting';
    if (this.room) return 'waiting';
    return 'idle';
  }

  on(name, fn) { this.handlers[name] = fn; }
  emit(name, data) { try { this.handlers[name]?.(data); } catch (e) { console.warn(e); } }

  // Retorna Promise que resolve com o peerId quando o outro jogador entra,
  // ou rejeita com Error em pt-BR após timeout (nunca trava o jogo).
  // connect(code, isHost, timeoutMs?, options?) — options pode trazer
  // { timeoutMs, loadTrystero | loader | joinRoom } para testes.
  connect(code, isHost, timeoutMs = 30000, options = {}) {
    if (timeoutMs && typeof timeoutMs === 'object') {
      options = timeoutMs;
      timeoutMs = options.timeoutMs ?? 30000;
    }
    const normalized = String(code ?? '').toUpperCase().trim();
    if (!normalized) {
      return Promise.reject(new Error('Digite o código da sala para conectar.'));
    }
    const hostFlag = !!isHost;
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 30000;

    // Mesma sala e mesmo papel: nada de entrar de novo nem de erro falso.
    if (this.code === normalized && this.isHost === hostFlag) {
      if (this.connected) return this._pending?.promise ?? Promise.resolve(this.peerId);
      if (this._pending && !this._pending.settled) return this._pending.promise;
      if (this.room) {
        // Sala mantida aberta após o parceiro sair: só volta a esperar nela.
        const pending = this._createPending(normalized, hostFlag, timeout, false);
        this._scheduleExistingPeerCheck(this.room, pending.generation);
        return pending.promise;
      }
    }

    // Sala ou papel diferente (ou resíduo de tentativa anterior): sai limpo.
    if (this.room || this._pending) {
      this._teardown({
        sendBye: true,
        pendingError: new Error('Conexão cancelada para entrar em outra sala.'),
      });
    }

    this.code = normalized;
    this.isHost = hostFlag;
    const pending = this._createPending(normalized, hostFlag, timeout, true);
    const generation = pending.generation;
    const loader = normalizeLoader(options) || this._loader || activeDefaultLoader;

    (async () => {
      let phase = 'load';
      try {
        const mod = await loader();
        if (generation !== this._generation) return; // timeout/leave no meio do caminho
        const joinRoom = typeof mod === 'function' ? mod : mod?.joinRoom;
        if (typeof joinRoom !== 'function') throw new Error('módulo multiplayer sem joinRoom');
        phase = 'join';
        const room = joinRoom({ appId: APP_ID, password: normalized }, 'sala-' + normalized);
        if (generation !== this._generation) {
          try { room?.leave?.(); } catch (e) {}
          return;
        }
        if (!room || typeof room.makeAction !== 'function') {
          throw new Error('joinRoom retornou uma sala inválida');
        }
        this.room = room;
        this._setupRoom(room, generation);
        this._scheduleExistingPeerCheck(room, generation);
      } catch (e) {
        if (generation !== this._generation) return; // já foi resetado; não rejeita de novo
        this._teardown({
          pendingError: phase === 'load'
            ? new Error('Não foi possível carregar o módulo multiplayer. Verifique sua internet e tente de novo.')
            : new Error('Falha ao entrar na sala P2P: ' + (e?.message || e)),
        });
      }
    })();

    return pending.promise;
  }

  send(name, data) {
    try {
      const sender = this.senders[name];
      if (!this.room || typeof sender !== 'function') return false;
      const result = sender(data);
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return true;
    } catch (e) {
      return false; // peer sumiu / dado inválido; nunca quebra o jogo
    }
  }

  leave() {
    this._teardown({
      sendBye: true,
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
      promise, resolve, reject,
      settled: false, timer: null,
    };
    pending.timer = setTimeout(() => {
      if (pending.settled || pending.generation !== this._generation || this._pending !== pending) return;
      this._teardown({ pendingError: this._timeoutError(isHost, timeoutMs) });
    }, timeoutMs);
    this._pending = pending;
    return pending;
  }

  _timeoutError(isHost, timeoutMs) {
    const when = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)}s` : `${timeoutMs}ms`;
    return new Error(isHost
      ? `Ninguém entrou na sala em ${when}. Confira se seu parceiro digitou o código certo e tente de novo.`
      : `Não foi possível conectar à sala em ${when}. Confira o código, a internet dos dois e tente de novo. (Redes muito restritivas podem bloquear P2P.)`);
  }

  _setupRoom(room, generation) {
    for (const name of ACTIONS) {
      const handler = (data, meta) => {
        if (generation !== this._generation || room !== this.room) return;
        if (!data || typeof data !== 'object') return;
        this.emit(name, { data, peerId: extractId(meta) || this.peerId });
      };
      this.senders[name] = normalizeAction(room.makeAction(name), handler);
    }
    const onJoin = arg => this._handlePeerJoin(room, generation, extractId(arg), false);
    const onLeave = arg => this._handlePeerLeave(room, generation, extractId(arg));
    const joined = this._registerEvent(room, ['onUserJoin', 'onPeerJoin'], onJoin);
    this._registerEvent(room, ['onUserLeave', 'onPeerLeave'], onLeave);
    if (!joined) throw new Error('sala do Trystero sem evento de entrada de jogador');
  }

  // Registra nos dois nomes se existirem (duplicados são deduplicados nos
  // handlers); aceita também o estilo propriedade (room.onUserJoin = fn).
  _registerEvent(room, names, handler) {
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

  _peerIds(room) {
    try {
      const peers = typeof room.getPeers === 'function' ? room.getPeers() : null;
      if (!peers) return [];
      if (Array.isArray(peers)) return peers.map(p => extractId(p)).filter(Boolean);
      if (typeof peers === 'object') return Object.keys(peers); // mapa, nunca iterar direto
    } catch (e) {}
    return [];
  }

  // Se o parceiro já estava na sala e nenhum evento de entrada disparar
  // (corrida entre joinRoom e o registro do handler), detecta via getPeers.
  // Roda num microtask: se o evento normal chegar antes, isto vira no-op.
  _scheduleExistingPeerCheck(room, generation) {
    const check = () => {
      if (generation !== this._generation || room !== this.room || this.connected) return;
      const ids = this._peerIds(room);
      if (ids.length) this._handlePeerJoin(room, generation, ids[0], true);
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(check);
    else Promise.resolve().then(check);
  }

  _handlePeerJoin(room, generation, peerId, synthesized) {
    if (generation !== this._generation || room !== this.room) return; // sala abandonada
    if (this.connected) {
      // Duplicado (dois nomes de evento, ou evento real após detecção via
      // getPeers). Só reenvia o hello se o primeiro pode ter se perdido.
      if (this._joinSynthesized && !synthesized) {
        this._joinSynthesized = false;
        this.send('hello', { host: this.isHost, t: Date.now() });
      }
      return;
    }
    const id = peerId || this._peerIds(room)[0] || null;
    this.peerId = id;
    this.connected = true;
    this._joinSynthesized = !!synthesized;
    const pending = this._pending;
    let resolve = null;
    if (pending && !pending.settled) {
      pending.settled = true;
      clearTimeout(pending.timer);
      resolve = pending.resolve;
    }
    this.send('hello', { host: this.isHost, t: Date.now() });
    this.emit('peerJoin', id);
    if (resolve) resolve(id);
  }

  _handlePeerLeave(room, generation, peerId) {
    if (generation !== this._generation || room !== this.room) return;
    if (!this.connected && !this.peerId) return; // duplicado ou espúrio
    const id = peerId || this.peerId;
    this.connected = false;
    this.peerId = null;
    this._joinSynthesized = false;
    // Sala e senders continuam utilizáveis (ver cabeçalho); só a promise
    // já resolvida é descartada para um novo connect() poder esperar de novo.
    if (this._pending?.settled) this._pending = null;
    this.emit('peerLeave', id);
  }

  // Reset total + room.leave(). Idempotente e seguro em qualquer estado.
  _teardown({ sendBye = false, pendingError = null } = {}) {
    const room = this.room;
    const pending = this._pending;
    if (sendBye && room && typeof this.senders.bye === 'function') {
      try {
        const result = this.senders.bye({});
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (e) {}
    }
    // Reseta antes de sair da sala: qualquer evento atrasado vira obsoleto.
    this._generation++;
    this.room = null;
    this.senders = {};
    this.connected = false;
    this.peerId = null;
    this.code = null;
    this.isHost = false;
    this._pending = null;
    this._joinSynthesized = false;
    if (pending) {
      clearTimeout(pending.timer);
      if (!pending.settled) {
        pending.settled = true;
        pending.reject(pendingError || new Error('Conexão cancelada.'));
      }
    }
    if (room) {
      try {
        const result = typeof room.leave === 'function' ? room.leave() : null;
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (e) {}
    }
  }
}
