// M5 (rodada 2) — Easter egg dos memes: trio ALEATÓRIO a cada ativação/clique
// no título + retarget genérico do motion MMD pros rigs meme, "certinho":
// limites de junta, amplitude por proporção do corpo, pés no chão (queda e
// pulo proporcionais à perna + trava de chão pro centro), frente corrigida
// (giroY do catálogo) e balanço secundário procedural (orelhas/rabo/etc.).
// Extraído e melhorado da seção memes do app.js (MEMES, retarget,
// carregarMeme, aplicarMemes/ativarMemes/alternarMemes, mixersMemeAtivos).
//
// Catálogo: lê assets/memes/memes.json (boneMap/restIdentity/heightApprox;
// modelo novo lá entra no sorteio sozinho) e funde com as calibrações
// embutidas abaixo (nome, correções de braço/cotovelo, giroY, chão). Se o
// fetch falhar (ex.: pack b64 sem o json — integrador: incluir
// assets/memes/memes.json no pack/manifest), usa só o embutido e funciona.
//
// Sorteio (sortearTrio): 3 modelos distintos em ordem aleatória (Fisher-
// Yates), NUNCA repete o trio anterior — com 4+ modelos nem o mesmo conjunto
// (pelo menos um rosto novo por clique); prefere também nenhum modelo no
// mesmo slot da vez anterior. Com exatamente 3, só a ordem muda (≠ anterior).
// Com menos de 3 no catálogo, completa repetindo (não há o que sortear).
//
// Integração (coordenador; substitui a seção memes inteira do app.js e os
// campos S.memeMode/S.memeOffset/mixersMemeAtivos):
//   import { criarMemes } from './memes.js';
//   const memes = criarMemes({ scene, personagens, baixar, blobUrl, manager,
//     toast, anisotropia: ANISO, duracao: MOTION_DUR,
//     tempo: () => audio.currentTime,
//     aoTrocar: ({ ativo }) => { S.memeMode = ativo; } });
//   // título:  $('#title').onclick = () => memes.cliqueTitulo();
//   //   (7 toques pra descobrir; depois, CADA clique sorteia um trio novo)
//   // botão:   $('#btn-meme').onclick = () => memes.alternar();
//   // teclado/?meme: memes.ativar()  (sempre sorteia trio novo)
//   // loop/sincronizarPose: chamar SEMPRE (mesmo pausado, p/ a troca suave):
//   //   if (!memes.ativo) { ...helper.update... }
//   //   memes.sincronizar(t, dt, salto);
//   // câmera follow: memes.posicao(slot, _v) ?? (centro da menina)
//   // opcional após pronto: memes.precarregar() (idle, não trava a música)
// A troca nunca mexe no áudio: o trio novo só aparece quando carregado
// (cache + preload dos restantes após a 1ª ativação), já na pose do tempo
// atual da música, com um popzinho de escala. Clique rápido repetido: só o
// último sorteio vale (token de geração); falha de download mantém o trio/
// meninas atuais e avisa no toast.
//
// shortcut: limites de junta são por magnitude do ângulo (sem eixo
// anatômico) — cotovelo/joelho não invertem de propósito; se um rig novo
// dobrar pro lado errado, é calibração de eixo no catálogo, não aqui.
import * as THREE from 'three';

/* ---------- catálogo embutido (calibrações medidas no app.js) ---------- */
// mapa: bone MMD -> bone do modelo (só onde difere do nome MMD).
// braco/cotovelo: correção de repouso em graus (sinal por lado, eixo Z).
// perna: só fallback — a proporção real é medida do rig ao carregar.
export const CATALOGO_EMBUTIDO = [
  // Pikachu assado p/ repouso identidade (M3, research/memes/pikachu-params.md):
  // frente -Z -> giroY pi + espelho de quaternion; sem delta.
  { id: 'pikachu', nome: 'Pikachu', file: 'assets/memes/pikachu.glb', altura: 1.50,
    delta: false, espelho: true, giroY: Math.PI, perna: 3.0, chao: 0.27, balanco: true,
    mapa: { 'センター': 'Origin', '下半身': 'Hips', '上半身': 'Spine1', '上半身2': 'Spine2',
      '頭': 'Head', '左肩': 'LShoulder', '左腕': 'LArm', '左ひじ': 'LForeArm', '左手首': 'LHand',
      '右肩': 'RShoulder', '右腕': 'RArm', '右ひじ': 'RForeArm', '右手首': 'RHand',
      '左足': 'LThigh', '左ひざ': 'LLeg', '左足首': 'LFoot', '左つま先': 'LToe',
      '右足': 'RThigh', '右ひざ': 'RLeg', '右足首': 'RFoot', '右つま先': 'RToe' },
    // correções de pose neutra (quat xyzw): braços ~40° abaixo da horizontal,
    // cotovelos/pernas endireitados simétricos, tronco ereto (M3)
    correcoes: {
      LArm: [-0.13763, -0.170716, -0.06567, 0.973448], RArm: [0.01923, -0.030278, -0.091424, 0.995166],
      LForeArm: [0.016584, 0.277344, 0.591285, 0.757091], RForeArm: [0.010191, -0.303918, -0.668464, 0.678739],
      LThigh: [0.870887, 0.117048, -0.069893, 0.472197], RThigh: [0.462934, -0.061228, 0.045165, 0.883121],
      LLeg: [-0.446386, -0.040285, 0.104271, 0.887831], RLeg: [-0.515202, 0.04735, -0.141502, 0.84398],
      LFoot: [-0.349977, -0.187281, -0.040722, 0.916943], RFoot: [0.004344, 0.097796, 0.031112, 0.994711],
      Spine2: [-0.165085, -0.007005, 0.016524, 0.986116] },
    fatores: { Head: 0.65, Spine2: 0.9, LShoulder: 0.8, RShoulder: 0.8, LArm: 0.95, RArm: 0.95,
      LForeArm: 0.85, RForeArm: 0.85, LHand: 0.7, RHand: 0.7, LThigh: 0.8, RThigh: 0.8,
      LLeg: 0.85, RLeg: 0.85, LFoot: 0.7, RFoot: 0.7, LToe: 0.7, RToe: 0.7 },
    fatorPitch: { Spine1: 0.75, Spine2: 0.8 }, // só pitch/roll; yaw integral
    limites: { Head: 45, LForeArm: 125, RForeArm: 125, LThigh: 75, RThigh: 75 } },
  { id: 'tung', nome: 'Tung Tung Tung Sahur', file: 'assets/memes/tung-tung-tung-sahur.glb',
    altura: 1.7, perna: 5.3, braco: 0, cotovelo: 0, zOff: 0, chao: 0.04 },
  { id: 'spongebob', nome: 'Bob Esponja', file: 'assets/memes/spongebob.glb',
    altura: 1.5, perna: 3.7, braco: 0, cotovelo: 0 },
  { id: 'penguin', nome: 'Pinguim', file: 'assets/memes/penguin.glb',
    altura: 1.3, perna: 1.5, cotovelo: 13, flap: 0.12 },
  { id: 'homer', nome: 'Homer Simpson', file: 'assets/memes/homer.glb',
    altura: 1.8, perna: 6.6, braco: 0, cotovelo: 0, chao: 0 },
  { id: 'cj', nome: 'CJ', file: 'assets/memes/cj.glb',
    altura: 1.85, perna: 8.5, braco: 0, cotovelo: 0, chao: 0 },
  { id: 'patrick', nome: 'Patrick Estrela', file: 'assets/memes/patrick.glb',
    altura: 1.4, perna: 2.6, braco: 0, cotovelo: 0, chao: 0 },
];

