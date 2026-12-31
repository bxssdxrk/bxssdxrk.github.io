// L1 rodada 2 — Painel de LED: visualizador contido + câmeras ao vivo + efeitos.
// Ponytail: mesmo cilindro/uniforms de antes (cA/cB/cC na ordem CHARS: Miku, Teto,
// Neru); integrador troca nada do que já existe e adiciona 1-2 linhas (abaixo).
// Relógio mestre = audio.currentTime (pausa congela, seek pula junto).
//
// API (integrador):
//   const led = criarParedeLED(cores, { onBatida, qualidade }); // como antes
//   led.registrarCena(renderer, scene, { alvos, nomes });       // liga as câmeras
//     alvos: [miku, teto, neru] — função () => Vector3, Object3D, Vector3 ou [x,y,z]
//            (ex.: [0,1,2].map(i => () => posPersonagem(i)); cópia é feita na hora)
//     nomes: ['MIKU','TETO','NERU'] (rótulos CAM 1..3; CAM 4 GERAL, CAM 5 PLATEIA)
//   led.atualizar(audio, estadoMusica(audio.currentTime));      // estado é opcional
//   led.aoEvento(ev);          // opcional: diretor (criarDiretor) avisa frase/drop/break
//   led.definirModo(modo, cam);// opcional: direção força modo (nome, 0..8 ou 'camera')
//   led.setQualidade('baixa'|'media'|'alta'); led.setStrobe(bool); led.estado()
// Sem registrarCena: só efeitos (câmera/kaleidoscópio nunca entram). Sem estadoMusica:
// troca de modo na grade de 4 compassos (5,333s) como antes. Com estado: seção/
// intensidade escolhem o clima (vale=calmo sem câmera, refrão/drop=câmera+forte) e
// estado.led.modo (direção S3), se vier, manda. estado.pico vira brilho de borda.
//
// Visualizador (feedback bx "muito sensível, amplitude alta"; parâmetros MEDIDOS
// pelo S4 em research/musica/params.md — saturação >=0,92: 38,8% -> ~0%):
// min/maxDecibels -76/-23, smoothing 0,78, v=min(0,90,(byte/255)^1,2*(0,86+0,006i)),
// envelope attack 45ms/release 240ms por coluna, ganho de seção 0,72+0,28*intensidade
// (sem AGC: a dinâmica verso/refrão é só ~1,5dB e normalizar apagaria vale/pico).
// Strobe só em pico>0,75 (cruzamento/evento, cooldown 450ms); grave só p/ onBatida.
// Câmera: 1 render target pequeno (512×288 média), render a ~30fps SÓ com clipe/
// kaleidoscópio ativo, reaproveita a cena (LED oculto no passe p/ não realimentar
// a própria textura). Custo: +1 passe de cena em meia resolução nesses trechos.

import * as THREE from 'three';

const COLS = 64;
export const MODOS = ['equalizador', 'silhueta', 'pontos', 'aneis', 'ondas',
  'particulas', 'texto', 'eq-espelho', 'kaleidoscopio', 'camera'];
const TAM_RT = { baixa: [384, 216], media: [512, 288], alta: [640, 360] };
// pools por clima: câmera ~1/5 no misto, ~1/4 no forte, nunca no calmo (depoluição)
const POOLS = {
  calmo: [4, 6, 2, 5, 1],
  misto: [0, 4, 'camera', 7, 2, 5, 1, 'camera', 3, 6],
  forte: ['camera', 7, 8, 0, 'camera', 4, 3, 5],
};
const SEQ_CAM = [0, 3, 1, 4, 2, 3]; // close Miku, geral, close Teto, plateia, close Neru, geral
// bx rodada 3: de 1:12 a 1:33 (72–93s), cada entrada em câmera ao vivo sorteia
// o foco — Teto 50%, Miku 25%, Neru 25% (índices em alvos) — e mantém até sair.
export const sortearFocoTrecho = (r = Math.random()) => r < .5 ? 1 : r < .75 ? 0 : 2;

