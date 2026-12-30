// Palco + plateia de lightsticks + confete/pirotecnia (rodada 2, agente C1).
// Ponytail: TUDO é função pura do relógio mestre (audio.currentTime) nos shaders.
// update(t, estado) só escreve uniforms => seek/pausa sincronizam de graça,
// CPU por frame ~0, zero alocação. Não duplica o app.js (parede LED, torres,
// cones, partículas, anéis, chão base): só acrescenta por cima.
//
// Plateia/palco (rodada 3, feedback bx: palco apertado, plateia colada):
// - Deck elíptico largo rx=44/rz=29,9 (centro z=-4, topo y=0, meninas y=0)
//   sobre arena rebaixada y=-4,6 (chão/base/anéis da arena no app.js):
//   área de performance livre x±34, z-20..+18 com folga em volta, altura
//   livre (nada daqui cruza o centro nem passa sobre as meninas).
// - Arquibancada em 16 fileiras em arco largo bem longe: 1ª fileira
//   z=64 (antes r=45 colado nas laterais), última z≈115 no centro,
//   x±52..±83,5, pés y=-4,15 subindo 0,95/fileira, corredor central de
//   escada p/ câmera. Corpo inteiro sobre o degrau, ninguém afundado.
// - Z-fight: superfícies empilhadas separadas ≥0,10 (LED y=+0,10, borda
//   chase y=+0,22, anéis da arena +0,12/+0,24 no app.js), degraus com
//   folga de 0,08 entre segmentos/fileiras, props afundados 0,15 no deck
//   em vez de face coplanar, renderOrder/depthWrite nos aditivos.
// - 2 bastões/pessoa (um em cada mão, braços na mesma silhueta escura do
//   corpo — aparência das pessoas intacta), curtos (2,9 unid., era 5,8),
//   cores saturadas + halo aditivo + glow na ponta.
// - Cada NPC com ritmo próprio sorteado entre 6 (lento/1/4/2/4/4/4/BPM/
//   ligeiro), pesos por intensidade, troca determinística em blocos de
//   ~17-24 s com crossfade de 0,9 s e offset pessoal: nada de onda/uníssono.
//   Pico de interesse NÃO re-sorteia ninguém: só amp×(1+0,25·uPico) e
//   puxada de fase ≤30% nos grupos 2/4 e 4/4 (S4). Pulo ≤35% da plateia
//   (só 2/4, 4/4, BPM; +15% momentâneo no pico), ≤0,75 Hz, 0,22-0,45 unid.
//
// Integração (coordenador, app.js):
//   const show = criarPalcoShow({ offset: .085 });
//   // loop: show.update(t, estadoMusica(t))  — usa só intensidade + pico.
//   // Sem estado (fallback): intensidade vem dos TRECHOS medidos, pico=0.
//   // Também aceita { plateia: { energia } } da direcao-show.js.
import * as THREE from 'three';

const CORES = [0x00e5c7, 0xff1f7a, 0xffd400, 0x7a2bff, 0x1f6bff]; // saturadas: Miku/Teto/Neru + roxo/azul (branco saiu)
// energia por trecho (RMS medido do opus, janelas de 5s): refrões ~50-70 e 105-155
const TRECHOS = [[0, .35], [5.4, .75], [49.4, 1], [70.7, .35], [72, .95], [104, 1], [148, .4], [149.4, 1], [162.7, .2], [999, .2]];
const energia = t => { // interpola suave entre trechos (fallback sem estadoMusica)
  for (let i = 1; i < TRECHOS.length; i++) if (t < TRECHOS[i][0]) {
    const [t0, e0] = TRECHOS[i - 1], [t1, e1] = TRECHOS[i];
    return e0 + (e1 - e0) * Math.min(1, Math.max(0, (t - t0) / Math.min(4, t1 - t0)));
  } return .25;
};
const rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647; // layout estável entre loads
const clamp01 = v => Math.min(1, Math.max(0, v ?? 0));
// S4: limiares acumulados dos 6 ritmos (lento,1/4,2/4,4/4,BPM; ligeiro = resto)
const LIMIARES = [[.25, [.34, .64, .84, .88, .90]], [.65, [.18, .44, .74, .84, .90]], [1, [.08, .26, .60, .76, .90]]];
const limiares = I => {
  if (I <= .25) return LIMIARES[0][1]; if (I >= 1) return LIMIARES[2][1];
  const [a, b] = I < .65 ? [LIMIARES[0], LIMIARES[1]] : [LIMIARES[1], LIMIARES[2]];
  const k = (I - a[0]) / (b[0] - a[0]);
  return a[1].map((v, i) => v + (b[1][i] - v) * k);
};

