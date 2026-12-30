// G2-5/20 — Chão/palco + confete/pirotecnia/plateia de lightsticks, sincronizados.
// Ponytail: TUDO é função pura do relógio mestre (audio.currentTime) nos shaders.
// update(t) só escreve 3 uniforms => seek/pausa/velocidade sincronizam de graça,
// CPU por frame ~0, sem acumular dt. Não duplica o que já existe no app.js
// (parede LED, torres, cones, partículas, anéis, chão base): só acrescenta por cima.
// BPM 180 medido no áudio do projeto (fluxo espectral: pico 1,85x em 180 vs 1,07x
// em 179/181; offset ~0,015s; adotado 0,057 do G2-4 p/ grade única do grupo). Se colega do G2 entregar módulo de beat,
// passar { bpm, offset } dele aqui e apagar estes defaults.
import * as THREE from 'three';

const CORES = [0x39c5bb, 0xff5d8f, 0xffd23f, 0x8f7bff, 0xffffff]; // Miku/Teto/Neru + roxo/branco
// energia por trecho (RMS medido do opus, janelas de 5s): refrões ~50-70 e 105-155
const TRECHOS = [[0, .35], [5.4, .75], [49.4, 1], [70.7, .35], [72, .95], [104, 1], [148, .4], [149.4, 1], [162.7, .2], [999, .2]]; // = SECOES do G2-4 (compasso*1,333+0,057)
const energia = t => { // interpola suave entre trechos (sem corte seco no confete)
  for (let i = 1; i < TRECHOS.length; i++) if (t < TRECHOS[i][0]) {
    const [t0, e0] = TRECHOS[i - 1], [t1, e1] = TRECHOS[i];
    return e0 + (e1 - e0) * Math.min(1, Math.max(0, (t - t0) / Math.min(4, t1 - t0)));
  } return .25;
};
const rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647; // layout estável entre loads

const COMUM = /* glsl */`
  uniform float uT, uBeat, uEnergia;
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  // onda da plateia: fase viaja em x (fileiras) + atraso em z; balanço em meio-tempo (90 BPM visual)
  float onda(vec3 p, float seed){ return 3.14159 * uBeat + p.x * .045 + p.z * .03 + seed * .7; }
  float pulo(vec3 p, float seed){ return abs(sin(onda(p, seed))) * .6 * uEnergia; }
  vec3 corPaleta(float i){
    if (i < .5) return vec3(.22,.77,.73); if (i < 1.5) return vec3(1.,.36,.56);
    if (i < 2.5) return vec3(1.,.82,.25); if (i < 3.5) return vec3(.56,.48,1.);
    return vec3(1.);
  }`;
const VERT_INST = /* glsl */`
  attribute vec3 aPos; attribute vec4 aDados; // fase, escala, cor, seed
  varying vec3 vCor; varying float vLuz;
  ${COMUM}
  vec3 gira(vec3 p, float az, float ax){
    float cz = cos(az), sz = sin(az), cx = cos(ax), sx = sin(ax);
    p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
    return vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  }`;

function instanciar(base, pos, dados) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.attributes.position = base.attributes.position;
  if (base.attributes.normal) g.attributes.normal = base.attributes.normal;
  if (base.attributes.uv) g.attributes.uv = base.attributes.uv;
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 3));
  g.setAttribute('aDados', new THREE.InstancedBufferAttribute(dados, 4));
  g.instanceCount = pos.length / 3;
  return g;
}
const shader = (vertexShader, fragmentShader, uniforms, extra = {}) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, ...extra });
const FRAG_SOLIDO = `varying vec3 vCor; varying float vLuz;
  void main(){ gl_FragColor = vec4(vCor * vLuz, 1.); }`;