function texturaTexto() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 192;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '900 118px system-ui, "Segoe UI", Roboto, sans-serif';
  try { ctx.letterSpacing = '10px'; } catch { /* sem letterSpacing: ok */ }
  ctx.fillText('TRIPLE BAKA', cv.width / 2, cv.height / 2 + 4);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// atlas de rótulos da transmissão: 8 linhas (CAM 1..5, REC, AO VIVO, livre)
function texturaRotulos(nomes) {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 640;
  const ctx = cv.getContext('2d');
  ctx.font = '800 46px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 10;
  const linha = (i, txt, cor = '#fff') => { ctx.fillStyle = cor; ctx.fillText(txt, 18, i * 80 + 42); };
  nomes.slice(0, 5).forEach((n, i) => linha(i, `CAM ${i + 1} · ${n}`));
  ctx.fillStyle = '#ff2b2b'; ctx.fillText('●', 18, 5 * 80 + 42);
  ctx.fillStyle = '#fff'; ctx.fillText('REC', 78, 5 * 80 + 42);
  linha(6, 'AO VIVO');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function criarParedeLED(cores = ['#39c5bb', '#ff5d8f', '#ffd23f'], opcoes = {}) {
  const eqDados = new Uint8Array(COLS * 2 * 4);
  const eqTex = new THREE.DataTexture(eqDados, COLS, 2, THREE.RGBAFormat);
  eqTex.magFilter = eqTex.minFilter = THREE.LinearFilter;
  eqTex.needsUpdate = true;

  const [rtW, rtH] = TAM_RT[opcoes.qualidade] || TAM_RT.media;
  const rt = new THREE.WebGLRenderTarget(rtW, rtH, { samples: 0 });
  // sem colorSpace no RT: guarda linear, OutputPass do app faz ACES+sRGB 1x só

  let nomes = ['MIKU', 'TETO', 'NERU', 'GERAL', 'PLATEIA'];
  const uniforms = {
    uT: { value: 0 },
    cA: { value: new THREE.Color(cores[0]) },
    cB: { value: new THREE.Color(cores[1]) },
    cC: { value: new THREE.Color(cores[2]) },
    uEq: { value: eqTex },
    uTexto: { value: texturaTexto() },
    uRotulos: { value: texturaRotulos(nomes) },
    uCam: { value: rt.texture },
    uNivel: { value: new THREE.Vector3() },
    uAudioOn: { value: 0 },
    uFlash: { value: 0 },
    uModo: { value: 4 }, uModoProx: { value: 4 }, uFade: { value: 1 },
    uCamMix: { value: 0 }, uCamIdx: { value: 0 },
    uFase: { value: 0 }, uTextoTopo: { value: 1 }, // fase das ondas (vel. por intensidade)
  };

  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(78, 78, 46, 64, 1, true, Math.PI * .72, Math.PI * .56),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, fog: false, uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform float uT, uAudioOn, uFlash, uModo, uModoProx, uFade;
        uniform float uCamMix, uCamIdx, uFase, uTextoTopo;
        uniform vec3 cA, cB, cC, uNivel;
        uniform sampler2D uEq, uTexto, uRotulos, uCam;

        // q.x esquerda->direita (cilindro por dentro espelha): texto legível e
        // zonas casam com o palco (Neru esquerda, Miku centro, Teto direita).
        vec3 zona(float x){
          vec3 c = mix(cC, cA, smoothstep(.27, .41, x));
          return mix(c, cB, smoothstep(.59, .73, x));
        }
        float hash(float n){ return fract(sin(n) * 43758.5453); }
        float nivelCol(float col){
          float real = texture2D(uEq, vec2((col + .5) / ${COLS}., .25)).r;
          float fake = .18 + .48 * abs(sin(uT * 1.7 + hash(col) * 19.))
                     * (.75 + .25 * sin(uT * .7 + col * .34));
          return mix(fake, real, uAudioOn);
        }
        float picoCol(float col){
          return mix(nivelCol(col), texture2D(uEq, vec2((col + .5) / ${COLS}., .75)).r, uAudioOn);
        }
        float rotulo(float linha, vec2 uv, float crop){
          if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return 0.;
          return texture2D(uRotulos, vec2(uv.x * crop, 1. - (linha + 1. - uv.y) / 8.)).a;
        }

        vec3 padrao(float p, vec2 q){
          float col = floor(q.x * ${COLS}.);
          float eq = nivelCol(col);
          vec3 cor = zona(q.x);
          if (p < .5) {                       // 0: equalizador segmentado + pico
            float seg = step(fract(q.y * 26.), .68) * step(.14, fract(q.x * ${COLS}.));
            float barra = step(q.y, eq * .92) * seg;
            float pico = step(abs(q.y - picoCol(col) * .92), .012) * seg;
            return cor * (.62 + q.y * .62) * barra
                 + mix(cor, vec3(1.), .6) * pico * .8;
          }
          if (p < 1.5) {                      // 1: silhueta do EQ + ondas diagonais
            float suave = mix(eq, texture2D(uEq, vec2(q.x, .25)).r, uAudioOn);
            float corpo = smoothstep(suave * .92 + .012, suave * .92 - .012, q.y);
            float onda = .5 + .5 * sin(q.x * 30. - uFase * 2.6 + q.y * 8. + eq * 4.);
            float crista = smoothstep(.03, 0., abs(q.y - suave * .92));
            return cor * corpo * (.22 + .34 * onda) + mix(cor, vec3(1.), .5) * crista * .75;
          }
          if (p < 2.5) {                      // 2: matriz de pontos (onda do centro)
            vec2 grade = vec2(72., 24.);
            vec2 cel = floor(q * grade);
            float e = nivelCol(floor(cel.x / grade.x * ${COLS}.));
            float d = distance(q, vec2(.5, .42)) * 2.1;
            float forca = clamp(e * 1.05 - cel.y / grade.y * .8
                          + .28 * sin(d * 8. - uFase * 3.6) * (.3 + uNivel.x), 0., .85);
            float ponto = smoothstep(.46, .30, length(fract(q * grade) - .5));
            return zona(cel.x / grade.x) * ponto * forca * .95;
          }
          if (p < 3.5) {                      // 3: anéis + feixes nas três posições
            vec2 c = vec2((q.x - .5) * 2.3, q.y - .42);
            float anel = pow(.5 + .5 * sin(length(c) * 15. - uFase * 4.2), 3.)
                       * (.45 + .75 * uNivel.z);
            float feixe = exp(-pow((q.x - .17) * 13., 2.))
                        + exp(-pow((q.x - .50) * 13., 2.))
                        + exp(-pow((q.x - .83) * 13., 2.));
            feixe *= q.y * (.30 + .85 * uNivel.x);
            return cor * (anel * .65 + feixe * .6);
          }
          if (p < 4.5) {                      // 4: ondas (fitas senoidais contidas)
            vec3 c = vec3(0.);
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float amp = .07 + .13 * (i == 0 ? uNivel.x : i == 1 ? uNivel.y : uNivel.z);
              float y = .42 + (fi - 1.) * .13
                      + amp * sin(q.x * (7. + fi * 3.) - uT * (1.6 + fi * .5) + fi * 2.1)
                      + .03 * sin(q.x * 23. - uT * 3.1 + fi);
              float d = q.y - y;
              c += zona(fract(q.x + fi * .33)) * exp(-d * d * 260.) * .55;
              c += zona(q.x) * exp(-d * d * 26.) * .10;
            }
            return c;
          }
          if (p < 5.5) {                      // 5: partículas reativas (densidade=nível)
            vec2 grade = vec2(56., 20.);
            vec2 cel = floor(q * grade);
            float h = hash(cel.x * 17.3 + cel.y * 91.7);
            float sobe = fract(cel.y / grade.y + uT * (.015 + .035 * h) * (1. + uNivel.y));
            vec2 centro = vec2(cel.x / grade.x + (.2 + .6 * hash(h * 7.)) / grade.x,
                               sobe);
            vec2 d = (q - centro) * vec2(2.98, 1.);
            float raio = .010 + .016 * h * (0.6 + uNivel.x);
            float ativa = step(h, .30 + .50 * uNivel.y);
            float ponto = smoothstep(raio, raio * .3, length(d));
            return zona(q.x) * ponto * ativa * (.55 + .45 * h);
          }
          if (p < 6.5) {                      // 6: TRIPLE BAKA grande animado
            float fundo = .10 * (.5 + .5 * sin(q.x * 12. - uT * 1.8 + q.y * 5.));
            float bounce = .016 * sin(q.x * 17. - uT * 4.) * (.4 + uNivel.x);
            float tx = .5 + (q.x - .5) / (1. + .025 * uNivel.x);
            vec2 tuv = vec2(tx, (q.y - .31 - bounce) / .36);
            vec3 c = cor * fundo;
            if (tuv.y > 0. && tuv.y < 1.) {
              float a = texture2D(uTexto, tuv).a;
              float brilho = texture2D(uTexto, tuv + vec2(.005, 0.)).a
                           + texture2D(uTexto, tuv - vec2(.005, 0.)).a
                           + texture2D(uTexto, tuv + vec2(0., .035)).a
                           + texture2D(uTexto, tuv - vec2(0., .035)).a;
              c += mix(cor, vec3(1.), .35) * (a * .95 + brilho * .09);
            }
            return c;
          }
          if (p < 7.5) {                      // 7: EQ estilizado espelhado (centro)
            float d = abs(q.y - .42);
            float seg = step(.16, fract(q.x * ${COLS}.));
            float barra = smoothstep(eq * .34 + .008, eq * .34 - .008, d) * seg;
            float ponta = smoothstep(.02, 0., abs(d - eq * .34)) * seg;
            float pico = smoothstep(.012, 0., abs(d - picoCol(col) * .34)) * seg;
            vec3 grad = mix(cor, vec3(1.), clamp(d * 2.2, 0., .65));
            return grad * barra * (.45 + d * .9) + mix(cor, vec3(1.), .7) * (ponta * .5 + pico * .7);
          }
          // 8: kaleidoscópio do palco (amostra a câmera ao vivo dobrada)
          vec2 c = (q - .5) * vec2(2.98, 1.);
          float ang = atan(c.y, c.x) + uT * .06;
          float segA = 6.28318 / 8.;
          ang = abs(mod(ang, segA) - segA * .5);
          float r = length(c);
          vec2 dir = vec2(cos(ang), sin(ang));
          vec2 kuv = .5 + dir * (mod(r * 1.15, .62) - .08) * vec2(.62, 1.05);
          vec3 img = texture2D(uCam, clamp(kuv, .01, .99)).rgb;
          return img * .8 + cor * .10 * (.4 + uNivel.x);
        }

        void main(){
          vec2 q = vec2(1. - vUv.x, vUv.y);
          vec3 cor = padrao(uModo, q);
          if (uFade < 1.) cor = mix(cor, padrao(uModoProx, q), uFade);

          vec3 fundo = mix(vec3(.02, .01, .055), vec3(.045, .015, .10), q.y);
          fundo += zona(q.x) * .035 * (0.5 + uNivel.x);
          cor += fundo;
          // escurece atrás do trio para as silhuetas não sumirem no telão
          cor *= 1. - .42 * (1. - smoothstep(.10, .40, abs(q.x - .5))) * (1. - smoothstep(.42, .72, q.y));

          // ---- janela de transmissão (clipe ao vivo) ----
          if (uCamMix > .001) {
            vec2 wMin = vec2(.24, .07), wMax = vec2(.76, .93); // 16:9 no painel ~3:1
            vec2 cuv = (q - wMin) / (wMax - wMin);
            vec2 dq = max(wMin - q, q - wMax) * vec2(2.98, 1.);
            float sdf = length(max(dq, 0.)) + min(max(dq.x, dq.y), 0.);
            float dentro = smoothstep(.004, -.004, sdf);
            vec3 cam = texture2D(uCam, clamp(cuv, 0., 1.)).rgb;
            cam *= .95 + .05 * step(.5, fract(q.y * 170.));        // scanline leve
            cam *= 1. - .32 * smoothstep(.5, .95, length(cuv - .5) * 1.35); // vinheta
            float faixa = step(cuv.y, .10);                        // lower-third
            cam = mix(cam, vec3(.01, .005, .03), faixa * .55);
            cam += vec3(1.) * rotulo(uCamIdx, vec2((cuv.x - .02) / .23, (cuv.y - .01) / .085), .38) * .95;
            float pisca = .3 + .7 * step(0., sin(uT * 4.2));
            cam += vec3(1.) * rotulo(5., vec2((cuv.x - .02) / .12, (cuv.y - .90) / .085), .20) * pisca;
            cam += vec3(1.) * rotulo(6., vec2((cuv.x - .845) / .135, (cuv.y - .90) / .085), .24) * .9;
            cor = mix(cor * .30, cam, dentro * uCamMix);
            float moldura = smoothstep(.014, .005, abs(sdf));
            vec2 canto = min(abs(cuv), abs(cuv - 1.)) * vec2(2.98, 1.);
            float bracket = moldura * step(min(canto.x, canto.y), .10)
                          * step(max(canto.x, canto.y), .16);
            cor += (zona(cuv.x) * moldura * .8 + vec3(1.) * bracket * .9) * uCamMix;
          }

          // texto TRIPLE BAKA na faixa superior (some no modo texto/câmera)
          if (uTextoTopo > .001) {
            float tx = .5 + (q.x - .5) / (1. + .022 * uNivel.x);
            vec2 tuv = vec2(tx, (q.y - .80) / .175);
            if (tuv.y > 0. && tuv.y < 1.) {
              float a = texture2D(uTexto, tuv).a;
              float brilho = texture2D(uTexto, tuv + vec2(.004, 0.)).a
                           + texture2D(uTexto, tuv - vec2(.004, 0.)).a
                           + texture2D(uTexto, tuv + vec2(0., .03)).a
                           + texture2D(uTexto, tuv - vec2(0., .03)).a;
              cor += mix(zona(q.x), vec3(1.), .38 + .18 * uNivel.x)
                   * (a * (1.30 + .55 * uNivel.x) + brilho * .07) * uTextoTopo;
            }
          }

          // borda: pico da música (contido) + strobe controlado (cooldown no JS)
          float borda = smoothstep(.30, .0, min(min(q.x, 1. - q.x), min(q.y, 1. - q.y)));
          cor += vec3(1.) * uFlash * borda * .34;

          // matriz de pixels; some suavemente quando fica menor que a tela resolve
          vec2 grade = q * vec2(330., 112.);
          float visivel = clamp(1.4 - 2.4 * max(fwidth(grade.x), fwidth(grade.y)), 0., 1.);
          float pixel = smoothstep(.62, .34, length(fract(grade) - .5));
          cor *= .57 * mix(1., .35 + 1.25 * pixel, visivel);
          gl_FragColor = vec4(cor, 1.);
        }`,
    }));
  mesh.position.y = 21;

  /* ---------- direção de modos/câmera ---------- */
  let renderer = null, cena = null, alvos = null;
  const cams = Array.from({ length: 5 }, () => new THREE.PerspectiveCamera(40, 16 / 9, .5, 400));
  let modoAtual = 4, modoProx = 4, fadeInicio = -10, camAlvoMix = 0, camAtual = 0;
  let ultimaTroca = -10, blocoAnt = -1, secaoAnt = null, contador = 0, contadorCam = 0;
  let eventoPendente = null, modoDirecaoAnt = null, tAtual = 0;
  const temCena = () => !!(renderer && cena);

  function entrarModo(modo, cam) {
    ultimaTroca = tAtual;
    if (modo === 'camera' || modo === 9) {
      if (!temCena()) return entrarModo(7);
      // câmera forçada pela direção manda; no trecho 72–93s sorteia o foco
      // na entrada (não troca no meio do clipe); fora dele, rodízio normal
      camAtual = cam ?? (tAtual >= 72 && tAtual < 93
        ? sortearFocoTrecho() : SEQ_CAM[contadorCam++ % SEQ_CAM.length]);
      uniforms.uCamIdx.value = camAtual;
      camAlvoMix = 1;
      return; // efeito atual continua de fundo (dim) atrás da janela
    }
    let m = typeof modo === 'string' ? MODOS.indexOf(modo) : modo;
    if (m < 0 || m > 8) m = 4;
    if (m === 8 && !temCena()) m = 4;
    camAlvoMix = 0;
    if (m === modoProx) return; // já indo pra lá: não resetar o crossfade
    modoAtual = uniforms.uFade.value >= 1 ? modoProx : modoAtual;
    modoProx = m;
    fadeInicio = tAtual;
    uniforms.uModo.value = modoAtual;
    uniforms.uModoProx.value = modoProx;
  }

  function trocar(estado, forcarClima) {
    const inten = estado?.intensidade ?? estado?.energiaSuave ?? .5;
    const secao = String(estado?.secao ?? '');
    const clima = forcarClima
      || (/break|silencio|intro/i.test(secao) || inten < .35 ? 'calmo'
        : /refrao|drop|climax/i.test(secao) || inten > .72 ? 'forte' : 'misto');
    const pool = POOLS[clima];
    let item = pool[contador++ % pool.length];
    if (item === modoProx || (item === 'camera' && camAlvoMix > 0))
      item = pool[contador++ % pool.length];
    entrarModo(item);
  }

  /* ---------- áudio reativo: ganho/compressão contidos ---------- */
  let ctx = null, analyser = null, freq = null;
  const picos = new Float32Array(COLS), colSuave = new Float32Array(COLS);
  const reduzMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let strobe = !reduzMovimento;
  let ultimoReal = performance.now(), ultimoT = -1, ultimoFlash = 0, ultimoBatida = 0, graveAnt = 0;
  let ultimoRenderCam = 0, ultimoRenderT = -1;

  function conectarAudio(audio) {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = .78; // S4 medido (era .55)
        analyser.minDecibels = -76;           // S4 (padrão -100)
        analyser.maxDecibels = -23;           // S4 (padrão -30): sem corte duro
        freq = new Uint8Array(analyser.frequencyBinCount);
        ctx.createMediaElementSource(audio).connect(analyser);
        analyser.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = analyser = null; uniforms.uAudioOn.value = 0; }
  }

  let ganhoSecao = 1;
  function lerEq(dt) {
    analyser.getByteFrequencyData(freq);
    const hzPorBin = ctx.sampleRate / analyser.fftSize;
    const ka = 1 - Math.exp(-dt / .045), kr = 1 - Math.exp(-dt / .240); // S4
    let grave = 0, medio = 0, agudo = 0;
    for (let i = 0; i < COLS; i++) {
      const f = 40 * Math.pow(12000 / 40, i / (COLS - 1));
      const bin = Math.min(freq.length - 1, Math.round(f / hzPorBin));
      // curva S4: tilt 0,86->1,24 compensa a inclinação espectral medida
      const v = Math.min(.90, Math.pow(freq[bin] / 255, 1.2) * (.86 + .006 * i));
      colSuave[i] += (v - colSuave[i]) * (v > colSuave[i] ? ka : kr);
      const escrito = colSuave[i] * ganhoSecao;
      eqDados[i * 4] = escrito * 255; eqDados[i * 4 + 3] = 255;
      if (i < 10) grave += escrito / 10;
      else if (i < 34) medio += escrito / 24;
      else agudo += escrito / 30;
    }
    return [grave, medio, agudo];
  }

  /* ---------- câmeras ao vivo ---------- */
  const _alvo = new THREE.Vector3();
  function posAlvo(i) {
    const a = alvos?.[i];
    if (!a) return _alvo.set([0, 16, -16][i] ?? 0, 11, 0); // Miku, Teto, Neru
    const v = typeof a === 'function' ? a() : a;
    if (Array.isArray(v)) return _alvo.set(v[0], v[1], v[2]);
    if (v?.isObject3D) return v.getWorldPosition(_alvo);
    return _alvo.set(v.x, v.y, v.z); // copia já: posPersonagem devolve vetor compartilhado
  }
  function posarCamera(i, t) {
    const cam = cams[i];
    if (i < 3) { // close 3/4 seguindo a menina, dolly/pan lentos de transmissão
      const alvo = posAlvo(i).clone();
      const sinal = alvo.x > 4 ? -1 : 1;
      cam.fov = 36;
      cam.position.set(alvo.x + sinal * 6.5 + Math.sin(t * .3 + i * 2) * 1.4,
        alvo.y + 3 + Math.sin(t * .21 + i) * .7,
        alvo.z + 20 + Math.sin(t * .17 + i * 3) * 1.6);
      cam.lookAt(alvo.x, alvo.y + .5, alvo.z);
    } else if (i === 3) { // plano geral lateral
      cam.fov = 40;
      cam.position.set(-20 + Math.sin(t * .11) * 4, 15 + Math.sin(t * .09) * 1.5, 46);
      cam.lookAt(0, 10, 0);
    } else { // câmera baixa da plateia, leve handheld
      cam.fov = 44;
      cam.position.set(8 + Math.sin(t * .5) * .5, 3.8 + Math.sin(t * .37) * .35, 36);
      cam.lookAt(Math.sin(t * .13) * 3, 11.5, 0);
    }
    cam.updateProjectionMatrix();
    return cam;
  }
  function renderizarCamera(agora) {
    if (!temCena()) return;
    const precisa = camAlvoMix > 0 || uniforms.uCamMix.value > .01
      || modoProx === 8 || modoAtual === 8;
    if (!precisa || agora - ultimoRenderCam < 33) return; // ~30fps, só no clipe
    if (tAtual === ultimoRenderT && ultimoRenderCam > 0) return; // pausado: já tem frame
    ultimoRenderCam = agora; ultimoRenderT = tAtual;
    const cam = posarCamera(modoProx === 8 && camAlvoMix === 0 ? 3 : camAtual, tAtual);
    const visivel = mesh.visible;
    mesh.visible = false; // LED fora do passe: sem feedback na própria textura
    renderer.setRenderTarget(rt);
    renderer.render(cena, cam);
    renderer.setRenderTarget(null);
    mesh.visible = visivel;
  }

  function dispararFlash(agora) {
    if (strobe && agora - ultimoFlash >= 450) { ultimoFlash = agora; uniforms.uFlash.value = 1; }
  }
  // 1x por frame. estado = estadoMusica(t) (opcional, ver cabeçalho).
  function atualizar(audio, estado) {
    const agora = performance.now();
    const dtReal = Math.min(.1, (agora - ultimoReal) / 1000);
    ultimoReal = agora;
    const t = audio.currentTime;
    tAtual = t;
    uniforms.uT.value = t;
    if (ultimoT >= 0 && Math.abs(t - ultimoT) > 1) { // seek: limpa e não troca
      uniforms.uFlash.value = 0; picos.fill(0); colSuave.fill(0); graveAnt = 0;
      blocoAnt = -1; secaoAnt = estado?.secao ?? null; ultimaTroca = t;
      eventoPendente = null; ultimoRenderT = -1;
    }
    ultimoT = t;
    uniforms.uFlash.value *= Math.exp(-dtReal * 9);
    uniforms.uFade.value = Math.min(1, (t - fadeInicio) / .4); // crossfade S4
    if (uniforms.uFade.value >= 1) { modoAtual = modoProx; uniforms.uModo.value = modoProx; }
    const kMix = 1 - Math.exp(-dtReal / .35);
    uniforms.uCamMix.value += (camAlvoMix - uniforms.uCamMix.value) * kMix;
    const textoAlvo = (modoProx === 6 || camAlvoMix > 0) ? 0 : 1;
    uniforms.uTextoTopo.value += (textoAlvo - uniforms.uTextoTopo.value) * kMix;
    const inten = estado ? Math.min(1, estado.intensidade ?? estado.energiaSuave ?? .5) : 1;
    ganhoSecao = .72 + .28 * inten; // S4: vale acalma sem apagar
    // fase das ondas anda com a música, velocidade 0,6+0,4*intensidade (S4)
    const dtMusica = ultimoT >= 0 ? Math.min(.1, Math.max(0, t - (atualizar._tAnt ?? t))) : 0;
    atualizar._tAnt = t;
    if (!audio.paused) uniforms.uFase.value += dtMusica * (.6 + .4 * inten);
    // strobe: só cruzamento de pico>0,75 (S4), cooldown 450ms
    const pico = estado?.pico ?? 0;
    if (pico > .75 && (atualizar._picoAnt ?? 0) <= .75) dispararFlash(agora);
    atualizar._picoAnt = pico;

    // direção explícita (S3) manda; senão evento > seção > grade de 4 compassos
    const modoDir = estado?.led?.modo ?? null;
    if (modoDir !== null && modoDir !== modoDirecaoAnt) entrarModo(modoDir, estado.led.cam);
    modoDirecaoAnt = modoDir;
    const dwell = t - ultimaTroca;
    if (!audio.paused && modoDir === null) {
      const bloco = Math.floor(Math.max(t - .085, 0) / 5.3333);
      if (eventoPendente && dwell >= (eventoPendente.tipo === 'drop' ? 2.5 : 4)) {
        trocar(estado, /break|silencio/.test(eventoPendente.tipo) ? 'calmo' : null);
        eventoPendente = null;
      } else if (estado?.secao != null && estado.secao !== secaoAnt && dwell >= 3) {
        trocar(estado);
      } else if (bloco !== blocoAnt && blocoAnt >= 0 && dwell >= 4.2) {
        trocar(estado); // frase nova (grade) — clipe dura ~1 frase, máx. ~2
      }
      blocoAnt = bloco;
      if (estado?.secao != null) secaoAnt = estado.secao;
    }

    renderizarCamera(agora);

    const tocando = !audio.paused && analyser && ctx.state === 'running';
    uniforms.uAudioOn.value = tocando ? 1 : (analyser ? uniforms.uAudioOn.value : 0);
    if (!tocando) return;
    const [grave, medio, agudo] = lerEq(dtReal);
    const n = uniforms.uNivel.value;
    const suave = (atual, alvo) => atual + (alvo - atual)
      * (1 - Math.exp(-dtReal / (alvo > atual ? .06 : .28))); // attack/release S4
    n.x = suave(n.x, grave); n.y = suave(n.y, medio); n.z = suave(n.z, agudo);
    for (let i = 0; i < COLS; i++) {
      picos[i] = Math.max(colSuave[i] * ganhoSecao, picos[i] - dtReal * .55); // queda S4
      const j = (COLS + i) * 4;
      eqDados[j] = picos[i] * 255; eqDados[j + 3] = 255;
    }
    eqTex.needsUpdate = true;
    // grave só p/ onBatida (S4: >0,70 e x1,08 ≈ 52/min); strobe é via pico
    if (grave > .70 && grave > graveAnt * 1.08 && agora - ultimoBatida >= 450) {
      ultimoBatida = agora;
      opcoes.onBatida?.();
    }
    graveAnt = grave;
  }

  return {
    mesh, uniforms, atualizar, conectarAudio,
    registrarCena(r, s, opts = {}) {
      renderer = r; cena = s; alvos = opts.alvos || null;
      if (opts.nomes?.length) {
        nomes = [...opts.nomes, 'GERAL', 'PLATEIA'].slice(0, 5);
        uniforms.uRotulos.value.dispose();
        uniforms.uRotulos.value = texturaRotulos(nomes);
      }
      if (opts.qualidade) this.setQualidade(opts.qualidade);
      ultimoRenderT = -1;
    },
    definirModo: (modo, cam) => entrarModo(modo, cam),
    aoEvento(ev) {
      if (!ev) return;
      if (/pico|drop/.test(ev.tipo) && (ev.forca ?? 1) > .75) dispararFlash(performance.now());
      if (/frase|drop|build|break|silencio/.test(ev.tipo)) eventoPendente = ev;
    },
    setQualidade(q) { const [w, h] = TAM_RT[q] || TAM_RT.media; rt.setSize(w, h); ultimoRenderT = -1; },
    setStrobe: v => { strobe = !!v && !reduzMovimento; if (!strobe) uniforms.uFlash.value = 0; },
    get strobe() { return strobe; },
    estado: () => ({ modo: camAlvoMix > 0 ? 'camera' : MODOS[modoProx],
      camera: camAtual, camMix: uniforms.uCamMix.value, ganhoSecao }),
  };
}
