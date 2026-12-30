// E2 rodada 2 — Holofotes/moving heads (16 padrões) + truss, dirigidos por
// PICOS DE INTERESSE (js/musica.js, BOARD-rodada2), não por BPM: o BPM vira só
// tempero de fase. Regra do bx: menos poluição — vale = calmo (poucos heads,
// padrão lento/meninas, cone fraco); pico forte = flash curto + padrão de
// impacto. Sem bloom de tela cheia (custo celular + app.js é do coordenador):
// o "brilho de verdade" é localizado — cone aditivo com shader volumétrico
// fake (forte no ápice, some na borda/ponta), glow radial na lente e poça
// radial no chão, tudo aditivo (ACES estoura o núcleo p/ branco).
//
// APIs:
//   criarLuzesShow({ cores, qualidade }) -> {
//     grupo, cones,                       // cones só p/ inspeção (ver abaixo)
//     atualizar(t, tocando, agoraMs, estado?) -> est,
//       // estado = estadoMusica(t) de js/musica.js (opcional; sem ele cai no
//       // mapa de seções medido da rodada 1). Também aceita
//       // { estado, padrao, ganho } p/ js/direcao-show.js forçar padrão/ganho.
//       // est = estadoShow(t) + { padraoUsado, nivelEfetivo, pico }
//     setCores(cores), setVisivel(v), setQualidade(q), setFlash(v),
//     setPadrao(nome|null),               // força um de PADROES; null = diretor
//     setGanho(g),                        // 0..1.5, ganho da direção do show
//     ligado }
//   estadoShow(t) puro (rodada 1, fallback/teste), PADROES: tabela de padrões.
// Integração (coordenador): luzes.atualizar(audio.currentTime, S.tocando,
//   agora, estadoMusica(audio.currentTime));
// NÃO passar luzes.cones p/ fumaca.ligarCones(): trocaria o shader daqui.
// shortcut: alvo suavizado por inércia de moving head; troca de padrão vira
//   glide de ~0,2s em vez de salto — cue real também desliza.
import * as THREE from 'three';

export const BPM = 180, OFFSET = 0.085;          // medidos (rodada 1)
const BEAT = 60 / BPM, BAR = BEAT * 4;
const tempoDoCompasso = bar => OFFSET + bar * BAR;

// [compasso inicial, nome, nível 0..1, padrão-base] — fallback sem musica.js
const SECOES = [
  [0, 'intro', .35, 'lento'], [4, 'verso', .7, 'perseguicao'],
  [12, 'verso2', .8, 'pares'], [37, 'refrao', 1, 'cruzado'],
  [53, 'respiro', .25, 'lento'], [54, 'rapido', .95, 'perseguicao'],
  [69, 'subida', .75, 'pares'], [78, 'refrao', 1, 'cruzado'],
  [111, 'respiro', .2, 'lento'], [112, 'final', 1, 'cruzado'],
  [122, 'fim', 0, 'lento'],
];
const DROPS = [4, 37, 54, 78, 112];
const BLACKOUT_ANTES = [37, 78];

// Estado do show no tempo t (fallback puro, testável sem WebGL).
export function estadoShow(t) {
  const beatFloat = Math.max(0, (t - OFFSET) / BEAT);
  const beatIdx = Math.floor(beatFloat), fracBeat = beatFloat - beatIdx;
  const bar = Math.floor(beatIdx / 4);
  let secao = SECOES[0];
  for (const s of SECOES) if (bar >= s[0]) secao = s;
  let nivel = secao[2];
  if (secao[1] === 'intro') nivel *= .45 + .55 * Math.min(1, t / tempoDoCompasso(4));
  if (bar >= 122) nivel = Math.max(0, 1 - (t - tempoDoCompasso(122)) / 2.5);
  // Teto de segurança: flash cheio só no drop, pulso fraco 1x/compasso —
  // nada de strobe em 180 BPM.
  let flash = 0, drop = false;
  for (const d of DROPS) {
    const dt = t - tempoDoCompasso(d);
    if (dt >= 0 && dt < .6) { flash = Math.max(flash, Math.exp(-dt / .16)); drop = dt < .12; }
  }
  if ((secao[1] === 'refrao' || secao[1] === 'final') && beatIdx % 4 === 0)
    flash = Math.max(flash, .35 * Math.exp(-fracBeat * BEAT / .16));
  let escuro = 0;
  for (const d of BLACKOUT_ANTES) {
    const dt = tempoDoCompasso(d) - t;
    if (dt > 0 && dt < BEAT) escuro = Math.max(escuro, Math.min(1, (1 - dt / BEAT) / .6));
  }
  if (secao[1] === 'respiro') escuro = Math.max(escuro, .55);
  return {
    t, beatFloat, beatIdx, bar, beatNoCompasso: beatIdx % 4, fracBeat,
    secao: secao[1], padrao: secao[3], nivel: nivel * (1 - escuro * .92),
    pulso: Math.exp(-fracBeat * 3.5), flash, drop, escuro,
  };
}

