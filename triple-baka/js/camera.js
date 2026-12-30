// G5-3 — Câmera UX 3D (Modo Diretor). Substitui o bloco /* câmera */ do
// app.js (PRESETS/preset/seguir, linhas ~465-501) — ver g5-3-camera.md p/
// os trechos exatos a remover/trocar. NÃO edita app.js; integração é do
// coordenador.
//
// Ponytail: OrbitControls continua sendo o motor (orbit/pan/zoom touch já
// vêm dele: 1 dedo gira, pinça aproxima+desloca). Este módulo só adiciona
// o que falta: transição suave entre presets, seguir sem jitter e sem
// pulo, limites p/ não se perder, e sincronia de estado p/ os chips.
// Sem import do Three: opera por duck-typing nos Vector3 que o app passa
// (clone/copy/add/sub/lerp/set), então roda e é testado em Node puro.
//
// Integração (coordenador):
//   import { criarCamera, PRESETS, fovEfetivo } from './camera.js';
//   const cam = criarCamera({ camera, controls, posPersonagem,
//     aoMudar: ({ preset, follow }) => { S.follow = follow; sincronizarChipsCamera(preset, follow); } });
//   // loop(): trocar seguir(); por cam.tick(agora);  (antes de controls.update())
//   // preset(nome) do app vira cam.preset(nome); chip seguir vira cam.seguir(slot|null)
// ATENÇÃO: posPersonagem() do app devolve um Vector3 compartilhado (_v);
// o módulo sempre clona antes de guardar. Manter assim.

export const PRESETS = {
  frente: { nome: 'Frente', pos: [0, 12.5, 58], alvo: [0, 10.5, 0] }, // retrato afasta em preset()
  palco:  { nome: 'Palco', pos: [40, 24, 50], alvo: [0, 10, 0] },
  alto:   { nome: 'Alto', pos: [0, 74, 42], alvo: [0, 6, 0] },
  miku:   { nome: 'Close Miku', slot: 0 },
  teto:   { nome: 'Close Teto', slot: 1 },
  neru:   { nome: 'Close Neru', slot: 2 },
};
// offset do close em relação ao centro da personagem (o mesmo do app atual:
// ~20,4 de distância, câmera perto da altura da cabeça, 3/4 de frente)
export const CLOSE_OFFSET = [7, 3.5, 19];

export const easeInOutCubic = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
// interpola ângulo pelo caminho curto (evita girar 350° p/ andar 10°)
export const lerpAngulo = (a, b, k) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};
// FOV vertical real: em pé o app abre o ângulo p/ as três caberem na largura.
// Mesma fórmula do resize() atual, extraída p/ o slider poder MOSTRAR o
// valor efetivo em vez de mentir (42° no slider = ~68° reais em 360×780).
export const fovEfetivo = (fov, aspect) =>
  aspect < 1 ? Math.min(78, fov / Math.max(aspect, .58) * .94) : fov;
// persistência do FOV (mesmo padrão do tb-transporte do G5-1)
export const lerFovSalvo = (storage = globalThis.localStorage) => {
  try {
    const v = JSON.parse(storage?.getItem('tb-camera') || '{}').fov;
    return v >= 22 && v <= 68 ? v : null;
  } catch { return null; }
};
export const salvarFov = (fov, storage = globalThis.localStorage) => {
  try { storage?.setItem('tb-camera', JSON.stringify({ fov })); } catch { /* sem storage, sem drama */ }
};

// caixa onde o alvo (pan) pode ir: palco tem raio 60, parede LED r=78,
// personagens em x≈-17..16. Fora disso é se perder, não dirigir.
const ALVO_MIN = [-45, 2, -30], ALVO_MAX = [45, 35, 45];
const CHAO_Y = 1.2;          // câmera nunca abaixo do piso do palco
const TAU_SEGUIR = .09;      // s; amortece o quique da dança sem atrasar o deslocamento
const PULO_SEGUIR = 30;      // seek/troca de meme: encosta de uma vez, não desliza o palco todo

