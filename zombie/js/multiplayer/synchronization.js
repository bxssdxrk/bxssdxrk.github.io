// Sincronização de estado entre jogadores: throttle de envio e
// interpolação suave das entidades remotas.
export class SyncChannel {
  // Envia no máximo `hz` vezes por segundo; guarda o último estado.
  constructor(sendFn, hz = 12) {
    this.sendFn = sendFn;
    this.interval = 1000 / hz;
    this.last = 0;
    this.pending = null;
  }
  push(state, now = performance.now()) {
    this.pending = state;
    if (now - this.last >= this.interval) this.flush(now);
  }
  flush(now = performance.now()) {
    if (this.pending == null) return;
    this.last = now;
    this.sendFn(this.pending);
    this.pending = null;
  }
}

// Entidade remota com interpolação entre snapshots (evita teleporte visual).
export class RemoteEntity {
  constructor() {
    this.x = 0; this.y = 0; this.angle = 0;
    this.tx = 0; this.ty = 0; this.tangle = 0;
    this.seen = false;
  }
  setTarget(x, y, angle) {
    if (!this.seen) { this.x = x; this.y = y; this.angle = angle; this.seen = true; }
    this.tx = x; this.ty = y; this.tangle = angle;
  }
  update(dt) {
    const k = Math.min(1, dt * 12);
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    let d = this.tangle - this.angle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.angle += d * k;
  }
}
