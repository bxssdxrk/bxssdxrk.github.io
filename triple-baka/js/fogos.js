// E2 rodada 2 — Fogos de artifício que BRILHAM de verdade, só em pico forte.
// Brilho sem bloom de tela cheia (celular + pós do app.js é do coordenador):
// partículas aditivas com sprite radial no fragment (núcleo branco-quente +
// halo), cor >1 estourando no ACES, flash radial na explosão e 1 PointLight
// reaproveitada tingindo o palco. Trilhas = fantasmas no mesmo pool.
// Menos poluição (regra do bx): nada dispara em vale — só disparar() chamado
// pelo diretor em pico/drop forte, ou o auto (pico >= .86 + intensidade alta,
// cooldown). Salvo em camadas só com força alta.
// Rodada 4: tamanho escalado por DPR (bx não via). Feedback 16:06: fogos
// explodiam "no palco" (z-38, na frente do LED) — agora explodem no céu
// ATRÁS do telão: LED é arco r78 (centro z-78, topo y44, lados x±60/z-50),
// foguete sobe em z-94..-90 e explode y53-58, acima da silhueta do telão
// nas câmeras frontais retrato (z82/fov68) e paisagem (z58/fov42).
//
// APIs:
//   criarFogos({ cores, qualidade }) -> {
//     grupo,
//     disparar(forca = 1, { tipo, x, atraso } = {}) -> tipo | false,
//       // forca 0..1: <.6 = 1 foguete pequeno; .6-.85 = 1-2; >=.85 = salvo
//       // de 3 escalonado. tipo: um de TIPOS_FOGOS (default: rodízio).
//     atualizar(t, estado?),   // t = audio.currentTime; estado = estadoMusica(t)
//       // (opcional, liga o auto-disparo em pico). Pausa congela, seek limpa.
//     setCores(cores), setVisivel(v), setQualidade(q), setAuto(v), limpar(),
//     ativos }                 // partículas vivas (inspeção/perf)
//   TIPOS_FOGOS = peonia, crisantemo, salgueiro, anel, dupla, crackle,
//                 coracao, estrela
// Integração (coordenador):
//   const fogos = criarFogos({ cores: TEMAS.show.parede, qualidade: S.qualidade });
//   palco.add(fogos.grupo);
//   const diretor = criarDiretor({ aoEvento: ev => {
//     if (ev.tipo === 'drop' || (ev.tipo === 'pico' && ev.forca >= .8))
//       fogos.disparar(ev.forca); } });
//   // no loop(): fogos.atualizar(audio.currentTime, estadoMusica(t));
//   // se usar aoEvento, fogos.setAuto(false) p/ não dobrar com o auto.
// Performance: pool SoA pré-alocado (baixa 900 / média 1600 / alta 2600),
// 1 draw call de pontos + até 6 sprites de flash + 1 luz. Teto adaptativo:
// frame lento derruba o teto de partículas/trilhas e recupera devagar.
import * as THREE from 'three';

export const TIPOS_FOGOS = ['peonia', 'crisantemo', 'anel', 'dupla',
  'salgueiro', 'coracao', 'crackle', 'estrela'];
// dpr = teto do resize() do app.js por qualidade (gl_PointSize é px do
// buffer: sem escalar, no celular Alta/DPR2 a estrela tem metade do CSS)
const QUAL = { baixa: { max: 900, trilha: .35, dpr: 1 },
  media: { max: 1600, trilha: .65, dpr: 1.5 }, alta: { max: 2600, trilha: 1, dpr: 2 } };
const MAX = QUAL.alta.max;
const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f'];
const rand = (a, b) => a + Math.random() * (b - a);

