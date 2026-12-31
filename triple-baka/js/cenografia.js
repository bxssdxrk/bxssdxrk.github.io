// Cenografia 3D: arcos de neon atrás do trio, moldura do telão, colunas de
// espectro (áudio real), ribalta na borda do deck e formas flutuantes
// (estrela, coração e nota) nas cores das três.
// Nada entra na área de dança (x ±34, z -20..+18).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHAO_ARENA = -4.6;

// Volume legível sem luz de cena: face em degradê e quina acesa (vira halo no bloom).
const VERT_FORMA = /* glsl */`
  varying vec3 vN, vV; varying float vY;
  void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.);
    vN = normalMatrix * normal; vV = -mv.xyz; vY = position.y;
    gl_Position = projectionMatrix * mv; }`;
const FRAG_FORMA = /* glsl */`
  varying vec3 vN, vV; varying float vY;
  uniform vec3 uCor; uniform float uLuz;
  void main(){
    float frente = abs(dot(normalize(vN), normalize(vV)));
    float degrade = .7 + .3 * smoothstep(-1., 1., vY);
    vec3 cor = uCor * (.22 + .42 * frente * degrade) + uCor * pow(1. - frente, 1.6) * 1.5;
    gl_FragColor = vec4(cor * uLuz, 1.);
  }`;

const VERT_NEON = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

// Tubo de neon: base sempre acesa + segmentos correndo no beat.
const FRAG_NEON = /* glsl */`
  varying vec2 vUv;
  uniform vec3 uCor;
  uniform float uBeat, uEnergia, uPico, uSegmentos, uSentido, uAtenua;
  void main(){
    float corre = fract(vUv.x * uSegmentos - uBeat * .5 * uSentido);
    float pulso = smoothstep(.55, 1., corre);
    float luz = .42 + .25 * uEnergia + pulso * (.35 + 1.1 * uEnergia) + .5 * uPico;
    gl_FragColor = vec4(uCor * luz * uAtenua, 1.);
  }`;

const FRAG_COLUNA = /* glsl */`
  varying vec2 vUv;
  varying float vColuna;
  uniform sampler2D uEq;
  uniform float uAudio, uT, uBeat, uEnergia;
  uniform vec3 cA, cB, cC;
  void main(){
    float real = texture2D(uEq, vec2(fract(vColuna * .137 + .06), .25)).r;
    float falso = .25 + .5 * abs(sin(uT * 2.1 + vColuna * 1.7)) * uEnergia;
    float nivel = max(.08, mix(falso, real, uAudio));
    float degrau = floor(vUv.y * 16.);
    float aceso = step(degrau / 16., nivel);
    float gomo = step(.22, fract(vUv.y * 16.)) * step(.12, vUv.x) * step(vUv.x, .88);
    vec3 cor = mix(cA, cB, smoothstep(.2, .65, vUv.y));
    cor = mix(cor, cC, smoothstep(.65, .95, vUv.y));
    gl_FragColor = vec4(vec3(.018, .012, .045) + cor * gomo * mix(.07, 1.25, aceso), 1.);
  }`;

function formaEstrela() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? .44 : 1;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}
function formaCoracao() {
  const s = new THREE.Shape();
  s.moveTo(0, -.9);
  s.bezierCurveTo(-.3, -.55, -1.1, -.1, -1.1, .38);
  s.bezierCurveTo(-1.1, .95, -.3, 1.08, 0, .52);
  s.bezierCurveTo(.3, 1.08, 1.1, .95, 1.1, .38);
  s.bezierCurveTo(1.1, -.1, .3, -.55, 0, -.9);
  return s;
}
const EXTRUSAO = { depth: .34, bevelEnabled: true, bevelThickness: .09, bevelSize: .08,
  bevelSegments: 2, curveSegments: 10 };
function geometriaNota() {
  const cabeca = new THREE.SphereGeometry(.46, 14, 10);
  cabeca.scale(1.25, .85, .75); cabeca.rotateZ(.35); cabeca.translate(-.3, -.65, 0);
  const haste = new THREE.BoxGeometry(.14, 1.65, .18); haste.translate(.19, .16, 0);
  const bandeira = new THREE.BoxGeometry(.78, .24, .18);
  bandeira.rotateZ(-.55); bandeira.translate(.5, .77, 0);
  return mergeGeometries([cabeca, haste, bandeira].map(g => g.index ? g.toNonIndexed() : g));
}

