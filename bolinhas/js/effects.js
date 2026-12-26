// effects.js — partículas/confete/carimbo da Corrida das Bolinhas.
//
// Pool fixo pré-alocado (SoA em TypedArrays): update()/draw() não alocam
// nada por frame — sem arrays, closures, strings ou objetos novos no loop.
// Coordenadas são lógicas da stage (1600x900); draw(ctx, scale) multiplica
// posição/tamanho por `scale`. Se o chamador já aplicou a escala no
// transform do ctx, passe scale = 1 (default).
//
// Uso:
//   const fx = createEffects();
//   fx.burst(x, y, '#76fc4d', 18);   // faíscas (finish)
//   fx.explode(x, y, cor);           // explosão (eliminação) + anel
//   fx.confetti(1600, 900);          // confete do campeão (chuva + canhões)
//   fx.stamp(x, y, 'ELIMINADO');     // carimbo opcional
//   // por frame: fx.update(dt); fx.draw(ctx, scale);

const SPARK = 0;    // faísca: traço curto na direção da velocidade
const CONFETTI = 1; // retângulo girando, cai devagar e balança
const CHUNK = 2;    // pedaço da explosão: quadrado girando com gravidade
const RING = 3;     // anel que expande e some (eliminação)

const PALETTE = [
  '#76fc4d', '#ea3323', '#ffd23a', '#2ab7ff',
  '#ff4fd8', '#ffffff', '#ff8a2a', '#7c4dff',
];
const STAMP_SLOTS = 4;

