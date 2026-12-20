// Conexão P2P via Trystero (WebRTC + relays públicos de sinalização).
// API verificada na documentação oficial (github.com/dmotz/trystero, v0.27):
//   joinRoom({appId, password, maxUsers}, roomId) -> room
//   room.makeAction(nome) -> { send(data,{target}), onMessage((data,{userId})) }
//   room.onUserJoin/onUserLeave(({userId})), room.onError(fn)
//   room.getSelf() -> {userId}, room.getPeers(), room.leave()
import { MP_CONFIG } from './config.js';
import { Emitter, validateMessage, RateLimiter } from './events.js';
import { PlayerRegistry } from './players.js';

let trysteroPromise = null;
function loadTrystero() {
  if (!trysteroPromise) {
    trysteroPromise = import(/* @vite-ignore */ MP_CONFIG.trysteroUrl)
      .catch(err => { trysteroPromise = null; throw err; });
  }
  return trysteroPromise;
}

export class Connection extends Emitter {
  constructor() {
    super();
    this.room = null;
    this.actions = new Map();
    this.players = new PlayerRegistry();
    this.limiter = new RateLimiter();
    this.selfId = null;
    this.state = 'disconnected'; // connecting | connected | disconnected | error
  }

  setState(s, detail) {
    this.state = s;
    this.emit('state', { state: s, detail });
  }

  async join(roomCode) {
    if (this.room) await this.leave();
    this.setState('connecting');
    let joinRoom;
    try {
      ({ joinRoom } = await loadTrystero());
    } catch (e) {
      this.setState('error', 'Não foi possível carregar a biblioteca P2P (sem internet?).');
      throw e;
    }
    // O código da sala vira nome da sala + senha: quem não tem o código
    // nem descobre a sala nos relays (sinalização criptografada).
    const room = joinRoom(
      { appId: MP_CONFIG.appId, password: 'terra-morta:' + roomCode, maxUsers: MP_CONFIG.maxUsers },
      'sala-' + roomCode,
    );
    this.room = room;
    try { this.selfId = (await room.getSelf()).userId; } catch { this.selfId = null; }

    room.onUserJoin(({ userId }) => {
      this.players.add(userId);
      this.players.setState(userId, 'connected');
      this.setState('connected');
      this.emit('playerJoin', this.players.get(userId));
    });
    room.onUserLeave(({ userId }) => {
      const p = this.players.get(userId);
      this.players.remove(userId);
      this.limiter.forget(userId);
      this.emit('playerLeave', p || { id: userId });
    });
    room.onError(err => {
      const full = err && err.code === 'room-full';
      this.emit('error', { code: err?.code, message: full ? 'Sala cheia.' : 'Erro de conexão P2P.' });
      if (full) this.setState('error', 'Sala cheia.');
    });
    // Re-registra ações criadas antes do join.
    for (const [type] of this.actions) this.bindAction(type);
    this.setState('connected');
    return this.selfId;
  }

  bindAction(type) {
    if (!this.room) return;
    const action = this.room.makeAction(type);
    const entry = this.actions.get(type) || { handlers: new Set() };
    entry.action = action;
    this.actions.set(type, entry);
    action.onMessage((data, { userId }) => {
      if (!this.limiter.allow(userId)) return;          // anti-flood
      if (!validateMessage(type, data)) return;          // anti-lixo/malícia
      this.players.touch(userId);
      for (const fn of entry.handlers) {
        try { fn(data, userId); } catch (e) { console.error('[mp]', type, e); }
      }
      this.emit('message', { type, data, from: userId });
    });
  }

  // Registra handler para um tipo de mensagem (pode ser antes de entrar na sala).
  onMessage(type, fn) {
    if (!this.actions.has(type)) {
      this.actions.set(type, { handlers: new Set(), action: null });
      if (this.room) this.bindAction(type);
    }
    this.actions.get(type).handlers.add(fn);
  }

  // Envia para todos (ou para um jogador, se target for informado).
  send(type, data, target) {
    const entry = this.actions.get(type);
    if (!entry?.action) {
      if (!this.room) return false;
      this.bindAction(type);
    }
    const action = this.actions.get(type)?.action;
    if (!action) return false;
    try {
      const p = action.send(data, target ? { target } : undefined);
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch { return false; }
  }

  async leave() {
    if (this.room) {
      try { await this.room.leave(); } catch { /* já desconectado */ }
    }
    this.room = null;
    this.players.clear();
    for (const entry of this.actions.values()) entry.action = null;
    this.setState('disconnected');
  }

  get connected() { return !!this.room; }
  peerCount() { return this.players.size; }
}
