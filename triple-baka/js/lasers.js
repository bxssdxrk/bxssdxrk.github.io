// G2-1 — Lasers de show sincronizados com a música (mapa de batidas pré-computado).
//
// Decisão ponytail (analyser x mapa): MAPA. Medido offline no áudio real
// (mp3 e opus, fluxo espectral + derivada do waveform): 180 BPM exatos,
// offset 0,085s, tempo constante a faixa toda — um AnalyserNode só
// redescobriria isso a cada frame, e createMediaElementSource é único por
// <audio>: quem o usa é o painel de LED (G2-2). Aqui zero toque no grafo de
// áudio, zero risco de silenciar a música, e seek/pausa/velocidade (0,25–2×)
// sincronizam de graça porque tudo é função pura de audio.currentTime,
// igual G2-3/G2-4/G2-5. FORCA_BEAT = força medida de cada um dos 521 beats
// (0–9, fluxo espectral + grave no instante do beat): intro (0–3s) e outro
// (164s+) vêm 0 sozinhos, breaks/drops vêm da faixa, não de chute.
//
// Integração (coordenador, ~5 linhas no app.js; NÃO editei app.js):
//   import { criarLasers } from './lasers.js';
//   const lasers = criarLasers({ qualidade: S.qualidade, cores: TEMAS.show.parede });
//   palco.add(lasers.grupo);
//   // no loop():            lasers.atualizar(audio.currentTime);
//   // em aplicarTema():     lasers.setCores(t.parede);
//   // no onchange qualidade: lasers.setQualidade(S.qualidade);
// Opcional p/ colegas: criarLasers({ aoBater: (beat, forca) => ... }) dispara
// 1x por beat tocando p/ frente (nunca em seek) — ex.: fumaca.pulso(forca)
// do G2-3 só no tempo 1 (beat % 4 === 0). atualizar() também devolve o estado.
// shortcut: emissores nas torres atuais (±46, -26) mesmo se o G2-4 trocar as
// torres por truss — se as posições mudarem lá, ajustar EMISSORES aqui.
import * as THREE from 'three';

export const BPM = 180, OFFSET = 0.085; // medidos, ver cabeçalho
const BEAT = 60 / BPM;

// Força por beat (521 beats = 0,085s..173,4s), dígito 0–9 por beat.
export const FORCA_BEAT =
  '00000000061615598786779678867596766675768786859769869686768698587665668666769685888675588677958665867787858787725877769509658794187896640886766177867776798776478676778876767685486666755776767878565566877577765677857147955477569653875785558657855487579653864685458657745477579653884996869518767785189796751887977187858766778766578776767876767785476666666777887779556566876677864668776676869777768575877797687555767766677787885675767786767897567785723675755576767576758776789685769861688177761110000000000000000000000000000';

// Estado do beat no tempo t da música. Puro, testável sem WebGL.
// compasso = agrupamento de 4 beats igual ao G2-4 (seções/drops alinham);
// o acento medido mais forte cai no beat%4==2, mas quem manda no show é a
// grade comum do grupo, não esse detalhe.
export function beatEm(t, offset = OFFSET) {
  const beatFloat = Math.max(0, (t - offset) / BEAT);
  const beat = Math.floor(beatFloat), fase = beatFloat - beat;
  const forca = (FORCA_BEAT.charCodeAt(Math.min(beat, FORCA_BEAT.length - 1)) - 48) / 9;
  return {
    beatFloat, beat, fase,
    compasso: Math.floor(beat / 4), beatNoCompasso: beat % 4,
    forca, pulso: Math.exp(-fase * 3.5), // envelope do flash do beat
  };
}

const MAX_FEIXES = 24;
const FEIXES = { baixa: 8, media: 16, alta: 24 };
const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f']; // TEMAS.show.parede
// Emissores nas torres do app.js (x=±46, z=-26, lâmpadas y=5+i*5,4), topo
// primeiro e alternando lado: qualidade baixa (8) já fica simétrica.
const EMISSORES = [32, 26.6, 21.2, 15.8].flatMap(y => [[-46, y, -26], [46, y, -26]]);

