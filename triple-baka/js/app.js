import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { MMDAnimationHelper } from 'three/addons/animation/MMDAnimationHelper.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { icon } from './icons.js';
import { criarParedeLED } from './led.js';
import { criarLuzesShow } from './luzes.js';
import { criarLasers } from './lasers.js';
import { criarFumaca } from './fumaca.js';
import { criarPalcoShow } from './palco-show.js';
import { estadoMusica, criarDiretor } from './musica.js';
import { criarDirecao } from './direcao-show.js';
import { criarFogos } from './fogos.js';
import { criarConfete } from './confete.js';
import { criarMemes } from './memes.js';
import { criarFisica } from './fisica.js';
import { criarQualidadeAdaptativa } from './qualidade-adaptativa.js';
import { criarTransporte } from './transporte.js';
import { criarPainel } from './painel.js';
import { criarCamera, PRESETS, fovEfetivo, lerFovSalvo, salvarFov } from './camera.js';

window.__tbBoot = true; // avisa o watchdog inline que o CDN respondeu (G5-4)

const $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const DUR = 173.67, MOTION_DUR = 173.2;
const CHARS = [
  { id: 'miku', nome: 'Miku', cor: 0x39c5bb },
  { id: 'teto', nome: 'Teto', cor: 0xff5d8f },
  { id: 'neru', nome: 'Neru', cor: 0xffd23f },
];
const TEMAS = {
  show:  { nome: 'Show',      topo: '#2a1052', baixo: '#0d0421', parede: ['#39c5bb', '#ff5d8f', '#ffd23f'], chao: 0x1b1038, fog: 0x160a30 },
  neon:  { nome: 'Neon',      topo: '#02141a', baixo: '#000000', parede: ['#00ffe0', '#ff2e9a', '#7c4dff'], chao: 0x06121a, fog: 0x020a0e },
  ceu:   { nome: 'Céu',       topo: '#7ec8ff', baixo: '#ffd9ec', parede: ['#ffffff', '#ff9ec4', '#7ec8ff'], chao: 0xbfe3ff, fog: 0xd8efff },
  por:   { nome: 'Pôr do sol', topo: '#3b1054', baixo: '#ff7e47', parede: ['#ffd23f', '#ff5d8f', '#ff8c42'], chao: 0x33163a, fog: 0x4a1e3f },
  branco:{ nome: 'Estúdio',   topo: '#f4f6fb', baixo: '#cfd8ea', parede: ['#39c5bb', '#ff5d8f', '#ffd23f'], chao: 0xe8edf6, fog: 0xe2e9f4 },
};
const SOMBRA = { baixa: 512, media: 1024, alta: 2048 };

const S = {
  pronto: false, tocando: false, loop: false, follow: null, memeMode: false,
  tema: 'show', reflexo: .75, cones: true, particulas: true,
  lasers: true, fumaca: true, plateia: true, flash: true,
  luzInt: 1.55, luzCor: '#ffffff', luzAz: 25, luzEl: 55,
  exposicao: .98, saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32,
  sombras: true, qualidade: Q.get('q') || 'alta', // bx rodada 3: padrão Alta mesmo no celular
  volume: 1, fov: lerFovSalvo() ?? 42, dprAdaptativo: null,
};

const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: false,
  depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = S.exposicao;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x160a30, 120, 260);
const camera = new THREE.PerspectiveCamera(S.fov, 1, .1, 600);
camera.position.set(0, 12.5, 58);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 10.5, 0);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
scene.environmentIntensity = .25; // luz principal manda mais (G4-3 §4)