export function criarCamera({ camera, controls, posPersonagem, aoMudar = () => {},
  reduzido = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  toque = () => globalThis.matchMedia?.('(pointer: coarse)').matches }) {
  const v3 = (x, y, z) => camera.position.clone().set(x, y, z);
  const deArray = a => v3(a[0], a[1], a[2]);

  /* limites e tato do OrbitControls (defaults dele p/ gestos ficam:
     touches ONE=ROTATE, TWO=DOLLY_PAN; mouse esq gira, dir desloca) */
  controls.enableDamping = true;
  controls.dampingFactor = .07;
  controls.minDistance = 7;              // close de rosto sem entrar no modelo (era 6)
  controls.maxDistance = 120;            // era 170: além disso é névoa (fog 120-260) e fora da parede LED
  controls.minPolarAngle = .12;          // não passa pelo polo (flip)
  controls.maxPolarAngle = Math.PI * .52; // era .55π: com alvo baixo a câmera ia p/ baixo do palco
  controls.enablePan = true;
  controls.screenSpacePanning = true;    // 2 dedos p/ cima sobe o enquadramento (não desliza no chão)
  controls.rotateSpeed = toque() ? .7 : 1; // swipe de 360px num celular de 780px girava ~166°
  controls.zoomSpeed = .9;
  controls.panSpeed = .8;

  let presetAtivo = 'frente', follow = null, trans = null;
  let suave = null, suaveAnt = null, ultimoTick = null;
  const avisar = () => aoMudar({ preset: presetAtivo, follow });

  const esferico = (pos, alvo) => {
    const o = pos.clone().sub(alvo), r = Math.max(o.length(), .001);
    return { r, phi: Math.acos(Math.min(1, Math.max(-1, o.y / r))), theta: Math.atan2(o.x, o.z) };
  };
  const posDe = (alvo, s) => v3(
    alvo.x + s.r * Math.sin(s.phi) * Math.sin(s.theta),
    alvo.y + s.r * Math.cos(s.phi),
    alvo.z + s.r * Math.sin(s.phi) * Math.cos(s.theta));

  // destino ao vivo: no close/seguir a personagem continua dançando durante
  // a transição, então o fim é recalculado a cada frame (sem pulo no fim)
  function transitar(paraFn, { dur = 900, slot = null, nome = null } = {}) {
    trans = { t0: null, dur: reduzido() ? 0 : dur, slot, paraFn,
      deAlvo: controls.target.clone(), de: esferico(camera.position, controls.target) };
    presetAtivo = nome;
    if (slot === null) { follow = null; suave = suaveAnt = null; }
    avisar();
  }
  function concluirTrans() {
    const { alvo, pos } = trans.paraFn();
    controls.target.copy(alvo); camera.position.copy(pos);
    // linha de base do seguir nasce aqui (posição atual da personagem);
    // inicializar no 1º tick absorveria o 1º deslocamento e geraria drift
    if (trans.slot !== null) { follow = trans.slot; suave = alvo.clone(); suaveAnt = alvo.clone(); }
    trans = null; avisar();
  }

  function preset(nome) {
    const p = PRESETS[nome]; if (!p) return;
    if (p.slot !== undefined) {
      const off = deArray(CLOSE_OFFSET);
      transitar(() => { const alvo = posPersonagem(p.slot).clone();
        return { alvo, pos: alvo.clone().add(off) }; }, { slot: p.slot, nome });
    } else {
      transitar(() => { const pos = deArray(p.pos);
        if (nome === 'frente' && camera.aspect < 1) pos.z = camera.aspect < .6 ? 82 : 68; // retrato: trio inteiro (G4-2)
        return { alvo: deArray(p.alvo), pos }; }, { nome });
    }
  }

  // chip "Seguir": centraliza mantendo o ângulo/distância atuais e passa a
  // acompanhar. (Hoje o chip só liga a flag e a câmera PULA no frame seguinte.)
  function seguir(slot) {
    if (slot === null || slot === undefined) {
      if (trans?.slot !== null && trans) { trans = null; presetAtivo = null; } // não reengata ao concluir
      follow = null; suave = suaveAnt = null; avisar(); return;
    }
    const desloc = camera.position.clone().sub(controls.target);
    transitar(() => { const alvo = posPersonagem(slot).clone();
      return { alvo, pos: alvo.clone().add(desloc) }; }, { dur: 700, slot, nome: null });
  }

  // usuário pegou a câmera: cancela a transição onde está (sem brigar) e o
  // chip de preset apaga — ele não representa mais o enquadramento.
  // Se estava indo p/ um close, o seguir engata mesmo assim.
  controls.addEventListener?.('start', () => {
    if (trans) { if (trans.slot !== null) { follow = trans.slot;
      suave = posPersonagem(follow).clone(); suaveAnt = suave.clone(); } trans = null; }
    if (presetAtivo !== null) { presetAtivo = null; avisar(); }
  });

  function tick(agora) {
    const dt = ultimoTick === null ? 0 : Math.min((agora - ultimoTick) / 1000, .05);
    ultimoTick = agora;

    if (trans) {
      if (trans.t0 === null) trans.t0 = agora;
      const k = trans.dur === 0 ? 1 : Math.min(1, (agora - trans.t0) / trans.dur);
      if (k >= 1) concluirTrans();
      else {
        const e = easeInOutCubic(k), fim = trans.paraFn(), f = esferico(fim.pos, fim.alvo);
        const alvo = trans.deAlvo.clone().lerp(fim.alvo, e);
        controls.target.copy(alvo);
        camera.position.copy(posDe(alvo, {
          r: trans.de.r + (f.r - trans.de.r) * e,
          phi: trans.de.phi + (f.phi - trans.de.phi) * e,
          theta: lerpAngulo(trans.de.theta, f.theta, e) }));
      }
    } else if (follow !== null) {
      // acompanha o DESLOCAMENTO amortecido da personagem, não a posição
      // absoluta: o pan do diretor é preservado e o quique da dança não
      // vira tremida de câmera 1:1 (comportamento atual).
      const alvo = posPersonagem(follow).clone();
      if (!suave) { suave = alvo; suaveAnt = alvo.clone(); }
      else if (alvo.distanceTo(suave) > PULO_SEGUIR) { // seek: desloca junto de uma vez
        const d = alvo.clone().sub(suaveAnt);
        camera.position.add(d); controls.target.add(d);
        suave = alvo; suaveAnt = alvo.clone();
      }
      else {
        suave.lerp(alvo, 1 - Math.exp(-dt / TAU_SEGUIR));
        const d = suave.clone().sub(suaveAnt);
        camera.position.add(d); controls.target.add(d);
        suaveAnt = suave.clone();
      }
    }

    // guardas finais (depois de transição/seguir, antes do controls.update do app)
    const t = controls.target;
    t.set(Math.min(ALVO_MAX[0], Math.max(ALVO_MIN[0], t.x)),
          Math.min(ALVO_MAX[1], Math.max(ALVO_MIN[1], t.y)),
          Math.min(ALVO_MAX[2], Math.max(ALVO_MIN[2], t.z)));
    if (camera.position.y < CHAO_Y) camera.position.y = CHAO_Y;
  }

  return { preset, seguir, tick,
    estado: () => ({ preset: presetAtivo, follow, transitando: !!trans }) };
}
