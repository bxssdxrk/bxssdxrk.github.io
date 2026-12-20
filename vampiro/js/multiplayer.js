// Multiplayer cooperativo P2P opcional (Trystero, estratégia MQTT).
// Solo nunca depende disto: qualquer falha aqui vira erro tratado em pt-BR.
// A estratégia padrão do pacote `trystero` é Nostr (relays instáveis);
// @trystero-p2p/mqtt usa brokers MQTT públicos, bem mais confiáveis.
const CDN = 'https://cdn.jsdelivr.net/npm/@trystero-p2p/mqtt@0.27.0/+esm';
const APP_ID = 'noite-eterna-bx-v1';

export function makeRoomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export class Coop {
  constructor() {
    this.room = null;
    this.isHost = false;
    this.code = null;
    this.peerId = null;
    this.handlers = {};
    this.senders = {};
    this.connected = false;
  }

  on(name, fn) { this.handlers[name] = fn; }
  emit(name, data) { try { this.handlers[name]?.(data); } catch (e) { console.warn(e); } }

  // Retorna Promise que resolve quando o outro jogador entra,
  // ou rejeita com Error em pt-BR após timeout (nunca trava o jogo).
  async connect(code, isHost, timeoutMs = 30000) {
    this.code = code.toUpperCase().trim();
    this.isHost = isHost;
    let joinRoom;
    try {
      ({ joinRoom } = await import(/* @vite-ignore */ CDN));
    } catch (e) {
      throw new Error('Não foi possível carregar o módulo multiplayer. Verifique sua internet e tente de novo.');
    }
    try {
      this.room = joinRoom({ appId: APP_ID, password: this.code }, 'sala-' + this.code);
    } catch (e) {
      throw new Error('Falha ao entrar na sala P2P: ' + (e?.message || e));
    }
    // Ações nomeadas (máx. 12 chars no Trystero)
    for (const name of ['hello', 'state', 'snap', 'dmg', 'evt', 'bye']) {
      const [send, get] = this.room.makeAction(name);
      this.senders[name] = send;
      get((data, peerId) => {
        if (!data || typeof data !== 'object') return;
        this.emit(name, { data, peerId });
      });
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.connected) {
          this.leave();
          reject(new Error(isHost
            ? 'Ninguém entrou na sala em 30s. Confira se seu parceiro digitou o código certo e tente de novo.'
            : 'Não foi possível conectar à sala em 30s. Confira o código, a internet dos dois e tente de novo. (Redes muito restritivas podem bloquear P2P.)'));
        }
      }, timeoutMs);
      this.room.onPeerJoin(peerId => {
        this.peerId = peerId;
        this.connected = true;
        clearTimeout(timer);
        this.send('hello', { host: this.isHost, t: Date.now() });
        this.emit('peerJoin', peerId);
        resolve(peerId);
      });
      this.room.onPeerLeave(peerId => {
        this.connected = false;
        this.emit('peerLeave', peerId);
      });
    });
  }

  send(name, data) {
    if (!this.room || !this.senders[name]) return;
    try { this.senders[name](data); } catch (e) { /* peer sumiu; ignora */ }
  }

  leave() {
    try { this.send('bye', {}); } catch (e) {}
    try { this.room?.leave(); } catch (e) {}
    this.room = null;
    this.connected = false;
    this.peerId = null;
  }
}