const SLOTS = [0, 16, -17];                      // x das meninas
/* Padrões: (i, c) -> [x, y, z, env, matiz?] alvo do head i (0..7) e envelope
   de intensidade. c = { fase, beat, frac, pulso, pico, nivel, t }.
   fase = ciclo de varredura (8 beats). Tudo função pura de t: pausa congela,
   seek pula junto. */
export const PADROES = {
  // vale/vitrine: balanço lento e largo, envelope respirando
  lento: (i, c) => [Math.sin(c.fase + i * .55) * 13, 0,
    6 + Math.cos(c.fase * .5 + i * .8) * 7, .55 + .2 * Math.sin(c.fase * 2 + i * 1.3)],
  // perseguição das meninas: trios miram cada slot, órbita pequena
  meninas: (i, c) => { const s = SLOTS[i % 3], a = c.fase * 1.5 + i * 2.1;
    return [s + Math.cos(a) * 3.2, 7, Math.sin(a) * 3.2, .8 + .2 * c.pulso]; },
  // chase: um head aceso correndo pela fileira, rastro atrás
  perseguicao: (i, c) => { const d = ((c.beat - i) % 8 + 8) % 8 + c.frac;
    return [Math.sin(c.fase + i * .55) * 25, 0, 6 + Math.cos(c.fase * .5 + i * .8) * 7,
      .22 + .78 * Math.exp(-d * 1.35)]; },
  // pares alternando no beat
  pares: (i, c) => [Math.sin(c.fase + (i % 2) * Math.PI) * 24, 0,
    6 + Math.cos(c.fase + i) * 6, (i % 2 === c.beat % 2) ? .55 + .45 * c.pulso : .3],
  // cruzamento: metades em oposição atravessando o centro
  cruzado: (i, c) => [Math.sin(c.fase + (i < 4 ? 0 : Math.PI) + i * .3) * 30, 0,
    6 + Math.cos(c.fase * .5 + i * .8) * 7, .62 + .38 * c.pulso],
  // varredura sincronizada: todos juntos, amplitude máxima
  varredura: (i, c) => [Math.sin(c.fase) * 34, 0,
    8 + Math.cos(c.fase + i * .35) * 5, .7 + .3 * c.pulso],
  // leque: abre e fecha a partir do centro (build)
  leque: (i, c) => { const abre = .5 + .5 * Math.sin(c.fase * .5);
    return [(i - 3.5) * (2.5 + 8 * abre), 0, 12 - Math.abs(i - 3.5) * 1.6,
      .6 + .4 * abre]; },
  // onda: fileira fixa, frente de luz viajando em z
  onda: (i, c) => [(i - 3.5) * 9, 0, 8 + Math.sin(c.fase * 2 - i * .9) * 12,
    .45 + .55 * Math.max(0, Math.sin(c.fase * 2 - i * .9))],
  // espelho: pares simétricos em relação ao centro
  espelho: (i, c) => { const lado = i < 4 ? -1 : 1, j = Math.min(i, 7 - i);
    return [lado * (10 + 20 * Math.abs(Math.sin(c.fase + j * .45))), 0,
      4 + j * 3.5, .65 + .35 * c.pulso]; },
  // tesoura: duas lâminas se cruzando no centro, z escalonado
  tesoura: (i, c) => [(i < 4 ? -1 : 1) * Math.sin(c.fase) * 30, 0,
    -2 + (i % 4) * 5, .7 + .3 * Math.abs(Math.cos(c.fase))],
  // círculo: poças girando ao redor do palco
  circulo: (i, c) => { const a = c.fase + i * Math.PI / 4;
    return [Math.cos(a) * 23, 0, 6 + Math.sin(a) * 13, .65 + .35 * Math.sin(a * 2) ** 2]; },
  // escada: degraus diagonais, destaque sobe um por beat (glide suaviza)
  escada: (i, c) => { const k = (i + c.beat) % 8;
    return [-31.5 + k * 9, 0, -6 + k * 2.4, k === 7 ? 1 : .45]; },
  // plateia: cones varrendo o público (z+), por cima das cabeças
  plateia: (i, c) => [Math.sin(c.fase + i * .5) * 30, 8, 42, .75],
  // céu: feixes paralelos pra cima/atrás, moldura pros fogos
  ceu: (i, c) => [(i - 3.5) * 10 + Math.sin(c.fase + i) * 4, 78, -40,
    .8 + .2 * c.pulso],
  // centro: todos na Miku — só no pico forte (impacto, ~envelope do pico)
  centro: (i, c) => [Math.cos(i * .8) * 2.5, 8, Math.sin(i * .8) * 2.5, 1.15],
  // arco-íris: varredura com matiz girando por head
  arcoiris: (i, c) => [Math.sin(c.fase + i * .4) * 30, 0,
    8 + Math.cos(c.fase * .5 + i) * 6, .8, i / 8 + c.fase * .03],
};
const ALTOS = ['cruzado', 'varredura', 'tesoura', 'circulo', 'plateia', 'ceu', 'arcoiris', 'espelho'];
const MEDIOS = ['meninas', 'perseguicao', 'onda', 'pares', 'espelho', 'escada'];
const CALMOS = ['lento', 'meninas'];
const BUILD = ['leque', 'varredura', 'tesoura'];

