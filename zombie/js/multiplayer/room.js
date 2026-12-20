// Salas: código de convite, copiar/compartilhar, entrar/sair.
import { Connection } from './connection.js';

// Alfabeto sem caracteres ambíguos (sem 0/O, 1/I/L).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function generateRoomCode(len = 6) {
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return [...buf].map(n => ALPHABET[n % ALPHABET.length]).join('');
}
export function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export class Room extends Connection {
  constructor() {
    super();
    this.code = null;
    this.isHost = false;
  }

  async createRoom() {
    this.code = generateRoomCode(6);
    this.isHost = true;
    await this.join(this.code);
    this.emit('room', { code: this.code, isHost: true });
    return this.code;
  }

  async joinRoom(code) {
    const clean = normalizeCode(code);
    if (clean.length < 4) throw new Error('Código inválido.');
    this.code = clean;
    this.isHost = false;
    await this.join(clean);
    this.emit('room', { code: clean, isHost: false });
    return clean;
  }

  inviteText() {
    const url = location.origin + location.pathname + '#sala=' + this.code;
    return { title: 'Terra Morta — sala ' + this.code, text: `Entra na minha sala de Terra Morta! Código: ${this.code}`, url };
  }

  async copyInvite() {
    const { text, url } = this.inviteText();
    await navigator.clipboard.writeText(`${text}\n${url}`);
  }

  // Web Share API (Android) com fallback para copiar.
  async shareInvite() {
    const data = this.inviteText();
    if (navigator.share) { await navigator.share(data); return 'shared'; }
    await this.copyInvite();
    return 'copied';
  }

  async leaveRoom() {
    this.code = null;
    this.isHost = false;
    await this.leave();
  }

  // Código vindo da URL (#sala=XXXXXX), para links de convite.
  static codeFromUrl() {
    const m = location.hash.match(/sala=([A-Za-z0-9]{4,8})/);
    return m ? normalizeCode(m[1]) : null;
  }
}