export function criarPalcoShow(opts = {}) {
  const { bpm = 180, offset = .085, elevacao = 0 } = opts; // offset do G2-4 (grade única); elevacao>0 exige subir personagens junto
  const U = { uT: { value: 0 }, uBeat: { value: 0 }, uEnergia: { value: .5 },
    cA: { value: new THREE.Color(CORES[0]) }, cB: { value: new THREE.Color(CORES[1]) },
    cC: { value: new THREE.Color(CORES[2]) } };
  const grupo = new THREE.Group(); grupo.name = 'g2-5-palco';
  const rand = rng(20261230);
  const escalaveis = []; // [geometry, total] p/ setQualidade sem realocar

  /* ---------- deck / passarela / props (estático, 1 InstancedMesh de caixas) ---------- */
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x241448, roughness: .35, metalness: .55 });
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(27, 28.5, 1.2, 56), deckMat);
  deck.scale.z = .66; deck.position.set(0, elevacao - .6, -3); deck.receiveShadow = true; grupo.add(deck);
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(19, 20, 1.6, 48), deckMat); // fundo do palco
  riser.scale.z = .5; riser.position.set(0, elevacao - .8, -17); grupo.add(riser);

  const caixas = []; // x,y,z,sx,sy,sz,ry,cor
  const caixa = (x, y, z, sx, sy, sz, ry = 0, cor = 0x1a1233) => caixas.push([x, y, z, sx, sy, sz, ry, cor]);
  caixa(0, elevacao - .55, 22, 9, 1.1, 26);                                  // passarela até a plateia
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) caixa(s * 29, elevacao - .3 - i * .55, 8 + i * 2.2, 5, .6, 2.2); // escadas laterais
    for (let i = 0; i < 3; i++) caixa(s * 34, 2.2 + i * 4.6, -15, 6.5, 4.4, 4.5, -s * .18, 0x120b26); // torres de som
    caixa(s * 34, 15.6, -15, 6.5, 1.6, 4.5, -s * .18, 0x120b26);
    caixa(s * 13, elevacao + 1.1, -19, 7, 2.2, 3, 0, 0x1d1440);              // praticáveis fundo
  }
  for (let i = 0; i < 28; i++) { // grade de contenção em arco na frente da plateia
    const a = (i / 27 - .5) * 2.1, r = 39.5, x = Math.sin(a) * r, z = Math.cos(a) * r;
    caixa(x, .4, z, 3.4, 2.6, .25, a, 0x2a1c52);
  }
  const caixaMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: .55, metalness: .4 }), caixas.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3();
    caixas.forEach((c, i) => { e.set(0, c[6], 0); q.setFromEuler(e);
      m.compose(v.set(c[0], c[1], c[2]), q, new THREE.Vector3(c[3], c[4], c[5]));
      caixaMesh.setMatrixAt(i, m); caixaMesh.setColorAt(i, new THREE.Color(c[7])); }); }
  caixaMesh.receiveShadow = true; grupo.add(caixaMesh);
  // falantes das torres de som (discos instanciados, 1 draw)
  const falantes = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 1.7, .5, 14),
    new THREE.MeshStandardMaterial({ color: 0x05030d, roughness: .8 }), 12);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    let i = 0; for (const s of [-1, 1]) for (let j = 0; j < 3; j++) for (const dx of [-1.6, 1.6])
      falantes.setMatrixAt(i++, m.compose(new THREE.Vector3(s * 34 + dx, 2.2 + j * 4.6, -12.6), q, new THREE.Vector3(1, 1, 1))); }
  grupo.add(falantes);

  /* ---------- chão LED: grade polar pulsando no beat + borda chase ---------- */
  const chaoLED = new THREE.Mesh(new THREE.CircleGeometry(59, 72), shader(`
    varying vec2 vP; void main(){ vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec2 vP; uniform vec3 cA, cB, cC; ${COMUM}
    void main(){
      float r = length(vP), ang = atan(vP.y, vP.x);
      float anel = smoothstep(.92, 1., sin(r * 1.35 - uBeat * 3.14159));       // onda sai do centro no beat
      float raio = smoothstep(.96, 1., sin(ang * 36.)) * smoothstep(58., 30., r);
      float pulso = exp(-fract(uBeat) * 3.5) * uEnergia;
      vec3 cor = mix(cA, cB, smoothstep(8., 34., r)); cor = mix(cor, cC, smoothstep(34., 58., r));
      float a = (anel * .5 + raio * .35) * (.35 + pulso) * smoothstep(59., 55., r) * smoothstep(2., 9., r);
      gl_FragColor = vec4(cor * a, a);
    }`, U, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  chaoLED.rotation.x = -Math.PI / 2; chaoLED.position.y = elevacao + .04; grupo.add(chaoLED);

  const borda = new THREE.Mesh(new THREE.RingGeometry(26.4, 27.15, 96), shader(`
    varying vec2 vP; void main(){ vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec2 vP; uniform vec3 cA, cB, cC; ${COMUM}
    void main(){
      float seg = floor((atan(vP.y, vP.x) / 6.28318 + .5) * 72.);
      float chase = step(.5, fract(seg / 3. - uBeat * .5));                    // chase a cada meio beat
      vec3 cor = mod(seg, 3.) < .5 ? cA : (mod(seg, 3.) < 1.5 ? cB : cC);
      gl_FragColor = vec4(cor * (.35 + 1.3 * chase * uEnergia), 1.);
    }`, U, { side: THREE.DoubleSide }));
  borda.rotation.x = -Math.PI / 2; borda.scale.set(1, .66, 1); // ring no plano XY: escala y vira z após girar
  borda.position.set(0, elevacao + .06, -3); grupo.add(borda);

  /* ---------- plateia + lightsticks (1 draw cada, movimento 100% GPU) ---------- */
  const N = 900, pos = new Float32Array(N * 3), dados = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const r = 42 + Math.pow(rand(), .8) * 19, a = (rand() * 2 - 1) * 1.12;    // setor frontal ±64°
    pos.set([Math.sin(a) * r, -15.5 + (r - 42) * .22, Math.cos(a) * r], i * 3); // integrador: arquibancada abaixo do palco, sem bastão gigante na câmera // arquibancada sobe p/ trás
    dados.set([rand() * 6.28, .88 + rand() * .28, Math.floor(rand() * 5), rand()], i * 4);
  }
  const plateia = (base, vert, frag = FRAG_SOLIDO, extra = {}) => {
    const g = instanciar(base, pos, dados); escalaveis.push([g, N]);
    const mesh = new THREE.Mesh(g, shader(vert, frag, U, extra));
    mesh.frustumCulled = false; grupo.add(mesh); return mesh;
  };
  plateia(new THREE.CapsuleGeometry(1.6, 5.6, 3, 8), `${VERT_INST}
    void main(){
      vec3 p = position * aDados.y; p.y += 4.4 * aDados.y;
      p = gira(p, sin(onda(aPos, aDados.w)) * .07 * uEnergia, 0.);
      vCor = mix(vec3(.05,.04,.11), vec3(.13,.09,.24), hash(aDados.w * 91.));
      vLuz = .55 + .45 * max(normal.y, 0.);
      gl_Position = projectionMatrix * modelViewMatrix *
        vec4(aPos + p + vec3(0., pulo(aPos, aDados.w), 0.), 1.);
    }`);
  plateia(new THREE.SphereGeometry(1.08, 8, 6), `${VERT_INST}
    void main(){
      vec3 p = position * aDados.y; p.y += 9.6 * aDados.y;
      p = gira(p, sin(onda(aPos, aDados.w)) * .1 * uEnergia, 0.);
      vCor = mix(vec3(.10,.08,.17), vec3(.22,.16,.33), hash(aDados.w * 57.));
      vLuz = .6 + .5 * max(normal.y, 0.) + .25 * uEnergia * exp(-fract(uBeat) * 3.);
      gl_Position = projectionMatrix * modelViewMatrix *
        vec4(aPos + p + vec3(0., pulo(aPos, aDados.w), 0.), 1.);
    }`);
  const bastaoGeo = new THREE.CylinderGeometry(.17, .24, 5.8, 6); bastaoGeo.translate(0, 2.9, 0);
  plateia(bastaoGeo, `${VERT_INST}
    void main(){
      float balanco = sin(onda(aPos, aDados.w)) * .58 * (.45 + .55 * uEnergia);
      vec3 p = gira(position * aDados.y, balanco, cos(onda(aPos, aDados.w)) * .18);
      vCor = corPaleta(aDados.z);
      vLuz = .75 + .9 * smoothstep(0., 5.8, position.y) + .5 * exp(-fract(uBeat) * 3.) * uEnergia;
      vec3 base = aPos + vec3(1.7 * aDados.y, 8.6 * aDados.y + pulo(aPos, aDados.w), 0.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(base + p, 1.);
    }`);
  // brilho na ponta dos bastões (Points aditivos, mesma fórmula da ponta)
  { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aDados', new THREE.BufferAttribute(dados, 4));
    escalaveis.push([g, N]);
    const glow = new THREE.Points(g, shader(`
      attribute vec4 aDados; varying vec3 vCor; ${COMUM}
      void main(){
        float balanco = sin(onda(position, aDados.w)) * .58 * (.45 + .55 * uEnergia);
        vec3 ponta = vec3(sin(-balanco), cos(balanco), 0.) * 5.8 * aDados.y;
        vec3 p = position + vec3(1.7 * aDados.y, 8.6 * aDados.y + pulo(position, aDados.w), 0.) + ponta;
        vCor = corPaleta(aDados.z);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_PointSize = (90. + 60. * uEnergia) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`, `
      varying vec3 vCor;
      void main(){ float d = length(gl_PointCoord - .5);
        gl_FragColor = vec4(vCor, smoothstep(.5, 0., d) * .4); }`, U,
      { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.frustumCulled = false; grupo.add(glow); }

  /* ---------- confete (Points determinísticos: posição = f(seed, t)) ---------- */
  const pontos = (n, vert, frag) => {
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) seeds.set([rand(), rand(), rand(), rand()], i * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    escalaveis.push([g, n]);
    const p = new THREE.Points(g, shader(vert, frag, U,
      { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    p.frustumCulled = false; grupo.add(p); return p;
  };
  pontos(2500, `
    attribute vec4 aSeed; varying vec3 vCor; varying float vAlfa, vAng; ${COMUM}
    void main(){
      float dur = 5. + aSeed.w * 4., ciclo = fract(uT / dur + aSeed.x);
      vec3 p = vec3((aSeed.y * 2. - 1.) * 34. + sin(uT * (1. + aSeed.w) + aSeed.x * 40.) * 2.2,
                    mix(42., .3, ciclo),
                    -20. + aSeed.z * 52. + cos(uT * .8 + aSeed.y * 30.) * 1.6);
      vCor = corPaleta(floor(aSeed.w * 5.));
      vAlfa = smoothstep(0., .06, ciclo) * smoothstep(1., .9, ciclo) * (.25 + .75 * uEnergia);
      vAng = uT * (2. + aSeed.w * 5.) + aSeed.x * 40.;
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = (150. * (.35 + .65 * abs(sin(vAng)))) / -mv.z; // flutter: papel girando
      gl_Position = projectionMatrix * mv;
    }`, `
    varying vec3 vCor; varying float vAlfa, vAng;
    void main(){
      vec2 q = gl_PointCoord - .5; float c = cos(vAng), s = sin(vAng);
      q = mat2(c, -s, s, c) * q;
      if (abs(q.x) > .42 || abs(q.y) > .18) discard; // retângulo de papel, não bolinha
      gl_FragColor = vec4(vCor, vAlfa);
    }`);

  /* ---------- pirotecnia: estouros a cada 2 compassos (8 beats), origem alterna ---------- */
  pontos(1600, `
    attribute vec4 aSeed; varying vec3 vCor; varying float vAlfa; ${COMUM}
    void main(){
      float compasso = floor(uBeat / 8.), idade = fract(uBeat / 8.) * ${(480 / bpm).toFixed(4)};
      float origem = mod(compasso + floor(aSeed.w * 3.), 5.);
      vec3 o = origem < .5 ? vec3(-34., 17., -15.) : origem < 1.5 ? vec3(34., 17., -15.)
             : origem < 2.5 ? vec3(-22., 30., -30.) : origem < 3.5 ? vec3(22., 30., -30.)
             : vec3(0., 38., -34.);
      float th = aSeed.x * 6.28318, ph = acos(aSeed.y * 2. - 1.), vel = 9. + aSeed.z * 13.;
      vec3 v = vec3(sin(ph) * cos(th), cos(ph) * .8 + .45, sin(ph) * sin(th)) * vel;
      vec3 p = o + v * idade + vec3(0., -7.5, 0.) * idade * idade;
      vCor = corPaleta(mod(origem + floor(aSeed.z * 2.), 5.));
      vAlfa = smoothstep(1.7, .15, idade) * step(.35, uEnergia) * (0.4 + 0.6 * step(.5, fract(hash(aSeed.x * 99.) + uT * 6.)));
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = 130. / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`, `
    varying vec3 vCor; varying float vAlfa;
    void main(){ float d = length(gl_PointCoord - .5);
      gl_FragColor = vec4(vCor * 1.6, smoothstep(.5, .05, d) * vAlfa); }`);

  return {
    grupo,
    // chamar no loop com audio.currentTime (mesmo relógio da coreografia)
    update(t) { U.uT.value = t; U.uBeat.value = (t - offset) * bpm / 60; U.uEnergia.value = energia(t); },
    setTema(tema) { // tema = TEMAS[x] do app.js (parede[3] + chao)
      U.cA.value.set(tema.parede[0]); U.cB.value.set(tema.parede[1]); U.cC.value.set(tema.parede[2]);
      deckMat.color.set(tema.chao).multiplyScalar(1.6);
    },
    setQualidade(q) { // baixa|media|alta — corta contagem, zero realocação
      const f = { baixa: .35, media: .65, alta: 1 }[q] ?? 1;
      for (const [g, total] of escalaveis) {
        if (g.isInstancedBufferGeometry) g.instanceCount = Math.floor(total * f);
        else g.setDrawRange(0, Math.floor(total * f));
      }
    },
    stats: { plateia: N, confete: 2500, pirotecnia: 1600, draws: 12, bpm, offset },
    dispose() { grupo.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}