// Aliases genéricos p/ rig novo sem mapa (nome MMD -> nomes comuns).
const ALIASES = {
  'センター': ['Origin', 'Root', 'root', 'Hips'], '下半身': ['Hips', 'hips', 'mixamorig:Hips'],
  '上半身': ['Spine', 'Spine1', 'mixamorig:Spine'], '上半身2': ['Spine2', 'Chest', 'mixamorig:Spine1'],
  '首': ['Neck', 'mixamorig:Neck'], '頭': ['Head', 'mixamorig:Head'],
  '左肩': ['LShoulder', 'LeftShoulder', 'mixamorig:LeftShoulder'],
  '左腕': ['LArm', 'LeftArm', 'mixamorig:LeftArm'],
  '左ひじ': ['LForeArm', 'LeftForeArm', 'mixamorig:LeftForeArm'],
  '左手首': ['LHand', 'LeftHand', 'mixamorig:LeftHand'],
  '右肩': ['RShoulder', 'RightShoulder', 'mixamorig:RightShoulder'],
  '右腕': ['RArm', 'RightArm', 'mixamorig:RightArm'],
  '右ひじ': ['RForeArm', 'RightForeArm', 'mixamorig:RightForeArm'],
  '右手首': ['RHand', 'RightHand', 'mixamorig:RightHand'],
  '左足': ['LThigh', 'LeftUpLeg', 'mixamorig:LeftUpLeg'],
  '左ひざ': ['LLeg', 'LeftLeg', 'mixamorig:LeftLeg'],
  '左足首': ['LFoot', 'LeftFoot', 'mixamorig:LeftFoot'],
  '左つま先': ['LToe', 'LeftToeBase', 'mixamorig:LeftToeBase'],
  '右足': ['RThigh', 'RightUpLeg', 'mixamorig:RightUpLeg'],
  '右ひざ': ['RLeg', 'RightLeg', 'mixamorig:RightLeg'],
  '右足首': ['RFoot', 'RightFoot', 'mixamorig:RightFoot'],
  '右つま先': ['RToe', 'RightToeBase', 'mixamorig:RightToeBase'],
};

// Limite de junta (graus, magnitude) e prioridade quando dois bones MMD
// caem no mesmo bone do modelo (o primeiro da lista fica com o track).
const LIMITES = [
  [/^センター$/, 1e9], [/^下半身$/, 100], [/^上半身2?$/, 60], [/^首$/, 55], [/^頭$/, 70],
  [/肩$/, 50], [/腕$/, 165], [/ひじ$/, 150], [/手首$/, 85],
  [/足$/, 135], [/ひざ$/, 145], [/足首$/, 65], [/つま先$/, 70],
];
const limiteDe = nome => (LIMITES.find(([re]) => re.test(nome)) || [0, 120])[1];
const ORDEM = ['センター', '下半身', '上半身', '上半身2', '首', '頭',
  '左肩', '左腕', '左ひじ', '左手首', '右肩', '右腕', '右ひじ', '右手首',
  '左足', '左ひざ', '左足首', '左つま先', '右足', '右ひざ', '右足首', '右つま先'];
// Referências MMD na escala do palco (altura ~17): perna medida no app.js.
const REF = { perna: 10.2, braco: 6.0, tronco: 5.5, cabecaFrac: 0.15 };
const SECUNDARIO_RE = /ear|tail|feeler|antenna|hair|flipper|nadadeira|wing|asa|orelha|rabo/i;
const clamp = THREE.MathUtils.clamp;