export function criarLasers({ qualidade = 'media', cores = CORES_PADRAO,
  offset = OFFSET, aoBater = null, movimentoReduzido } = {}) {
  const reduzido = movimentoReduzido ??
    (typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches);
  let paleta = cores, ativo = FEIXES[qualidade] ?? FEIXES.media;

  // 1 geometria, 2 InstancedMesh (núcleo + halo), 2 draw calls no total.
  // Cilindro aberto ao longo de +Y com origem no emissor: escalar Y = alcance,
  // XZ = raio (perto fino, longe grosso). 8 lados x 24 feixes = 384 triângulos.
  const geo = new THREE.CylinderGeometry(1, .16, 1, 8, 1, true);
  geo.translate(0, .5, 0);
  const aCor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FEIXES * 3), 3);
  const aIntensidade = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FEIXES), 1);
  geo.setAttribute('aCor', aCor);
  geo.setAttribute('aIntensidade', aIntensidade);

  const material = alfa => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uAlfa: { value: alfa } },
    vertexShader: `
      attribute vec3 aCor; attribute float aIntensidade;
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres;
      void main(){
        vUv = uv; vCor = aCor; vInt = aIntensidade;
        vec4 mundo = modelMatrix * instanceMatrix * vec4(position, 1.);
        vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vFres = abs(dot(n, normalize(cameraPosition - mundo.xyz)));
        gl_Position = projectionMatrix * viewMatrix * mundo;
      }`,
    fragmentShader: `
      uniform float uAlfa;
      varying vec2 vUv; varying vec3 vCor; varying float vInt, vFres;
      void main(){
        // macio na borda (fresnel, igual cones do G2-3), forte no emissor,
        // some antes da ponta p/ não mostrar o corte do cilindro aberto
        float radial = pow(vFres, 1.5);
        float longo = (1. - vUv.y * .55) * smoothstep(1., .72, vUv.y);
        vec3 cor = mix(vCor, vec3(1.), .45 * radial * radial); // miolo branco
        gl_FragColor = vec4(cor, uAlfa * vInt * radial * longo);
      }`,
  });
  const nucleo = new THREE.InstancedMesh(geo, material(.5), MAX_FEIXES);
  const halo = new THREE.InstancedMesh(geo, material(.08), MAX_FEIXES);
  for (const m of [nucleo, halo]) {
    m.count = ativo; m.frustumCulled = false; // feixes varrem a cena toda
    m.renderOrder = 12; // depois da fumaça (10) e dos cones (11) do G2-3
  }
  const grupo = new THREE.Group();
  grupo.add(halo, nucleo);

  const dummy = new THREE.Object3D(), dir = new THREE.Vector3(),
    CIMA = new THREE.Vector3(0, 1, 0), tmpCor = new THREE.Color();
  let ultimoBeat = -1, ultimoCompasso = -1, estado = beatEm(0, offset);

  function aplicarCores(compasso) {
    for (let i = 0; i < MAX_FEIXES; i++) {
      tmpCor.set(paleta[(i + compasso) % paleta.length]);
      aCor.setXYZ(i, tmpCor.r, tmpCor.g, tmpCor.b);
    }
    aCor.needsUpdate = true;
  }
  aplicarCores(0);

  // Alvo do feixe i. Padrões trocam a cada 2 compassos: 0 leque e
  // 2 varredura são contínuos (função de beatFloat); 1 cruzado e 3 grade
  // saltam no beat e deslizam nos primeiros 40% dele (laser "trava" no beat).
  function alvo(i, padrao, beat, beatFloat, amp) {
    const [ex] = EMISSORES[i % 8], s = Math.floor(i / 8) - 1; // leque -1/0/1
    switch (padrao) {
      case 1: return [-ex * 1.05 + ((beat + i) % 4 - 1.5) * 9 + s * 7,
                      3 + ((i * 7 + beat * 3) % 5) * 4.5, 56];
      case 2: { const a = beatFloat * Math.PI / 4; // varre em 8 beats
        return [ex + Math.sin(a) * 52 * amp + s * 9,
                15 + Math.cos(a) * 13 * amp + s * 3, 64]; }
      case 3: return [((i * 5 + beat * 3) % 9 - 4) * 12.5 + s * 4, 0,
                      30 + (i % 3) * 13];
      default: return [ex * .35 + s * 26 + Math.sin(beatFloat * .5 + i * .6) * 20 * amp,
                       9 + Math.sin(beatFloat * .8 + i * .9) * 11 * amp + s * 4, 62];
    }
  }

  return {
    grupo,
    get estado() { return estado; },
    atualizar(tAudio) {
      estado = beatEm(tAudio, offset);
      const { beat, fase, compasso, forca, pulso, beatFloat } = estado;
      if (aoBater && beat === ultimoBeat + 1) aoBater(beat, forca, compasso);
      ultimoBeat = beat;
      if (compasso !== ultimoCompasso) { // paleta gira a cada compasso
        ultimoCompasso = compasso; aplicarCores(compasso);
      }
      const padrao = Math.floor(compasso / 2) % 4;
      const amp = reduzido ? .35 : 1;
      // intensidade: força real do beat x envelope; sem strobe cheio a
      // 180 BPM (3/s) — pulso modula 0,58..1, nunca apaga/acende do zero
      const base = (.16 + .84 * forca) * (reduzido ? .75 : .58 + .42 * pulso);
      let k = reduzido ? fase : Math.min(1, fase / .4);
      k = k * k * (3 - 2 * k);
      for (let i = 0; i < ativo; i++) {
        const [ex, ey, ez] = EMISSORES[i % 8];
        let [tx, ty, tz] = alvo(i, padrao, beat, beatFloat, amp);
        if (padrao === 1 || padrao === 3) { // desliza do alvo do beat anterior
          const [px, py, pz] = alvo(i, padrao, beat - 1, beatFloat, amp);
          tx = px + (tx - px) * k; ty = py + (ty - py) * k; tz = pz + (tz - pz) * k;
        }
        dir.set(tx - ex, ty - ey, tz - ez);
        const alcance = dir.length();
        dummy.position.set(ex, ey, ez);
        dummy.quaternion.setFromUnitVectors(CIMA, dir.normalize());
        const raio = .34 * (1 + .25 * pulso * forca);
        dummy.scale.set(raio, alcance, raio); dummy.updateMatrix();
        nucleo.setMatrixAt(i, dummy.matrix);
        dummy.scale.set(raio * 2.2, alcance, raio * 2.2); dummy.updateMatrix();
        halo.setMatrixAt(i, dummy.matrix);
        const chase = (padrao === 1 || padrao === 3) && i % 2 !== beat % 2 ? .72 : 1;
        aIntensidade.setX(i, base * chase);
      }
      nucleo.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = true;
      aIntensidade.needsUpdate = true;
      return estado;
    },
    setCores(novas) { paleta = novas; aplicarCores(Math.max(0, ultimoCompasso)); },
    setQualidade(q) {
      ativo = FEIXES[q] ?? FEIXES.media;
      nucleo.count = halo.count = ativo;
    },
    setVisivel(v) { grupo.visible = v; },
    dispose() { geo.dispose(); nucleo.material.dispose(); halo.material.dispose(); },
  };
}