// Diretor: seção/intensidade da música -> padrão, rodando a cada 2 compassos
// (frase) p/ não repetir o mesmo desenho o refrão inteiro. Pico forte
// (>= .88) vira impacto no centro enquanto o envelope dura.
export function escolherPadrao(est, estado) {
  if (estado && estado.pico >= .88 && (estado.intensidade ?? 1) >= .6) return 'centro';
  const rot = lista => lista[Math.floor(est.bar / 2) % lista.length];
  const secao = String(estado?.secao ?? '').toLowerCase();
  if (secao) {
    if (/break|respiro|silencio|intro|outro|fim/.test(secao)) return rot(CALMOS);
    if (/build|subida/.test(secao)) return rot(BUILD);
    if (/drop|refrao|final|climax/.test(secao)) return rot(ALTOS);
    return rot((estado.intensidade ?? .5) >= .8 ? ALTOS : MEDIOS);
  }
  return rot(est.padrao === 'cruzado' ? ALTOS
    : est.padrao === 'lento' ? CALMOS : MEDIOS);
}

const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f'];
const N_HEADS = 8, TRUSS_Z = -26, HEAD_Y = 32.2;
const PRIORIDADE = [3, 4, 2, 5, 1, 6, 0, 7];    // vale: acende do centro p/ fora