/* ---------- sorteio (puro, testável) ---------- */
export function sortearTrio(ids, anterior = null, rng = Math.random) {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return [];
  const embaralhar = a => { a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a; };
  if (unicos.length < 3) { // sem escolha: completa repetindo, ordem sorteada
    const base = embaralhar(unicos);
    return [0, 1, 2].map(i => base[i % base.length]);
  }
  const conjuntoAnt = anterior ? new Set(anterior) : null;
  let melhor = null, melhorCoincidencias = 9;
  for (let tentativa = 0; tentativa < 40; tentativa++) {
    const trio = embaralhar(unicos).slice(0, 3);
    if (anterior && trio.every((id, i) => id === anterior[i])) continue; // mesmo trio
    // 4+ modelos: nem o mesmo conjunto — pelo menos um rosto novo.
    if (unicos.length > 3 && conjuntoAnt && trio.every(id => conjuntoAnt.has(id))) continue;
    const coincidencias = anterior ? trio.filter((id, i) => id === anterior[i]).length : 0;
    if (coincidencias < melhorCoincidencias) { melhor = trio; melhorCoincidencias = coincidencias; }
    if (!coincidencias) break; // perfeito: ninguém repete de slot
  }
  // 40 tentativas sem candidato válido é praticamente impossível (só com
  // rng viciado); o fallback gira o anterior pra nunca repetir igual.
  return melhor || (anterior ? [anterior[1], anterior[2], anterior[0]] : embaralhar(unicos).slice(0, 3));
}

export function testarSorteio() { // self-check rápido (console/dev)
  const ids = ['pikachu', 'tung', 'spongebob', 'penguin'];
  let ant = null;
  for (let i = 0; i < 2000; i++) {
    const trio = sortearTrio(ids, ant);
    console.assert(trio.length === 3 && new Set(trio).size === 3, 'trio distinto', trio);
    if (ant) console.assert(!trio.every(id => ant.includes(id)), 'conjunto novo', trio, ant);
    ant = trio;
  }
  console.assert(sortearTrio(['a', 'b', 'c'], ['a', 'b', 'c']).join() !== 'a,b,c', 'ordem muda');
  return true;
}

/* ---------- catálogo: memes.json fundido com o embutido ---------- */
function normalizarCatalogo(json) {
  const porArquivo = new Map(CATALOGO_EMBUTIDO.map(m => [m.file.split('/').pop(), { ...m }]));
  for (const bruto of json?.models || []) {
    const arquivo = (bruto.file || '').split('/').pop();
    if (!arquivo) continue;
    const base = porArquivo.get(arquivo) || { id: bruto.id || arquivo.replace(/\.glb$/i, ''),
      nome: bruto.id || arquivo, file: 'assets/memes/' + arquivo };
    if (bruto.heightApprox && !base.altura) base.altura = bruto.heightApprox;
    if (bruto.restIdentity === false && base.delta === undefined) base.delta = true;
    if (bruto.boneMap && typeof bruto.boneMap === 'object') {
      // json é modelo->MMD; inverte (null = secundário/sem track).
      const mapa = {}, secundarios = [];
      for (const [osso, mmd] of Object.entries(bruto.boneMap)) {
        if (!mmd) { secundarios.push(osso); continue; }
        if (!(mmd in mapa)) mapa[mmd] = osso;
      }
      base.mapaJson = mapa;
      if (secundarios.length) base.secundarios = secundarios;
    }
    porArquivo.set(arquivo, base);
  }
  return [...porArquivo.values()];
}

/* ---------- retarget genérico ---------- */
const interpolantes = new WeakMap();
const amostrar = (track, t) => {
  if (!interpolantes.has(track)) interpolantes.set(track, track.createInterpolant());
  return interpolantes.get(track).evaluate(t);
};
const ossosDe = grupo => { const o = {};
  grupo.traverse(n => { if (n.isBone) o[n.name] = n; }); return o; };
// Destino de um bone MMD neste rig: calibração embutida > memes.json >
// mesmo nome > alias comum. Só vale se o bone existir no modelo.
function destinoDe(meme, ossos, nomeMMD) {
  for (const nome of [meme.mapa?.[nomeMMD], meme.mapaJson?.[nomeMMD], nomeMMD,
                      ...(ALIASES[nomeMMD] || [])])
    if (nome && ossos[nome]) return nome;
  return null;
}

