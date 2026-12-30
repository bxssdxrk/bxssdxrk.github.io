// G2-4 — Luzes/holofotes móveis (moving heads) + torres/truss de show.
// Sincronia: grade de beat MEDIDA no áudio real (assets/audio/triple-baka.opus,
// análise espectral offline): 180 BPM exatos, offset 0,057s, compasso 4/4 =
// 1,333s. Tudo é função pura de audio.currentTime (relógio mestre do app.js):
// pausa congela, seek pula junto, speed acompanha — sem AnalyserNode, sem
// relógio próprio. Seções/drops vêm da energia por compasso da faixa (ver .md).
//
// Integração (coordenador, substitui torres+cones estáticos do app.js):
//   import { criarLuzesShow } from './luzes.js';
//   const luzes = criarLuzesShow({ cores: TEMAS.show.parede, qualidade: S.qualidade });
//   palco.add(luzes.grupo);
//   // no loop(), no lugar da rotação dos cones:
//   const est = luzes.atualizar(audio.currentTime, S.tocando, agora);
//   // opcional, nos drops: if (est.drop) fumaca.pulso(1);   // G2-3
//   // em aplicarTema():   luzes.setCores(t.parede);
//   // toggle "Holofotes": luzes.setVisivel(S.cones);
//   // onchange qualidade: luzes.setQualidade(S.qualidade);
// NÃO passar luzes.cones p/ fumaca.ligarCones() (G2-3): o shader dela congela
// cor/opacidade por cone e mataria a perseguição/cores daqui. Fumaça só no pulso.
// shortcut: alvo dos heads salta na troca de seção (cue de show real também
// salta; blackout/flash mascara) — suavizar só se o bx estranhar no celular.
import * as THREE from 'three';

export const BPM = 180, OFFSET = 0.085;          // medidos, ver cabeçalho
const BEAT = 60 / BPM, BAR = BEAT * 4;
const tempoDoCompasso = bar => OFFSET + bar * BAR;

// [compasso inicial, nome, nível 0..1, padrão] — energia por compasso da faixa
const SECOES = [
  [0, 'intro', .35, 'lento'], [4, 'verso', .7, 'perseguicao'],
  [12, 'verso2', .8, 'pares'], [37, 'refrao', 1, 'cruzado'],
  [53, 'respiro', .25, 'lento'], [54, 'rapido', .95, 'perseguicao'],
  [69, 'subida', .75, 'pares'], [78, 'refrao', 1, 'cruzado'],
  [111, 'respiro', .2, 'lento'], [112, 'final', 1, 'cruzado'],
  [122, 'fim', 0, 'lento'],
];
const DROPS = [4, 37, 54, 78, 112];             // compassos com flash de entrada
const BLACKOUT_ANTES = [37, 78];                 // apaga no último beat antes do drop

// Estado do show no tempo t da música. Puro, testável sem WebGL.
export function estadoShow(t) {
  const beatFloat = Math.max(0, (t - OFFSET) / BEAT);
  const beatIdx = Math.floor(beatFloat), fracBeat = beatFloat - beatIdx;
  const bar = Math.floor(beatIdx / 4);
  let secao = SECOES[0];
  for (const s of SECOES) if (bar >= s[0]) secao = s;
  let nivel = secao[2];
  if (secao[1] === 'intro') nivel *= .45 + .55 * Math.min(1, t / tempoDoCompasso(4));
  if (bar >= 122) nivel = Math.max(0, 1 - (t - tempoDoCompasso(122)) / 2.5); // fade final
  // flash: forte no drop, fraco no downbeat do refrão/final; decai em ~0,18s.
  // Teto de segurança: no máximo 1 flash cheio por seção e pulso fraco 1x/compasso
  // (0,75/s) — nada de strobe em 180 BPM (seria 3-6 flashes/s).
  let flash = 0, drop = false;
  for (const d of DROPS) {
    const dt = t - tempoDoCompasso(d);
    if (dt >= 0 && dt < .6) { flash = Math.max(flash, Math.exp(-dt / .16)); drop = dt < .12; }
  }
  if ((secao[1] === 'refrao' || secao[1] === 'final') && beatIdx % 4 === 0)
    flash = Math.max(flash, .35 * Math.exp(-fracBeat * BEAT / .16));
  let escuro = 0;                                 // 0 = normal, 1 = blackout
  for (const d of BLACKOUT_ANTES) {
    const dt = tempoDoCompasso(d) - t;            // último beat antes do drop
    if (dt > 0 && dt < BEAT) escuro = Math.max(escuro, Math.min(1, (1 - dt / BEAT) / .6));
  }
  if (secao[1] === 'respiro') escuro = Math.max(escuro, .55);
  return {
    t, beatFloat, beatIdx, bar, beatNoCompasso: beatIdx % 4, fracBeat,
    secao: secao[1], padrao: secao[3], nivel: nivel * (1 - escuro * .92),
    pulso: Math.exp(-fracBeat * 3.5), flash, drop, escuro,
  };
}

