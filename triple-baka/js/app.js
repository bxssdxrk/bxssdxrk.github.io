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
const MEMES = [
  { id: 'pikachu', nome: 'Pikachu', file: 'assets/memes/pikachu.glb', altura: 1.3, delta: true, giroY: Math.PI,
    perna: 3.5, chao: 0.111,
    mapa: { 'センター': 'Origin', '下半身': 'Hips', '上半身': 'Spine1', '上半身2': 'Spine2', '頭': 'Head',
      '左肩': 'LShoulder', '左腕': 'LArm', '左ひじ': 'LForeArm', '左手首': 'LHand',
      '右肩': 'RShoulder', '右腕': 'RArm', '右ひじ': 'RForeArm', '右手首': 'RHand',
      '左足': 'LThigh', '左ひざ': 'LLeg', '左足首': 'LFoot', '左つま先': 'LToe',
      '右足': 'RThigh', '右ひざ': 'RLeg', '右足首': 'RFoot', '右つま先': 'RToe' } },
  { id: 'tung', nome: 'Tung Tung Tung Sahur', file: 'assets/memes/tung-tung-tung-sahur.glb', altura: 1.7,
    perna: 5.3, braco: 23, cotovelo: 54, zOff: 0.12 },
  { id: 'spongebob', nome: 'Bob Esponja', file: 'assets/memes/spongebob.glb', altura: 1.5,
    perna: 3.7, braco: 8, cotovelo: 33 },
  { id: 'penguin', nome: 'Pinguim', file: 'assets/memes/penguin.glb', altura: 1.3,
    perna: 1.5, cotovelo: 13 },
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
  pronto: false, tocando: false, loop: false, follow: null, memeMode: false, memeOffset: 0,
  tema: 'show', reflexo: .75, cones: true, particulas: true,
  lasers: true, fumaca: true, plateia: true, flash: true,
  luzInt: 1.55, luzCor: '#ffffff', luzAz: 25, luzEl: 55,
  exposicao: .98, saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32,
  sombras: true, qualidade: Q.get('q') || (matchMedia('(pointer:coarse)').matches ? 'media' : 'alta'),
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
const chao = new THREE.Mesh(new THREE.CircleGeometry(60, 72), chaoMat);
chao.rotation.x = -Math.PI / 2; chao.receiveShadow = true; palco.add(chao);
const palcoBase = new THREE.Mesh(new THREE.CylinderGeometry(60, 62, 1.6, 72),
  new THREE.MeshStandardMaterial({ color: 0x140a2c, roughness: .6, metalness: .3 }));
palcoBase.position.y = -.82; palco.add(palcoBase);
[18, 30, 44, 57].forEach((r, i) => {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - .28, r, 96),
    new THREE.MeshBasicMaterial({ color: [0x39c5bb, 0xff5d8f, 0xffd23f, 0x8f7bff][i], transparent: true, opacity: .75, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .02 + i * .004; palco.add(ring);
});

/* show sincronizado (G2): tudo função pura de audio.currentTime — pausar pausa o palco.
   Offset ÚNICO de beat: 0,085s (G2-1 fluxo+derivada+onset; integrador mediu 7,9×5,7). */
const fumaca = criarFumaca({ qualidade: S.qualidade, cores: TEMAS.show.parede });
const led = criarParedeLED(TEMAS.show.parede, { onBatida: () => fumaca.pulso(.8) });
palco.add(led.mesh);
const paredeUniforms = led.uniforms;
const luzes = criarLuzesShow({ cores: TEMAS.show.parede, qualidade: S.qualidade });
palco.add(luzes.grupo);
palco.add(fumaca.grupo);
const lasers = criarLasers({ qualidade: S.qualidade, cores: TEMAS.show.parede,
  aoBater: (beat, forca) => { if (beat % 4 === 0) fumaca.pulso(forca); } });
palco.add(lasers.grupo);
const show = criarPalcoShow({ offset: .085 });
palco.add(show.grupo);

const pGeo = new THREE.BufferGeometry();
{ const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = 25 + Math.random() * 75, a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r, Math.random() * 46, Math.sin(a) * r - 8], i * 3); }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); }
const particulas = new THREE.Points(pGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uT: { value: 0 } },
  vertexShader: `uniform float uT; varying float vA;
    void main(){ vec3 p = position; p.y = mod(p.y + uT * .7, 46.);
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = 90. / -mv.z; vA = .35 + .65 * fract(sin(dot(position.xz, vec2(12.9,78.2))) * 43758.5);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vA;
    void main(){ float d = length(gl_PointCoord - .5);
      gl_FragColor = vec4(1., .85, .93, smoothstep(.5, .05, d) * .8 * vA); }`,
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
const audio = $('#audio');
let ultimoT = -1, mixersMemeAtivos = [];
function buscar(t) {
  t = THREE.MathUtils.clamp(t, 0, DUR - .05);
  audio.currentTime = t; ultimoT = -1;
}