// Proporções medidas do rig em repouso (unidades do palco, já escalado).
export function medirProporcoes(meme, grupo) {
  const ossos = ossosDe(grupo);
  grupo.updateWorldMatrix(true, true);
  const pos = nomeMMD => { const n = destinoDe(meme, ossos, nomeMMD);
    return n ? ossos[n].getWorldPosition(new THREE.Vector3()) : null; };
  const cadeia = nomes => { const ps = nomes.map(pos);
    if (ps.some(p => !p)) return null;
    return ps.slice(1).reduce((s, p, i) => s + p.distanceTo(ps[i]), 0); };
  const media = (a, b, fallback) => a && b ? (a + b) / 2 : (a || b || fallback);
  const perna = media(cadeia(['左足', '左ひざ', '左足首']),
                      cadeia(['右足', '右ひざ', '右足首']), meme.perna || REF.perna);
  const braco = media(cadeia(['左腕', '左ひじ', '左手首']),
                      cadeia(['右腕', '右ひじ', '右手首']), REF.braco);
  const tronco = cadeia(['下半身', '上半身', '上半身2', '首', '頭']) || REF.tronco;
  const centro = pos('センター'), cabeca = pos('頭');
  const caixa = new THREE.Box3().setFromObject(grupo);
  const altura = Math.max(1e-3, caixa.max.y - caixa.min.y);
  const cabecaFrac = cabeca ? clamp((caixa.max.y - cabeca.y) / altura, .05, .6) : REF.cabecaFrac;
  const amp = meme.amplitude || {};
  return {
    perna, braco, tronco, centroY: centro ? centro.y : altura / 2, caixa,
    // perna do catálogo (se houver) manda na queda/pulo — Pikachu: 3.0
    // absorve melhor que os ~3.7 medidos; nos outros ≈ medido.
    fatorQueda: clamp((meme.perna ?? perna) / REF.perna, .12, 1),
    fatorPulo: clamp(Math.sqrt((meme.perna ?? perna) / REF.perna), .45, 1),
    amplitude: {
      braco: amp.braco ?? clamp(.72 + .28 * braco / REF.braco, .68, 1.05),
      cotovelo: amp.cotovelo ?? clamp(.68 + .28 * braco / REF.braco, .64, 1),
      perna: amp.perna ?? clamp(.78 + .22 * perna / REF.perna, .72, 1),
      joelho: amp.joelho ?? clamp(.72 + .22 * perna / REF.perna, .66, .98),
      tronco: amp.tronco ?? clamp(.82 + .18 * tronco / REF.tronco, .8, 1),
      cabeca: amp.cabeca ?? clamp(Math.sqrt(REF.cabecaFrac / cabecaFrac), .78, 1),
      padrao: amp.padrao ?? .95,
    },
  };
}
const amplitudeDe = (nomeMMD, amp) =>
  nomeMMD === 'センター' ? 1
  : /ひじ$/.test(nomeMMD) ? amp.cotovelo
  : /腕$|肩$|手首$/.test(nomeMMD) ? amp.braco
  : /ひざ$/.test(nomeMMD) ? amp.joelho
  : /足$|足首$|つま先$/.test(nomeMMD) ? amp.perna
  : /上半身2?$|^下半身$/.test(nomeMMD) ? amp.tronco
  : /^首$|^頭$/.test(nomeMMD) ? amp.cabeca : amp.padrao;

// Escala o ângulo de q (slerp pra identidade) e aplica o limite da junta.
const IDENT = new THREE.Quaternion();
function limitar(q, fator, limiteGraus) {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const angulo = 2 * Math.acos(clamp(q.w, -1, 1));
  let f = fator;
  const limite = THREE.MathUtils.degToRad(limiteGraus);
  if (angulo > limite) f = Math.min(f, limite / angulo);
  if (f < 1) q.slerp(IDENT, 1 - f);
  return q.normalize();
}