const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f']; // TEMAS.show.parede (Miku/Teto/Neru)
const SLOTS = [0, 16, -17];                      // x das personagens (cones atuais do app.js)
const N_HEADS = 8, TRUSS_Z = -26, HEAD_Y = 32.2;

export function criarLuzesShow({ cores = CORES_PADRAO, qualidade = 'media' } = {}) {
  const grupo = new THREE.Group();
  const paleta = cores.map(c => new THREE.Color(c));
  const branco = new THREE.Color(0xffffff);
  let ligado = true, flashLigado = true, qual = qualidade;

  /* ---- truss: torres laterais (x=±46, onde já estão as torres atuais) +
     viga superior. 1 InstancedMesh de cilindros p/ todas as barras. ---- */
  const barras = [];                              // [p1, p2, raio]
  const barra = (x1, y1, z1, x2, y2, z2, r = .13) => barras.push([[x1, y1, z1], [x2, y2, z2], r]);
  function torre(x) {
    const h = 1.6, z = TRUSS_Z;
    for (const dx of [-h, h]) for (const dz of [-h, h]) barra(x + dx, 0, z + dz, x + dx, 36, z + dz, .17);
    for (let y = 0; y < 36; y += 3) {
      barra(x - h, y, z - h, x + h, y, z - h); barra(x - h, y, z + h, x + h, y, z + h);
      barra(x - h, y, z - h, x - h, y, z + h); barra(x + h, y, z - h, x + h, y, z + h);
      const s = (y / 3) % 2 ? 1 : -1;             // diagonal alternada frente/trás
      barra(x - h * s, y, z + h, x + h * s, y + 3, z + h);
      barra(x + h * s, y, z - h, x - h * s, y + 3, z - h);
    }
    barra(x, 0, z, x, .5, z, 2.4);               // base redonda (mesmo instanced)
  }
  torre(-46); torre(46);
  { // viga superior x -46..46, seção y 33,4..36 × z -27,6..-24,4
    const y0 = 33.4, y1 = 36, z0 = TRUSS_Z - 1.6, z1 = TRUSS_Z + 1.6;
    for (const y of [y0, y1]) for (const z of [z0, z1]) barra(-46, y, z, 46, y, z, .17);
    for (let x = -46; x < 46; x += 4.6) {
      barra(x, y0, z0, x, y1, z0); barra(x, y0, z1, x, y1, z1);
      barra(x, y0, z0, x, y0, z1); barra(x, y1, z0, x, y1, z1);
      const s = Math.round((x + 46) / 4.6) % 2 ? 1 : -1;
      barra(x, y0, z1, x + 4.6, (s > 0 ? y1 : y0), z1);
      barra(x, y1, z0, x + 4.6, (s > 0 ? y0 : y1), z0);
    }
  }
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

  /* ---- moving heads: base fixa (instanced) + pivô que mira no alvo
     (corpo + lente + cone aditivo) + poça de luz no chão. ---- */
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
  // Cone com ápice na origem e eixo Y (base em -54): o shader da fumaça do G2-3
  // lê position.y, então a geometria fica assim e quem gira é o mesh.
  const coneGeo = new THREE.ConeGeometry(7.5, 54, 24, 1, true); coneGeo.translate(0, -27, 0);
  const pocaGeo = new THREE.CircleGeometry(6.5, 28);
  const corpoMat = new THREE.MeshStandardMaterial({ color: 0x1d1538, roughness: .4, metalness: .65 });

  const heads = xs.map((x, i) => {
    const pivo = new THREE.Group(); pivo.position.set(x, HEAD_Y, TRUSS_Z);
    const corpo = new THREE.Mesh(corpoGeo, corpoMat);
    const lenteMat = new THREE.MeshBasicMaterial({ color: paleta[i % 3].clone(), fog: false });
    const lente = new THREE.Mesh(lenteGeo, lenteMat); lente.position.z = 1.01;
    const coneMat = new THREE.MeshBasicMaterial({
      color: paleta[i % 3].clone(), transparent: true, opacity: .06,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.rotation.x = -Math.PI / 2; cone.position.z = .9; cone.renderOrder = 6;
    pivo.add(corpo, lente, cone); grupo.add(pivo);
    const pocaMat = coneMat.clone(); pocaMat.opacity = .16;
    const poca = new THREE.Mesh(pocaGeo, pocaMat);
    poca.rotation.x = -Math.PI / 2; poca.position.y = .06; poca.renderOrder = 5;
    grupo.add(poca);
    return { pivo, cone, lenteMat, coneMat, poca, pocaMat, cor: new THREE.Color() };
  });

  /* ---- 3 SpotLights reais (1 por personagem/cor), sem sombra: o sol do
     app.js continua dono das sombras (shadowMap.autoUpdate=false intacto).
     Os outros 5 heads são só cone+poça (fake) — custo de celular. ---- */
  const spots = SLOTS.map((slotX, i) => {
    const spot = new THREE.SpotLight(paleta[i].clone(), 0, 170, .4, .7, 2);
    spot.position.set(slotX * 1.3, HEAD_Y, TRUSS_Z);
    spot.target.position.set(slotX, 8, 0);
    grupo.add(spot, spot.target);
    return spot;
  });
  const aplicarQualidade = () => spots.forEach(s => s.visible = qual !== 'baixa');
  aplicarQualidade();

  const alvo = new THREE.Vector3();
  function atualizar(tAudio, tocando = true, agoraMs = 0) {
    const ocioso = !tocando && tAudio <= .05;     // antes do play: balanço lento de vitrine
    const est = ocioso
      ? { beatFloat: agoraMs / 2400, beatIdx: 0, bar: 0, beatNoCompasso: 0, fracBeat: 0,
          secao: 'ocioso', padrao: 'lento', nivel: .45, pulso: .4, flash: 0, drop: false, escuro: 0 }
      : estadoShow(tAudio);
    const flash = flashLigado ? est.flash : 0;
    const fase = est.beatFloat * Math.PI / 4;     // ciclo de varredura = 8 beats
    heads.forEach((h, i) => {
      // perseguição/ritmo: envelope de intensidade por padrão
      let env;
      if (est.padrao === 'perseguicao') {
        const d = ((est.beatIdx - i) % N_HEADS + N_HEADS) % N_HEADS + est.fracBeat;
        env = .22 + .78 * Math.exp(-d * 1.35);   // rastro atrás do head aceso
      } else if (est.padrao === 'pares') {
        env = (i % 2 === est.beatIdx % 2) ? .55 + .45 * est.pulso : .3;
      } else if (est.padrao === 'cruzado') {
        env = .62 + .38 * est.pulso;
      } else env = .55 + .2 * Math.sin(est.beatFloat * Math.PI / 2 + i * 1.3);
      const forca = est.nivel * env;
      // cor: gira a paleta a cada compasso, com crossfade no 1º beat
      const idx = (i + est.bar) % 3, idxAnt = (i + est.bar + 2) % 3;
      const mix = est.beatNoCompasso === 0 && !ocioso
        ? Math.min(1, est.fracBeat * 1.6) : 1;
      h.cor.lerpColors(paleta[idxAnt], paleta[idx], mix * mix * (3 - 2 * mix));
      if (flash > 0) h.cor.lerp(branco, flash * .85);
      h.lenteMat.color.copy(h.cor);
      h.coneMat.color.copy(h.cor); h.pocaMat.color.copy(h.cor);
      h.coneMat.opacity = .008 + .045 * forca + .06 * flash;
      h.pocaMat.opacity = .025 + .11 * forca + .15 * flash;
      h.cone.visible = h.poca.visible = forca > .015 || flash > .02;
      // mira: varredura no chão; cruzado = metades em oposição atravessando o centro
      const amp = est.padrao === 'lento' ? 13 : est.padrao === 'cruzado' ? 30 : 25;
      const desfase = est.padrao === 'cruzado' ? (i < 4 ? 0 : Math.PI) + i * .3 : i * .55;
      alvo.set(Math.sin(fase + desfase) * amp, 0,
               6 + Math.cos(fase * .5 + i * .8) * 7);
      h.pivo.lookAt(alvo);                        // grupo precisa estar na origem (palco está)
      h.poca.position.x = alvo.x; h.poca.position.z = alvo.z;
    });
    spots.forEach((spot, i) => {
      spot.color.copy(paleta[i]); if (flash > 0) spot.color.lerp(branco, flash * .7);
      // r171: intensidade em candela c/ decay 2; distância ~47 => /2200 no alvo
      spot.intensity = 1700 * est.nivel * (.72 + .5 * est.pulso) + 3800 * flash;
      spot.target.position.x = SLOTS[i] + Math.sin(fase + i * 2.1) * 3;
    });
    return est;
  }
  atualizar(0, false, 0);                         // pose inicial coerente antes do 1º frame

  return {
    grupo, atualizar,
    cones: heads.map(h => h.cone),               // p/ inspeção; NÃO ligar na fumaça (ver topo)
    setCores(novas) { novas.forEach((c, i) => paleta[i]?.set(c)); },
    setVisivel(v) { ligado = v; grupo.visible = v; },
    setQualidade(q) { qual = q; aplicarQualidade(); },
    setFlash(v) { flashLigado = v; },             // acessibilidade: painel pode desligar o flash
    get ligado() { return ligado; },
  };
}
