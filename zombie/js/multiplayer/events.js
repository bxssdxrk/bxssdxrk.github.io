// Barramento de eventos + validação/rate-limit de mensagens recebidas.
// Nunca confie nos dados de outro jogador: tudo passa por validateMessage().
import { MP_CONFIG } from './config.js';

export class Emitter {
  constructor() { this.map = new Map(); }
  on(ev, fn) {
    if (!this.map.has(ev)) this.map.set(ev, new Set());
    this.map.get(ev).add(fn);
    return () => this.map.get(ev)?.delete(fn);
  }
  emit(ev, data) {
    for (const fn of this.map.get(ev) || []) {
      try { fn(data); } catch (e) { console.error('[mp] handler', ev, e); }
    }
  }
}

// Tipos de mensagem conhecidos do jogo e seus validadores de campos.
// Qualquer tipo fora daqui é descartado.
const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const str = (v, max) => typeof v === 'string' && v.length <= max;
const bool = v => typeof v === 'boolean';

export const MESSAGE_SCHEMAS = {
  // estado do jogador (posição/mira/vida) — enviado ~12x/s
  pstate: d => num(d.x, -100, 10000) && num(d.y, -100, 10000) && num(d.a, -7, 7) &&
    num(d.hp, 0, 100) && bool(d.dead) && str(d.name, 16) && str(d.weapon, 24) &&
    bool(d.crouch) && bool(d.aim) && bool(d.flash),
  // snapshot de zumbis do host (array compacto)
  zstate: d => Array.isArray(d.z) && d.z.length <= 200 &&
    d.z.every(z => Array.isArray(z) && z.length >= 5 &&
      num(z[0], 0, 1e9) && num(z[1], -100, 10000) && num(z[2], -100, 10000) &&
      num(z[3], -7, 7) && num(z[4], 0, 3)),
  // relógio/eventos do mundo (host)
  world: d => num(d.time, 0, 24) && num(d.day, 1, 100000) && bool(d.power) && bool(d.raining),
  // ações de jogo (ataque, saque, porta, barricada, barulho, chat…)
  act: d => str(d.kind, 24),
  chat: d => str(d.text, 120) && str(d.name, 16),
  hello: d => str(d.name, 16) && num(d.seed, 0, 2 ** 31),
  seed: d => num(d.seed, 0, 2 ** 31) && str(d.hostName, 16),
};

export function validateMessage(type, data) {
  const schema = MESSAGE_SCHEMAS[type];
  if (!schema) return false;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  try {
    if (JSON.stringify(data).length > MP_CONFIG.maxMessageBytes) return false;
  } catch { return false; }
  try { return !!schema(data); } catch { return false; }
}

// Token bucket por jogador: limita flood de mensagens.
export class RateLimiter {
  constructor() { this.buckets = new Map(); }
  allow(peerId) {
    const now = performance.now();
    let b = this.buckets.get(peerId);
    if (!b) { b = { tokens: MP_CONFIG.rateLimitBurst, last: now }; this.buckets.set(peerId, b); }
    b.tokens = Math.min(MP_CONFIG.rateLimitBurst,
      b.tokens + (now - b.last) / 1000 * MP_CONFIG.rateLimitPerSecond);
    b.last = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
  forget(peerId) { this.buckets.delete(peerId); }
}
