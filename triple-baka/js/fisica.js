// H1 rodada 2 — Física de cabelo/roupa/acessórios (Triple Baka)
//
// Veredito (research/fisica.md): os .vmd do pacote NÃO têm tracking de
// cabelo/roupa — as tracks com esses nomes (j_hair_twin_*, j_cloth_skirt_*,
// j_necktie_*, n_sleeve_*, Hair IK...) são placeholders zerados (identidade,
// frame 0) do export DIVA. O movimento mora nos PMX: 314 rigid bodies +
// 377 joints (Miku 136/125, Teto 100/149, Neru 78/103), 223 bones físicos.
// Então: física de verdade, usando TODOS os rigids/joints dos modelos.
//
// Dois motores, mesma API:
//  - 'ammo': Bullet (ammo.js wasm) via MMDAnimationHelper/MMDPhysics do
//    three 0.171 — física MMD fiel, com colisão cabelo/saia × corpo.
//    Custo: +1,04 MB de download (jsdelivr, mesmo CDN do three) e o passo
//    de física medido em research/fisica.md.
//  - 'spring': spring bones procedurais (verlet) sobre os MESMOS bones
//    físicos (rigid type 1/2 do PMX) + esferas de colisão dos rigids
//    type 0 (corpo). Sem download, custo ~zero; sem colisão entre mechas
//    nem dinâmica de joint (saia/cabelo atravessam menos, mas atravessam).
// 'auto' (padrão): ammo se carregar; aparelho fraco (≤2 núcleos, ≤2 GB,
// saveData) ou falha/timeout do ammo → spring. Degradação automática por
// medição: física cara demais → spring direto (o degrau antigo,
// maxStepNum 1, deixava o cabelo em câmera lenta atrás do esqueleto —
// flicker/mal posicionado; rodada 3). Só desce (sem sobe-desce);
// setModo() manual reseta. Override de QA: ?fisica=ammo|spring|off.
//
// Rodada 3 (flicker/mal posicionado, medido headless com jerk da ponta
// da twintail relativo à cabeça; harness em research/BOARD-rodada3.md):
// causas eram (1) degradação p/ maxStepNum 1 = cabelo em câmera lenta
// atrás do esqueleto; (2) spring com origem do bone 1 subpasso atrasada
// por nível da cadeia + projeção de colisão injetando velocidade +
// verlet sem correção de dt (jerk mediano 2.769 vs 916 do ammo a
// 60 fps); (3) dt sustentado < 1/65 (velocidade baixa) força passo
// cheio no MMDPhysics = física rápida demais p/ a coreografia.
// Correções: degradação direta p/ spring; spring com origem pela matriz
// atual do pai, caudaAnt acompanhando a projeção e verlet escalado por
// h/hAnt (mediano 819); gravidade dilatada no tempo (esc², EMA do dt)
// em velocidade baixa. Tentativas medidas e descartadas: unitStep=dt/n
// e acumulador de passos fixos + interpolação — a cadeia MMD precisa de
// passo todo frame p/ ficar assentada; quantizar/teleportar em bloco
// explode o jerk (10–100×). Hitch (dt > 80 ms) reseata igual seek;
// warmup em passos exatos de 1/65 (o do helper, 1/60, deixava resto no
// acumulador do Bullet).
//
// Rodada 4 (bx: ponta perfeita, raiz perto da cabeça meio dura +
// chicotada às vezes): curva por profundidade na cadeia do cabelo nos
// dois motores — raiz solta, ponta como estava. Ammo: limites de
// rotação dos joints da raiz ×1,7→×1,1 (prof. 0→3, teto 0,65 rad),
// damping da raiz teto 0,95, springRotation teto 60 (Miku tinha 500) e
// piso de damping angular 0,88 do meio p/ ponta (anti-overshoot).
// Spring: rigidez/arrasto menores e anguloMax maior na raiz decaindo
// p/ os valores antigos, + joelho suave de velocidade da cauda
// (tetoVel 18, excesso ×0,1). Medido headless t=5–65s, 3 personagens:
// desvio médio do 1º segmento +30–43% (ammo), eventos de chicotada
// (vel. angular da ponta >600°/s) ≈ iguais no ammo e −15% no spring,
// sem NaN/explosão. Detalhe no BOARD-rodada4.md (agente H).
//
// Integração (coordenador, app.js — 4 pontos):
//   import { criarFisica } from './fisica.js';
//   const fisica = criarFisica({ helper });          // helper já existente
//   const fisicaPronta = fisica.preparar();          // cedo, em paralelo
//   await fisicaPronta;                              // antes do 1º add
//   fisica.adicionar(mesh, clip);                    // no lugar de
//        helper.add(mesh, { animation: clip, physics: false });
//   fisica.atualizar(salto ? 0 : dt, salto);         // no lugar de
//        helper.update(salto ? 0 : dt);  (seek reseta+aquece a física)
// O resto (mixer, LoopOnce, centro) continua igual: helper.objects.get(mesh)
// funciona porque quem chama helper.add é este módulo.
// Painel (opcional): fisica.estado() / fisica.setModo('auto'|'ammo'|'spring'|'off').
// Trocar p/ 'ammo' depois de adicionar só funciona se o ammo já tinha sido
// carregado no preparar() (senão exige recarregar a página — o helper não
// cria física retroativa); ammo→spring/off e spring↔off são imediatos.

