// G2-3 — Fumaça/névoa de palco + luz volumétrica fake nos cones (ponytail).
// 1 draw call de fumaça: billboards instanciados, movimento 100% no vertex
// shader (CPU/frame = atualizar 2 uniforms). Cones reusam a geometria/mesh
// que já existem no app.js, só trocam o material por shader com fresnel.
// Sincronia: cue sheet no relógio mestre (audio.currentTime), sem
// AnalyserNode — não mexe no grafo de áudio que já funciona.
//
// Integração (coordenador, ~6 linhas no app.js):
//   import { criarFumaca } from './fumaca.js';
//   const fumaca = criarFumaca({ qualidade: S.qualidade });
//   palco.add(fumaca.grupo);
//   fumaca.ligarCones(cones.children);
//   // no loop():            fumaca.atualizar(audio.currentTime);
//   // em aplicarTema():     fumaca.setCores(t.parede);
//   // no onchange qualidade: fumaca.setQualidade(S.qualidade);
// Opcional p/ colegas do G2 (beat/drop): fumaca.pulso(1) dispara uma rajada.
import * as THREE from 'three';

// Momentos da música: [segundo, nível 0..~1.1]. PLACEHOLDER por estrutura
// típica — ajustar ouvindo a faixa (173.67s); eu não ouvi o áudio.
export const CUES_PADRAO = [[0,.2],[3,.55],[5,.95],[70,.95],[71,.65],[73,.95],[147,.95],[148,.7],[150,.95],[162,.5],[164,.1],[173.67,.05]]; // medido G2-1/G2-4

// Nível interpolado (smoothstep entre cues). Puro, testável sem WebGL.
export function nivelNosCues(t, cues = CUES_PADRAO) {
  if (t <= cues[0][0]) return cues[0][1];
  for (let i = 1; i < cues.length; i++) {
    if (t <= cues[i][0]) {
      const [t0, n0] = cues[i - 1], [t1, n1] = cues[i];
      const x = (t - t0) / (t1 - t0);
      return n0 + (n1 - n0) * x * x * (3 - 2 * x);
    }
  }
  return cues[cues.length - 1][1];
}

const MAX_PUFFS = 96;
const PUFFS = { baixa: 36, media: 64, alta: 96 };
const CORES_PADRAO = ['#39c5bb', '#ff5d8f', '#ffd23f']; // TEMAS.show.parede

const NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.13) * .3 + noise(p * 4.41) * .15; }`;

export function criarFumaca({ qualidade = 'media', cores = CORES_PADRAO, cues = CUES_PADRAO } = {}) {
  // uniforms compartilhados: fumaça e cones leem os mesmos objetos
  const uTempo = { value: 0 }, uNivel = { value: nivelNosCues(0, cues) };
  const uCores = { value: cores.map(c => new THREE.Color(c)) };

  /* ---- fumaça: quad instanciado, billboard no shader ---- */
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(
    new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  { // aSeed: x,z base | fase do ciclo | sorteio (tamanho/velocidade/cor)
    let s = 1234567; // RNG com seed: visual igual a cada load
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const seed = new Float32Array(MAX_PUFFS * 4);
    for (let i = 0; i < MAX_PUFFS; i++) {
      const r = 44 * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
      seed.set([Math.cos(a) * r, Math.sin(a) * r * .8 - 6, rnd(), rnd()], i * 4);
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  }
  geo.instanceCount = PUFFS[qualidade] ?? PUFFS.media;

  const matFumaca = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, // depthTest ligado: personagens cortam a névoa
    uniforms: { uTempo, uNivel, uCores },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTempo, uNivel;
      varying vec2 vUv; varying float vAlfa, vCor, vY, vSeed;
      void main(){
        float vida = fract(uTempo * mix(.02, .045, aSeed.w) + aSeed.z);
        vec3 centro = vec3(aSeed.x, .6 + vida * 7., aSeed.y);
        centro.xz += vec2(1., .35) * vida * 18.;              // vento lateral
        centro.x += sin(uTempo * .13 + aSeed.z * 40.) * 2.2;  // balanço
        float tam = mix(15., 29., aSeed.w) * (.7 + .65 * vida); // dispersa crescendo
        float ang = aSeed.z * 6.283 + uTempo * mix(-.03, .03, aSeed.w);
        vec2 canto = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * position.xy;
        vec3 direita = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 cima    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 mundo = centro + (direita * canto.x + cima * canto.y) * tam * .5;
        vUv = uv; vCor = floor(fract(aSeed.z * 7.13) * 3.); vY = mundo.y; vSeed = aSeed.z;
        vAlfa = pow(sin(3.14159 * vida), 1.5) * (1. - vida * .45); // nasce/morre suave
        gl_Position = projectionMatrix * viewMatrix * vec4(mundo, 1.);
      }`,
    fragmentShader: `
      uniform float uTempo, uNivel; uniform vec3 uCores[3];
      varying vec2 vUv; varying float vAlfa, vCor, vY, vSeed;
      ${NOISE}
      void main(){
        float d = length(vUv - .5) * 2.;
        float forma = smoothstep(1., .1, d) *
          smoothstep(.28, .9, fbm(vUv * 3.2 + vSeed * 17. + uTempo * .008) * 1.25);
        vec3 paleta = mix(uCores[0], uCores[1], step(.5, vCor));
        paleta = mix(paleta, uCores[2], step(1.5, vCor));
        vec3 cor = mix(vec3(.6, .58, .68), paleta, .45) * (.72 + .5 * uNivel)
                 + paleta * uNivel * .22 * smoothstep(1., 0., d); // brilho do holofote
        float alfa = forma * vAlfa * (.025 + .07 * uNivel) * smoothstep(-1., 2.5, vY);
        if (alfa < .003) discard;
        gl_FragColor = vec4(cor, alfa);
      }`,
  });
  const fumaca = new THREE.Mesh(geo, matFumaca);
  fumaca.frustumCulled = false; // billboards se movem no shader; culling erraria
  fumaca.renderOrder = 10;      // antes dos cones: a luz aditiva soma por cima
  const grupo = new THREE.Group();
  grupo.add(fumaca);

  /* ---- cones: mesmo mesh, material volumétrico fake ---- */
  let conesLigados = [];
  function ligarCones(cones) {
    desligarCones();
    conesLigados = cones.map(cone => {
      cone.geometry.computeBoundingBox();
      const bb = cone.geometry.boundingBox;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTempo, uNivel,
          uCor: { value: cone.material.color.clone() },
          uYMin: { value: bb.min.y }, uAltura: { value: bb.max.y - bb.min.y } },
        vertexShader: `
          uniform float uYMin, uAltura;
          varying float vH, vAng; varying vec3 vN, vV;
          void main(){
            vH = (position.y - uYMin) / uAltura; // 0 base, 1 ápice
            vAng = atan(position.x, position.z);
            vec4 mv = modelViewMatrix * vec4(position, 1.);
            vN = normalMatrix * normal; vV = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uCor; uniform float uTempo, uNivel;
          varying float vH, vAng; varying vec3 vN, vV;
          ${NOISE}
          void main(){
            float fres = abs(dot(normalize(vN), normalize(vV)));
            float corpo = pow(fres, 1.6);                       // some nas bordas
            float vertical = mix(.22, 1., pow(vH, 1.4))         // forte no ápice
              * smoothstep(0., .22, vH)                          // sem elipse dura no chão
              * (1. - smoothstep(.9, 1., vH) * .55);
            float poeira = .72 + .55 * noise(vec2(vAng * 3., vH * 2.2 - uTempo * .35));
            float alfa = .075 * corpo * vertical * poeira * (.5 + .95 * uNivel);
            gl_FragColor = vec4(uCor, alfa);
          }`,
      });
      const original = cone.material;
      cone.material = mat;
      cone.renderOrder = 11;
      return { cone, original, mat };
    });
  }
  function desligarCones() {
    for (const { cone, original, mat } of conesLigados) {
      cone.material = original; cone.renderOrder = 0; mat.dispose();
    }
    conesLigados = [];
  }

  /* ---- estado / envelope ---- */
  let nivel = uNivel.value, extra = 0, ultimo = performance.now();
  return {
    grupo, ligarCones, desligarCones,
    atualizar(tAudio) {
      const agora = performance.now();
      const dt = Math.min((agora - ultimo) / 1000, .1); ultimo = agora;
      uTempo.value = agora / 1000;
      // alvo vem do cue no tempo do áudio (vale pausado/scrub também);
      // suavização exponencial evita salto ao buscar na timeline
      nivel += (nivelNosCues(tAudio, cues) - nivel) * (1 - Math.exp(-dt * 1.4));
      extra *= Math.exp(-dt * 2.2);
      uNivel.value = Math.min(nivel + extra, 1.4);
    },
    pulso(v = 1) { extra = Math.min(1, extra + v * .6); }, // rajada p/ beat/drop
    setCores(novas) { novas.forEach((c, i) => uCores.value[i]?.set(c)); },
    setQualidade(q) { geo.instanceCount = PUFFS[q] ?? PUFFS.media; },
    setVisivel(v) { grupo.visible = v; },
    dispose() { desligarCones(); geo.dispose(); matFumaca.dispose(); },
  };
}