export function criarCenografia({ cores, texturaEq }) {
  const grupo = new THREE.Group(); grupo.name = 'cenografia';
  const paleta = cores.map(c => new THREE.Color(c));
  const tempo = { uT: { value: 0 }, uBeat: { value: 0 }, uEnergia: { value: 0 }, uPico: { value: 0 } };
  const reduzido = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /* ---------- neon ---------- */
  const coresNeon = paleta.map(c => ({ value: c.clone() }));
  // os arcos recuam quando o telão abre a câmera ao vivo atrás deles
  const atenuaArcos = { value: 1 }, semAtenuar = { value: 1 };
  const materialNeon = (indice, segmentos, sentido, uAtenua) => new THREE.ShaderMaterial({
    vertexShader: VERT_NEON, fragmentShader: FRAG_NEON, fog: false,
    uniforms: { ...tempo, uCor: coresNeon[indice], uAtenua,
      uSegmentos: { value: segmentos }, uSentido: { value: sentido } },
  });
  const tubo = (curva, raio, indice, segmentos, sentido = 1, atenua = semAtenuar) => new THREE.Mesh(
    new THREE.TubeGeometry(curva, 96, raio, 8, false), materialNeon(indice, segmentos, sentido, atenua));

  // três arcos concêntricos; as pernas descem até o piso da arena
  const metal = new THREE.MeshStandardMaterial({ color: 0x1a1233, roughness: .4, metalness: .75 });
  [17, 21.5, 26].forEach((raio, i) => {
    const pontos = [new THREE.Vector3(-raio, CHAO_ARENA, 0)];
    for (let k = 0; k <= 32; k++) {
      const a = Math.PI - k / 32 * Math.PI;
      pontos.push(new THREE.Vector3(Math.cos(a) * raio, Math.sin(a) * raio, 0));
    }
    pontos.push(new THREE.Vector3(raio, CHAO_ARENA, 0));
    const curva = new THREE.CatmullRomCurve3(pontos, false, 'catmullrom', .1);
    const z = -37 - i * 2.6;
    const neon = tubo(curva, .24, i, 9 + i * 3, i % 2 ? -1 : 1, atenuaArcos);
    neon.position.z = z;
    const suporte = new THREE.Mesh(new THREE.TubeGeometry(curva, 96, .55, 8, false), metal);
    suporte.position.z = z - .7;
    grupo.add(neon, suporte);
  });

  // moldura do telão curvo (mesmo arco do cilindro do led.js: r=78, y -2..44)
  const arcoTelao = y => new THREE.CatmullRomCurve3(Array.from({ length: 33 }, (_, k) => {
    const a = Math.PI * (.72 + .56 * k / 32);
    return new THREE.Vector3(Math.sin(a) * 77.4, y, Math.cos(a) * 77.4);
  }));
  grupo.add(tubo(arcoTelao(-2.2), .34, 0, 14), tubo(arcoTelao(44.4), .34, 1, 14, -1));
  for (const k of [0, 32]) {
    const base = arcoTelao(0).getPoint(k / 32);
    const poste = new THREE.LineCurve3(new THREE.Vector3(base.x, CHAO_ARENA, base.z),
      new THREE.Vector3(base.x, 44.4, base.z));
    grupo.add(tubo(poste, .34, 2, 5));
  }

  /* ---------- colunas de espectro ---------- */
  const COLUNAS = [];
  for (const lado of [-1, 1])
    for (let i = 0; i < 4; i++) COLUNAS.push([lado * (55 + i * 4.3), -36 + i * 4.6, 20 + i * 3.2]);
  const colunaGeo = new THREE.BoxGeometry(2.6, 1, 2.6);
  colunaGeo.translate(0, .5, 0);
  colunaGeo.setAttribute('aColuna', new THREE.InstancedBufferAttribute(
    Float32Array.from(COLUNAS, (_, i) => i), 1));
  const coresColuna = { cA: { value: paleta[0].clone() }, cB: { value: paleta[1].clone() },
    cC: { value: paleta[2].clone() } };
  const colunas = new THREE.InstancedMesh(colunaGeo, new THREE.ShaderMaterial({
    fog: false,
    uniforms: { ...tempo, ...coresColuna, uEq: texturaEq.textura, uAudio: texturaEq.ativo },
    vertexShader: `
      attribute float aColuna;
      varying vec2 vUv; varying float vColuna;
      void main(){ vUv = uv; vColuna = aColuna;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
    fragmentShader: FRAG_COLUNA,
  }), COLUNAS.length);
  const matriz = new THREE.Matrix4();
  COLUNAS.forEach(([x, z, h], i) => colunas.setMatrixAt(i,
    matriz.makeScale(1, h, 1).setPosition(x, CHAO_ARENA, z)));
  grupo.add(colunas);

  /* ---------- ribalta: refletores na borda do deck ---------- */
  const RIBALTA = 26;
  const posRibalta = Array.from({ length: RIBALTA }, (_, i) => {
    const a = Math.PI * (.1 + .8 * i / (RIBALTA - 1));
    return new THREE.Vector3(Math.cos(a) * 43.7, .45, Math.sin(a) * 29.7 - 4);
  });
  const corpos = new THREE.InstancedMesh(new THREE.CylinderGeometry(.55, .72, .6, 12), metal, RIBALTA);
  const lentes = new THREE.InstancedMesh(new THREE.SphereGeometry(.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ fog: false }), RIBALTA);
  const feixeGeo = new THREE.CylinderGeometry(1.05, .34, 3.4, 12, 1, true);
  feixeGeo.translate(0, 1.7, 0);
  const feixes = new THREE.InstancedMesh(feixeGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `
      varying float vAltura; varying vec3 vCor;
      void main(){ vAltura = position.y / 3.4; vCor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      varying float vAltura; varying vec3 vCor;
      void main(){ gl_FragColor = vec4(vCor, pow(1. - vAltura, 2.) * .2); }`,
  }), RIBALTA);
  posRibalta.forEach((p, i) => {
    matriz.makeTranslation(p.x, p.y - .2, p.z); corpos.setMatrixAt(i, matriz);
    matriz.makeTranslation(p.x, p.y + .1, p.z); lentes.setMatrixAt(i, matriz); feixes.setMatrixAt(i, matriz);
    lentes.setColorAt(i, paleta[i % 3]); feixes.setColorAt(i, paleta[i % 3]);
  });
  feixes.renderOrder = 6;
  grupo.add(corpos, lentes, feixes);

  /* ---------- formas flutuantes ---------- */
  const estrela = new THREE.ExtrudeGeometry(formaEstrela(), EXTRUSAO).center();
  const coracao = new THREE.ExtrudeGeometry(formaCoracao(), EXTRUSAO).center();
  const geometrias = [estrela, coracao, geometriaNota()];
  // [x, y, z, escala] espelhados nos dois lados, fora do centro do telão
  // laterais e abaixo do letreiro do telão, para não competir com o texto
  const LUGARES = [[34, 17, -40, 1.6], [41, 8, -46, 2], [33, 25, -56, 1.3],
    [47, 20, -42, 1.5], [37, 1, -34, 1.1], [50, 12, -30, 1.7]];
  const formas = [];
  for (const lado of [-1, 1]) LUGARES.forEach(([x, y, z, escala], i) => {
    const indice = (i + (lado > 0 ? 1 : 0)) % 3;
    const material = new THREE.ShaderMaterial({ vertexShader: VERT_FORMA, fragmentShader: FRAG_FORMA,
      fog: false, uniforms: { uCor: { value: paleta[indice] }, uLuz: { value: 1 } } });
    const mesh = new THREE.Mesh(geometrias[(i + (lado > 0 ? 2 : 0)) % 3], material);
    mesh.position.set(lado * x, y, z); mesh.scale.setScalar(escala);
    grupo.add(mesh);
    formas.push({ mesh, luz: material.uniforms.uLuz, y, escala, fase: formas.length * 1.37 });
  });

  const corLente = new THREE.Color();

  return {
    grupo,
    setCores(novas) {
      novas.forEach((c, i) => { paleta[i].set(c); coresNeon[i].value.set(c); });
      coresColuna.cA.value.set(novas[0]); coresColuna.cB.value.set(novas[1]);
      coresColuna.cC.value.set(novas[2]);
    },
    atualizar(t, beat, energia, pico, aoVivo = 0) {
      atenuaArcos.value = 1 - .7 * aoVivo;
      tempo.uT.value = t; tempo.uBeat.value = beat;
      tempo.uEnergia.value = energia; tempo.uPico.value = pico;
      const batida = Math.exp(-(beat - Math.floor(beat)) * 3.5);
      const passo = Math.floor(beat);
      for (let i = 0; i < RIBALTA; i++) {
        const vez = (i + passo) % 3 === 0;
        corLente.copy(paleta[i % 3]).multiplyScalar(.35 + energia * (vez ? 1.5 * (.4 + .6 * batida) : .35));
        lentes.setColorAt(i, corLente); feixes.setColorAt(i, corLente);
      }
      lentes.instanceColor.needsUpdate = true;
      feixes.instanceColor.needsUpdate = true;
      const movimento = reduzido ? 0 : 1;
      for (const f of formas) {
        f.mesh.position.y = f.y + Math.sin(t * .8 + f.fase) * 1.1 * movimento;
        f.mesh.rotation.set(0, Math.sin(t * .55 + f.fase) * .8 * movimento,
          Math.sin(t * .4 + f.fase * 2) * .18 * movimento);
        f.mesh.scale.setScalar(f.escala * (1 + .16 * batida * energia * movimento + .12 * pico));
        f.luz.value = .35 + .7 * energia + .5 * pico;
      }
    },
  };
}