const COMUM = /* glsl */`
  uniform float uT, uBeat, uEnergia, uIntensidade, uPico, uEscalaRegime, uReduzido;
  uniform float uLim[5];
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  vec3 corPaleta(float i){
    if (i < .5) return vec3(0.,.90,.78); if (i < 1.5) return vec3(1.,.12,.48);
    if (i < 2.5) return vec3(1.,.83,0.); if (i < 3.5) return vec3(.48,.17,1.);
    return vec3(.12,.42,1.);
  }`;
// Dança individual (S4): oscilador por bloco determinístico, crossfade 0,9 s.
// aDados = escala, cor, seed, lado (+1 mão principal, -1 segunda, 0 corpo).
const DANCA = /* glsl */`
  struct Danca { float balanco; float cabeca; float braco; float bastao; float inclina; float pulo; };
  Danca oscilador(float seed, float lado, float bloco){
    float r = hash(seed * 127.1 + bloco * 311.7);
    int ritmo = r < uLim[0] ? 0 : r < uLim[1] ? 1 : r < uLim[2] ? 2
              : r < uLim[3] ? 3 : r < uLim[4] ? 4 : 5; // lento,1/4,2/4,4/4,BPM,ligeiro
    float hAmp = hash(seed * 71.3), fator = .7 + .45 * hash(seed * 43.7); // fator pessoal 0,7-1,15
    float freq, ampB, ampC;
    if (ritmo == 0)      { freq = .08 + .08 * hash(seed * 19.1); ampB = mix(.16, .28, hAmp); ampC = mix(.025, .045, hAmp); }
    else if (ritmo == 1) { freq = .75; ampB = mix(.26, .40, hAmp); ampC = mix(.040, .065, hAmp); }
    else if (ritmo == 2) { freq = 1.5; ampB = mix(.30, .46, hAmp); ampC = mix(.045, .070, hAmp); }
    else if (ritmo == 3) { freq = 3.0; ampB = mix(.16, .26, hAmp); ampC = mix(.020, .040, hAmp); }
    else if (ritmo == 4) { freq = 3.0; ampB = mix(.18, .28, hAmp); ampC = mix(.025, .045, hAmp); }
    else                 { freq = 1.1 + .8 * hash(seed * 23.9); ampB = mix(.14, .24, hAmp); ampC = mix(.020, .035, hAmp); }
    ampB = min(.46, ampB * fator); ampC *= fator;
    float fi = hash(seed * 91.7) * 6.28318; // fase livre pessoal
    float fase = 6.28318 * freq * uT + fi;
    if (ritmo == 4) fase = 6.28318 * uBeat + (hash(seed * 53.3) - .5) * .3; // travada no beat ±0,15 rad
    if (ritmo == 2 || ritmo == 3) { // coerência no pico: puxa ≤30% p/ grade do compasso, nunca trava
      float grade = (ritmo == 2 ? 3.14159 : 6.28318) * uBeat;
      fase += (mod(grade - fase + 3.14159, 6.28318) - 3.14159) * .30 * uPico;
    }
    float modLenta = .8 + .2 * sin(6.28318 * uT / (7. + 6. * hash(seed * 37.1)) + fi); // anti-robô, T=7-13 s
    float amp = (.55 + .45 * uIntensidade) * (1. + .25 * uPico) * modLenta * mix(1., .5, uReduzido);
    // segunda mão: mesmo ritmo, defasagem 0,15-0,5 rad, amp 0,8-1,0x (S4)
    float defas = lado < 0. ? .15 + .35 * hash(seed * 61.9) : 0.;
    float ampMao = lado < 0. ? .8 + .2 * hash(seed * 67.3) : 1.;
    float base = -lado * (.30 + .22 * hash(seed * 29.7 + lado * 7.)); // braço erguido p/ fora (gira z+ inclina p/ -x)
    Danca d;
    d.balanco = sin(fase) * ampC * amp;
    d.cabeca  = sin(fase - .25) * ampC * .35 * amp; // +balanco do corpo = 1,35x, atraso 0,25 rad
    d.braco   = base + sin(fase - .25 + defas) * ampB * .75 * ampMao * amp;
    d.bastao  = base + sin(fase - .4 + defas) * ampB * ampMao * amp; // atrasa 0,4 rad do corpo
    d.inclina = -.16 - .14 * sin(fase - .4 + defas + 1.3) * amp; // p/ frente (-z local = palco)
    float fracao = clamp((uIntensidade - .55) / .45, 0., 1.) * .35 + .15 * uPico;
    d.pulo = (ritmo >= 2 && ritmo <= 4 && hash(seed * 57.) < fracao)
      ? (.22 + .23 * hash(seed * 83.1)) * pow(abs(sin(3.14159 * uBeat / 4. + fi)), 1.5) * (1. - uReduzido)
      : 0.; // ≤0,75 Hz (1x/compasso), fase livre, 0,22-0,45 unid.
    return d;
  }
  Danca danca(float seed, float lado){
    float dwell = (2.5 + 3. * hash(seed * 31.7)) * uEscalaRegime; // em épocas de 5,333 s
    float epoca = (uT + hash(seed) * 5.333) / 5.333; // offset pessoal dessincroniza trocas
    float bloco = floor(epoca / dwell);
    float w = smoothstep(0., .9, (epoca - bloco * dwell) * 5.333);
    Danca a = oscilador(seed, lado, bloco - 1.), b = oscilador(seed, lado, bloco);
    return Danca(mix(a.balanco, b.balanco, w), mix(a.cabeca, b.cabeca, w),
                 mix(a.braco, b.braco, w), mix(a.bastao, b.bastao, w),
                 mix(a.inclina, b.inclina, w), mix(a.pulo, b.pulo, w));
  }`;