function texturaRadial() {                       // glow/poça: 1 canvas 64px
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d').createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  const ctx = cv.getContext('2d'); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export function criarLuzesShow({ cores = CORES_PADRAO, qualidade = 'media' } = {}) {
  const grupo = new THREE.Group();
  const paleta = cores.map(c => new THREE.Color(c));
  const branco = new THREE.Color(0xffffff);
  let ligado = true, flashLigado = true, qual = qualidade;
  let padraoForcado = null, ganho = 1;

  /* ---- truss: torres laterais + viga superior (1 InstancedMesh) ---- */
  const barras = [];
  const barra = (x1, y1, z1, x2, y2, z2, r = .13) => barras.push([[x1, y1, z1], [x2, y2, z2], r]);
  function torre(x) {
    const h = 1.6, z = TRUSS_Z;
    for (const dx of [-h, h]) for (const dz of [-h, h]) barra(x + dx, 0, z + dz, x + dx, 36, z + dz, .17);
    for (let y = 0; y < 36; y += 3) {
      barra(x - h, y, z - h, x + h, y, z - h); barra(x - h, y, z + h, x + h, y, z + h);
      barra(x - h, y, z - h, x - h, y, z + h); barra(x + h, y, z - h, x + h, y, z + h);
      const s = (y / 3) % 2 ? 1 : -1;
      barra(x - h * s, y, z + h, x + h * s, y + 3, z + h);
      barra(x + h * s, y, z - h, x - h * s, y + 3, z - h);
    }
    barra(x, 0, z, x, .5, z, 2.4);
  }
  torre(-46); torre(46);
  { const y0 = 33.4, y1 = 36, z0 = TRUSS_Z - 1.6, z1 = TRUSS_Z + 1.6;
    for (const y of [y0, y1]) for (const z of [z0, z1]) barra(-46, y, z, 46, y, z, .17);
    for (let x = -46; x < 46; x += 4.6) {
      barra(x, y0, z0, x, y1, z0); barra(x, y0, z1, x, y1, z1);
      barra(x, y0, z0, x, y0, z1); barra(x, y1, z0, x, y1, z1);
      const s = Math.round((x + 46) / 4.6) % 2 ? 1 : -1;
      barra(x, y0, z1, x + 4.6, (s > 0 ? y1 : y0), z1);
      barra(x, y1, z0, x + 4.6, (s > 0 ? y0 : y1), z0);
    } }
  const truss = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 8),
    new THREE.MeshStandardMaterial({ color: 0x241a45, roughness: .45, metalness: .7 }),
    barras.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0),
      a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), esc = new THREE.Vector3();
    barras.forEach(([p1, p2, r], i) => {
      a.fromArray(p1); b.fromArray(p2); d.subVectors(b, a);
      q.setFromUnitVectors(up, d.clone().normalize());
      esc.set(r, d.length(), r);
      m.compose(a.add(b).multiplyScalar(.5), q, esc);
      truss.setMatrixAt(i, m);
    });
    truss.instanceMatrix.needsUpdate = true; }
  grupo.add(truss);

  /* ---- moving heads: base instanced + pivô (corpo, lente, glow, cone) ---- */
  const xs = Array.from({ length: N_HEADS }, (_, i) => -38.5 + i * 11);
  const bases = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.7, .8, 1.7),
    new THREE.MeshStandardMaterial({ color: 0x17102e, roughness: .5, metalness: .6 }),
    N_HEADS);
  { const m = new THREE.Matrix4();
    xs.forEach((x, i) => { m.makeTranslation(x, HEAD_Y + .9, TRUSS_Z); bases.setMatrixAt(i, m); });
    bases.instanceMatrix.needsUpdate = true; }
  grupo.add(bases);

  const corpoGeo = new THREE.CylinderGeometry(.82, .98, 2, 20); corpoGeo.rotateX(Math.PI / 2);
  const lenteGeo = new THREE.CircleGeometry(.7, 20);
  // Ápice na origem, base em y=-54 (quem gira é o mesh). O shader usa
  // position.y: 0 no ápice -> 1 na ponta.
  const coneGeo = new THREE.ConeGeometry(7.5, 54, 24, 1, true); coneGeo.translate(0, -27, 0);
  const pocaGeo = new THREE.PlaneGeometry(16, 16);
  const corpoMat = new THREE.MeshStandardMaterial({ color: 0x1d1538, roughness: .4, metalness: .65 });
  const radial = texturaRadial();
  const coneVert = `varying float vY; varying vec3 vN; varying vec3 vV;
    void main(){ vY = -position.y / 54.;
      vec4 mv = modelViewMatrix * vec4(position, 1.);
      vN = normalMatrix * normal; vV = -mv.xyz;
      gl_Position = projectionMatrix * mv; }`;
  const coneFrag = `varying float vY; varying vec3 vN; varying vec3 vV;
    uniform vec3 uCor; uniform float uOpacidade;
    void main(){ float borda = abs(dot(normalize(vN), normalize(vV)));
      float a = uOpacidade * pow(1. - vY, 1.45) * pow(borda, 1.15);
      gl_FragColor = vec4(uCor * (1. + .8 * (1. - vY)), a); }`;

  const heads = xs.map((x, i) => {
    const pivo = new THREE.Group(); pivo.position.set(x, HEAD_Y, TRUSS_Z);
    const corpo = new THREE.Mesh(corpoGeo, corpoMat);
    const lenteMat = new THREE.MeshBasicMaterial({ color: paleta[i % 3].clone(), fog: false });
    const lente = new THREE.Mesh(lenteGeo, lenteMat); lente.position.z = 1.01;
    const glowMat = new THREE.SpriteMaterial({ map: radial, color: paleta[i % 3].clone(),
      transparent: true, opacity: .3, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false });
    const glow = new THREE.Sprite(glowMat); glow.position.z = 1.4; glow.renderOrder = 7;
    const coneMat = new THREE.ShaderMaterial({
      uniforms: { uCor: { value: paleta[i % 3].clone() }, uOpacidade: { value: .05 } },
      vertexShader: coneVert, fragmentShader: coneFrag,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, fog: false });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.rotation.x = -Math.PI / 2; cone.position.z = .9; cone.renderOrder = 6;
    pivo.add(corpo, lente, glow, cone); grupo.add(pivo);
    const pocaMat = new THREE.MeshBasicMaterial({ map: radial, color: paleta[i % 3].clone(),
      transparent: true, opacity: .16, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false });
    const poca = new THREE.Mesh(pocaGeo, pocaMat);
    poca.rotation.x = -Math.PI / 2; poca.position.y = .06; poca.renderOrder = 5;
    grupo.add(poca);
    return { pivo, cone, glow, glowMat, lenteMat, coneMat, poca, pocaMat,
      cor: new THREE.Color(), alvoAtual: new THREE.Vector3(x, 0, 6) };
  });

  /* ---- 3 SpotLights reais (1 por menina), sem sombra. Demais heads fake. */
  const spots = SLOTS.map((slotX, i) => {
    const spot = new THREE.SpotLight(paleta[i].clone(), 0, 170, .4, .7, 2);
    spot.position.set(slotX * 1.3, HEAD_Y, TRUSS_Z);
    spot.target.position.set(slotX, 8, 0);
    grupo.add(spot, spot.target);
    return spot;
  });
  const aplicarQualidade = () => spots.forEach(s => s.visible = qual !== 'baixa');
  aplicarQualidade();

  let ultimoT = null, ultimoAgora = 0;
  const alvo = new THREE.Vector3();
  function atualizar(tAudio, tocando = true, agoraMs = 0, estadoOuOpts = null) {
    const opts = estadoOuOpts && ('estado' in estadoOuOpts || 'padrao' in estadoOuOpts
      || 'ganho' in estadoOuOpts) ? estadoOuOpts : { estado: estadoOuOpts };
    const estado = opts.estado || null;
    const ocioso = !tocando && tAudio <= .05 && !estado;
    const est = ocioso
      ? { beatFloat: agoraMs / 2400, beatIdx: 0, bar: 0, beatNoCompasso: 0, fracBeat: 0,
          secao: 'ocioso', padrao: 'lento', nivel: .45, pulso: .4, flash: 0, drop: false, escuro: 0 }
      : estadoShow(tAudio);
    const pico = estado?.pico ?? 0;
    // Nível: com musica.js manda intensidade/energia da seção (vale calmo);
    // blackout pré-drop medido continua valendo por cima.
    let nivel = estado
      ? Math.min(1, .12 + .88 * (estado.intensidade ?? .5))
        * (.5 + .5 * (estado.energiaSuave ?? estado.energia ?? .6))
      : est.nivel;
    nivel *= (1 - est.escuro * .92) * ganho * (opts.ganho ?? 1);
    let flash = flashLigado ? est.flash : 0;
    if (flashLigado && pico > .85) flash = Math.max(flash, (pico - .85) / .15 * .55);
    const padrao = ocioso ? 'lento'
      : (opts.padrao || padraoForcado || escolherPadrao(est, estado));
    const fn = PADROES[padrao] || PADROES.lento;
    const c = { fase: est.beatFloat * Math.PI / 4, beat: est.beatIdx,
      frac: est.fracBeat, pulso: est.pulso, pico, nivel, t: tAudio };
    // Vale: só os heads centrais acesos de verdade (menos poluição).
    const intensidade = estado?.intensidade ?? nivel;
    const ativos = padrao === 'lento' || padrao === 'meninas' ? N_HEADS
      : 3 + Math.round(5 * Math.min(1, intensidade));
    const aceso = new Set(PRIORIDADE.slice(0, ativos));
    // Inércia de moving head; seek/1º frame = snap, pico = mira rápida.
    let dt = ultimoT === null ? 1
      : tocando || estado ? tAudio - ultimoT : (agoraMs - ultimoAgora) / 1000;
    ultimoT = tAudio; ultimoAgora = agoraMs;
    const alfa = dt <= 0 ? 0 : dt > .5 ? 1 : 1 - Math.exp(-dt * (pico > .8 ? 15 : 5.5));
    heads.forEach((h, i) => {
      const [x, y, z, env, matiz] = fn(i, c);
      const forca = nivel * env * (aceso.has(i) ? 1 : .1);
      const idx = (i + est.bar) % 3, idxAnt = (i + est.bar + 2) % 3;
      const mix = est.beatNoCompasso === 0 && !ocioso
        ? Math.min(1, est.fracBeat * 1.6) : 1;
      h.cor.lerpColors(paleta[idxAnt], paleta[idx], mix * mix * (3 - 2 * mix));
      if (matiz !== undefined) h.cor.setHSL(((matiz % 1) + 1) % 1, .85, .6);
      if (flash > 0) h.cor.lerp(branco, flash * .85);
      h.lenteMat.color.copy(h.cor); h.glowMat.color.copy(h.cor);
      h.coneMat.uniforms.uCor.value.copy(h.cor); h.pocaMat.color.copy(h.cor);
      h.coneMat.uniforms.uOpacidade.value = .015 + .34 * forca + .5 * flash;
      h.glowMat.opacity = .1 + .5 * forca + .45 * flash;
      const gs = 3.2 + 4.5 * forca + 5 * flash;
      h.glow.scale.set(gs, gs, 1);
      alvo.set(x, y, z);
      h.alvoAtual.lerp(alvo, alfa);
      h.pivo.lookAt(h.alvoAtual);               // grupo na origem (palco está)
      const noChao = h.alvoAtual.y < 2.5;        // plateia/céu/meninas: sem poça
      h.poca.visible = noChao && (forca > .015 || flash > .02);
      h.poca.position.x = h.alvoAtual.x; h.poca.position.z = h.alvoAtual.z;
      h.pocaMat.opacity = .02 + .2 * forca + .22 * flash;
      h.cone.visible = forca > .012 || flash > .02;
    });
    spots.forEach((spot, i) => {
      spot.color.copy(paleta[i]); if (flash > 0) spot.color.lerp(branco, flash * .7);
      spot.intensity = 1700 * nivel * (.72 + .5 * est.pulso + .6 * pico) + 3800 * flash;
      spot.target.position.x = SLOTS[i] + Math.sin(c.fase + i * 2.1) * 3;
    });
    return { ...est, padraoUsado: padrao, nivelEfetivo: nivel, pico };
  }
  atualizar(0, false, 0);

  return {
    grupo, atualizar,
    cones: heads.map(h => h.cone),
    setCores(novas) { novas.forEach((c, i) => paleta[i]?.set(c)); },
    setVisivel(v) { ligado = v; grupo.visible = v; },
    setQualidade(q) { qual = q; aplicarQualidade(); },
    setFlash(v) { flashLigado = v; },
    setPadrao(nome) { padraoForcado = nome && PADROES[nome] ? nome : null; },
    setGanho(g) { ganho = Math.max(0, Math.min(1.5, g)); },
    get ligado() { return ligado; },
  };
}