function texturaRadial() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.3, 'rgba(255,255,255,.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export function criarFogos({ cores = CORES_PADRAO, qualidade = 'media' } = {}) {
  const grupo = new THREE.Group();
  const paleta = cores.map(c => new THREE.Color(c));
  const ouro = new THREE.Color(0xffd98a), branco = new THREE.Color(0xffffff);
  let ligado = true, auto = true, qual = QUAL[qualidade] ? qualidade : 'media';
  let tetoFator = 1, emaFrame = 16, ultimoFrameMs = 0;

  /* Pool SoA: tipo 0=estrela 1=foguete 2=fantasma de trilha 3=fagulha crackle */
  const pos = new Float32Array(MAX * 3), vel = new Float32Array(MAX * 3);
  const corBase = new Float32Array(MAX * 3), corOut = new Float32Array(MAX * 3);
  const tam = new Float32Array(MAX), tamBase = new Float32Array(MAX);
  const vida = new Float32Array(MAX), vidaMax = new Float32Array(MAX);
  const grav = new Float32Array(MAX), arrasto = new Float32Array(MAX);
  const trilha = new Float32Array(MAX), trilhaT = new Float32Array(MAX);
  const fase = new Float32Array(MAX), explForca = new Float32Array(MAX);
  const tipo = new Int8Array(MAX), explTipo = new Int8Array(MAX);
  const explCor = new Int8Array(MAX), crackle = new Int8Array(MAX);
  let cursor = 0, vivos = 0;
  const filaCrackle = [];                        // fagulhas nascem pós-loop

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCor', new THREE.BufferAttribute(corOut, 3));
  geo.setAttribute('aTam', new THREE.BufferAttribute(tam, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40, -40), 220);
  const matPontos = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uPx: { value: 1 } },
    vertexShader: `attribute vec3 aCor; attribute float aTam; uniform float uPx; varying vec3 vCor;
      void main(){ vCor = aCor;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        gl_PointSize = clamp(aTam * 340. * uPx / -mv.z, 0., 90. * uPx);
        gl_Position = projectionMatrix * mv; }`,
    // núcleo branco-quente + halo colorido: é isso que lê como "brilha"
    fragmentShader: `varying vec3 vCor;
      void main(){ float d = length(gl_PointCoord - .5) * 2.;
        float halo = pow(max(0., 1. - d), 1.8);
        float nucleo = pow(max(0., 1. - d * 2.6), 2.);
        gl_FragColor = vec4(vCor * halo + vec3(1., .98, .94) * nucleo * max(vCor.r, max(vCor.g, vCor.b)), 1.); }`,
  });
  const pontos = new THREE.Points(geo, matPontos);
  pontos.frustumCulled = false; pontos.renderOrder = 9;
  grupo.add(pontos);

  // Flash da explosão: sprites radiais reaproveitados + 1 luz no palco.
  const radial = texturaRadial();
  const flashes = Array.from({ length: 6 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial,
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false }));
    s.renderOrder = 8; s.visible = false; grupo.add(s);
    return { s, vida: 0, forca: 0 };
  });
  let flashCursor = 0;
  const luz = new THREE.PointLight(0xffffff, 0, 320, 1.6);
  luz.position.set(0, 56, -70); grupo.add(luz);

  function nascer(tp, x, y, z, vx, vy, vz, cor, vidaS, tamS, op = {}) {
    const i = cursor; cursor = (cursor + 1) % MAX;
    if (vida[i] <= 0) vivos++;
    pos.set([x, y, z], i * 3); vel.set([vx, vy, vz], i * 3);
    // cor: THREE.Color ou índice de partícula (trilha copia sem alocar)
    if (typeof cor === 'number') corBase.set(corBase.subarray(cor * 3, cor * 3 + 3), i * 3);
    else corBase.set([cor.r, cor.g, cor.b], i * 3);
    tipo[i] = tp; vida[i] = vidaMax[i] = vidaS; tamBase[i] = tamS;
    grav[i] = op.grav ?? 5.5; arrasto[i] = op.arrasto ?? .55;
    trilha[i] = op.trilha ?? 0; trilhaT[i] = rand(0, .04);
    fase[i] = Math.random() * 6.28; crackle[i] = op.crackle ? 1 : 0;
    return i;
  }
  const teto = () => Math.floor(QUAL[qual].max * tetoFator);
  const escalaQtd = () => Math.min(1, teto() / 1600);

  /* ---- explosões ---- */
  function esfera(cx, cy, cz, n, velBase, cor, op = {}) {
    for (let k = 0; k < n; k++) {
      const u = rand(-1, 1), a = rand(0, 6.283), r = Math.sqrt(1 - u * u);
      const v = velBase * rand(.82, 1.05);
      nascer(0, cx, cy, cz, Math.cos(a) * r * v, u * v, Math.sin(a) * r * v * .55,
        cor, rand(.8, 1.25) * (op.vida ?? 1.5), op.tam ?? 4.6, // +28%: explosão ~45u mais longe (atrás do LED)
        { grav: op.grav, arrasto: op.arrasto, trilha: op.trilha, crackle: op.crackle });
    }
  }
  function forma(cx, cy, cz, pontosForma, cor, forca) {
    // vel proporcional à posição na forma: expande mantendo o desenho
    for (const [fx, fy] of pontosForma)
      nascer(0, cx, cy, cz, fx * rand(.92, 1.02), fy * rand(.92, 1.02), rand(-.5, .5),
        cor, rand(1.5, 1.9), 5., { grav: 2.2, arrasto: .12, trilha: .3 });
  }
  function explodir(cx, cy, cz, tipoNome, forca, corIdx) {
    const cor = paleta[corIdx % paleta.length], cor2 = paleta[(corIdx + 1) % paleta.length];
    const n = Math.round((90 + 130 * forca) * escalaQtd());
    const v = 14 + 10 * forca; // raio maior: céu atrás do telão, longe da câmera
    if (tipoNome === 'peonia') esfera(cx, cy, cz, n, v, cor, { trilha: .25 });
    else if (tipoNome === 'crisantemo')
      esfera(cx, cy, cz, n, v, cor, { vida: 1.9, trilha: 1, arrasto: .4 });
    else if (tipoNome === 'salgueiro')           // cai chorando, dourado
      esfera(cx, cy, cz, Math.round(n * .8), v * .72, ouro,
        { vida: 3.1, grav: 8.5, arrasto: 1.5, trilha: .8, tam: 4. });
    else if (tipoNome === 'crackle')
      esfera(cx, cy, cz, n, v, cor, { vida: 1.25, trilha: .3, crackle: true });
    else if (tipoNome === 'dupla') {             // camada externa + núcleo
      esfera(cx, cy, cz, n, v, cor, { trilha: .35 });
      esfera(cx, cy, cz, Math.round(n * .55), v * .52, cor2, { vida: 1.7, trilha: .2 });
    } else if (tipoNome === 'anel') {
      const tilt = rand(-.35, .35);
      for (let k = 0; k < n; k++) { const a = k / n * 6.283;
        nascer(0, cx, cy, cz, Math.cos(a) * v, Math.sin(a) * v * Math.cos(tilt),
          Math.sin(a) * v * Math.sin(tilt), cor, rand(1.4, 1.7), 4.9,
          { grav: 2.6, arrasto: .18, trilha: .45 }); }
    } else if (tipoNome === 'coracao') {
      const pts = [];
      for (let k = 0; k < n; k++) { const a = k / n * 6.283;
        pts.push([16 * Math.sin(a) ** 3 * 1.25 * forca,
          (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a)
            - Math.cos(4 * a)) * 1.25 * forca]); }
      forma(cx, cy, cz, pts, cor, forca);
    } else {                                     // estrela de 5 pontas
      const pts = [], R = 22 * forca + 6;
      for (let sIdx = 0; sIdx < 5; sIdx++) {
        const a1 = -Math.PI / 2 + sIdx * 4 * Math.PI / 5;
        const a2 = -Math.PI / 2 + (sIdx + 1) * 4 * Math.PI / 5;
        const p1 = [Math.cos(a1) * R, Math.sin(a1) * R];
        const p2 = [Math.cos(a2) * R, Math.sin(a2) * R];
        const passos = Math.max(4, Math.round(n / 5));
        for (let k = 0; k < passos; k++)
          pts.push([p1[0] + (p2[0] - p1[0]) * k / passos,
                    p1[1] + (p2[1] - p1[1]) * k / passos]);
      }
      forma(cx, cy, cz, pts, ouro, forca);
    }
    const f = flashes[flashCursor]; flashCursor = (flashCursor + 1) % flashes.length;
    f.s.position.set(cx, cy, cz); f.s.material.color.copy(cor);
    f.vida = .34; f.forca = forca; f.s.visible = true;
    if (qual !== 'baixa') {
      luz.position.set(cx, cy, cz + 18); // luz na frente do LED: tinge o palco luz.color.copy(cor);
      luz.intensity = 3500 * forca;
    }
  }

  let rodizio = 0, ultimoAuto = -99, picoAnterior = 0;
  const agendados = [];                          // salvo escalonado
  let tempoAtual = 0;
  function lancar(forca, tipoNome, x) {
    // bx r4 16:06: explodir no céu ATRÁS do telão de LED. O telão é um
    // arco r78 centrado na origem (led.js: cilindro r78 h46, y-2..44):
    // centro z-78, em x=±34 a superfície está em z-70. Lança e explode
    // em z-94..-90 (≥12 atrás da superfície em qualquer x), y53-58 —
    // acima da silhueta do topo (y44@z-78) e dentro do quadro frontal
    // paisagem (z58/fov42, teto do quadro ~y64 nessa distância) e
    // retrato (z82/fov68). A parte baixa da explosão fica oculta atrás
    // do telão (depthTest) = lê como céu atrás dele. vy resolvido p/
    // atingir o y alvo no fim da vida (grav10, arrasto.05: y(t) =
    // (vy+200)(1-e^-.05t)/.05 - 200t), sem depender de sorteio.
    const vidaF = rand(1.02, 1.12), alvoY = rand(53, 58) * (.94 + .06 * forca);
    const vy = (alvoY + 200 * vidaF) * .05 / (1 - Math.exp(-.05 * vidaF)) - 200;
    const i = nascer(1, x ?? rand(-34, 34), 1, rand(-94, -90),
      rand(-1.5, 1.5), vy, 0,
      branco, vidaF, 5.2, { grav: 10, arrasto: .05, trilha: 1 });
    explTipo[i] = TIPOS_FOGOS.indexOf(tipoNome);
    // explCor é Int8 e rodizio só cresce: sem o módulo, após 128 disparos
    // (loops da música) a cor estoura p/ negativo e explodir() quebra
    explForca[i] = forca; explCor[i] = rodizio % paleta.length;
  }
  function disparar(forca = 1, { tipo: tipoPedido, x, atraso = 0 } = {}) {
    if (!ligado) return false;
    forca = Math.max(.15, Math.min(1, forca));
    const tipoNome = TIPOS_FOGOS.includes(tipoPedido)
      ? tipoPedido : TIPOS_FOGOS[rodizio % TIPOS_FOGOS.length];
    rodizio++;
    const qtd = forca >= .85 ? 3 : forca >= .6 && Math.random() < .6 ? 2 : 1;
    for (let k = 0; k < qtd; k++) {
      const f = k === 0 ? forca : forca * rand(.6, .85);
      const tp = k === 0 ? tipoNome
        : TIPOS_FOGOS[(rodizio + k * 3) % TIPOS_FOGOS.length];
      const quando = tempoAtual + atraso + k * rand(.16, .3);
      if (quando <= tempoAtual + .001) lancar(f, tp, x);
      else agendados.push({ quando, forca: f, tipo: tp, x });
    }
    return tipoNome;
  }

  let ultimoT = null;
  function atualizar(t, estado = null) {
    if (t == null) t = performance.now() / 1000;
    tempoAtual = t;
    matPontos.uniforms.uPx.value =
      Math.min(globalThis.devicePixelRatio || 1, QUAL[qual].dpr);
    // teto adaptativo: frame lento -> menos partículas/trilhas
    const agoraMs = performance.now();
    if (ultimoFrameMs) {
      emaFrame = emaFrame * .92 + Math.min(80, agoraMs - ultimoFrameMs) * .08;
      tetoFator = emaFrame > 24 ? Math.max(.45, tetoFator - .04)
        : Math.min(1, tetoFator + .008);
    }
    ultimoFrameMs = agoraMs;
    let dt = ultimoT === null ? 0 : t - ultimoT;
    ultimoT = t;
    if (dt < 0 || dt > .6) { limpar(); dt = 0; } // seek: céu limpo
    dt = Math.min(dt, .05);
    // auto: só pico forte de verdade, com respiro entre salvos
    if (auto && ligado && estado) {
      const pico = estado.pico ?? 0;
      if (pico >= .86 && picoAnterior < .86 && (estado.intensidade ?? 0) >= .6
          && t - ultimoAuto > 1.6) {
        ultimoAuto = t; disparar(Math.min(1, .55 + pico * .5));
      }
      picoAnterior = pico;
    }
    for (let k = agendados.length - 1; k >= 0; k--)
      if (agendados[k].quando <= t) {
        const a = agendados[k]; agendados.splice(k, 1);
        lancar(a.forca, a.tipo, a.x);
      }
    if (dt > 0) {
      const trilhaQ = QUAL[qual].trilha * tetoFator;
      for (let i = 0; i < MAX; i++) {
        if (vida[i] <= 0) { tam[i] = 0; continue; }
        vida[i] -= dt;
        if (vida[i] <= 0) {
          vivos--; tam[i] = 0;
          if (tipo[i] === 1) explodir(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2],
            TIPOS_FOGOS[explTipo[i]] || 'peonia', explForca[i], explCor[i]);
          else if (crackle[i]) filaCrackle.push(i);
          continue;
        }
        const i3 = i * 3, frac = 1 - vida[i] / vidaMax[i];
        const arr = Math.exp(-arrasto[i] * dt);
        vel[i3] *= arr; vel[i3 + 2] *= arr;
        vel[i3 + 1] = vel[i3 + 1] * arr - grav[i] * (tipo[i] === 0 ? .35 + frac : 1) * dt;
        pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt;
        pos[i3 + 2] += vel[i3 + 2] * dt;
        // trilha: fantasma parado que apaga rápido (mesmo pool). Rodada 4:
        // a taxa antiga saturava o pool (2600/2600 num salvo) e o cursor
        // sobrescrevia estrela/foguete vivo — explosão afinava/sumia.
        // Fantasma de estrela 3x mais espaçado + folga de 15% no teto.
        if (trilha[i] > 0 && vivos < teto() * .85) {
          trilhaT[i] -= dt * trilha[i] * trilhaQ;
          if (trilhaT[i] <= 0) {
            trilhaT[i] = tipo[i] === 1 ? .03 : .09;
            nascer(2, pos[i3], pos[i3 + 1], pos[i3 + 2], 0, -.6, 0, i,
              tipo[i] === 1 ? .9 : .35, tamBase[i] * .65, { grav: 0, arrasto: 0 });
          }
        }
        let brilho = Math.min(1, frac * 14) * Math.pow(1 - frac, 1.35);
        if (tipo[i] === 2) brilho *= .55;
        else if (crackle[i] && frac > .45)       // estalo: pisca no fim
          brilho *= Math.sin(t * 47 + fase[i] * 9) > .1 ? 1.9 : .08;
        else brilho *= 2.5;                      // >1: núcleo estoura no ACES
        corOut[i3] = corBase[i3] * brilho;
        corOut[i3 + 1] = corBase[i3 + 1] * brilho;
        corOut[i3 + 2] = corBase[i3 + 2] * brilho;
        tam[i] = tamBase[i] * (tipo[i] === 2 ? 1 - frac * .5 : 1);
      }
      for (const i of filaCrackle) {             // fagulhas do crackle
        const i3 = i * 3;
        for (let k = 0; k < 3; k++)
          nascer(3, pos[i3], pos[i3 + 1], pos[i3 + 2],
            rand(-3.5, 3.5), rand(-3.5, 3.5), rand(-1, 1), branco,
            rand(.14, .3), 2.4, { grav: 3, arrasto: 1 });
      }
      filaCrackle.length = 0;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aCor.needsUpdate = true;
      geo.attributes.aTam.needsUpdate = true;
      for (const f of flashes) if (f.vida > 0) {
        f.vida -= dt;
        const p = 1 - Math.max(0, f.vida) / .34;
        const s = (26 + 66 * f.forca) * (0.35 + p);
        f.s.scale.set(s, s, 1);
        f.s.material.opacity = .85 * f.forca * (1 - p) ** 2;
        f.s.visible = f.vida > 0;
      }
      luz.intensity *= Math.exp(-dt * 7);
    }
    return vivos;
  }
  function limpar() {
    vida.fill(0); tam.fill(0); vivos = 0; agendados.length = 0;
    flashes.forEach(f => { f.vida = 0; f.s.visible = false; });
    luz.intensity = 0;
    geo.attributes.aTam.needsUpdate = true;
  }

  return {
    grupo, disparar, atualizar, limpar,
    setCores(novas) { novas.forEach((c, i) => paleta[i]?.set(c)); },
    setVisivel(v) { ligado = v; grupo.visible = v; if (!v) limpar(); },
    setQualidade(q) { if (QUAL[q]) qual = q; },
    setAuto(v) { auto = !!v; },
    get ativos() { return vivos; },
    get ligado() { return ligado; },
  };
}