async function carregarTudo() {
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
    scene.add(mesh);
    helper.add(mesh, { animation: clip, physics: false });
    const mixer = helper.objects.get(mesh).mixer;
    mixer._actions.forEach(a => { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; });
    personagens.push({ ...c, mesh, clip, mixer,
      centroBase: mesh.skeleton.getBoneByName('センター').position.clone(),
      centro: mesh.skeleton.getBoneByName('センター') });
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
  if (Q.get('meme')) await ativarMemes();
  if (Q.get('preset')) preset(Q.get('preset'));
  else if (camera.aspect < 1) preset('frente');
  if (Q.get('panel')) painel.abrir(Q.get('panel'));
  if (Q.get('play')) transporte.tocar();
  window.__tb = { pronto: true, buscar, tocar: () => transporte.tocar(),
    pausar: () => transporte.pausar(), ativarMemes, preset, painel,
    adaptativa: () => adaptativa.estado(), fps: () => fpsAtual, S };
}

/* ---------- memes (easter egg) ---------- */
const memesCarregados = new Map();
const interpolantes = new WeakMap();
function amostrar(track, t) {
  if (!interpolantes.has(track)) interpolantes.set(track, track.createInterpolant());
  return interpolantes.get(track).evaluate(t);
}
function retarget(clip, meme, grupo, slot) {
  const pers = personagens[slot];
  const porNome = {};
  for (const tr of clip.tracks) {
    const m = tr.name.match(/\.bones\[(.+)\]\.(quaternion|position)/);
    if (m) (porNome[m[1]] ??= {})[m[2]] = tr;
  }
  const ossos = {}; grupo.traverse(o => { if (o.isBone) ossos[o.name] = o; });
  const destino = nomeMMD => meme.mapa ? meme.mapa[nomeMMD] : nomeMMD;
  const tracks = [];
  const centroNome = destino('センター');
  const centro = ossos[centroNome];
  if (centro && porNome['センター']?.position) {
    const tr = porNome['センター'].position, pai = porNome['全ての親']?.position;
    grupo.updateWorldMatrix(true, true);
    const invLinear = new THREE.Matrix3().setFromMatrix4(
      new THREE.Matrix4().copy(centro.parent.matrixWorld).invert());
    const fatorQueda = Math.min(1, (meme.perna ?? 10.2) / 10.2);
    const valores = new Float32Array(tr.values.length);
    const d = new THREE.Vector3();
    for (let i = 0; i < tr.times.length; i++) {
      const p = pai ? amostrar(pai, tr.times[i]) : [0, 0, 0];
      d.set(tr.values[i * 3] - pers.centroBase.x + p[0],
            tr.values[i * 3 + 1] - pers.centroBase.y + p[1],
            tr.values[i * 3 + 2] - pers.centroBase.z + p[2]);
      if (d.y < 0) d.y *= fatorQueda;
      d.applyMatrix3(invLinear);
      valores[i * 3] = centro.position.x + d.x;
      valores[i * 3 + 1] = centro.position.y + d.y;
      valores[i * 3 + 2] = centro.position.z + d.z;
    }
    tracks.push(new THREE.VectorKeyframeTrack(centroNome + '.position', tr.times, valores));
  }
  for (const [nomeMMD, partes] of Object.entries(porNome)) {
    if (!partes.quaternion) continue;
    const nomeDestino = destino(nomeMMD), osso = nomeDestino && ossos[nomeDestino];
    if (!osso) continue;
    const tr = partes.quaternion;
    const valores = new Float32Array(tr.values);
    const extraNome = nomeMMD === '上半身' ? '上半身1'
      : (nomeMMD === '頭' && meme.delta ? '首' : null);
    const extra = extraNome ? porNome[extraNome]?.quaternion : null;
    const lado = nomeMMD.startsWith('左') ? 1 : -1;
    const graus = nomeMMD.endsWith('腕') ? (meme.braco || 0) * lado
      : nomeMMD.endsWith('ひじ') ? (meme.cotovelo || 0) * lado : 0;
    const qCorr = graus ? new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(graus)) : null;
    const q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    for (let i = 0; i < tr.times.length; i++) {
      q.fromArray(valores, i * 4);
      if (extra) { q2.fromArray(amostrar(extra, tr.times[i]));
        if (nomeMMD === '頭') q.premultiply(q2); else q.multiply(q2); }
      if (qCorr) q.premultiply(qCorr);
      if (meme.delta) q.premultiply(osso.quaternion);
      if (meme.giroY && nomeMMD === 'センター')
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), meme.giroY));
      q.toArray(valores, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(nomeDestino + '.quaternion', tr.times, valores));
  }
  return new THREE.AnimationClip('meme', MOTION_DUR, tracks);
}
let gltfLoader = null;
async function carregarMeme(meme) {
  if (memesCarregados.has(meme.id)) return memesCarregados.get(meme.id);
  toast(`Chamando ${meme.nome}…`);
  if (!gltfLoader) {
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js')]);
    gltfLoader = new GLTFLoader(manager);
    const draco = new DRACOLoader(manager);
    draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/libs/draco/gltf/');
    gltfLoader.setDRACOLoader(draco);
  }
  bytesFeitos = 0; bytesTotal = manifest.files[meme.file].size * (manifest.mode === 'b64' ? 4 / 3 : 1);
  await baixar(meme.file);
  const gltf = await new Promise((res, rej) => gltfLoader.load(blobUrl(meme.file), res, undefined, rej));
  const grupo = new THREE.Group();
  grupo.add(gltf.scene);
  grupo.scale.setScalar(17 / meme.altura);
  grupo.position.y = (meme.chao || 0) * grupo.scale.x;
  if (meme.zOff) gltf.scene.position.z = meme.zOff;
  grupo.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false;
    for (const m of [].concat(o.material ?? []))
      if (m.map) { m.map.anisotropy = ANISO; m.map.needsUpdate = true; } } });
  grupo.visible = false; scene.add(grupo);
  const entrada = { meme, grupo, mixers: new Map() };
  memesCarregados.set(meme.id, entrada);
  return entrada;
}
async function aplicarMemes() {
  for (const e of memesCarregados.values()) e.grupo.visible = false;
  mixersMemeAtivos = [];
  const nomes = [];
  for (let slot = 0; slot < 3; slot++) {
    const meme = MEMES[(slot + S.memeOffset) % MEMES.length];
    nomes.push(meme.nome);
    const entrada = await carregarMeme(meme);
    if (!entrada.mixers.has(slot)) {
      const mixer = new THREE.AnimationMixer(entrada.grupo);
      const acao = mixer.clipAction(retarget(personagens[slot].clip, meme, entrada.grupo, slot));
      acao.setLoop(THREE.LoopOnce); acao.clampWhenFinished = true; acao.play();
      entrada.mixers.set(slot, mixer);
    }
    mixersMemeAtivos.push(entrada.mixers.get(slot));
    entrada.grupo.visible = true;
  }
  personagens.forEach(p => p.mesh.visible = false);
  ultimoT = -1;
  return nomes;
}
async function ativarMemes() {
  if (!S.pronto) return;
  S.memeMode = true;
  const nomes = await aplicarMemes();
  $('#btn-meme').classList.remove('hidden');
  $('#btn-meme').setAttribute('aria-pressed', 'true');
  toast('Convidados: ' + nomes.join(' · '));
}
async function alternarMemes() {
  if (!S.memeMode) return ativarMemes();
  S.memeOffset = (S.memeOffset + 1) % MEMES.length;
  if (S.memeOffset === 0) {
    S.memeMode = false;
    for (const e of memesCarregados.values()) e.grupo.visible = false;
    mixersMemeAtivos = [];
    personagens.forEach(p => p.mesh.visible = true);
    ultimoT = -1;
    toast('Miku, Teto e Neru de volta!');
  } else {
    const nomes = await aplicarMemes();
    toast('Convidados: ' + nomes.join(' · '));
  }
}

