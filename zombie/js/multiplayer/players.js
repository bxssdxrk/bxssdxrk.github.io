// Registro de jogadores conectados e seus estados de conexão.
export class PlayerRegistry {
  constructor() {
    this.players = new Map(); // userId -> {id,name,state,joinedAt,lastSeen}
  }
  add(id, name = 'Sobrevivente') {
    if (!this.players.has(id)) {
      this.players.set(id, { id, name, state: 'connecting', joinedAt: Date.now(), lastSeen: Date.now() });
    }
    return this.players.get(id);
  }
  setName(id, name) { const p = this.add(id); if (typeof name === 'string' && name) p.name = name.slice(0, 16); }
  setState(id, state) { const p = this.add(id); p.state = state; p.lastSeen = Date.now(); }
  touch(id) { const p = this.players.get(id); if (p) p.lastSeen = Date.now(); }
  remove(id) { this.players.delete(id); }
  get(id) { return this.players.get(id); }
  list() { return [...this.players.values()]; }
  get size() { return this.players.size; }
  clear() { this.players.clear(); }
}