const bgUniforms = { topo: { value: new THREE.Color(TEMAS.show.topo) }, baixo: { value: new THREE.Color(TEMAS.show.baixo) } };
scene.add(new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: bgUniforms,
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 vP; uniform vec3 topo,baixo;
    void main(){ float h=clamp(normalize(vP).y*.5+.5,0.,1.);
      gl_FragColor=vec4(mix(baixo,topo,pow(h,1.35)),1.); }`,
})));

const palco = new THREE.Group(); scene.add(palco);
const chaoMat = new THREE.MeshStandardMaterial({ color: TEMAS.show.chao,
  roughness: .65 - S.reflexo * .55, metalness: S.reflexo * .75, envMapIntensity: 1.3 });
// Rodada 3 (agente A, trecho de palco): arena rebaixada y=-4,6, deck largo
// do palco-show.js (rx44/rz29,9, topo y=0) sobre esta saia; anéis só na
// arena, fora da performance. Antes chão r60 y=0 + anéis r18..57 a 0,02
// = z-fight com deck/LED e círculo cruzando as meninas.
const chao = new THREE.Mesh(new THREE.CircleGeometry(175, 72), chaoMat);
chao.rotation.x = -Math.PI / 2; chao.position.set(0, -4.6, 18);
chao.receiveShadow = true; palco.add(chao);
const palcoBase = new THREE.Mesh(new THREE.CylinderGeometry(46, 48, 4.6, 72),
  new THREE.MeshStandardMaterial({ color: 0x140a2c, roughness: .6, metalness: .3 }));
palcoBase.scale.z = .68; palcoBase.position.set(0, -2.42, -4); palco.add(palcoBase); // topo -0,12, sob o deck
[52, 68].forEach((r, i) => {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - .5, r, 128),
    new THREE.MeshBasicMaterial({ color: [0xffd23f, 0x8f7bff][i], transparent: true, opacity: .6,
      side: THREE.DoubleSide, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -2 - i * 2, polygonOffsetUnits: -2 - i * 2 }));
  ring.rotation.x = -Math.PI / 2; ring.scale.set(1, .72, 1);
  ring.position.set(0, -4.48 + i * .12, -4); ring.renderOrder = 1; palco.add(ring);
});

/* Rodada 2: quem manda é a música de verdade (musica.js: picos/seções,
   não BPM) via direcao-show.js — dono único de "quanto de cada efeito".
   Vale = calmo; fogos/confete/CO2 só em pico/drop que a direção aprovar
   (um caminho só: flags do direcao.atualizar; autos internos desligados
   p/ não dobrar — fogos.setAuto(false), confete sem estado, fumaça com
   pico zerado). Padrões contínuos (lasers/holofotes/LED) giram dentro dos
   módulos pela seção/pico; a direção dosa a intensidade/ganho. */
const fumaca = criarFumaca({ qualidade: S.qualidade, cores: TEMAS.show.parede });
const led = criarParedeLED(TEMAS.show.parede, { qualidade: S.qualidade });
palco.add(led.mesh);
const paredeUniforms = led.uniforms;
const luzes = criarLuzesShow({ cores: TEMAS.show.parede, qualidade: S.qualidade });
palco.add(luzes.grupo);
palco.add(fumaca.grupo);
const lasers = criarLasers({ qualidade: S.qualidade, cores: TEMAS.show.parede });
palco.add(lasers.grupo);
const fogos = criarFogos({ qualidade: S.qualidade, cores: TEMAS.show.parede });
fogos.setAuto(false);
palco.add(fogos.grupo);
const confete = criarConfete({ qualidade: S.qualidade, cores: TEMAS.show.parede });
palco.add(confete.grupo);
const show = criarPalcoShow({ offset: .085 });
palco.add(show.grupo);
// palco-show ainda traz confete contínuo + pirotecnia por compasso (legado):
// duplicaria fogos/confete novos e a poluição que o bx mandou cortar.
// shortcut: esconde os 2 últimos filhos (confete/piro) até o C1 remover
// ou expor toggle — plateia/deck intactos.
if (show.stats?.confete) show.grupo.children.slice(-2).forEach(o => o.visible = false);

const direcao = criarDirecao();
const diretor = criarDiretor({ aoEvento: ev => { direcao.aoEvento(ev); led.aoEvento(ev); } });
// nome canônico da direção -> padrões reais de cada módulo (rodízio p/
// usar o repertório inteiro, não só o primeiro da lista)
const PADROES_SHOW = {
  fogos: { esfera: ['peonia', 'crisantemo', 'dupla'], leque: ['anel', 'estrela'],
    cascata: ['salgueiro', 'crackle'], salva: ['coracao', 'peonia', 'crisantemo'] },
  confete: { chuva: ['chuva', 'metalico', 'fonte'],
    'canhoes-laterais': ['canhoes-laterais', 'duplo', 'serpentina', 'brisa', 'leque'],
    'explosao-central': ['explosao-colorida', 'explosao-dourada', 'anel', 'final',
      'canhao-unico', 'cascata', 'onda', 'pulso'] },
  fumaca: { 'jorro-sincrono': ['todos', 'duplo', 'pulso', 'anel'],
    'jorro-alternado': ['alternado', 'onda', 'onda-inversa', 'cascata',
      'cascata-reversa', 'leque', 'cruzado', 'centro'],
    parede: ['laterais', 'continuo', 'pulso-lateral'], ambiente: ['respiro'] },
};
const giroPadrao = { fogos: 0, confete: 0, fumaca: 0 };
function padraoShow(efeito, nomeDirecao) {
  const lista = PADROES_SHOW[efeito][nomeDirecao] || Object.values(PADROES_SHOW[efeito])[0];
  return lista[giroPadrao[efeito]++ % lista.length];
}

const pGeo = new THREE.BufferGeometry();
{ const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = 25 + Math.random() * 75, a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r, Math.random() * 46, Math.sin(a) * r - 8], i * 3); }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); }
const particulas = new THREE.Points(pGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uT: { value: 0 }, uPx: { value: 1 } },
  // gl_PointSize é px do buffer, não CSS: sem uPx (= pixelRatio, no loop)
  // no celular em Alta (DPR 2) o ponto caía p/ ~0,5px CSS e sumia (bx r4);
  // 90->125 = só um pouquinho maior que o tamanho CSS original pretendido
  vertexShader: `uniform float uT, uPx; varying float vA;
    void main(){ vec3 p = position; p.y = mod(p.y + uT * .7, 46.);
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = 125. * uPx / -mv.z; vA = .45 + .55 * fract(sin(dot(position.xz, vec2(12.9,78.2))) * 43758.5);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vA;
    void main(){ float d = length(gl_PointCoord - .5);
      gl_FragColor = vec4(1., .85, .93, smoothstep(.5, .05, d) * .95 * vA); }`,
}));
palco.add(particulas);

scene.add(new THREE.HemisphereLight(0xdfeaff, 0x33204d, .45));
const sol = new THREE.DirectionalLight(0xffffff, S.luzInt);
sol.castShadow = true;
sol.shadow.mapSize.set(SOMBRA[S.qualidade], SOMBRA[S.qualidade]);
Object.assign(sol.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 5, far: 220 });
sol.shadow.bias = -0.0004; sol.shadow.normalBias = .06;
scene.add(sol, sol.target);
const preenchimento = new THREE.DirectionalLight(0xffc4dd, .45);
preenchimento.position.set(-40, 24, 55); scene.add(preenchimento);
function aplicarLuz() {
  const az = THREE.MathUtils.degToRad(S.luzAz), el = THREE.MathUtils.degToRad(S.luzEl), r = 95;
  sol.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
  sol.intensity = S.luzInt; sol.color.set(S.luzCor);
  renderer.shadowMap.needsUpdate = true;
}
aplicarLuz();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const fxPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uSat: { value: S.saturacao }, uCon: { value: S.contraste },
    uMatiz: { value: 0 }, uVin: { value: S.vinheta }, uBlur: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse;
    uniform float uSat,uCon,uMatiz,uVin,uBlur; uniform vec2 uRes;
    vec3 matiz(vec3 c,float a){ float s=sin(a),co=cos(a);
      return c*mat3(.299+.701*co+.168*s,.587-.587*co+.330*s,.114-.114*co-.5*s,
                    .299-.299*co-.328*s,.587+.413*co+.035*s,.114-.114*co+.292*s,
                    .299-.3*co+1.25*s,.587-.588*co-1.05*s,.114+.886*co-.203*s); }
    void main(){
      vec3 c;
      if (uBlur < .001) c = texture2D(tDiffuse, vUv).rgb;
      else { vec2 px=uBlur*7./uRes; c=texture2D(tDiffuse,vUv).rgb*.4;
        c+=texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb*.15; c+=texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb*.15;
        c+=texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb*.15; c+=texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb*.15; }
      c=matiz(c,uMatiz);
      float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,uSat);
      c=(c-.5)*uCon+.5;
      float d=distance(vUv,vec2(.5)); c*=1.-uVin*smoothstep(.42,.92,d);
      gl_FragColor=vec4(c,1.); }`,
});
composer.addPass(fxPass);
composer.addPass(new OutputPass());
function aplicarFx() {
  fxPass.uniforms.uSat.value = S.saturacao; fxPass.uniforms.uCon.value = S.contraste;
  fxPass.uniforms.uMatiz.value = THREE.MathUtils.degToRad(S.matiz);
  fxPass.uniforms.uVin.value = S.vinheta; fxPass.uniforms.uBlur.value = S.desfoque;
  renderer.toneMappingExposure = S.exposicao;
}
aplicarFx();

