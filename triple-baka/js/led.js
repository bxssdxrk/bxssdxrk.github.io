// G2-2 — Painel de LED reativo ao áudio (substitui a "parede de LED" do app.js).
// Ponytail: mesmo cilindro/uniforms de hoje (cA/cB/cC na ordem CHARS: Miku, Teto,
// Neru) p/ o coordenador trocar só a criação + 1 linha do loop + 1 chamada no play.
// Relógio mestre = audio.currentTime (pausa congela, seek pula junto, speed acompanha).
// EQ real via AnalyserNode; sem WebAudio/contexto suspenso, cai p/ procedural no
// mesmo relógio — nunca fica preto nem dessincronizado.
// Padrões trocam a cada 4 compassos na grade medida pelo G2-4/G2-5 no áudio
// real (180 BPM, offset 0,057s): 5,333s por padrão, alinhado com luzes/palco.
// shortcut: sem mapa de seções/letra; se o G2 fechar cues, virar tabela de cues.

import * as THREE from 'three';

const COLS = 64;

function texturaTexto() {
  // Gerada 1x na criação (zero custo por frame no celular): máscara branca,
  // a cor vem do shader (zonas das três + pulso do grave).
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 192;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '900 118px system-ui, "Segoe UI", Roboto, sans-serif';
  try { ctx.letterSpacing = '10px'; } catch { /* navegador sem letterSpacing: ok */ }
  ctx.fillText('TRIPLE BAKA', cv.width / 2, cv.height / 2 + 4);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// opcoes.onBatida: chamado no ataque forte de grave (mesmo cooldown do strobe);
// o coordenador pode ligar em fumaca.pulso() do G2-3 sem outro AnalyserNode.
export function criarParedeLED(cores = ['#39c5bb', '#ff5d8f', '#ffd23f'], opcoes = {}) {
  // dados do EQ: 64 colunas x 2 linhas (linha 0 = nível, linha 1 = pico c/ queda)
  const eqDados = new Uint8Array(COLS * 2 * 4);
  const eqTex = new THREE.DataTexture(eqDados, COLS, 2, THREE.RGBAFormat);
  eqTex.magFilter = eqTex.minFilter = THREE.LinearFilter;
  eqTex.needsUpdate = true;

  const uniforms = {
    uT: { value: 0 },                       // tempo da MÚSICA (s), não performance.now
    cA: { value: new THREE.Color(cores[0]) }, // Miku
    cB: { value: new THREE.Color(cores[1]) }, // Teto
    cC: { value: new THREE.Color(cores[2]) }, // Neru
    uEq: { value: eqTex },
    uTexto: { value: texturaTexto() },
    uNivel: { value: new THREE.Vector3() },   // grave, médio, agudo (0..1)
    uAudioOn: { value: 0 },                   // 1 = EQ real do AnalyserNode
    uFlash: { value: 0 },                     // strobe controlado (ver atualizar)
  };

  const mesh = new THREE.Mesh(
    // mesma geometria/posição da parede atual: integração não mexe no palco
    new THREE.CylinderGeometry(78, 78, 46, 64, 1, true, Math.PI * .72, Math.PI * .56),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, fog: false, uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform float uT, uAudioOn, uFlash;
        uniform vec3 cA, cB, cC, uNivel;
        uniform sampler2D uEq, uTexto;

        // vUv.x cresce p/ a ESQUERDA da tela (cilindro visto por dentro):
        // q.x = esquerda->direita p/ texto não sair espelhado e zonas casarem
        // com o palco (Neru esquerda, Miku centro, Teto direita).
        vec3 zona(float x){
          vec3 c = mix(cC, cA, smoothstep(.27, .41, x));
          return mix(c, cB, smoothstep(.59, .73, x));
        }
        float hash(float n){ return fract(sin(n) * 43758.5453); }
        float nivelCol(float col){ // 0..1, real ou procedural no relógio da música
          float real = texture2D(uEq, vec2((col + .5) / ${COLS}., .25)).r;
          float fake = .28 + .62 * abs(sin(uT * 2.1 + hash(col) * 19.))
                     * (.72 + .28 * sin(uT * .83 + col * .34));
          return mix(fake, real, uAudioOn);
        }
        float picoCol(float col){
          return mix(nivelCol(col), texture2D(uEq, vec2((col + .5) / ${COLS}., .75)).r, uAudioOn);
        }

        vec3 padrao(float p, vec2 q){
          float col = floor(q.x * ${COLS}.);
          float eq = nivelCol(col);
          vec3 cor = zona(q.x);
          if (p < .5) {                       // 0: equalizador segmentado + pico
            float seg = step(fract(q.y * 26.), .68) * step(.14, fract(q.x * ${COLS}.));
            float barra = step(q.y, eq * .92) * seg;
            float pico = step(abs(q.y - picoCol(col) * .92), .014) * seg;
            vec3 c = cor * (0.75 + q.y * .85) * barra;
            return c + mix(cor, vec3(1.), .65) * pico * 1.2;
          }
          if (p < 1.5) {                      // 1: silhueta do EQ + ondas diagonais
            float suave = mix(eq, texture2D(uEq, vec2(q.x, .25)).r, uAudioOn);
            float corpo = smoothstep(suave * .92 + .012, suave * .92 - .012, q.y);
            float onda = .5 + .5 * sin(q.x * 34. - uT * 3.2 + q.y * 9. + eq * 5.);
            float crista = smoothstep(.035, 0., abs(q.y - suave * .92));
            return cor * corpo * (.32 + .5 * onda) + mix(cor, vec3(1.), .5) * crista * 1.1;
          }
          if (p < 2.5) {                      // 2: matriz de pontos (onda do centro)
            vec2 grade = vec2(72., 24.);
            vec2 cel = floor(q * grade);
            float e = nivelCol(floor(cel.x / grade.x * ${COLS}.));
            float d = distance(q, vec2(.5, .42)) * 2.1;
            float forca = clamp(e * 1.15 - cel.y / grade.y * .85
                          + .35 * sin(d * 9. - uT * 4.5) * (.35 + uNivel.x), 0., 1.);
            float ponto = smoothstep(.46, .30, length(fract(q * grade) - .5));
            return zona(cel.x / grade.x) * ponto * forca * 1.35;
          }
          // 3: anéis expandindo + feixes nas três posições
          vec2 c = vec2((q.x - .5) * 2.3, q.y - .42);
          float anel = .5 + .5 * sin(length(c) * 17. - uT * 5.2);
          anel = pow(anel, 3.) * (.35 + .65 * uNivel.z);
          float feixe = 0.;
          feixe += exp(-pow((q.x - .17) * 13., 2.));
          feixe += exp(-pow((q.x - .50) * 13., 2.));
          feixe += exp(-pow((q.x - .83) * 13., 2.));
          feixe *= q.y * (.22 + .78 * uNivel.x);
          return cor * (anel * .9 + feixe * .85);
        }

        void main(){
          vec2 q = vec2(1. - vUv.x, vUv.y);
          float bloco = max(uT - .085, 0.) / 5.3333;  // 4 compassos @180BPM (G2-4)
          float p = mod(floor(bloco), 4.);
          vec3 cor = padrao(p, q);
          float fade = smoothstep(.92, 1., fract(bloco)); // crossfade na virada
          if (fade > 0.) cor = mix(cor, padrao(mod(p + 1., 4.), q), fade);

          vec3 fundo = mix(vec3(.025, .012, .07), vec3(.06, .02, .13), q.y);
          fundo += zona(q.x) * .05 * (0.5 + uNivel.x); // respiro de cor c/ o grave
          cor += fundo;

          // texto TRIPLE BAKA: faixa superior, pulsa (escala+brilho) com o grave
          float tx = .5 + (q.x - .5) / (1. + .035 * uNivel.x);
          vec2 tuv = vec2(tx, (q.y - .79) / .185);
          if (tuv.y > 0. && tuv.y < 1.) {
            float a = texture2D(uTexto, tuv).a;
            float brilho = texture2D(uTexto, tuv + vec2(.004, 0.)).a
                         + texture2D(uTexto, tuv - vec2(.004, 0.)).a
                         + texture2D(uTexto, tuv + vec2(0., .03)).a
                         + texture2D(uTexto, tuv - vec2(0., .03)).a;
            vec3 corTexto = mix(zona(q.x), vec3(1.), .38 + .25 * uNivel.x);
            cor += corTexto * (a * (1.05 + .75 * uNivel.x) + brilho * .10);
          }

          // strobe controlado: só borda do painel, teto baixo (disparo no JS
          // tem cooldown >= 450ms = < 3 flashes/s, limite WCAG de fotossensibilidade)
          float borda = smoothstep(.30, .0, min(min(q.x, 1. - q.x), min(q.y, 1. - q.y)));
          cor += vec3(1.) * uFlash * borda * .34;

          cor *= .62 + .05 * step(fract(q.y * 52.), .8); // integrador: LED não apaga o trio // linhas de LED, sem moiré forte
          gl_FragColor = vec4(cor, 1.);
        }`,
    }));
  mesh.position.y = 21;

  /* ---------- áudio reativo (opcional, com fallback) ---------- */
  let ctx = null, analyser = null, freq = null;
  const picos = new Float32Array(COLS);
  const reduzMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let strobe = !reduzMovimento;
  let ultimoReal = performance.now(), ultimoT = -1, ultimoFlash = 0, graveAnt = 0;

  // Chamar no gesto de play (tocar) e a cada play: cria 1x, depois só resume().
  // ATENÇÃO: createMediaElementSource reroteia o <audio> — por isso o destino
  // é conectado aqui dentro; se algo falhar, uAudioOn fica 0 e o EQ procedural
  // assume (o som NUNCA pode depender disto p/ sair).
  function conectarAudio(audio) {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = .55;
        freq = new Uint8Array(analyser.frequencyBinCount);
        ctx.createMediaElementSource(audio).connect(analyser);
        analyser.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = analyser = null; uniforms.uAudioOn.value = 0; }
  }

  function lerEq() {
    analyser.getByteFrequencyData(freq);
    const hzPorBin = ctx.sampleRate / analyser.fftSize;
    let grave = 0, medio = 0, agudo = 0;
    for (let i = 0; i < COLS; i++) {
      // colunas log 40Hz..12kHz (linear desperdiçaria metade do painel no agudo)
      const f = 40 * Math.pow(12000 / 40, i / (COLS - 1));
      const bin = Math.min(freq.length - 1, Math.round(f / hzPorBin));
      const v = Math.min(1, Math.pow(freq[bin] / 255, 1.25) * 1.18);
      eqDados[i * 4] = v * 255; eqDados[i * 4 + 3] = 255;
      if (i < 10) grave += v / 10; else if (i < 34) medio += v / 24; else agudo += v / 30;
    }
    return [grave, medio, agudo];
  }

  // 1x por frame no loop existente. audio = elemento #audio (relógio mestre).
  function atualizar(audio) {
    const agora = performance.now();
    const dtReal = Math.min(.1, (agora - ultimoReal) / 1000);
    ultimoReal = agora;
    const t = audio.currentTime;
    uniforms.uT.value = t;
    if (ultimoT >= 0 && Math.abs(t - ultimoT) > 1) { // seek: limpa flash/picos
      uniforms.uFlash.value = 0; picos.fill(0); graveAnt = 0;
    }
    ultimoT = t;
    uniforms.uFlash.value *= Math.exp(-dtReal * 9); // decai mesmo pausado

    const tocando = !audio.paused && analyser && ctx.state === 'running';
    uniforms.uAudioOn.value = tocando ? 1 : (analyser ? uniforms.uAudioOn.value : 0);
    if (!tocando) return; // pausado: congela EQ/picos/níveis junto com a música

    const [grave, medio, agudo] = lerEq();
    const n = uniforms.uNivel.value, k = 1 - Math.exp(-dtReal * 14);
    n.x += (grave - n.x) * k; n.y += (medio - n.y) * k; n.z += (agudo - n.z) * k;
    for (let i = 0; i < COLS; i++) {
      const v = eqDados[i * 4] / 255;
      picos[i] = Math.max(v, picos[i] - dtReal * .38);
      const j = (COLS + i) * 4;
      eqDados[j] = picos[i] * 255; eqDados[j + 3] = 255;
    }
    eqTex.needsUpdate = true;

    // strobe: só em ataque forte de grave, cooldown 450ms (<3/s), teto no shader
    if (grave > .60 && grave > graveAnt * 1.22 && agora - ultimoFlash >= 450) {
      ultimoFlash = agora;
      if (strobe) uniforms.uFlash.value = 1;
      opcoes.onBatida?.();
    }
    graveAnt = grave;
  }

  return {
    mesh, uniforms, atualizar, conectarAudio,
    setStrobe: v => { strobe = !!v && !reduzMovimento; if (!strobe) uniforms.uFlash.value = 0; },
    get strobe() { return strobe; },
  };
}