export function createEffects(opts = {}) {
  const cap = Math.max(64, Math.min(4096, opts.capacity | 0 || 1024));
  let reduced = !!opts.reducedMotion;

  // --- pool (tudo pré-alocado; cor é referência p/ string existente) ---
  const type = new Uint8Array(cap);
  const px = new Float32Array(cap), py = new Float32Array(cap);
  const vx = new Float32Array(cap), vy = new Float32Array(cap);
  const life = new Float32Array(cap), maxLife = new Float32Array(cap);
  const size = new Float32Array(cap);
  const rot = new Float32Array(cap), vrot = new Float32Array(cap);
  const phase = new Float32Array(cap); // balanço do confete
  const color = new Array(cap).fill('#ffffff');
  let alive = 0;
  let cursor = 0; // quando o pool enche, rouba a vaga em rodízio
  let time = 0;

  // --- carimbos (slots fixos, objetos pré-alocados) ---
  const stamps = [];
  for (let i = 0; i < STAMP_SLOTS; i++) {
    stamps.push({ x: 0, y: 0, text: '', color: '#ea3323', life: 0, maxLife: 1 });
  }
  let stampCursor = 0;

  function spawn(t, x, y, nvx, nvy, ttl, sz, col) {
    let i;
    if (alive < cap) i = alive++;
    else { i = cursor; cursor = (cursor + 1) % cap; }
    type[i] = t; px[i] = x; py[i] = y; vx[i] = nvx; vy[i] = nvy;
    life[i] = ttl; maxLife[i] = ttl; size[i] = sz; color[i] = col;
    rot[i] = Math.random() * 6.2832;
    vrot[i] = (Math.random() - 0.5) * 14;
    phase[i] = Math.random() * 6.2832;
  }

  function kill(i) { // swap-remove: copia a última viva por cima
    const l = --alive;
    if (i === l) return;
    type[i] = type[l]; px[i] = px[l]; py[i] = py[l];
    vx[i] = vx[l]; vy[i] = vy[l];
    life[i] = life[l]; maxLife[i] = maxLife[l]; size[i] = size[l];
    rot[i] = rot[l]; vrot[i] = vrot[l]; phase[i] = phase[l];
    color[i] = color[l];
  }

  const count = (n, dflt, max) => {
    let c = n == null ? dflt : n | 0;
    if (reduced) c = Math.round(c * 0.35);
    return c < 0 ? 0 : c > max ? max : c;
  };

  // Faíscas radiais — finish. burst(x, y, color, n)
  function burst(x, y, col = '#76fc4d', n) {
    const c = count(n, 18, 160);
    for (let k = 0; k < c; k++) {
      const a = Math.random() * 6.2832;
      const sp = 140 + Math.random() * 420;
      spawn(SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 120,
        0.3 + Math.random() * 0.35, 2.5 + Math.random() * 2.5,
        k % 4 === 3 ? '#ffffff' : col);
    }
  }

  // Explosão — eliminação: pedaços + faíscas + anel.
  function explode(x, y, col = '#ea3323', n) {
    const c = count(n, 40, 200);
    for (let k = 0; k < c; k++) {
      const a = Math.random() * 6.2832;
      const sp = 90 + Math.random() * 520;
      spawn(k % 3 === 2 ? SPARK : CHUNK, x, y,
        Math.cos(a) * sp, Math.sin(a) * sp - 160,
        0.45 + Math.random() * 0.55, 4 + Math.random() * 7,
        k % 5 === 4 ? '#ffffff' : col);
    }
    spawn(RING, x, y, 0, 0, 0.45, 14, col);
  }

  // Confete do campeão: chuva do topo + canhões dos cantos inferiores.
  // confetti(w, h) nas dimensões lógicas da arena. Pode chamar de novo
  // a cada ~0.9s p/ rajadas; o pool limita o total.
  function confetti(w = 1600, h = 900, n) {
    const c = count(n, 190, 420);
    for (let k = 0; k < c; k++) {
      const col = PALETTE[(Math.random() * PALETTE.length) | 0];
      const sz = 7 + Math.random() * 8;
      const ttl = 2.6 + Math.random() * 1.8;
      if (k % 5 < 3) { // chuva
        spawn(CONFETTI, Math.random() * w, -30 - Math.random() * h * 0.35,
          (Math.random() - 0.5) * 90, 60 + Math.random() * 130, ttl, sz, col);
      } else { // canhão (alterna esquerda/direita)
        const left = k % 2 === 0;
        const a = left ? -0.5 - Math.random() * 0.55 : Math.PI + 0.5 + Math.random() * 0.55;
        const sp = 620 + Math.random() * 420;
        spawn(CONFETTI, left ? 10 : w - 10, h - 10,
          Math.cos(a) * sp, Math.sin(a) * sp, ttl, sz, col);
      }
    }
  }

  // Carimbo de texto (ex.: 'ELIMINADO') que entra com escala e some.
  function stamp(x, y, text = 'ELIMINADO', col = '#ea3323') {
    const s = stamps[stampCursor];
    stampCursor = (stampCursor + 1) % STAMP_SLOTS;
    s.x = x; s.y = y; s.text = text; s.color = col;
    s.life = s.maxLife = 1.15;
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.05) dt = 0.05; // aba travada não teleporta partícula
    time += dt;
    for (let i = alive - 1; i >= 0; i--) {
      life[i] -= dt;
      if (life[i] <= 0) { kill(i); continue; }
      const t = type[i];
      if (t === CONFETTI) {
        vy[i] += 340 * dt;
        if (vy[i] > 230) vy[i] = 230; // velocidade terminal: cai flutuando
        vx[i] *= 1 - 1.6 * dt;
        px[i] += (vx[i] + Math.sin(time * 5 + phase[i]) * 55) * dt;
        py[i] += vy[i] * dt;
        rot[i] += vrot[i] * dt;
      } else if (t === RING) {
        size[i] += 460 * dt;
      } else { // SPARK / CHUNK
        vy[i] += (t === SPARK ? 950 : 1500) * dt;
        const drag = 1 - (t === SPARK ? 2.2 : 0.9) * dt;
        vx[i] *= drag; vy[i] *= drag;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        rot[i] += vrot[i] * dt;
      }
    }
    for (let i = 0; i < STAMP_SLOTS; i++) {
      if (stamps[i].life > 0) stamps[i].life -= dt;
    }
  }

  function draw(ctx, scale = 1) {
    if (!alive && !stamps[0].life && !stamps[1].life &&
        !stamps[2].life && !stamps[3].life) return;
    const s = scale > 0 ? scale : 1;
    let lastColor = null;
    let lastAlpha = -1;

    // Passada 1: faíscas (traços). lineWidth fixo p/ passada inteira.
    ctx.lineCap = 'round';
    ctx.lineWidth = 3 * s;
    for (let i = 0; i < alive; i++) {
      if (type[i] !== SPARK) continue;
      const a = life[i] / maxLife[i];
      if (color[i] !== lastColor) { ctx.strokeStyle = color[i]; lastColor = color[i]; }
      if (Math.abs(a - lastAlpha) > 0.02) { ctx.globalAlpha = a; lastAlpha = a; }
      const x = px[i] * s, y = py[i] * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - vx[i] * 0.028 * s, y - vy[i] * 0.028 * s);
      ctx.stroke();
    }

    // Passada 2: confete + pedaços (quadriláteros girados, sem save/restore).
    lastColor = null;
    for (let i = 0; i < alive; i++) {
      const t = type[i];
      if (t !== CONFETTI && t !== CHUNK) continue;
      const frac = life[i] / maxLife[i];
      const a = frac < 0.25 ? frac * 4 : 1; // só desbota no fim
      if (color[i] !== lastColor) { ctx.fillStyle = color[i]; lastColor = color[i]; }
      if (Math.abs(a - lastAlpha) > 0.02) { ctx.globalAlpha = a; lastAlpha = a; }
      const x = px[i] * s, y = py[i] * s;
      const hw = size[i] * 0.5 * s;
      const hh = (t === CONFETTI ? size[i] * 0.32 : size[i] * 0.5) * s;
      // confete "vira" no ar: achata a largura com cos do balanço
      const flip = t === CONFETTI ? Math.abs(Math.cos(time * 6 + phase[i])) : 1;
      const cos = Math.cos(rot[i]), sin = Math.sin(rot[i]);
      const ax = cos * hw * flip, ay = sin * hw * flip;
      const bx = -sin * hh, by = cos * hh;
      ctx.beginPath();
      ctx.moveTo(x - ax - bx, y - ay - by);
      ctx.lineTo(x + ax - bx, y + ay - by);
      ctx.lineTo(x + ax + bx, y + ay + by);
      ctx.lineTo(x - ax + bx, y - ay + by);
      ctx.closePath();
      ctx.fill();
    }

    // Passada 3: anéis.
    lastColor = null;
    for (let i = 0; i < alive; i++) {
      if (type[i] !== RING) continue;
      const frac = life[i] / maxLife[i];
      if (color[i] !== lastColor) { ctx.strokeStyle = color[i]; lastColor = color[i]; }
      ctx.globalAlpha = frac * 0.85;
      lastAlpha = frac * 0.85;
      ctx.lineWidth = Math.max(1, 7 * frac * s);
      ctx.beginPath();
      ctx.arc(px[i] * s, py[i] * s, size[i] * s, 0, 6.2832);
      ctx.stroke();
    }

    // Carimbos por cima de tudo.
    for (let i = 0; i < STAMP_SLOTS; i++) {
      const st = stamps[i];
      if (st.life <= 0) continue;
      const age = 1 - st.life / st.maxLife; // 0..1
      const pop = age < 0.16 ? 1.7 - (age / 0.16) * 0.7 : 1; // entra grande, assenta
      const a = st.life < 0.3 ? st.life / 0.3 : 1;
      ctx.save();
      ctx.translate(st.x * s, st.y * s);
      ctx.rotate(-0.14);
      ctx.scale(pop * s, pop * s);
      ctx.globalAlpha = a;
      ctx.font = '900 54px "Arial Narrow", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const wdt = ctx.measureText(st.text).width + 36;
      ctx.lineWidth = 5;
      ctx.strokeStyle = st.color;
      ctx.strokeRect(-wdt / 2, -40, wdt, 80);
      ctx.fillStyle = st.color;
      ctx.fillText(st.text, 0, 3);
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  }

  function clear() {
    alive = 0;
    for (let i = 0; i < STAMP_SLOTS; i++) stamps[i].life = 0;
  }

  return {
    burst,
    explode,
    confetti,
    stamp,
    update,
    draw,
    clear,
    setReducedMotion(v) { reduced = !!v; },
    get active() { return alive; },
    get capacity() { return cap; },
  };
}