import * as THREE from 'three';

const AMMO_BASE = 'https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/libs/';
const AQUECER_ADD = 30;      // passos de warmup ao adicionar (pose t=0)
const AQUECER_SEEK = 20;     // idem no seek (pose nova, gravidade assenta)
const LIMITE_MS = 6;         // física acima disso (média) = cara demais
const JANELA = 90;           // frames p/ julgar a média antes de degradar
const PASSO = 1 / 65;        // unitStep do Bullet (tuning do MMDPhysics)

const EH_CABELO = /hair|髪|ドリル|エクステ|もみあげ|アホ毛/i;

// parâmetros do spring por classe de bone (nome PMX). Cabelo (rodada 4):
// curva ao longo da cadeia — raiz solta (menos rigidez/arrasto, ângulo
// maior: antes .28 rad travava a dobra perto da cabeça), ponta igual ao
// que o bx aprovou (profundidade grande = valores antigos). tetoVel é o
// anti-chicotada: joelho suave na velocidade da cauda (ver aplicarSpring).
function paramsSpring(nome, prof = 99) {
  if (/スカート|skirt/i.test(nome)) return { rigidez: 3.2, gravidade: .5, arrasto: .45, anguloMax: .45 };
  if (/ネクタイ|ﾈｸﾀｲ|necktie/i.test(nome)) return { rigidez: 2.4, gravidade: .8, arrasto: .4, anguloMax: .5 };
  if (/袖|sleeve/i.test(nome)) return { rigidez: 3.6, gravidade: .4, arrasto: .5, anguloMax: .4 };
  if (!EH_CABELO.test(nome)) return { rigidez: 4.6, gravidade: .55, arrasto: .6, anguloMax: .28 };
  const f = Math.exp(-prof / 2.5);
  return { rigidez: 4.6 - 1.9 * f, gravidade: .55, arrasto: .6 - .15 * f,
    anguloMax: .28 + .30 * Math.exp(-prof / 2.2), tetoVel: 18 };
}

// profundidade na cadeia física (0 = raiz, pai não é físico)
function profundidades(bones, fisicos) {
  const indice = new Map(bones.map((b, i) => [b, i]));
  return bone => {
    let d = 0, p = bone.parent;
    while (p?.isBone && fisicos.has(indice.get(p))) { d++; p = p.parent; }
    return d;
  };
}