// clip MMD da menina do slot -> clip novo pros bones do meme.
// personagem: { clip, centroBase, mesh? } (mesh dá as bases de repouso de
// グルーブ/腰/下半身 pra dobrar a posição deles no centro).
// repouso/prop: capturados na carga do modelo (grupo ainda em repouso) —
// sem eles, assume que o grupo está em repouso agora; montar clip com o
// modelo já dançando mediria proporção/repouso da pose, não do rig.
export function retargetClip(clip, meme, grupo, personagem,
  { duracao = 173.2, repouso = null, prop = null } = {}) {
  const ossos = ossosDe(grupo);
  prop ??= medirProporcoes(meme, grupo);
  const porNome = {};
  for (const tr of clip.tracks) {
    const m = tr.name.match(/\.bones\[(.+)\]\.(quaternion|position)/);
    if (m) (porNome[m[1]] ??= {})[m[2]] = tr;
  }
  const tracks = [], usados = new Set();
  const centroNome = destinoDe(meme, ossos, 'センター')
    || Object.values(ossos).find(o => !o.parent?.isBone)?.name;
  const centro = centroNome && ossos[centroNome];

  /* posição do centro: 全ての親+センター+グルーブ+腰+下半身 dobrados,
     queda/pulo proporcionais à perna, trava pra não afundar no chão */
  const esqueleto = personagem.mesh?.skeleton;
  const baseDe = nome => nome === 'センター' ? personagem.centroBase
    : nome === '全ての親' ? new THREE.Vector3()
    : esqueleto?.getBoneByName(nome)?.position || null;
  const dobrasPos = ['全ての親', 'センター', 'グルーブ', '腰', '下半身']
    .filter(n => porNome[n]?.position && baseDe(n))
    .map(n => ({ track: porNome[n].position, base: baseDe(n) }));
  const deltaCentro = (t, alvo) => { alvo.set(0, 0, 0);
    for (const { track, base } of dobrasPos) {
      const p = amostrar(track, t);
      alvo.x += p[0] - base.x; alvo.y += p[1] - base.y; alvo.z += p[2] - base.z;
    } return alvo; };
  if (centro && porNome['センター']?.position) {
    const tr = porNome['センター'].position;
    grupo.updateWorldMatrix(true, true);
    const invLinear = new THREE.Matrix3().setFromMatrix4(
      new THREE.Matrix4().copy(centro.parent.matrixWorld).invert());
    const dyMin = -(prop.centroY - prop.perna * .82); // quadril não passa do chão
    const valores = new Float32Array(tr.values.length), d = new THREE.Vector3();
    const baseCentro = repouso?.[centroNome]?.pos || centro.position;
    for (let i = 0; i < tr.times.length; i++) {
      deltaCentro(tr.times[i], d);
      d.y = Math.max(d.y < 0 ? d.y * prop.fatorQueda : d.y * prop.fatorPulo, dyMin);
      d.applyMatrix3(invLinear);
      valores.set([baseCentro.x + d.x, baseCentro.y + d.y, baseCentro.z + d.z], i * 3);
    }
    tracks.push(new THREE.VectorKeyframeTrack(centroNome + '.position', tr.times, valores));
    usados.add(centroNome + '.position');
  }

  /* rotações: dobra pai/filho que falta no rig, amplitude por proporção,
     limite de junta, correção de repouso, delta do repouso, frente */
  const temOsso = nomeMMD => !!destinoDe(meme, ossos, nomeMMD);
  const dobrasRot = nomeMMD => // [track, 'pre'|'pos'] na ordem de composição
    nomeMMD === 'センター' ? [['全ての親', 'pre'], ['グルーブ', 'pos'], ['腰', 'pos']]
    : nomeMMD === '上半身' ? [['上半身1', 'pos']]
    : nomeMMD === '頭' && !temOsso('首') ? [['首', 'pre']] : [];
  const nomes = Object.keys(porNome).sort((a, b) =>
    (ORDEM.indexOf(a) + 99 * (ORDEM.indexOf(a) < 0)) - (ORDEM.indexOf(b) + 99 * (ORDEM.indexOf(b) < 0)));
  for (const nomeMMD of nomes) {
    const tr = porNome[nomeMMD].quaternion;
    if (!tr) continue;
    const nomeDestino = nomeMMD === 'センター' ? centroNome : destinoDe(meme, ossos, nomeMMD);
    const osso = nomeDestino && ossos[nomeDestino];
    if (!osso || usados.has(nomeDestino + '.quaternion')) continue;
    usados.add(nomeDestino + '.quaternion');
    const valores = new Float32Array(tr.values);
    const extras = dobrasRot(nomeMMD)
      .filter(([n]) => porNome[n]?.quaternion && n !== nomeMMD)
      .map(([n, lado]) => ({ track: porNome[n].quaternion, lado }));
    const sinal = nomeMMD.startsWith('左') ? 1 : -1;
    const graus = nomeMMD.endsWith('腕') ? (meme.braco || 0) * sinal
      : nomeMMD.endsWith('ひじ') ? (meme.cotovelo || 0) * sinal : 0;
    const qCorr = graus ? new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(graus)) : null;
    // calibração por bone do catálogo (M3) vence a amplitude/limite genéricos
    const fator = meme.fatores?.[nomeDestino] ?? amplitudeDe(nomeMMD, prop.amplitude);
    const limite = meme.limites?.[nomeDestino] ?? limiteDe(nomeMMD);
    const fPitch = meme.fatorPitch?.[nomeDestino];
    const corr = meme.correcoes?.[nomeDestino]
      ? new THREE.Quaternion().fromArray(meme.correcoes[nomeDestino]) : null;
    const corrPaiInv = meme.correcoes?.[osso.parent?.name]
      ? new THREE.Quaternion().fromArray(meme.correcoes[osso.parent.name]).invert() : null;
    const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), euler = new THREE.Euler();
    for (let i = 0; i < tr.times.length; i++) {
      q.fromArray(valores, i * 4);
      for (const { track, lado } of extras) {
        q2.fromArray(amostrar(track, tr.times[i]));
        if (lado === 'pre') q.premultiply(q2); else q.multiply(q2);
      }
      limitar(q, fator, Infinity); // 1) fatores
      if (fPitch != null) { // 2) pitch/roll amortecidos, yaw integral
        euler.setFromQuaternion(q, 'YXZ');
        euler.x *= fPitch; euler.z *= fPitch;
        q.setFromEuler(euler);
      }
      limitar(q, 1, limite); // 3) limites
      if (qCorr) q.premultiply(qCorr);
      // correção de pose neutra sem acumular na cadeia: corrPai^-1 * q * corr
      if (corrPaiInv) q.premultiply(corrPaiInv);
      if (corr) q.multiply(corr);
      if (meme.delta) q.premultiply(repouso?.[nomeDestino]?.q || osso.quaternion);
      if (meme.espelho) q.set(-q.x, q.y, -q.z, q.w); // frente -Z (casa c/ giroY)
      if (meme.giroY && nomeMMD === 'センター')
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0), meme.giroY));
      q.toArray(valores, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(nomeDestino + '.quaternion', tr.times, valores));
  }

  /* bone com correção (ou filho de corrigido) sem track no motion: track
     constante corrPai^-1 * corr, senão a correção do pai entorta o filho */
  if (meme.correcoes) {
    const candidatos = new Set(Object.keys(meme.correcoes));
    for (const nome of Object.keys(meme.correcoes))
      for (const filho of ossos[nome]?.children || []) if (filho.isBone) candidatos.add(filho.name);
    for (const nome of candidatos) {
      const osso = ossos[nome];
      if (!osso || usados.has(nome + '.quaternion')) continue;
      const q = new THREE.Quaternion();
      if (meme.correcoes[osso.parent?.name])
        q.premultiply(new THREE.Quaternion().fromArray(meme.correcoes[osso.parent.name]).invert());
      if (meme.correcoes[nome]) q.multiply(new THREE.Quaternion().fromArray(meme.correcoes[nome]));
      if (meme.espelho) q.set(-q.x, q.y, -q.z, q.w);
      tracks.push(new THREE.QuaternionKeyframeTrack(nome + '.quaternion',
        new Float32Array([0, duracao]),
        new Float32Array([...q.toArray([]), ...q.toArray([])])));
      usados.add(nome + '.quaternion');
    }
  }

  /* balanço orelhas/rabo assado em track (M3): velocidade do centro
     (unidades MMD/s, diferença central ±0,1s), sutil — mediano ~3° */
  if (meme.balanco && dobrasPos.length) {
    const tempos = porNome['センター']?.position?.times
      || Float32Array.from({ length: Math.floor(duracao * 10) + 1 }, (_, i) => i / 10);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const velocidades = Array.from(tempos, t => {
      deltaCentro(Math.max(0, t - .1), a); deltaCentro(Math.min(duracao, t + .1), b);
      const dt = Math.min(duracao, t + .1) - Math.max(0, t - .1) || .2;
      return b.sub(a).multiplyScalar(1 / dt).clone();
    });
    const eixoX = new THREE.Vector3(1, 0, 0), eixoY = new THREE.Vector3(0, 1, 0),
          eixoZ = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    const gerar = (nome, f, montar) => {
      if (!ossos[nome] || usados.has(nome + '.quaternion')) return;
      const valores = new Float32Array(tempos.length * 4);
      velocidades.forEach((v, i) => {
        montar(v, f, q, q2);
        if (meme.espelho) q.set(-q.x, q.y, -q.z, q.w);
        q.toArray(valores, i * 4);
      });
      tracks.push(new THREE.QuaternionKeyframeTrack(nome + '.quaternion', tempos, valores));
      usados.add(nome + '.quaternion');
    };
    for (const lado of ['L', 'R']) [1, .7, .45].forEach((f, i) =>
      gerar(`${lado}Ear${i + 1}`, f, (v, f, q, q2) => q
        .setFromAxisAngle(eixoX, clamp(-.016 * v.y - .010 * v.z, -.38, .38) * f)
        .multiply(q2.setFromAxisAngle(eixoZ, clamp(.012 * v.x, -.32, .32) * f))));
    [.45, .75, 1].forEach((f, i) =>
      gerar(`Tail${i + 1}`, f, (v, f, q, q2) => q
        .setFromAxisAngle(eixoY, clamp(-.014 * v.x, -.48, .48) * f)
        .multiply(q2.setFromAxisAngle(eixoX, clamp(.014 * v.y + .008 * v.z, -.42, .42) * f))));
  }
  return new THREE.AnimationClip('meme-' + meme.id, duracao, tracks);
}