const VERT_INST = /* glsl */`
  attribute vec3 aPos; attribute vec4 aDados; // escala, cor, seed, lado
  varying vec3 vCor; varying float vLuz;
  ${COMUM}
  ${DANCA}
  vec3 gira(vec3 p, float az, float ax){
    float cz = cos(az), sz = sin(az), cx = cos(ax), sx = sin(ax);
    p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
    return vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  }
  // ponto local da pessoa (x=direita, z=p/ fora do palco) -> mundo, com balanço+pulo
  vec3 pessoa(vec3 p, Danca d){
    p = gira(p, d.balanco, 0.);
    vec2 fora = normalize(aPos.xz), direita = vec2(fora.y, -fora.x);
    return aPos + vec3(direita.x * p.x + fora.x * p.z, p.y + d.pulo,
                       direita.y * p.x + fora.y * p.z);
  }
  vec3 mao(Danca d){ // ombro + braço (3,0 unid.); bastão/glow partem daqui, sempre grudados
    return vec3(aDados.w * 1.5, 7.85, 0.) * aDados.x
         + gira(vec3(0., 3.0, 0.) * aDados.x, d.braco, d.inclina * .6);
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
  const { bpm = 180, offset = .085, elevacao = 0 } = opts; // elevacao>0 exige subir personagens junto
  const U = { uT: { value: 0 }, uBeat: { value: 0 }, uEnergia: { value: .5 },
    uIntensidade: { value: .5 }, uPico: { value: 0 }, uEscalaRegime: { value: 1.025 },
    uLim: { value: limiares(.5) },
    uReduzido: { value: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 1 : 0 },
    cA: { value: new THREE.Color(CORES[0]) }, cB: { value: new THREE.Color(CORES[1]) },
    cC: { value: new THREE.Color(CORES[2]) } };
  const grupo = new THREE.Group(); grupo.name = 'g2-5-palco';
  const rand = rng(20261230);
  const escalaveis = []; // [geometry, total] p/ setQualidade sem realocar

  /* ---------- layout da plateia: 16 fileiras em arco largo, longe ---------- */
  // Fonte única pessoas+degraus: zBase 64..115, arco z += x²/460 (bordas
  // mais longe), pés -4,15..+10,1. Corredor central afunila 10 -> 1,75.
  const FILAS = 16, pessoas = []; // [x, pesY, z]
  const fila = f => ({ zBase: 64 + f * 3.4, meiaLarg: 52 + f * 2.1,
    pesY: -4.15 + f * .95, corredor: Math.max(1.75, 10 - f * .55) });
  const zArco = (f, x) => fila(f).zBase + x * x / 460;
  for (let f = 0; f < FILAS; f++) {
    const { meiaLarg, pesY, corredor } = fila(f);
    for (let x = -meiaLarg + (f % 2) * 1.19; x <= meiaLarg; x += 2.38) {
      const px = x + (rand() - .5) * .7;
      if (Math.abs(px) < corredor) continue; // corredor/escada da câmera
      pessoas.push([px, pesY, zArco(f, px) + (rand() - .5) * .6]); // 1ª fileira z≥63,7
    }
  }
  const N = pessoas.length;

  /* ---------- deck largo/alto + degraus/props (1 InstancedMesh de caixas) ---------- */
  // Deck topo y=elevacao (0), base afunda na saia do app.js; arena y=-4,6
  // é o chão do app.js (sem disco duplicado aqui = sem z-fight de chão).
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x241448, roughness: .35, metalness: .55 });
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(44, 45.5, 4.4, 72), deckMat);
  deck.scale.z = .68; deck.position.set(0, elevacao - 2.2, -4); deck.receiveShadow = true; grupo.add(deck);

  const caixas = []; // x,y,z,sx,sy,sz,ry,cor
  const caixa = (x, y, z, sx, sy, sz, ry = 0, cor = 0x1a1233) => caixas.push([x, y, z, sx, sy, sz, ry, cor]);
  const solida = (x, z, sx, sz, topo, ry = 0, cor) => // caixa da arena (-4,68 afundada) até topo
    caixa(x, (topo - 4.68) / 2, z, sx, topo + 4.68, sz, ry, cor);
  for (let f = 0; f < FILAS; f++) { // degraus: folga 0,08 entre segmentos e fileiras (sem face coplanar)
    const { meiaLarg, pesY, corredor } = fila(f), cor = f % 2 ? 0x221647 : 0x1b1238;
    for (let x = -meiaLarg - 2; x <= meiaLarg + 2; x += 7.8) {
      const escada = Math.abs(x) < corredor + 3.9; // corredor vira escada 0,55 abaixo dos pés
      solida(x, zArco(f, x), 7.72, 3.32, pesY - .05 - (escada ? .55 : 0),
        -Math.atan(2 * x / 460), escada ? 0x191031 : cor);
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) // escadas laterais fora do deck (x±49,5), descendo p/ arena
      solida(s * 49.5, 2 + i * 3.4, 5, 3.32, elevacao - .12 - i * 1.05, 0, 0x1d1440);
    for (let i = 0; i < 4; i++) // torres de som fora da performance (x±52, z=-22), sobre a arena
      caixa(s * 52, -2.55 + i * 4.2, -22, 7, 4.3, 5, -s * .14, 0x120b26);
    caixa(s * 52, 13.1, -22, 7, 1.6, 5, -s * .14, 0x120b26);
    caixa(s * 17, elevacao + .9, -27, 9, 2.1, 4, 0, 0x1d1440); // praticáveis atrás (z≤-25, afundados 0,15)
  }
  for (let x = -50.75; x <= 50.75; x += 7.25) { // grade baixa antes da plateia (z=57, vão central)
    if (Math.abs(x) < 11) continue;
    caixa(x, -3.85, 57, 7.17, 1.5, .3, 0, 0x2a1c52);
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
    new THREE.MeshStandardMaterial({ color: 0x05030d, roughness: .8 }), 16);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    let i = 0; for (const s of [-1, 1]) for (let j = 0; j < 4; j++) for (const dx of [-1.7, 1.7])
      falantes.setMatrixAt(i++, m.compose(new THREE.Vector3(s * 52 + dx, -2.55 + j * 4.2, -19.3), q, new THREE.Vector3(1, 1, 1))); }
  grupo.add(falantes);

  /* ---------- chão LED elíptico do deck + borda chase no perímetro ---------- */
  // Elipses concêntricas com o deck (centro z=-4), fora da performance:
  // LED rx=42,5/rz=28,9 a y=+0,10; borda rx=43,4/rz=29,5 a y=+0,22.
  // Separação ≥0,10 entre deck/LED/borda + depthWrite off = sem z-fight
  // e sem círculo torto cruzando o centro (antes r=44 solto sobre tudo).
  const chaoLED = new THREE.Mesh(new THREE.CircleGeometry(1, 96), shader(`
    varying vec2 vP; void main(){ vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec2 vP; uniform vec3 cA, cB, cC; ${COMUM}
    void main(){
      float r = length(vP), ang = atan(vP.y, vP.x); // r normalizado 0..1 na elipse
      float anel = smoothstep(.92, 1., sin(r * 57. - uBeat * 3.14159));       // onda sai do centro no beat
      float raio = smoothstep(.96, 1., sin(ang * 36.)) * smoothstep(1., .55, r);
      float pulso = exp(-fract(uBeat) * 3.5) * uEnergia;
      vec3 cor = mix(cA, cB, smoothstep(.18, .6, r)); cor = mix(cor, cC, smoothstep(.6, 1., r));
      float a = (anel * .5 + raio * .35) * (.35 + pulso) * smoothstep(1., .92, r) * smoothstep(.04, .2, r);
      gl_FragColor = vec4(cor * a, a);
    }`, U, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  chaoLED.rotation.x = -Math.PI / 2; chaoLED.scale.set(42.5, 28.9, 1);
  chaoLED.position.set(0, elevacao + .1, -4); chaoLED.renderOrder = 2; grupo.add(chaoLED);

  const borda = new THREE.Mesh(new THREE.RingGeometry(.962, 1, 128), shader(`
    varying vec2 vP; void main(){ vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec2 vP; uniform vec3 cA, cB, cC; ${COMUM}
    void main(){
      float seg = floor((atan(vP.y, vP.x) / 6.28318 + .5) * 96.);
      float chase = step(.5, fract(seg / 3. - uBeat * .5));                    // chase a cada meio beat
      vec3 cor = mod(seg, 3.) < .5 ? cA : (mod(seg, 3.) < 1.5 ? cB : cC);
      gl_FragColor = vec4(cor * (.35 + 1.3 * chase * uEnergia), 1.);
    }`, U, { side: THREE.DoubleSide, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  borda.rotation.x = -Math.PI / 2; borda.scale.set(43.4, 29.5, 1); // escala y vira z após girar
  borda.position.set(0, elevacao + .22, -4); borda.renderOrder = 3; grupo.add(borda);

  /* ---------- plateia: corpo/cabeça (N) + braços/bastões/halo/glow (2N) ---------- */
  const pos = new Float32Array(N * 3), dados = new Float32Array(N * 4);
  const pos2 = new Float32Array(N * 6), dados2 = new Float32Array(N * 8); // 2 mãos intercaladas
  pessoas.forEach((p, i) => {
    const esc = .88 + rand() * .28, cor = Math.floor(rand() * 5), seed = rand();
    pos.set(p, i * 3); dados.set([esc, cor, seed, 0], i * 4);
    for (const [j, lado] of [[0, 1], [1, -1]]) {
      pos2.set(p, (i * 2 + j) * 3); dados2.set([esc, cor, seed, lado], (i * 2 + j) * 4);
    }
  });
  const plateia = (base, vert, frag = FRAG_SOLIDO, extra = {}, maos = false) => {
    const g = instanciar(base, maos ? pos2 : pos, maos ? dados2 : dados);
    escalaveis.push([g, maos ? 2 * N : N]);
    const mesh = new THREE.Mesh(g, shader(vert, frag, U, extra));
    mesh.frustumCulled = false; grupo.add(mesh); return mesh;
  };
  plateia(new THREE.CapsuleGeometry(1.6, 5.6, 3, 8), `${VERT_INST}
    void main(){
      Danca d = danca(aDados.z, 0.);
      vec3 p = position * aDados.x; p.y += 4.4 * aDados.x;
      vCor = mix(vec3(.05,.04,.11), vec3(.13,.09,.24), hash(aDados.z * 91.));
      vLuz = .55 + .45 * max(normal.y, 0.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pessoa(p, d), 1.);
    }`);
  plateia(new THREE.SphereGeometry(1.08, 8, 6), `${VERT_INST}
    void main(){
      Danca d = danca(aDados.z, 0.);
      vec3 p = position * aDados.x;
      p = gira(p, d.cabeca, 0.); p.y += 9.6 * aDados.x; // cabeça: 1,35x corpo, atraso 0,25 rad (S4)
      vCor = mix(vec3(.10,.08,.17), vec3(.22,.16,.33), hash(aDados.z * 57.));
      vLuz = .6 + .5 * max(normal.y, 0.) + .2 * uPico;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pessoa(p, d), 1.);
    }`);
  const bracoGeo = new THREE.CapsuleGeometry(.42, 2.3, 3, 6); bracoGeo.translate(0, 1.57, 0);
  plateia(bracoGeo, `${VERT_INST}
    void main(){
      Danca d = danca(aDados.z, aDados.w);
      vec3 ombro = vec3(aDados.w * 1.5, 7.85, 0.) * aDados.x;
      vec3 p = ombro + gira(position * aDados.x, d.braco, d.inclina * .6);
      vCor = mix(vec3(.05,.04,.11), vec3(.13,.09,.24), hash(aDados.z * 91.)); // mesma silhueta do corpo
      vLuz = .55 + .45 * max(normal.y, 0.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pessoa(p, d), 1.);
    }`, FRAG_SOLIDO, {}, true);
  const bastaoGeo = new THREE.CylinderGeometry(.15, .19, 2.9, 6); bastaoGeo.translate(0, 1.45, 0);
  const vertBastao = `${VERT_INST}
    varying float vGrad;
    void main(){
      Danca d = danca(aDados.z, aDados.w);
      vec3 p = mao(d) + gira(position * aDados.x, d.bastao, d.inclina);
      vCor = corPaleta(aDados.y);
      vGrad = clamp(position.y / 2.9, 0., 1.);
      vLuz = 1.;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pessoa(p, d), 1.);
    }`;
  plateia(bastaoGeo, vertBastao, `varying vec3 vCor; varying float vLuz, vGrad;
    uniform float uPico;
    void main(){ gl_FragColor = vec4(vCor * (1.25 + .85 * vGrad + .45 * uPico), 1.); }`,
    {}, true);
  const haloGeo = new THREE.CylinderGeometry(.34, .38, 3.0, 8, 1, true); haloGeo.translate(0, 1.5, 0);
  plateia(haloGeo, vertBastao, `varying vec3 vCor; varying float vLuz, vGrad;
    uniform float uPico;
    void main(){ float a = max(0., sin(vGrad * 3.14159)) * (.16 + .10 * uPico);
      gl_FragColor = vec4(vCor * a, a); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }, true);
  // brilho na ponta dos bastões (Points aditivos, mesma fórmula da ponta)
  { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos2, 3));
    g.setAttribute('aDados', new THREE.BufferAttribute(dados2, 4));
    escalaveis.push([g, 2 * N]);
    const glow = new THREE.Points(g, shader(`
      attribute vec4 aDados; varying vec3 vCor;
      ${COMUM}
      ${DANCA}
      vec3 gira(vec3 p, float az, float ax){
        float cz = cos(az), sz = sin(az), cx = cos(ax), sx = sin(ax);
        p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
        return vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
      }
      void main(){
        Danca d = danca(aDados.z, aDados.w);
        vec3 maoP = vec3(aDados.w * 1.5, 7.85, 0.) * aDados.x
                  + gira(vec3(0., 3.0, 0.) * aDados.x, d.braco, d.inclina * .6);
        vec3 p = maoP + gira(vec3(0., 2.9, 0.) * aDados.x, d.bastao, d.inclina);
        p = gira(p, d.balanco, 0.);
        vec2 fora = normalize(position.xz), direita = vec2(fora.y, -fora.x);
        vec3 mundo = position + vec3(direita.x * p.x + fora.x * p.z, p.y + d.pulo,
                                     direita.y * p.x + fora.y * p.z);
        vCor = corPaleta(aDados.y);
        vec4 mv = modelViewMatrix * vec4(mundo, 1.);
        gl_PointSize = (70. + 50. * uIntensidade + 40. * uPico) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`, `
      varying vec3 vCor;
      void main(){ float d = length(gl_PointCoord - .5);
        gl_FragColor = vec4(vCor, smoothstep(.5, 0., d) * .5); }`, U,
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
      vec3 p = vec3((aSeed.y * 2. - 1.) * 40. + sin(uT * (1. + aSeed.w) + aSeed.x * 40.) * 2.2,
                    mix(44., .3, ciclo),
                    -26. + aSeed.z * 56. + cos(uT * .8 + aSeed.y * 30.) * 1.6);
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
      vec3 o = origem < .5 ? vec3(-52., 15., -22.) : origem < 1.5 ? vec3(52., 15., -22.)
             : origem < 2.5 ? vec3(-26., 32., -38.) : origem < 3.5 ? vec3(26., 32., -38.)
             : vec3(0., 40., -42.); // torres/fundo, acima e atrás da performance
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

  let limAtuais = U.uLim.value;
  return {
    grupo,
    // chamar no loop com audio.currentTime; estado = estadoMusica(t) (opcional)
    update(t, estado) {
      const I = clamp01(estado?.intensidade ?? estado?.plateia?.energia ?? energia(t));
      U.uT.value = t; U.uBeat.value = (t - offset) * bpm / 60;
      U.uEnergia.value = I; U.uIntensidade.value = I;
      U.uPico.value = clamp01(estado?.pico);
      U.uEscalaRegime.value = 1.25 - .45 * I;
      const novos = limiares(I); // S4: só reescreve se mudar >0,01
      if (novos.some((v, i) => Math.abs(v - limAtuais[i]) > .01)) U.uLim.value = limAtuais = novos;
    },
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
    stats: { plateia: N, bastoes: 2 * N, confete: 2500, pirotecnia: 1600, draws: 13, bpm, offset,
      deck: { rx: 44, rz: 29.9, centroZ: -4, topoY: elevacao }, arenaY: -4.6,
      plateiaZ: [64, 115], performance: { x: 34, zMin: -20, zMax: 18 } },
    dispose() { grupo.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}