export function criarFisica({ helper, modoInicial } = {}) {
  const q = new URLSearchParams(globalThis.location?.search || '').get('fisica');
  let pedido = modoInicial || q || 'auto';       // auto|ammo|spring|off
  let modo = 'off';                              // motor ativo agora
  let nivel = 0;                                 // 0 ammo, 2 spring
  let ammoOk = false, preparada = false;
  const entradas = [];                           // {mesh, spring:[], colisores:[]}
  let msFisica = 0, msAcumulado = 0, emaFrame = 16, ultimoFrame = 0;
  let framesMedidos = 0, aquecendo = false;

  const fraco = () => (navigator.hardwareConcurrency || 8) <= 2
    || (navigator.deviceMemory || 8) <= 2
    || !!navigator.connection?.saveData;

  async function carregarAmmo() {
    if (ammoOk) return true;
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = AMMO_BASE + 'ammo.wasm.js';
      s.onload = res; s.onerror = () => rej(new Error('ammo.wasm.js'));
      document.head.append(s);
      setTimeout(() => rej(new Error('timeout ammo')), 10000);
    });
    // a factory global devolve a lib pronta; MMDPhysics usa o global Ammo
    globalThis.Ammo = await globalThis.Ammo({ locateFile: f => AMMO_BASE + f });
    ammoOk = true;
    return true;
  }

  async function preparar() {
    if (preparada) return modo;
    preparada = true;
    if (pedido === 'off') { modo = 'off'; return modo; }
    if (pedido === 'spring' || (pedido === 'auto' && fraco())) { modo = 'spring'; nivel = 2; return modo; }
    try { await carregarAmmo(); modo = 'ammo'; }
    catch (e) { console.warn('[fisica] ammo indisponível, usando spring:', e.message); modo = 'spring'; nivel = 2; }
    return modo;
  }

  /* ---------- spring: monta a partir dos rigids do PMX ---------- */
  function montarSpring(mesh, clip) {
    const mmd = mesh.geometry.userData.MMD;
    const bones = mesh.skeleton.bones;
    const animados = new Set();
    for (const tr of clip?.tracks || []) {
      const m = tr.name.match(/\.bones\[(.+)\]\./); if (m) animados.add(m[1]);
    }
    const fisicos = new Set(), colisores = [];
    for (const r of mmd?.rigidBodies || []) {
      if (r.boneIndex < 0 || !bones[r.boneIndex]) continue;
      if (r.type > 0) fisicos.add(r.boneIndex);
      else colisores.push({ bone: bones[r.boneIndex],
        offset: new THREE.Vector3().fromArray(r.position),
        raio: Math.min(2.2, Math.max(.2, r.width, r.height, r.depth) * .95) });
    }
    const profundidade = b => { let d = 0; while (b.parent?.isBone) { b = b.parent; d++; } return d; };
    const profDe = profundidades(bones, fisicos);
    const spring = [];
    for (const i of fisicos) {
      const bone = bones[i];
      if (animados.has(bone.name)) continue;    // track manda (ex.: 上半身1 da Teto)
      const filho = bone.children.find(c => c.isBone && c.position.length() > .01);
      let dirLocal, comprimento;
      if (filho) { dirLocal = filho.position.clone().normalize(); comprimento = filho.position.length(); }
      else if (bone.parent?.isBone && bone.position.length() > .01) {
        // ponta da mecha: continua a direção do segmento pai→este
        dirLocal = bone.position.clone().normalize();
        comprimento = Math.max(.25, bone.position.length() * .7);
        // dirLocal está no espaço do pai; traz p/ espaço local do bone (rest)
        dirLocal.applyQuaternion(bone.quaternion.clone().invert());
      } else continue;
      spring.push({ bone, dirLocal, comprimento,
        qRest: bone.quaternion.clone(), p: paramsSpring(bone.name, profDe(bone)),
        cauda: new THREE.Vector3(), caudaAnt: new THREE.Vector3(), iniciado: false });
    }
    spring.sort((a, b) => profundidade(a.bone) - profundidade(b.bone));
    return { spring, colisores };
  }

  const _v = Array.from({ length: 5 }, () => new THREE.Vector3());
  const _q = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

  function reiniciarSpring(e) {                  // caudas na pose atual (seek/add)
    e.hAnt = 0;
    e.mesh.updateMatrixWorld(true);
    for (const s of e.spring) {
      s.bone.getWorldPosition(_v[0]);
      _v[1].copy(s.dirLocal).applyQuaternion(s.bone.getWorldQuaternion(_q[0]));
      s.cauda.copy(_v[0]).addScaledVector(_v[1], s.comprimento);
      s.caudaAnt.copy(s.cauda); s.iniciado = true;
    }
  }

  function aplicarSpring(e, dt) {
    const passos = 2, h = Math.min(dt, 1 / 30) / passos; // subpasso: mola dura estável
    // verlet corrigido no tempo: o deslocamento guardado é por subpasso
    // anterior; sem escalar por h/hAnt, dt variável (jitter/velocidade)
    // vira velocidade errada a cada frame = flicker (rodada 3)
    const razao = e.hAnt ? Math.min(5, Math.max(.2, h / e.hAnt)) : 1;
    e.hAnt = h;
    e.mesh.updateMatrixWorld(true);
    // centros dos colisores 1x por frame (bones do corpo não se mexem no spring)
    for (const c of e.colisores) (c.centro ??= new THREE.Vector3()).copy(c.offset).applyMatrix4(c.bone.matrixWorld);
    for (let passo = 0; passo < passos; passo++) {
      for (const s of e.spring) {
        if (!s.iniciado) reiniciarSpring(e);
        const bone = s.bone, pai = bone.parent;
        // origem pela matriz ATUAL do pai (spring já mexeu nele neste
        // subpasso); bone.matrixWorld aqui ainda é do frame/subpasso
        // anterior — usar ele atrasa a cadeia 1 subpasso por nível
        if (pai) _v[0].copy(bone.position).applyMatrix4(pai.matrixWorld);
        else _v[0].copy(bone.position);
        // direção de repouso no mundo: paiWorldQ * qRest * dirLocal
        if (pai) _q[0].setFromRotationMatrix(pai.matrixWorld); else _q[0].identity();
        _v[1].copy(s.dirLocal).applyQuaternion(_q[1].copy(_q[0]).multiply(s.qRest));
        // verlet
        _v[2].copy(s.cauda).sub(s.caudaAnt).multiplyScalar((1 - s.p.arrasto) * razao);
        // anti-chicotada: acima do teto a velocidade só cresce 10% do
        // excesso (joelho suave) — corta o overshoot/snap sem endurecer
        // o movimento normal nem a ponta em velocidade comum
        if (s.p.tetoVel) {
          const vel = _v[2].length() / h;
          if (vel > s.p.tetoVel)
            _v[2].multiplyScalar((s.p.tetoVel + (vel - s.p.tetoVel) * .1) / vel);
        }
        s.caudaAnt.copy(s.cauda);
        s.cauda.add(_v[2])
          .addScaledVector(_v[1], s.p.rigidez * h)
          .y -= s.p.gravidade * h;
        _v[4].copy(s.cauda); // antes das projeções (comprimento/colisão)
        // comprimento fixo + ângulo máximo a partir do repouso
        _v[2].copy(s.cauda).sub(_v[0]);
        const cos = _v[3].copy(_v[2]).normalize().dot(_v[1]);
        if (cos < Math.cos(s.p.anguloMax)) {
          _v[3].copy(_v[2]).addScaledVector(_v[1], -_v[2].dot(_v[1]));
          if (_v[3].lengthSq() > 1e-8)
            _v[2].copy(_v[1]).multiplyScalar(Math.cos(s.p.anguloMax))
              .addScaledVector(_v[3].normalize(), Math.sin(s.p.anguloMax))
              .multiplyScalar(s.comprimento);
        } else _v[2].setLength(s.comprimento);
        s.cauda.copy(_v[0]).add(_v[2]);
        // colisão: empurra a cauda p/ fora das esferas do corpo
        for (const c of e.colisores) {
          _v[3].copy(s.cauda).sub(c.centro);
          const d2 = _v[3].lengthSq();
          if (d2 < c.raio * c.raio && d2 > 1e-8)
            s.cauda.copy(c.centro).addScaledVector(_v[3].normalize(), c.raio);
        }
        // projeção não injeta velocidade: caudaAnt acompanha a correção,
        // senão o empurrão vira velocidade no subpasso seguinte (bounce)
        s.caudaAnt.add(_v[4].copy(s.cauda).sub(_v[4]));
        // gira o bone p/ apontar p/ a cauda: local = paiQ^-1 * rot(repouso→cauda) * paiQ * qRest
        _v[2].copy(s.cauda).sub(_v[0]).normalize();
        _q[2].setFromUnitVectors(_v[1], _v[2]);
        bone.quaternion.copy(_q[0]).invert().multiply(_q[2]).multiply(_q[0]).multiply(s.qRest);
        bone.updateMatrix();
        if (pai) bone.matrixWorld.multiplyMatrices(pai.matrixWorld, bone.matrix);
        else bone.matrixWorld.copy(bone.matrix);
      }
    }
  }

  /* ---------- API ---------- */
  // Conserta rigids/joints degenerados do PMX antes do Bullet (sem editar o
  // modelo): a Teto tem as pontas dos drills com cápsula 0×0 e joint ligado
  // nela mesma (a==b) — sem isso o drill cai pra sempre (medido: y→-772).
  function sanitizar(mesh) {
    const mmd = mesh.geometry.userData.MMD;
    if (!mmd) return;
    for (const r of mmd.rigidBodies)
      if (r.width <= .01 && r.height <= .01) { r.width = .28; r.height = 1.2; }
    const bones = mesh.skeleton.bones;
    for (const c of mmd.constraints) {
      if (c.rigidBodyIndex1 !== c.rigidBodyIndex2) continue;
      const bone = bones[mmd.rigidBodies[c.rigidBodyIndex2].boneIndex];
      const pai = bone?.parent?.isBone ? bones.indexOf(bone.parent) : -1;
      const alvo = mmd.rigidBodies.findIndex(r => r.boneIndex === pai);
      if (alvo >= 0) c.rigidBodyIndex1 = alvo;
    }
    ajustarCabeloAmmo(mmd, bones);
  }

  // Rodada 4 (bx: ponta perfeita, raiz dura + chicotada às vezes). Nos 3
  // PMX a raiz do cabelo é o gargalo: joint da cabeça com limite de
  // rotação ±10–12° (Miku/Teto/Neru) e damping até 1,0 (velocidade
  // zerada a cada passo = segue a cabeça sem lag e estala no limite);
  // a Miku ainda tem springRotation 500 no 2º joint. Solta só perto da
  // raiz, com curva por profundidade; ponta (profundidade ≥4) intacta.
  // Limite multiplicado preserva eixo travado (0) e assimetria do autor;
  // teto de 0,65 rad evita franja virando pra dentro do rosto.
  function ajustarCabeloAmmo(mmd, bones) {
    const fisicos = new Set(mmd.rigidBodies.filter(r => r.type > 0).map(r => r.boneIndex));
    const profDe = profundidades(bones, fisicos);
    const profRigid = mmd.rigidBodies.map(r =>
      r.boneIndex >= 0 && bones[r.boneIndex] ? profDe(bones[r.boneIndex]) : 99);
    const ehCabelo = r => r.type > 0 && bones[r.boneIndex] && EH_CABELO.test(bones[r.boneIndex].name);
    for (const [i, r] of mmd.rigidBodies.entries()) {
      if (!ehCabelo(r)) continue;
      const d = profRigid[i];
      const teto = d <= 1 ? .95 : d === 2 ? .97 : 1;
      r.positionDamping = Math.min(r.positionDamping, teto);
      r.rotationDamping = Math.min(r.rotationDamping, teto);
      // anti-chicotada: piso de damping angular do meio p/ ponta — freia
      // o overshoot sem endurecer a raiz (damping não é rigidez)
      if (d >= 2) r.rotationDamping = Math.max(r.rotationDamping, .88);
    }
    for (const c of mmd.constraints) {
      const rb = mmd.rigidBodies[c.rigidBodyIndex2];
      if (!rb || !ehCabelo(rb)) continue;
      const d = profRigid[c.rigidBodyIndex2];
      if (d > 3) continue;
      const f = [1.7, 1.45, 1.25, 1.1][d];
      for (let k = 0; k < 3; k++) {
        c.rotationLimitation1[k] = Math.max(-.65, c.rotationLimitation1[k] * f);
        c.rotationLimitation2[k] = Math.min(.65, c.rotationLimitation2[k] * f);
        c.springRotation[k] = Math.min(c.springRotation[k], 60);
      }
    }
  }

  // warmup em passos exatos de PASSO (o warmup() do helper usa 1/60 e
  // deixaria resto no acumulador interno do Bullet)
  function aquecer(e, ciclos) {
    const p = helper.objects.get(e.mesh).physics;
    if (!p) return;
    aquecendo = true;
    p.unitStep = PASSO; p.maxStepNum = 1;
    p.reset();
    for (let i = 0; i < ciclos; i++) p.update(PASSO);
    aquecendo = false;
    p.maxStepNum = 3;
  }

  function adicionar(mesh, clip) {
    sanitizar(mesh);
    const e = { mesh, ...montarSpring(mesh, clip) };
    entradas.push(e);
    if (ammoOk) {
      helper.add(mesh, { animation: clip, physics: true,
        warmup: 0, unitStep: PASSO, maxStepNum: 1 }); // warmup é nosso (aquecer)
      const phys = helper.objects.get(mesh).physics;
      const original = phys.update.bind(phys);
      const grav = new globalThis.Ammo.btVector3(0, -98, 0);
      let dtSuave = PASSO, escAnt = 1;
      phys.update = dt => {
        if (aquecendo) return original(dt);
        // dt sustentado < PASSO (velocidade baixa): o MMDPhysics força
        // um passo cheio por frame e o cabelo anda rápido demais p/ a
        // coreografia; dilata a gravidade no tempo (esc²) p/ acompanhar.
        // EMA p/ jitter de um frame não togglar a gravidade.
        dtSuave += (Math.min(dt, 5 * PASSO) - dtSuave) * .08;
        const esc = Math.min(1, dtSuave / PASSO);
        if (Math.abs(esc - escAnt) > .03) {
          escAnt = esc;
          grav.setY(-98 * esc * esc); phys.world.setGravity(grav);
        }
        const t0 = performance.now(); const r = original(Math.min(dt, 5 * PASSO));
        msAcumulado += performance.now() - t0;   // soma das 3 no frame
        return r;
      };
      aquecer(e, AQUECER_ADD);
      if (modo !== 'ammo') helper.enable('physics', false);
    } else {
      helper.add(mesh, { animation: clip, physics: false });
    }
    if (modo === 'spring') { reiniciarSpring(e); for (let i = 0; i < 8; i++) aplicarSpring(e, 1 / 30); }
    return e;
  }

  function degradar() {
    // direto p/ spring: o degrau intermediário (maxStepNum 1) era cabelo
    // em câmera lenta atrás do esqueleto — flicker (rodada 3)
    nivel = 2; modo = 'spring';
    helper.enable('physics', false);
    for (const e of entradas) reiniciarSpring(e);
    console.warn('[fisica] física cara (' + msFisica.toFixed(1) + 'ms), caindo p/ spring bones');
  }

  function atualizar(dt, salto = false) {
    // hitch grande (aba voltou, GC): pose andou demais p/ os corpos
    // velhos — reseata igual seek em vez de esticar/explodir a cadeia
    if (!salto && modo === 'ammo' && dt > .08) salto = true;
    if (salto) {
      // pose nova sem passo de física (dt=0 ainda daria 1 passo no MMDPhysics
      // e os corpos velhos explodiriam), depois reseta e assenta na pose
      const eraAmmo = modo === 'ammo';
      if (eraAmmo) helper.enable('physics', false);
      helper.update(salto && dt > .08 ? dt : 0);
      if (eraAmmo) {
        for (const e of entradas) aquecer(e, AQUECER_SEEK);
        helper.enable('physics', true);
      } else if (modo === 'spring') {
        for (const e of entradas) { reiniciarSpring(e); for (let i = 0; i < 8; i++) aplicarSpring(e, 1 / 30); }
      }
      return;
    }
    if (dt <= 0) return;
    const agora = performance.now();
    if (ultimoFrame) emaFrame += (Math.min(agora - ultimoFrame, 100) - emaFrame) * .05;
    ultimoFrame = agora;
    msAcumulado = 0;
    helper.update(dt);
    if (modo === 'ammo') msFisica += (msAcumulado - msFisica) * .05;
    if (modo === 'spring') for (const e of entradas) aplicarSpring(e, dt);
    // só degrada se a física é cara E o frame está perdendo o vsync
    if (modo === 'ammo' && pedido === 'auto' && ++framesMedidos >= JANELA) {
      framesMedidos = 0;
      if (msFisica > LIMITE_MS && emaFrame > 19) degradar();
    }
  }

  async function setModo(novo) {
    pedido = novo;
    if (novo === 'off') { modo = 'off'; if (ammoOk) helper.enable('physics', false); return modo; }
    if (novo === 'spring') {
      modo = 'spring'; nivel = 2;
      if (ammoOk) helper.enable('physics', false);
      for (const e of entradas) reiniciarSpring(e);
      return modo;
    }
    // ammo/auto: só liga se o ammo já foi carregado (ver cabeçalho)
    if (!ammoOk && !entradas.length) { preparada = false; return preparar(); }
    if (!ammoOk) return modo;                    // sem ammo e já adicionou: fica como está
    modo = 'ammo'; nivel = 0; framesMedidos = 0;
    for (const e of entradas) aquecer(e, AQUECER_SEEK); // reseata na pose atual
    helper.enable('physics', true);
    return modo;
  }

  const estado = () => ({ modo, pedido, nivel, ammoOk,
    msFisica: +msFisica.toFixed(2),
    bonesSpring: entradas.reduce((a, e) => a + e.spring.length, 0),
    colisores: entradas.reduce((a, e) => a + e.colisores.length, 0),
    personagens: entradas.length });

  return { preparar, adicionar, atualizar, setModo, estado };
}