/* ---------- módulo ---------- */
export function criarMemes({ scene, personagens, baixar = null, blobUrl = null,
  manager = null, toast = () => {}, aoTrocar = () => {}, tempo = () => 0,
  duracao = 173.2, alturaAlvo = 17, anisotropia = 4,
  catalogoUrl = 'assets/memes/memes.json', catalogo = null,
  toquesDescoberta = 7, precarregarAposAtivar = true, rng = Math.random } = {}) {
  let catalogoAtual = catalogo ? normalizarCatalogo({ models: catalogo }) : CATALOGO_EMBUTIDO;
  let catalogoPromise = null, gltfLoader = null;
  const carregados = new Map(); // id -> Promise<entrada> (cache + dedupe)
  let ativo = false, jaAtivou = false, trioAtual = null, ultimoSolicitado = null;
  let mixersAtivos = [], entradasAtivas = [], geracao = 0, ultimoT = -1;
  let toques = 0, toqueTimer = null, transicao = null;

  async function carregarCatalogo() {
    if (catalogo) return catalogoAtual;
    catalogoPromise ??= (async () => {
      try { // manifesto/pack primeiro, fetch direto depois, embutido por fim
        let json = null;
        if (baixar) try {
          json = JSON.parse(new TextDecoder().decode(await baixar(catalogoUrl)));
        } catch { /* fora do manifesto: tenta o fetch */ }
        if (!json) {
          const r = await fetch(catalogoUrl);
          if (!r.ok) throw new Error('memes.json ' + r.status);
          json = await r.json();
        }
        catalogoAtual = normalizarCatalogo(json);
      } catch { /* fica o embutido */ }
      return catalogoAtual;
    })();
    return catalogoPromise;
  }

  async function loader() {
    if (!gltfLoader) {
      const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js')]);
      gltfLoader = new GLTFLoader(manager || undefined);
      const draco = new DRACOLoader(manager || undefined);
      draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/libs/draco/gltf/');
      gltfLoader.setDRACOLoader(draco);
    }
    return gltfLoader;
  }

  function carregar(meme) {
    if (!carregados.has(meme.id)) {
      const promessa = (async () => {
        let url;
        if (baixar && blobUrl) { await baixar(meme.file); url = blobUrl(meme.file); }
        else url = meme.file;
        const gltf = await new Promise((res, rej) =>
          loader().then(l => l.load(url, res, undefined, rej), rej));
        const grupo = new THREE.Group();
        grupo.add(gltf.scene);
        if (meme.zOff) gltf.scene.position.z = meme.zOff;
        if (meme.xOff) gltf.scene.position.x = meme.xOff;
        // escala pra altura alvo (catálogo) ou medida da caixa do modelo
        let escala = meme.altura ? alturaAlvo / meme.altura : 1;
        grupo.scale.setScalar(escala);
        grupo.updateWorldMatrix(true, true);
        let caixa = new THREE.Box3().setFromObject(grupo);
        if (!meme.altura) {
          escala = alturaAlvo / Math.max(1e-3, caixa.max.y - caixa.min.y);
          grupo.scale.setScalar(escala);
          grupo.updateWorldMatrix(true, true);
          caixa = new THREE.Box3().setFromObject(grupo);
        }
        // pés no chão: calibração do catálogo ou fundo da caixa em repouso
        grupo.position.y = meme.chao != null ? meme.chao * escala : -caixa.min.y;
        grupo.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false;
          for (const m of [].concat(o.material ?? []))
            if (m.map) { m.map.anisotropy = anisotropia; m.map.needsUpdate = true; } } });
        // delta automático: rig com repouso não-identidade pede delta
        const ossos = ossosDe(grupo);
        if (meme.delta === undefined)
          meme.delta = Object.values(ossos).some(o =>
            2 * Math.acos(clamp(Math.abs(o.quaternion.w), 0, 1)) > .02);
        // secundários: catálogo/json (null) ou nome conhecido, fora do retarget
        const destinos = new Set(ORDEM.map(n => destinoDe(meme, ossos, n)).filter(Boolean));
        const secundarios = Object.values(ossos)
          .filter(o => !destinos.has(o.name)
            && !(meme.balanco && /Ear\d$|Tail\d$/.test(o.name)) // já vem em track
            && (meme.secundarios?.includes(o.name) || SECUNDARIO_RE.test(o.name)))
          .map(o => ({ osso: o, repouso: o.quaternion.clone(),
            profundidade: 1 + (parseInt(o.name.match(/(\d+)$/)?.[1] || '1', 10) - 1) * .45,
            fase: [...o.name].reduce((s, c) => s + c.charCodeAt(0), 0) % 6.28,
            ang: 0, vel: 0 }));
        const flap = meme.flap ? ['左腕', '右腕']
          .map(n => destinoDe(meme, ossos, n)).filter(Boolean)
          .map((n, i) => ({ osso: ossos[n], sinal: i ? -1 : 1 })) : [];
        grupo.visible = false;
        scene.add(grupo);
        // repouso + proporções capturados AGORA (antes de qualquer mixer):
        // clips de outros slots montados depois reusam isto, não a pose atual
        const repouso = Object.fromEntries(Object.values(ossos).map(o =>
          [o.name, { q: o.quaternion.clone(), pos: o.position.clone() }]));
        const centroNome = destinoDe(meme, ossos, 'センター');
        return { meme, grupo, escala, baseY: grupo.position.y,
          mixers: new Map(), secundarios, flap, repouso,
          prop: medirProporcoes(meme, grupo),
          centroOsso: centroNome ? ossos[centroNome] : null,
          velY: 0, centroYAnt: null };
      })();
      promessa.catch(() => carregados.delete(meme.id)); // falha não envenena o cache
      carregados.set(meme.id, promessa);
    }
    return carregados.get(meme.id);
  }

  function mixerPara(entrada, slot) {
    if (!entrada.mixers.has(slot)) {
      entrada.grupo.scale.setScalar(entrada.escala); // retarget na escala base
      const mixer = new THREE.AnimationMixer(entrada.grupo);
      const acao = mixer.clipAction(
        retargetClip(personagens[slot].clip, entrada.meme, entrada.grupo,
                     personagens[slot],
                     { duracao, repouso: entrada.repouso, prop: entrada.prop }));
      acao.setLoop(THREE.LoopOnce); acao.clampWhenFinished = true; acao.play();
      entrada.mixers.set(slot, mixer);
    }
    return entrada.mixers.get(slot);
  }

  const nomesDe = trio => trio.map(id =>
    catalogoAtual.find(m => m.id === id)?.nome || id);

  async function ativar() {
    const minhaGeracao = ++geracao;
    const lista = await carregarCatalogo();
    const trio = sortearTrio(lista.map(m => m.id), ultimoSolicitado || trioAtual, rng);
    ultimoSolicitado = trio;
    const memes = trio.map(id => lista.find(m => m.id === id));
    if (memes.some(m => !carregados.has(m.id)))
      toast('Chamando ' + nomesDe(trio).join(' · ') + '…');
    let entradas;
    try {
      entradas = await Promise.all(memes.map(carregar)); // paralelo, sem travar a música
      entradas.forEach((e, slot) => mixerPara(e, slot));
    } catch (err) {
      if (minhaGeracao === geracao) toast('Os convidados não conseguiram chegar');
      console.error('[memes]', err);
      return null; // mantém trio/meninas atuais
    }
    if (minhaGeracao !== geracao) return null; // clique mais novo já pediu outro trio
    // só esconde quem NÃO entrou: o .then roda como microtask, depois do
    // visible=true síncrono abaixo — sem o filtro, apagava o trio ativo
    for (const p of carregados.values())
      p.then(e => { if (!entradas.includes(e)) e.grupo.visible = false; }, () => {});
    entradasAtivas = entradas;
    mixersAtivos = entradas.map((e, slot) => mixerPara(e, slot));
    trioAtual = trio; ativo = true; jaAtivou = true; ultimoT = -1;
    entradas.forEach(e => { e.velY = 0; e.centroYAnt = null; });
    const t = clamp(tempo(), 0, duracao - .001);
    mixersAtivos.forEach(m => m.setTime(t)); // já nasce na pose da música
    entradas.forEach(e => { e.grupo.visible = true; });
    personagens.forEach(p => { if (p.mesh) p.mesh.visible = false; });
    transicao = { inicio: performance.now(), entradas }; // popzinho de entrada
    aoTrocar({ ativo, trio: [...trio], nomes: nomesDe(trio) });
    toast('Convidados: ' + nomesDe(trio).join(' · '));
    if (precarregarAposAtivar) precarregar(); // resto em idle: próximo clique instantâneo
    return nomesDe(trio);
  }

  function desativar() {
    geracao++; // cancela ativação em voo
    ativo = false; mixersAtivos = []; entradasAtivas = []; transicao = null;
    for (const p of carregados.values()) p.then(e => { e.grupo.visible = false; }, () => {});
    personagens.forEach(p => { if (p.mesh) p.mesh.visible = true; });
    ultimoT = -1;
    aoTrocar({ ativo, trio: trioAtual ? [...trioAtual] : null, nomes: [] });
    toast('Miku, Teto e Neru de volta!');
  }

  const alternar = () => ativo ? (desativar(), null) : ativar();

  // Título: N toques pra descobrir o easter egg; descoberto, CADA clique
  // sorteia um trio novo (pedido do bx), mesmo já estando em modo meme.
  function cliqueTitulo() {
    if (jaAtivou) return ativar();
    clearTimeout(toqueTimer);
    toqueTimer = setTimeout(() => { toques = 0; }, 2500);
    if (++toques >= toquesDescoberta) { toques = 0; return ativar(); }
    return null;
  }

  // Carrega o catálogo todo + monta os clips dos 3 slots em idle, um por
  // vez com respiro entre eles — nunca compete com a música/render.
  let precarregando = null;
  function precarregar() {
    precarregando ??= (async () => {
      const lista = await carregarCatalogo();
      const ocioso = () => new Promise(res =>
        globalThis.requestIdleCallback ? requestIdleCallback(res, { timeout: 2000 })
                                       : setTimeout(res, 50));
      for (const meme of lista) {
        await ocioso();
        try {
          const entrada = await carregar(meme);
          for (let slot = 0; slot < 3; slot++) { await ocioso(); mixerPara(entrada, slot); }
        } catch { /* preload é bônus; o clique tenta de novo */ }
      }
    })();
    return precarregando;
  }

  const _q = new THREE.Quaternion(), _eixoX = new THREE.Vector3(1, 0, 0),
        _eixoZ = new THREE.Vector3(0, 0, 1), _v = new THREE.Vector3();
  function sincronizar(t, dt = 0, salto = false) {
    if (!ativo) return;
    t = clamp(t, 0, duracao - .001);
    const mudou = t !== ultimoT;
    if (mudou) {
      for (const m of mixersAtivos) (salto || dt <= 0) ? m.setTime(t) : m.update(dt);
      // velocidade vertical do centro de cada um (pulo/queda) -> secundário
      for (const e of entradasAtivas) {
        if (!e.centroOsso) continue;
        e.centroOsso.getWorldPosition(_v);
        if (e.centroYAnt != null && dt > 0 && !salto)
          e.velY += ((_v.y - e.centroYAnt) / dt - e.velY) * .25;
        if (salto) e.velY = 0;
        e.centroYAnt = _v.y;
      }
      ultimoT = t;
    }
    // balanço secundário: mola subamortecida atrás do movimento do corpo
    const dtReal = clamp(dt, 0, .05);
    for (const entrada of entradasAtivas) {
      for (const s of entrada.secundarios) {
        if (salto) { s.ang = 0; s.vel = 0; }
        const alvo = clamp(-entrada.velY * .045, -.55, .55)
          + Math.sin(t * 9.42 + s.fase) * .07 * (1 + Math.min(2, Math.abs(entrada.velY) * .15));
        if (dtReal > 0) { // mola: rigidez 90, amortecimento 9 (quica um pouco)
          s.vel += ((alvo - s.ang) * 90 - s.vel * 9) * dtReal;
          s.ang += s.vel * dtReal;
        } else s.ang = alvo;
        const a = s.ang * s.profundidade;
        s.osso.quaternion.copy(s.repouso)
          .multiply(_q.setFromAxisAngle(_eixoX, a))
          .multiply(_q.setFromAxisAngle(_eixoZ, a * .55));
      }
      // nadadeira: bate junto com o pulo; só quando o mixer acabou de posar
      // (senão acumularia a cada frame com a música pausada)
      if (mudou) for (const f of entrada.flap) {
        const a = clamp(entrada.velY * .05, -1, 1) * entrada.meme.flap * f.sinal;
        f.osso.quaternion.premultiply(_q.setFromAxisAngle(_eixoZ, a));
      }
    }
    // troca suave: pop de escala + saltinho, ~220ms, mesmo com a música pausada
    if (transicao) {
      const k = clamp((performance.now() - transicao.inicio) / 220, 0, 1);
      const ease = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2); // easeOutBack
      for (const e of transicao.entradas) {
        e.grupo.scale.setScalar(e.escala * (.93 + .07 * ease));
        e.grupo.position.y = e.baseY + Math.sin(k * Math.PI) * .55;
      }
      if (k >= 1) {
        for (const e of transicao.entradas) {
          e.grupo.scale.setScalar(e.escala); e.grupo.position.y = e.baseY;
        }
        transicao = null;
      }
    }
  }

  function posicao(slot, alvo = new THREE.Vector3()) {
    const entrada = ativo && entradasAtivas[slot];
    if (!entrada) return null;
    entrada.grupo.getWorldPosition(alvo); alvo.y += 9;
    return alvo;
  }

  return {
    ativar, desativar, alternar, cliqueTitulo, precarregar, sincronizar, posicao,
    get ativo() { return ativo; },
    get trio() { return trioAtual ? [...trioAtual] : null; },
    get nomes() { return trioAtual ? nomesDe(trioAtual) : []; },
    get catalogo() { return catalogoAtual.map(m => ({ id: m.id, nome: m.nome, file: m.file })); },
    estado: () => ({ ativo, trio: trioAtual ? [...trioAtual] : null,
      nomes: trioAtual ? nomesDe(trioAtual) : [],
      carregados: [...carregados.keys()] }),
  };
}
