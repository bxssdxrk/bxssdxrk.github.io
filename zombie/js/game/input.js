// Entrada: teclado/mouse (desktop) + joystick e botões (Android).
export class Input {
  constructor(canvas, callbacks) {
    this.cb = callbacks; // {onAttack,onPush,onInteract,onReload,onFlashlight,onBarricade,onHonk,onSlot,onInventory,onChat}
    this.keys = new Set();
    this.mouseX = innerWidth / 2; this.mouseY = innerHeight / 3;
    this.mouseDown = false; this.rmb = false;
    this.joyX = 0; this.joyY = 0;
    this.touchRun = false; this.touchCrouch = false;
    this.enabled = false;
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

    addEventListener('keydown', e => {
      if (!this.enabled) return;
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (['tab', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === ' ') this.cb.onPush?.();
      else if (k === 'e') this.cb.onInteract?.();
      else if (k === 'r') this.cb.onReload?.();
      else if (k === 'f') this.cb.onFlashlight?.();
      else if (k === 'b') this.cb.onBarricade?.();
      else if (k === 'h') this.cb.onHonk?.();
      else if (k === 'i' || k === 'tab') this.cb.onInventory?.();
      else if (k === 'enter') this.cb.onChat?.();
      else if (k >= '1' && k <= '5') this.cb.onSlot?.(+k - 1);
    });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; this.rmb = false; });

    canvas.addEventListener('mousemove', e => { this.mouseX = e.clientX; this.mouseY = e.clientY; });
    canvas.addEventListener('mousedown', e => {
      if (!this.enabled) return;
      if (e.button === 0) { this.mouseDown = true; this.cb.onAttack?.(); }
      if (e.button === 2) this.rmb = true;
    });
    addEventListener('mouseup', e => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rmb = false;
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    // Segurar o clique = atacar repetido (tratado no loop via mouseDown)
    this.setupTouch();
  }

  setupTouch() {
    const joy = document.getElementById('joy');
    const knob = document.getElementById('joy-knob');
    if (!joy) return;
    let joyId = null;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; };
    joy.addEventListener('touchstart', e => { joyId = e.changedTouches[0].identifier; e.preventDefault(); }, { passive: false });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier !== joyId) continue;
        const r = joy.getBoundingClientRect();
        let dx = t.clientX - (r.left + r.width / 2);
        let dy = t.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy), max = r.width / 2 - 8;
        if (d > max) { dx = dx / d * max; dy = dy / d * max; }
        this.joyX = dx / max; this.joyY = dy / max;
        setKnob(dx, dy);
      }
    }, { passive: false });
    const endJoy = e => {
      for (const t of e.changedTouches) if (t.identifier === joyId) {
        joyId = null; this.joyX = 0; this.joyY = 0; setKnob(0, 0);
      }
    };
    addEventListener('touchend', endJoy);
    addEventListener('touchcancel', endJoy);
    // Mirar tocando no lado direito da tela
    const canvas = document.getElementById('game');
    canvas.addEventListener('touchstart', e => {
      for (const t of e.changedTouches) {
        if (t.clientX > innerWidth * .45) { this.mouseX = t.clientX; this.mouseY = t.clientY; }
      }
    }, { passive: true });
    canvas.addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.clientX > innerWidth * .45) { this.mouseX = t.clientX; this.mouseY = t.clientY; }
      }
    }, { passive: true });

    document.querySelectorAll('#touch-btns button').forEach(btn => {
      const act = btn.dataset.act;
      btn.addEventListener('touchstart', e => {
        e.preventDefault();
        if (!this.enabled) return;
        if (act === 'attack') { this.mouseDown = true; this.cb.onAttack?.(); }
        else if (act === 'push') this.cb.onPush?.();
        else if (act === 'interact') this.cb.onInteract?.();
        else if (act === 'inv') this.cb.onInventory?.();
        else if (act === 'run') { this.touchRun = !this.touchRun; btn.classList.toggle('on', this.touchRun); }
        else if (act === 'crouch') { this.touchCrouch = !this.touchCrouch; btn.classList.toggle('on', this.touchCrouch); }
      }, { passive: false });
      btn.addEventListener('touchend', () => { if (act === 'attack') this.mouseDown = false; });
    });
  }

  // Estado contínuo para o loop do jogo. aimAngle calculado pelo main (câmera).
  state() {
    const k = this.keys;
    return {
      up: k.has('w') || k.has('arrowup'),
      down: k.has('s') || k.has('arrowdown'),
      left: k.has('a') || k.has('arrowleft'),
      right: k.has('d') || k.has('arrowright'),
      run: k.has('shift') || this.touchRun,
      crouch: k.has('c') || this.touchCrouch,
      aim: k.has('control') || this.rmb,
      joyX: this.joyX, joyY: this.joyY,
      mouseAim: this.isTouch ? (Math.abs(this.joyX) + Math.abs(this.joyY) < .1) : true,
      aimAngle: 0,
    };
  }
}