let ultimoResize = '';
function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1,
    S.dprAdaptativo ?? (S.qualidade === 'alta' ? 2 : S.qualidade === 'media' ? 1.5 : 1));
  const chave = `${w}x${h}@${dpr}`;
  if (chave !== ultimoResize) { ultimoResize = chave;
    renderer.setPixelRatio(dpr); renderer.setSize(w, h);
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    fxPass.uniforms.uRes.value.set(w * dpr, h * dpr); }
  camera.aspect = w / h;
  camera.fov = fovEfetivo(S.fov, camera.aspect);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

/* ---------- carregamento ---------- */
let manifest = null;
const cache = new Map(), blobUrls = new Map();
let bytesFeitos = 0, bytesTotal = 1;
let fasePct = 0, dlInicio = 0, ultimoByteEm = 0, bytesVistos = 0;
const fmtRestante = seg => { seg = Math.max(1, Math.round(seg));
  if (seg < 60) return seg + ' s';
  const m = Math.floor(seg / 60), s = seg % 60;
  return s ? m + ' min ' + s + ' s' : m + ' min'; };
function progresso(status, pctFixo) {
  const agora = performance.now();
  if (bytesFeitos !== bytesVistos) { bytesVistos = bytesFeitos; ultimoByteEm = agora; }
  if (!status && pctFixo == null && agora - (progresso._t || 0) < 100) return;
  progresso._t = agora;
  const pct = Math.max(fasePct, pctFixo != null ? pctFixo
    : Math.min(80, Math.round(bytesFeitos / bytesTotal * 80)));
  fasePct = pct;
  $('#load-fill').style.width = pct + '%';
  $('#load-pct').textContent = pct + '%';
  document.querySelector('.bar')?.setAttribute('aria-valuenow', pct);
  if (status) $('#load-status').textContent = status;
  const meta = $('#load-meta'), fator = manifest && manifest.mode === 'b64' ? 4 / 3 : 1;
  if (meta && pct < 80 && dlInicio) {
    const feitos = bytesFeitos / fator / 1e6, total = bytesTotal / fator / 1e6;
    const taxa = bytesFeitos / ((agora - dlInicio) / 1000);
    const eta = taxa > 0 && agora - dlInicio > 2000
      ? ' · faltam ~' + fmtRestante((bytesTotal - bytesFeitos) / taxa) : '';
    meta.textContent = feitos.toFixed(1).replace('.', ',') + ' de ' +
      total.toFixed(1).replace('.', ',') + ' MB' + eta;
  } else if (meta && pct < 100) meta.textContent = 'Download concluído · montando o palco';
}
setInterval(() => {
  if (S.pronto || !dlInicio || fasePct >= 80) return;
  const parado = performance.now() - ultimoByteEm > 15000;
  $('#load-erro')?.classList.toggle('hidden', !parado);
  if (parado) $('#load-erro-msg').textContent =
    'A conexão travou no meio do download. Espera um pouco ou toca em tentar de novo.';
}, 3000);

