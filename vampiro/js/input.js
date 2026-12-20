// Noite Eterna — entrada touch (v19)
// Maquina de estados pura (sem DOM) pra joystick + dash + pinca serem
// multi-touch de verdade: cada dedo tem pointerId e papel proprios.
// - dedo do joystick: so ele move o vetor; nenhum outro dedo cancela.
// - dedo do dash (botao): dispara a investida e nao toca no joystick.
// - segundo dedo na area com joystick ja segurado (>200ms): ignorado
//   (toque que errou o botao de dash nao vira pinca nem cancela nada).
// - pinca: so quando os dois dedos descem quase juntos (<=200ms).
// - duplo toque: so toque curto conta; soltar um joystick segurado por
//   muito tempo e pegar de novo NAO dispara dash sem querer.

export const JOY_BASE_R = 62;          // raio da base (px CSS) — casa com o CSS v19
export const JOY_KNOB_R = 27;          // raio do knob (px CSS)
export const JOY_TRAVEL = JOY_BASE_R - JOY_KNOB_R; // knob nunca sai do anel
export const JOY_DEADZONE = 0.12;
export const PINCH_WINDOW_MS = 200;
export const DOUBLE_TAP_MS = 320;
export const TAP_MAX_MS = 300;

// Geometria: offset do knob clampado circularmente em JOY_TRAVEL e
// vetor de entrada com deadzone. Direcao visual == direcao do vetor.
export function joystickGeometry(cx, cy, x, y) {
  let dx = x - cx, dy = y - cy;
  const m = Math.hypot(dx, dy);
  if (m > JOY_TRAVEL) { dx *= JOY_TRAVEL / m; dy *= JOY_TRAVEL / m; }
  const mag = Math.hypot(dx, dy) / JOY_TRAVEL;
  const scaled = mag <= JOY_DEADZONE ? 0 : Math.min(1, (mag - JOY_DEADZONE) / (1 - JOY_DEADZONE));
  const ang = Math.atan2(dy, dx);
  return {
    knobDx: dx, knobDy: dy,
    vecX: scaled ? Math.cos(ang) * scaled : 0,
    vecY: scaled ? Math.sin(ang) * scaled : 0,
    mag: scaled,
  };
}

export class TouchInput {
  constructor({ onVector, onDash, onPinchStart, onPinch, onJoyShow, onJoyHide, now } = {}) {
    this.onVector = onVector || (() => {});
    this.onDash = onDash || (() => {});
    this.onPinchStart = onPinchStart || (() => {});
    this.onPinch = onPinch || (() => {});
    this.onJoyShow = onJoyShow || (() => {});
    this.onJoyHide = onJoyHide || (() => {});
    this.now = now || (() => performance.now());
    this.joy = null;        // { id, cx, cy, x, y, startedAt, maxMag }
    this.dashIds = new Set();
    this.ignoredIds = new Set();
    this.pinch = null;      // { ids:[a,b], pts:Map, startDist }
    this.lastTap = null;    // { endAt, dir:{x,y} }
    this.lastDir = { x: 1, y: 0 };
    this.vec = { x: 0, y: 0 };
  }

  _setVec(x, y) {
    this.vec = { x, y };
    if (x || y) this.lastDir = { x, y };
    this.onVector(x, y);
  }

  _startJoy(id, x, y) {
    this.joy = { id, cx: x, cy: y, x, y, startedAt: this.now(), maxMag: 0 };
    this.onJoyShow(x, y, 0, 0);
    this._setVec(0, 0);
  }

  _endJoy(recordTap) {
    if (!this.joy) return;
    const held = this.now() - this.joy.startedAt;
    if (recordTap && held <= TAP_MAX_MS) {
      const dir = this.joy.maxMag > 0.2 ? { ...this.lastDir } : null;
      this.lastTap = { endAt: this.now(), dir };
    }
    this.joy = null;
    this.onJoyHide();
    this._setVec(0, 0);
  }

  // kind: 'area' (canvas) | 'dash' (botao) | 'ui' (menus/botoes)
  pointerDown({ id, x, y, kind }) {
    if (kind === 'dash') {
      this.dashIds.add(id);
      const d = (this.vec.x || this.vec.y) ? this.vec : this.lastDir;
      this.onDash(d.x, d.y);
      return 'dash';
    }
    if (kind !== 'area') return 'ui';
    if (this.pinch) { this.ignoredIds.add(id); return 'ignored'; }
    if (!this.joy) {
      const tap = this.lastTap;
      this._startJoy(id, x, y);
      // duplo toque: dash na direcao do toque anterior, joystick continua vivo
      if (tap?.dir && this.now() - tap.endAt < DOUBLE_TAP_MS) {
        this.lastTap = null;
        this.onDash(tap.dir.x, tap.dir.y);
        return 'joy+dash';
      }
      return 'joy';
    }
    if (id === this.joy.id) return 'joy';
    // segundo dedo na area
    if (this.now() - this.joy.startedAt <= PINCH_WINDOW_MS) {
      const a = { id: this.joy.id, x: this.joy.x, y: this.joy.y };
      this._endJoy(false);
      this.pinch = {
        ids: [a.id, id],
        pts: new Map([[a.id, { x: a.x, y: a.y }], [id, { x, y }]]),
        startDist: Math.max(24, Math.hypot(a.x - x, a.y - y)),
      };
      this.onPinchStart();
      return 'pinch';
    }
    // joystick ja segurado: dedo extra (ex.: errou o dash) nao cancela nada
    this.ignoredIds.add(id);
    return 'ignored';
  }

  pointerMove({ id, x, y }) {
    if (this.pinch && this.pinch.pts.has(id)) {
      this.pinch.pts.set(id, { x, y });
      const [a, b] = this.pinch.ids.map(i => this.pinch.pts.get(i));
      this.onPinch(Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.startDist);
      return 'pinch';
    }
    if (!this.joy || id !== this.joy.id) return 'ignored';
    this.joy.x = x; this.joy.y = y;
    const g = joystickGeometry(this.joy.cx, this.joy.cy, x, y);
    this.joy.maxMag = Math.max(this.joy.maxMag, g.mag);
    this.onJoyShow(this.joy.cx, this.joy.cy, g.knobDx, g.knobDy);
    this._setVec(g.vecX, g.vecY);
    return 'joy';
  }

  pointerUp({ id, x, y }, cancelled = false) {
    if (this.dashIds.delete(id)) return 'dash';
    if (this.ignoredIds.delete(id)) return 'ignored';
    if (this.pinch && this.pinch.pts.has(id)) {
      this.pinch.pts.delete(id);
      const rest = [...this.pinch.pts.entries()][0];
      this.pinch = null;
      // dedo que sobrou vira joystick onde ele esta (sem pulo de vetor)
      if (rest && !cancelled) this._startJoy(rest[0], rest[1].x, rest[1].y);
      return 'pinch-end';
    }
    if (this.joy && id === this.joy.id) {
      if (Number.isFinite(x)) this.pointerMove({ id, x, y });
      this._endJoy(!cancelled);
      return 'joy-end';
    }
    return 'ignored';
  }

  reset() {
    this.dashIds.clear(); this.ignoredIds.clear(); this.pinch = null; this.lastTap = null;
    this._endJoy(false);
  }
}