function sincronizarPose() {
  const t = Math.min(audio.currentTime, MOTION_DUR - .001);
  if (t === ultimoT) return;
  const dt = t - ultimoT, salto = ultimoT < 0 || dt < 0 || dt > .6;
  if (!S.memeMode) {
    if (salto) personagens.forEach(p => p.mixer._actions.forEach(a => a.time = t));
    helper.update(salto ? 0 : dt);
  }
  for (const m of mixersMemeAtivos) salto ? m.setTime(t) : m.update(dt);
  ultimoT = t;
}

/* ---------- câmera (G5-3) ---------- */
const _v = new THREE.Vector3();
function posPersonagem(slot) {
  if (S.memeMode) {
    const meme = MEMES[(slot + S.memeOffset) % MEMES.length];
    const e = memesCarregados.get(meme.id);
    if (e) { e.grupo.getWorldPosition(_v); _v.y += 9; return _v; }
  }
  personagens[slot]?.centro.getWorldPosition(_v); _v.y += 4;
  return _v;
}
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
  show.setTema(t);
  document.querySelectorAll('[data-tema]').forEach(b => b.classList.toggle('on', b.dataset.tema === nome));
}
function aplicarEfeitos() {
  const { nivel, ligada } = adaptativa.estado();
  luzes.setVisivel(S.cones && (!ligada || nivel >= 2));
  lasers.setVisivel(S.lasers && (!ligada || nivel >= 2));
  fumaca.setVisivel(S.fumaca && (!ligada || nivel >= 1));
  show.grupo.visible = S.plateia && (!ligada || nivel >= 1);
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
$('#btn-meme').onclick = alternarMemes;

let toques = 0, toqueTimer, teclas = '';
$('#title').addEventListener('click', () => {
  clearTimeout(toqueTimer); toqueTimer = setTimeout(() => toques = 0, 2500);
  if (++toques >= 7) { toques = 0; ativarMemes(); }
});
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  teclas = (teclas + e.key.toLowerCase()).slice(-4);
  if (teclas === 'baka') ativarMemes();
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
  led.atualizar(audio);
  luzes.atualizar(t, S.tocando, agora);
  lasers.atualizar(t);
  fumaca.atualizar(t);
  show.update(t);
  particulas.material.uniforms.uT.value = t;
  particulas.rotation.y = t / 90;
  if (S.pronto) {
    const antes = ultimoT;
    sincronizarPose();
    if ((S.tocando && framePar) || (!S.tocando && ultimoT !== antes))
      renderer.shadowMap.needsUpdate = true;
  }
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