async function fetchContando(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Falha ao baixar ${url} (${r.status})`);
  const reader = r.body.getReader(), partes = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break;
    partes.push(value); bytesFeitos += value.length; progresso(); }
  const buf = new Uint8Array(partes.reduce((a, p) => a + p.length, 0));
  let off = 0; for (const p of partes) { buf.set(p, off); off += p.length; }
  return buf;
}
async function baixar(path) {
  if (cache.has(path)) return cache.get(path);
  const info = manifest.files[path];
  if (!info) throw new Error('Arquivo fora do manifesto: ' + path);
  let bytes;
  if (manifest.mode === 'b64') {
    bytes = new Uint8Array(info.size);
    let off = 0;
    for (const chunk of info.chunks) {
      const txt = new TextDecoder().decode(await fetchContando(chunk));
      const bin = atob(txt);
      for (let i = 0; i < bin.length && off < bytes.length; i++) bytes[off++] = bin.charCodeAt(i);
    }
  } else bytes = await fetchContando(path);
  cache.set(path, bytes.buffer);
  return bytes.buffer;
}
function blobUrl(path, tipo = 'application/octet-stream') {
  if (!blobUrls.has(path)) blobUrls.set(path, URL.createObjectURL(new Blob([cache.get(path)], { type: tipo })));
  return blobUrls.get(path);
}
const manager = new THREE.LoadingManager();
manager.setURLModifier(url => {
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  const limpo = decodeURIComponent(url).replace(/\\/g, '/');
  let melhor = null;
  for (const path of blobUrls.keys())
    if (limpo.endsWith(path) || limpo.endsWith('/' + path.split('/').slice(-2).join('/')))
      if (!melhor || path.length > melhor.length) melhor = path;
  return melhor ? blobUrls.get(melhor) : url;
});

/* ---------- personagens ---------- */
const helper = new MMDAnimationHelper({ physics: false });
const fisica = criarFisica({ helper }); // cabelo/roupa: ammo ou spring (fisica.js)
const personagens = [];
const ANISO = Math.min(4, renderer.capabilities.getMaxAnisotropy());
const ARM_OFFSET = parseFloat(Q.get('arm') || '0');
function ajustarBracos(clip) {
  if (!ARM_OFFSET) return;
  for (const track of clip.tracks) {
    const m = track.name.match(/\.bones\[(左腕|右腕)\]\.quaternion/);
    if (!m) continue;
    const sinal = m[1] === '左腕' ? -1 : 1;
    const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1),
      THREE.MathUtils.degToRad(ARM_OFFSET) * sinal);
    const q = new THREE.Quaternion();
    for (let i = 0; i < track.values.length; i += 4)
      q.fromArray(track.values, i).premultiply(qz).toArray(track.values, i);
  }
}
function podarAnimacao(mesh, clip) {
  const geo = mesh.geometry, attrs = geo.morphAttributes.position || [];
  const usa = new Set();
  clip.tracks = clip.tracks.filter(tr => {
    const m = tr.name.match(/^\.morphTargetInfluences\[(\d+)\]$/);
    if (m) { if (tr.values.some(v => Math.abs(v) > 1e-4)) usa.add(+m[1]); return true; }
    if (tr.name.includes('.bones[') && tr.name.endsWith('.position'))
      return tr.values.some(v => Math.abs(v) > 1e-3);
    return true;
  });
  if (!attrs.length || usa.size === attrs.length) return;
  const mapa = new Map(), novos = [];
  attrs.forEach((a, i) => { if (usa.has(i)) { mapa.set(i, novos.length); novos.push(a); } });
  if (geo.morphAttributes.normal)
    geo.morphAttributes.normal = [...mapa.keys()].map(i => geo.morphAttributes.normal[i]);
  geo.morphAttributes.position = novos;
  const nome = {}; for (const [n, i] of Object.entries(mesh.morphTargetDictionary || {})) nome[i] = n;
  mesh.morphTargetInfluences = novos.map(() => 0);
  mesh.morphTargetDictionary = Object.fromEntries([...mapa].map(([v, n]) => [nome[v], n]));
  clip.tracks = clip.tracks.filter(tr => {
    const m = tr.name.match(/^\.morphTargetInfluences\[(\d+)\]$/);
    if (!m) return true;
    if (!mapa.has(+m[1])) return false;
    tr.name = `.morphTargetInfluences[${mapa.get(+m[1])}]`; return true;
  });
}
// Pés tortos (rodada 4): os VMD DIVA são FK — o frame 0 desliga
// 左/右足ＩＫ e つま先ＩＫ (toggle IK do VMD) e perna/joelho/tornozelo
// já vêm com rotação baked. O MMDAnimationHelper ignora esse toggle e
// roda o CCD por cima do FK: o alvo do toe IK fica a med. ~1,1 unid.
// do dedo FK (ângulo med. ~28°, p90 >50°) e o solver torce o
// tornozelo atrás dele. Tirar as cadeias de pé/dedo do array de IKs
// (o mesmo que o helper passa ao CCDIKSolver) = playback igual ao
// MMD; gravata/extensão da Neru ficam. link.enabled=false não serve:
// o _optimizeIK do helper reabilita ao alternar a física.
function desligarIkPes(mesh) {
  const iks = mesh.geometry.userData.MMD?.iks;
  if (!iks) return;
  const bones = mesh.skeleton.bones;
  const pe = i => /(足|つま先)(ＩＫ|IK)$/.test(bones[i]?.name || '');
  for (let i = iks.length - 1; i >= 0; i--)
    if (pe(iks[i].target) || pe(iks[i].effector)) iks.splice(i, 1);
}
const audio = $('#audio');
let ultimoT = -1;
function buscar(t) {
  t = THREE.MathUtils.clamp(t, 0, DUR - .05);
  audio.currentTime = t; ultimoT = -1;
}

async function carregarTudo() {
  const fisicaPronta = fisica.preparar(); // ammo (1 MB) baixa junto do resto
  const r = await fetch('manifest.json');
  if (!r.ok) throw new Error('manifest ' + r.status);
  manifest = await r.json();
  const audioPath = document.createElement('audio').canPlayType('audio/ogg; codecs="opus"')
    ? 'assets/audio/triple-baka.opus' : 'assets/audio/triple-baka.mp3';
  const iniciais = Object.keys(manifest.files).filter(p =>
    !p.startsWith('assets/memes/') && (p === audioPath || !p.startsWith('assets/audio/')))
    .sort((a, b) => manifest.files[b].size - manifest.files[a].size);
  bytesTotal = iniciais.reduce((a, p) => a + manifest.files[p].size * (manifest.mode === 'b64' ? 4 / 3 : 1), 0);
  progresso('Baixando modelos, coreografia e música…');
  dlInicio = ultimoByteEm = performance.now();
  const porChar = CHARS.map(c => iniciais.filter(p =>
    p.startsWith(`assets/models/${c.id}/`) || (p.startsWith('assets/motions/') && p.includes(c.id))));
  let idx = 0;
  const trabalhadores = Array.from({ length: 6 }, async () => {
    while (idx < iniciais.length) await baixar(iniciais[idx++]);
  });
  const esperaArquivos = async lista => {
    while (!lista.every(p => cache.has(p))) await new Promise(res => setTimeout(res, 60));
  };
  for (const [i, c] of CHARS.entries()) {
    await esperaArquivos(porChar[i]);
    progresso(`Montando a ${c.nome}…`, 80 + i * 5);
    const pasta = `assets/models/${c.id}/`;
    for (const p of porChar[i].filter(p => p.startsWith(pasta))) blobUrl(p);
    const loader = new MMDLoader(manager);
    loader.setResourcePath(pasta);
    const mesh = await new Promise((res, rej) => loader.load(blobUrl(pasta + 'model.pmx'), res, undefined, rej));
    mesh.castShadow = true; mesh.frustumCulled = false;
    mesh.traverse(o => { for (const m of [].concat(o.material ?? []))
      if (m.map) { m.map.anisotropy = ANISO; m.map.needsUpdate = true; } });
    const clip = await new Promise((res, rej) => loader.loadAnimation(
      [blobUrl(`assets/motions/${c.id}.vmd`), blobUrl(`assets/motions/facial-${c.id}.vmd`)], mesh, res, undefined, rej));
    ajustarBracos(clip);
    podarAnimacao(mesh, clip);
    desligarIkPes(mesh); // antes do helper.add (fisica.adicionar cria o solver)
    scene.add(mesh);
    // centroBase ANTES da física: o warmup do ammo posa o osso no slot da
    // coreografia e o retarget dos memes mede delta contra o repouso
    const centro = mesh.skeleton.getBoneByName('センター');
    const centroBase = centro.position.clone();
    await fisicaPronta;
    fisica.adicionar(mesh, clip); // = helper.add + física de cabelo/roupa
    const mixer = helper.objects.get(mesh).mixer;
    mixer._actions.forEach(a => { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; });
    personagens.push({ ...c, mesh, clip, mixer, centroBase, centro });
    progresso(`${c.nome} pronta…`, 85 + i * 5);
  }
  await Promise.all(trabalhadores);
  progresso('Preparando a música…', 97);
  audio.src = blobUrl(audioPath, audioPath.endsWith('.opus') ? 'audio/ogg' : 'audio/mpeg');
  audio.volume = S.volume;
  await Promise.race([
    new Promise((res, rej) => { audio.oncanplay = res;
      audio.onerror = () => rej(new Error('áudio')); }),
    new Promise(res => setTimeout(res, 8000))]);
  for (const p of [...cache.keys()])
    if (p !== audioPath && !p.startsWith('assets/memes/')) cache.delete(p);
  for (const [p, u] of [...blobUrls]) if (p !== audioPath) { URL.revokeObjectURL(u); blobUrls.delete(p); }
  S.pronto = true;
  progresso('Pronto!', 100);
  $('#loading').classList.add('hidden');
  $('#btn-start').classList.remove('hidden');
  try { if (!localStorage.getItem('tb-visto')) $('#start-hint')?.classList.remove('hidden'); } catch {}
  $('#btn-start').focus({ preventScroll: true });
  const t0 = parseFloat(Q.get('t') || '0');
  if (t0) buscar(t0);
  if (Q.get('meme')) await memes.ativar();
  if (Q.get('preset')) preset(Q.get('preset'));
  else if (camera.aspect < 1) preset('frente');
  if (Q.get('panel')) painel.abrir(Q.get('panel'));
  if (Q.get('play')) transporte.tocar();
  window.__tb = { pronto: true, buscar, tocar: () => transporte.tocar(),
    pausar: () => transporte.pausar(), ativarMemes: () => memes.ativar(), preset, painel,
    adaptativa: () => adaptativa.estado(), fps: () => fpsAtual, S,
    show: () => ({ musica: estadoMusica(audio.currentTime), led: led.estado(),
      lasers: lasers.estado, fisica: fisica.estado(), memes: memes.estado(),
      fogosAtivos: fogos.ativos }) };
}

/* ---------- memes (easter egg, memes.js) ---------- */
// Título: 7 toques descobrem; depois CADA clique sorteia um trio novo
// (pedido do bx). Botão alterna convidados/meninas. Áudio nunca mexe.
const memes = criarMemes({ scene, personagens, baixar, blobUrl, manager, toast,
  anisotropia: ANISO, duracao: MOTION_DUR, tempo: () => audio.currentTime,
  aoTrocar: ({ ativo }) => { S.memeMode = ativo; ultimoT = -1;
    $('#btn-meme').classList.remove('hidden');
    $('#btn-meme').setAttribute('aria-pressed', String(ativo)); } });

function sincronizarPose() {
  const t = Math.min(audio.currentTime, MOTION_DUR - .001);
  const dt = t - ultimoT, salto = ultimoT < 0 || dt < 0 || dt > .6;
  if (t !== ultimoT) {
    if (!memes.ativo) {
      if (salto) personagens.forEach(p => p.mixer._actions.forEach(a => a.time = t));
      fisica.atualizar(salto ? 0 : dt, salto); // helper.update + cabelo/roupa
    }
    ultimoT = t;
  }
  memes.sincronizar(t, salto ? 0 : Math.max(0, dt), salto); // sempre: pop da troca
}

/* ---------- câmera (G5-3) ---------- */
const _v = new THREE.Vector3();
function posPersonagem(slot) {
  if (memes.posicao(slot, _v)) return _v;
  if (!personagens[slot]) return _v.set(0, 10, 0);
  personagens[slot].centro.getWorldPosition(_v); _v.y += 4;
  return _v;
}
// LED com câmeras ao vivo (render target do led.js): close de cada uma
// (segue meme também), geral e plateia entram no rodízio do painel.
led.registrarCena(renderer, scene, { qualidade: S.qualidade,
  nomes: ['MIKU', 'TETO', 'NERU'],
  alvos: [0, 1, 2].map(i => () => posPersonagem(i)) });
const cam = criarCamera({ camera, controls, posPersonagem,
  aoMudar: ({ preset: p, follow }) => { S.follow = follow;
    document.querySelectorAll('[data-preset]').forEach(b => {
      const on = b.dataset.preset === p;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    document.querySelectorAll('[data-follow]').forEach(b => {
      const on = (b.dataset.follow === '' ? null : +b.dataset.follow) === follow;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); } });
const preset = nome => cam.preset(nome);
const fmtFov = () => camera.aspect < 1
  ? `${S.fov}° (${Math.round(fovEfetivo(S.fov, camera.aspect))}° em pé)` : `${S.fov}°`;

/* ---------- transporte (G5-1) + wake lock (G4-2) ---------- */
let wakeLock = null;
async function segurarTela() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.tocando) segurarTela();
});
const transporte = criarTransporte({ audio, buscar, icon, toast,
  pronto: () => S.pronto, duracao: DUR,
  aoEstado: ({ tocando, loop }) => { S.tocando = tocando; S.loop = loop !== 'off';
    if (tocando) { segurarTela(); led.conectarAudio(audio); }
    else wakeLock?.release?.().catch(() => {}); } });
$('#btn-start').addEventListener('click', () => {
  try { localStorage.setItem('tb-visto', '1'); } catch {}
});

const adaptativa = criarQualidadeAdaptativa({
  renderer, sol, particulas, cones: luzes.grupo, fxPass, S, resize, toast });

/* ---------- painel (G5-2) ---------- */
const htmlCreditos = `
    <div class="credits-txt">
      <p><b>Triple Baka</b> — Lamaze-P feat. Hatsune Miku, Kasane Teto e Akita Neru.
      Coreografia e expressões faciais do pacote DIVA/MMD da música.</p>
      <p style="margin-top:10px"><b>Modelos 3D</b><br>
      Miku — YYB式初音ミク Ver.1.02 (roupa clássica), de <b>YYB</b><br>
      Teto — Tda式重音テト TypeS (uniforme clássico), de <b>Tda</b> e <b>Yamamoto</b><br>
      Neru — カイ式亞北ネル Ver.1.02, de <b>カイ (Kai)</b></p>
      <p style="margin-top:10px">Personagens sob a Piapro Character License (Crypton Future Media);
      Kasane Teto © TwinDrill; Akita Neru de Smith Hioka. Uso não comercial, feito por fã.
      Readmes e licenças originais acompanham os arquivos publicados.</p>
      <p style="margin-top:10px">Ícones Solar (icons-d2), CC BY 4.0 por 480 Design.
      Feito com Three.js (MMDLoader).</p>
    </div>`;
function aplicarTema(nome) {
  S.tema = nome; const t = TEMAS[nome];
  bgUniforms.topo.value.set(t.topo); bgUniforms.baixo.value.set(t.baixo);
  paredeUniforms.cA.value.set(t.parede[0]); paredeUniforms.cB.value.set(t.parede[1]);
  paredeUniforms.cC.value.set(t.parede[2]);
  chaoMat.color.set(t.chao); scene.fog.color.set(t.fog);
  luzes.setCores(t.parede); lasers.setCores(t.parede); fumaca.setCores(t.parede);
  fogos.setCores(t.parede); confete.setCores(t.parede);
  show.setTema(t);
  document.querySelectorAll('[data-tema]').forEach(b => b.classList.toggle('on', b.dataset.tema === nome));
}
function aplicarEfeitos() {
  const { nivel, ligada } = adaptativa.estado();
  luzes.setVisivel(S.cones && (!ligada || nivel >= 2));
  lasers.setVisivel(S.lasers && (!ligada || nivel >= 2));
  fumaca.setVisivel(S.fumaca && (!ligada || nivel >= 1));
  show.grupo.visible = S.plateia && (!ligada || nivel >= 1);
  fogos.setVisivel(S.plateia && (!ligada || nivel >= 1));
  confete.setVisivel(S.plateia && (!ligada || nivel >= 1));
  led.setStrobe(S.flash);
  luzes.setFlash(S.flash);
}
function aplicar(grupo) {
  if (grupo === 'camera') { salvarFov(S.fov); resize(); }
  else if (grupo === 'luz') {
    aplicarLuz();
    sol.castShadow = S.sombras;
    const size = SOMBRA[S.qualidade];
    if (sol.shadow.mapSize.x !== size && adaptativa.estado().nivel === 3) {
      sol.shadow.mapSize.set(size, size);
      sol.shadow.map?.dispose(); sol.shadow.map = null;
    }
    lasers.setQualidade(S.qualidade); fumaca.setQualidade(S.qualidade);
    luzes.setQualidade(S.qualidade); show.setQualidade(S.qualidade);
    fogos.setQualidade(S.qualidade); confete.setQualidade(S.qualidade);
    led.setQualidade(S.qualidade);
    renderer.shadowMap.needsUpdate = true;
    resize();
  } else if (grupo === 'imagem') aplicarFx();
  else if (grupo === 'palco') {
    aplicarTema(S.tema);
    chaoMat.roughness = .65 - S.reflexo * .55;
    chaoMat.metalness = S.reflexo * .75;
    particulas.visible = S.particulas;
    audio.volume = S.volume; if (S.volume > 0) audio.muted = false;
    aplicarEfeitos();
  }
}
const painel = criarPainel({ S, icon, toast, aplicar, presetCamera: preset,
  seguirCamera: slot => cam.seguir(slot), fmtFov,
  controls, CHARS, PRESETS, TEMAS, htmlCreditos,
  qualidadeForcada: Q.get('q'), qualidadePadrao: S.qualidade,
  extraLuz: { html: () => adaptativa.htmlPainel(), ligar: () => adaptativa.ligarPainel() } });
aplicarEfeitos();

$('#btn-panel').innerHTML = icon('tuning-2-bold');
$('#btn-full').innerHTML = icon('full-screen-bold');
$('#btn-meme').innerHTML = icon('magic-stick-3-bold');
$('#btn-close-panel').innerHTML = icon('close-circle-bold');
$('#btn-camera-home').innerHTML = icon('camera-bold');
$('#btn-start').innerHTML = icon('play-bold') + ' Assistir';
$('#btn-camera-home').onclick = () => preset('frente');
$('#btn-full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else { await document.documentElement.requestFullscreen();
      await screen.orientation?.lock?.('landscape').catch(() => {}); }
  } catch { toast('Tela cheia não rolou neste navegador'); }
};
$('#btn-meme').onclick = () => memes.alternar();

let teclas = '';
$('#title').addEventListener('click', () => memes.cliqueTitulo());
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  teclas = (teclas + e.key.toLowerCase()).slice(-4);
  if (teclas === 'baka') memes.ativar();
  else if (e.key === 'f' || e.key === 'F') $('#btn-full').click();
  else if ('123456'.includes(e.key)) preset(Object.keys(PRESETS)[+e.key - 1]);
});

let fpsAtual = 0, frames = 0, fpsT = performance.now();
let proxFrame = 0, framePar = false;
function loop() {
  requestAnimationFrame(loop);
  const agora = performance.now();
  if (agora < proxFrame) return;
  proxFrame = Math.max(proxFrame + 1000 / 60, agora);
  framePar = !framePar;
  adaptativa.frame(agora);
  aplicarEfeitos();
  const t = S.pronto ? audio.currentTime : 0;
  const estado = diretor.atualizar(t); // eventos -> direcao + LED
  const d = direcao.atualizar(t, estado);
  if (d.fogos.disparar) fogos.disparar(d.fogos.forca, { tipo: padraoShow('fogos', d.fogos.padrao) });
  if (d.confete.disparar) confete.disparar(padraoShow('confete', d.confete.padrao), d.confete.forca, t);
  if (d.fumaca.disparar) fumaca.disparar(padraoShow('fumaca', d.fumaca.padrao), d.fumaca.forca, t);
  if (S.pronto) {
    const antes = ultimoT;
    sincronizarPose(); // pose pronta antes da câmera ao vivo do LED
    if ((S.tocando && framePar) || (!S.tocando && ultimoT !== antes))
      renderer.shadowMap.needsUpdate = true;
  }
  led.atualizar(audio, estado);
  luzes.atualizar(t, S.tocando, agora,
    { estado, ganho: Math.min(1.5, d.holofotes.intensidade / Math.max(estado.intensidade, .25)) });
  lasers.atualizar(t, estado, { intensidade: d.lasers.intensidade });
  fumaca.atualizar(t, { intensidade: d.fumaca.intensidade, pico: 0 });
  fogos.atualizar(t, estado);
  confete.atualizar(t); // sem estado: auto interno desligado, direção manda
  show.update(t, { intensidade: d.plateia.energia, pico: estado.pico });
  particulas.material.uniforms.uT.value = t;
  particulas.material.uniforms.uPx.value = renderer.getPixelRatio();
  particulas.rotation.y = t / 90;
  cam.tick(agora);
  controls.update();
  if (camera.position.y < 1.2) camera.position.y = 1.2;
  if (S.pronto || frames % 4 === 0) composer.render();
  if (++frames >= 15) { fpsAtual = Math.round(frames * 1000 / (agora - fpsT));
    frames = 0; fpsT = agora;
    const el = $('#fps'); if (el) el.textContent = fpsAtual + ' fps'; }
}
loop();

carregarTudo().catch(err => {
  console.error(err);
  const m = String((err && err.message) || err || '');
  $('#load-status').textContent = 'Ops, algo falhou ao carregar o show.';
  const meta = $('#load-meta'); if (meta) meta.textContent = '';
  $('#load-erro-msg').textContent = /failed to fetch|networkerror|load failed/i.test(m)
    ? 'Sem conexão pra baixar o show. Confere a internet e tenta de novo.'
    : /fora do manifesto/.test(m) ? 'Um arquivo do show veio faltando. Tenta de novo.'
    : /manifest/.test(m) ? 'Não achei os arquivos do show no servidor. Tenta de novo em instantes.'
    : /áudio/.test(m) ? 'A música não carregou. Tenta de novo.'
    : 'Algo falhou no caminho. Tenta de novo — se repetir, recarrega a página.';
  $('#load-erro-det').textContent = m;
  $('#load-erro').classList.remove('hidden');
  $('#load-dica')?.classList.add('hidden');
  $('#load-retry').focus({ preventScroll: true });
});
