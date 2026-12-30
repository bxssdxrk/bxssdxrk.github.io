import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { MMDAnimationHelper } from 'three/addons/animation/MMDAnimationHelper.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { icon } from './icons.js';

const $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const DUR = 173.67, MOTION_DUR = 173.2;
const CHARS = [
  { id: 'miku', nome: 'Miku', cor: 0x39c5bb },
  { id: 'teto', nome: 'Teto', cor: 0xff5d8f },
  { id: 'neru', nome: 'Neru', cor: 0xffd23f },
];
const MEMES = [
  { id: 'pikachu', nome: 'Pikachu', file: 'assets/memes/pikachu.glb', altura: 1.3, delta: true, giroY: Math.PI, // modelo vem de costas p/ a câmera
    mapa: { 'センター': 'Origin', '下半身': 'Hips', '上半身': 'Spine1', '上半身2': 'Spine2', '頭': 'Head',
      '左肩': 'LShoulder', '左腕': 'LArm', '左ひじ': 'LForeArm', '左手首': 'LHand',
      '右肩': 'RShoulder', '右腕': 'RArm', '右ひじ': 'RForeArm', '右手首': 'RHand',
      '左足': 'LThigh', '左ひざ': 'LLeg', '左足首': 'LFoot', '左つま先': 'LToe',
      '右足': 'RThigh', '右ひざ': 'RLeg', '右足首': 'RFoot', '右つま先': 'RToe' } },
  { id: 'tung', nome: 'Tung Tung Tung Sahur', file: 'assets/memes/tung-tung-tung-sahur.glb', altura: 1.7 },
  { id: 'spongebob', nome: 'Bob Esponja', file: 'assets/memes/spongebob.glb', altura: 1.5 },
  { id: 'penguin', nome: 'Pinguim', file: 'assets/memes/penguin.glb', altura: 1.3 },
];
const TEMAS = {
  show:  { nome: 'Show',      topo: '#2a1052', baixo: '#0d0421', parede: ['#39c5bb', '#ff5d8f', '#ffd23f'], chao: 0x1b1038, fog: 0x160a30 },
  neon:  { nome: 'Neon',      topo: '#02141a', baixo: '#000000', parede: ['#00ffe0', '#ff2e9a', '#7c4dff'], chao: 0x06121a, fog: 0x020a0e },
  ceu:   { nome: 'Céu',       topo: '#7ec8ff', baixo: '#ffd9ec', parede: ['#ffffff', '#ff9ec4', '#7ec8ff'], chao: 0xbfe3ff, fog: 0xd8efff },
  por:   { nome: 'Pôr do sol', topo: '#3b1054', baixo: '#ff7e47', parede: ['#ffd23f', '#ff5d8f', '#ff8c42'], chao: 0x33163a, fog: 0x4a1e3f },
  branco:{ nome: 'Estúdio',   topo: '#f4f6fb', baixo: '#cfd8ea', parede: ['#39c5bb', '#ff5d8f', '#ffd23f'], chao: 0xe8edf6, fog: 0xe2e9f4 },
};

/* ---------- estado ---------- */
const S = {
  pronto: false, tocando: false, loop: false, follow: null, memeMode: false, memeOffset: 0,
  tema: 'show', reflexo: .75, cones: true, particulas: true,
  luzInt: 1.75, luzCor: '#ffffff', luzAz: 25, luzEl: 55,
  exposicao: 1.05, saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32,
  sombras: true, qualidade: Q.get('q') || (matchMedia('(pointer:coarse)').matches ? 'media' : 'alta'), volume: 1, fov: 42,
};

/* ---------- renderer / cena ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // atualiza só quando a pose/luz muda (economiza celular)
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = S.exposicao;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x160a30, 120, 260);
const camera = new THREE.PerspectiveCamera(S.fov, 1, .1, 600);
camera.position.set(0, 14, 66);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 10, 0);
controls.enableDamping = true; controls.dampingFactor = .07;
controls.minDistance = 6; controls.maxDistance = 170;
controls.maxPolarAngle = Math.PI * .55;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
scene.environmentIntensity = .35;

/* fundo em gradiente */
const bgUniforms = { topo: { value: new THREE.Color(TEMAS.show.topo) }, baixo: { value: new THREE.Color(TEMAS.show.baixo) } };
scene.add(new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: bgUniforms,
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 vP; uniform vec3 topo,baixo;
    void main(){ float h=clamp(normalize(vP).y*.5+.5,0.,1.);
      gl_FragColor=vec4(mix(baixo,topo,pow(h,1.35)),1.); }`,
})));

/* palco */
const palco = new THREE.Group(); scene.add(palco);
const chaoMat = new THREE.MeshStandardMaterial({ color: TEMAS.show.chao, roughness: .18, metalness: .6, envMapIntensity: 1.3 });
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
/* parede de LED com equalizador */
const paredeUniforms = { uT: { value: 0 },
  cA: { value: new THREE.Color(TEMAS.show.parede[0]) },
  cB: { value: new THREE.Color(TEMAS.show.parede[1]) },
  cC: { value: new THREE.Color(TEMAS.show.parede[2]) } };
const parede = new THREE.Mesh(new THREE.CylinderGeometry(78, 78, 46, 64, 1, true, Math.PI * .72, Math.PI * .56),
  new THREE.ShaderMaterial({ side: THREE.BackSide, fog: false, uniforms: paredeUniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uT; uniform vec3 cA,cB,cC;
      float hash(float n){ return fract(sin(n)*43758.5453); }
      void main(){
        float col=floor(vUv.x*72.); float h=.25+.7*abs(sin(uT*1.7+hash(col)*17.));
        float bar=step(vUv.y,h)*step(.12,fract(vUv.x*72.))*step(fract(vUv.y*36.),.72);
        vec3 cor=mix(cA,cB,smoothstep(0.,.55,vUv.y)); cor=mix(cor,cC,smoothstep(.55,1.,vUv.y));
        vec3 fundo=vec3(.03,.015,.09);
        gl_FragColor=vec4(mix(fundo,cor*1.25,bar*.9),1.); }` }));
parede.position.y = 21; palco.add(parede);
/* torres de luz laterais */
const torreMat = new THREE.MeshStandardMaterial({ color: 0x1a1233, roughness: .5, metalness: .6 });
[-46, 46].forEach(x => {
  const torre = new THREE.Mesh(new THREE.BoxGeometry(2.2, 34, 2.2), torreMat);
  torre.position.set(x, 17, -26); palco.add(torre);
  for (let i = 0; i < 6; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 12),
      new THREE.MeshBasicMaterial({ color: [0x39c5bb, 0xff5d8f, 0xffd23f][i % 3] }));
    lamp.position.set(x, 5 + i * 5.4, -24.6); palco.add(lamp);
  }
});
/* cones de holofote */
const cones = new THREE.Group(); palco.add(cones);
CHARS.forEach((c, i) => {
  const cone = new THREE.Mesh(new THREE.ConeGeometry(11, 44, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: c.cor, transparent: true, opacity: .055,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  cone.position.set([0, 16, -17][i], 22, -2); cone.rotation.z = [0, .16, -.16][i];
  cones.add(cone);
});
/* partículas */
const pGeo = new THREE.BufferGeometry();
{ const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = 25 + Math.random() * 75, a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r, Math.random() * 46, Math.sin(a) * r - 8], i * 3); }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); }
const particulas = new THREE.Points(pGeo, new THREE.PointsMaterial({
  color: 0xffd9ec, size: .55, transparent: true, opacity: .8, depthWrite: false }));
palco.add(particulas);

/* luzes */
scene.add(new THREE.HemisphereLight(0xdfeaff, 0x33204d, .55));
const sol = new THREE.DirectionalLight(0xffffff, S.luzInt);
sol.castShadow = true;
sol.shadow.mapSize.set({ baixa: 1024, media: 2048, alta: 4096 }[S.qualidade], { baixa: 1024, media: 2048, alta: 4096 }[S.qualidade]);
Object.assign(sol.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 5, far: 220 });
sol.shadow.bias = -0.0004; sol.shadow.normalBias = .06;
scene.add(sol, sol.target);
const preenchimento = new THREE.DirectionalLight(0xffc4dd, .55);
preenchimento.position.set(-40, 24, 55); scene.add(preenchimento);
function aplicarLuz() {
  const az = THREE.MathUtils.degToRad(S.luzAz), el = THREE.MathUtils.degToRad(S.luzEl), r = 95;
  sol.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
  sol.intensity = S.luzInt; sol.color.set(S.luzCor);
  renderer.shadowMap.needsUpdate = true;
  cones.children.forEach(c => c.material.opacity = .02 + S.luzInt * .014);
}
aplicarLuz();

/* pós-processamento: um ShaderPass próprio (cor + vinheta + desfoque).
   Ponytail: CSS filter não faz vinheta e borraria junto qualquer overlay do canvas;
   o composer já é necessário p/ OutputPass, então um passe só resolve tudo. */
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
      vec2 px=uBlur*7./uRes; vec3 c=texture2D(tDiffuse,vUv).rgb*.4;
      c+=texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb*.15; c+=texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb*.15;
      c+=texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb*.15; c+=texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb*.15;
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

function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, S.qualidade === 'alta' ? 2 : S.qualidade === 'media' ? 1.5 : 1);
  renderer.setPixelRatio(dpr); renderer.setSize(w, h);
  composer.setPixelRatio(dpr); composer.setSize(w, h);
  fxPass.uniforms.uRes.value.set(w * dpr, h * dpr);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1
    ? Math.min(78, S.fov / Math.max(camera.aspect, .58) * .94) : S.fov;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

/* ---------- carregamento (manifest: direto no dev, chunks b64 no publish) ---------- */
let manifest = null;
const cache = new Map();       // path -> ArrayBuffer
const blobUrls = new Map();    // path -> blob URL
let bytesFeitos = 0, bytesTotal = 1;
function progresso(status) {
  const pct = Math.min(100, Math.round(bytesFeitos / bytesTotal * 100));
  $('#load-fill').style.width = pct + '%';
  $('#load-pct').textContent = pct + '%';
  if (status) $('#load-status').textContent = status;
}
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
    let txt = '';
    for (const chunk of info.chunks) txt += new TextDecoder().decode(await fetchContando(chunk));
    const bin = atob(txt); bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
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
const personagens = [];   // {mesh, clip, mixer, centroBase}
const mmdLoader = new MMDLoader(manager);
const gltfLoader = new GLTFLoader(manager);
const draco = new DRACOLoader(manager); // só o Pikachu é Draco
draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/libs/draco/gltf/');
gltfLoader.setDRACOLoader(draco);
const ARM_OFFSET = parseFloat(Q.get('arm') || '0'); // graus; 0 = como veio no VMD

function ajustarBracos(clip) {
  if (!ARM_OFFSET) return;
  for (const track of clip.tracks) {
    const m = track.name.match(/\.bones\[(左腕|右腕)\]\.quaternion/);
    if (!m) continue;
    const sinal = m[1] === '左腕' ? -1 : 1;
    const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1),
      THREE.MathUtils.degToRad(ARM_OFFSET) * sinal);
    const q = new THREE.Quaternion();
    for (let i = 0; i < track.values.length; i += 4) {
      q.fromArray(track.values, i).premultiply(qz).toArray(track.values, i);
    }
  }
}
const carregarModelo = (path, pasta) => new Promise((res, rej) => {
  mmdLoader.setResourcePath(pasta);
  mmdLoader.load(blobUrl(path), res, undefined, rej);
});
const carregarAnimacao = (urls, mesh) => new Promise((res, rej) =>
  mmdLoader.loadAnimation(urls, mesh, res, undefined, rej));

async function carregarTudo() {
  manifest = await (await fetch('manifest.json')).json();
  const audioPath = document.createElement('audio').canPlayType('audio/ogg; codecs="opus"')
    ? 'assets/audio/triple-baka.opus' : 'assets/audio/triple-baka.mp3';
  const iniciais = Object.keys(manifest.files).filter(p =>
    !p.startsWith('assets/memes/') && (p === audioPath || !p.startsWith('assets/audio/')));
  bytesTotal = iniciais.reduce((a, p) => a + manifest.files[p].size * (manifest.mode === 'b64' ? 4 / 3 : 1), 0);
  progresso('Baixando modelos, coreografia e música…');
  let idx = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (idx < iniciais.length) await baixar(iniciais[idx++]);
  }));
  progresso('Montando as três no palco…');
  for (const c of CHARS) {
    const pasta = `assets/models/${c.id}/`;
    for (const p of iniciais.filter(p => p.startsWith(pasta))) blobUrl(p);
    const mesh = await carregarModelo(pasta + 'model.pmx', pasta);
    mesh.castShadow = true; mesh.frustumCulled = false;
    const clip = await carregarAnimacao(
      [blobUrl(`assets/motions/${c.id}.vmd`), blobUrl(`assets/motions/facial-${c.id}.vmd`)], mesh);
    ajustarBracos(clip);
    scene.add(mesh);
    helper.add(mesh, { animation: clip, physics: false });
    const mixer = helper.objects.get(mesh).mixer;
    mixer._actions.forEach(a => { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; });
    personagens.push({ ...c, mesh, clip, mixer,
      centroBase: mesh.skeleton.getBoneByName('センター').position.clone(),
      centro: mesh.skeleton.getBoneByName('センター') });
    progresso(`${c.nome} pronta…`);
  }
  const audio = $('#audio');
  audio.src = blobUrl(audioPath, audioPath.endsWith('.opus') ? 'audio/ogg' : 'audio/mpeg');
  audio.volume = S.volume;
  await new Promise((res, rej) => { audio.oncanplaythrough = res; audio.onerror = rej; });
  S.pronto = true;
  $('#loading').classList.add('hidden');
  $('#btn-start').classList.remove('hidden');
  const t0 = parseFloat(Q.get('t') || '0');
  if (t0) buscar(t0);
  if (Q.get('meme')) await ativarMemes();
  if (Q.get('preset')) preset(Q.get('preset'));
  if (Q.get('panel')) abrirPainel(Q.get('panel'));
  if (Q.get('play')) tocar();
  window.__tb = { pronto: true, buscar, tocar, pausar, ativarMemes, preset, fps: () => fpsAtual };
}

/* ---------- memes (easter egg) ---------- */
const memesCarregados = new Map(); // id -> {grupo, mixerPorSlot:Map}
function amostrar(track, t) { return track.createInterpolant().evaluate(t); }
function retarget(clip, meme, grupo, slot) {
  const pers = personagens[slot];
  const escala = grupo.scale.x;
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
    const valores = new Float32Array(tr.values.length);
    for (let i = 0; i < tr.times.length; i++) {
      const p = pai ? amostrar(pai, tr.times[i]) : [0, 0, 0];
      for (let j = 0; j < 3; j++)
        valores[i * 3 + j] = centro.position.getComponent(j) +
          (tr.values[i * 3 + j] - pers.centroBase.getComponent(j) + p[j]) / escala;
    }
    tracks.push(new THREE.VectorKeyframeTrack(centroNome + '.position', tr.times, valores));
  }
  for (const [nomeMMD, partes] of Object.entries(porNome)) {
    if (!partes.quaternion) continue;
    const nomeDestino = destino(nomeMMD), osso = nomeDestino && ossos[nomeDestino];
    if (!osso) continue;
    const tr = partes.quaternion;
    const valores = new Float32Array(tr.values);
    const extra = nomeMMD === '上半身' ? porNome['上半身1']?.quaternion : null;
    const q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    for (let i = 0; i < tr.times.length; i++) {
      q.fromArray(valores, i * 4);
      if (extra) { q2.fromArray(amostrar(extra, tr.times[i])); q.multiply(q2); }
      if (meme.delta) q.premultiply(osso.quaternion);
      // giro de frente: só no osso raiz (センター), sem tocar na posição —
      // girar o grupo espelharia o slot no palco
      if (meme.giroY && nomeMMD === 'センター')
        q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), meme.giroY));
      q.toArray(valores, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(nomeDestino + '.quaternion', tr.times, valores));
  }
  return new THREE.AnimationClip('meme', MOTION_DUR, tracks);
}
async function carregarMeme(meme) {
  if (memesCarregados.has(meme.id)) return memesCarregados.get(meme.id);
  toast(`Chamando ${meme.nome}…`);
  bytesFeitos = 0; bytesTotal = manifest.files[meme.file].size * (manifest.mode === 'b64' ? 4 / 3 : 1);
  await baixar(meme.file);
  const gltf = await new Promise((res, rej) => gltfLoader.load(blobUrl(meme.file), res, undefined, rej));
  const grupo = new THREE.Group();
  grupo.add(gltf.scene);
  grupo.scale.setScalar(17 / meme.altura);
  grupo.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  grupo.visible = false; scene.add(grupo);
  const entrada = { meme, grupo, mixers: new Map() };
  memesCarregados.set(meme.id, entrada);
  return entrada;
}
async function aplicarMemes() {
  for (const e of memesCarregados.values()) e.grupo.visible = false;
  for (let slot = 0; slot < 3; slot++) {
    const meme = MEMES[(slot + S.memeOffset) % MEMES.length];
    const entrada = await carregarMeme(meme);
    if (!entrada.mixers.has(slot)) {
      const mixer = new THREE.AnimationMixer(entrada.grupo);
      const acao = mixer.clipAction(retarget(personagens[slot].clip, meme, entrada.grupo, slot));
      acao.setLoop(THREE.LoopOnce); acao.clampWhenFinished = true; acao.play();
      entrada.mixers.set(slot, mixer);
    }
    entrada.grupo.visible = true;
  }
  personagens.forEach(p => p.mesh.visible = false);
  ultimoT = -1; // força sincronizar a pose no próximo frame
}
async function ativarMemes() {
  if (!S.pronto) return;
  S.memeMode = true;
  await aplicarMemes();
  $('#btn-meme').classList.remove('hidden');
  toast('Convidados especiais no palco!');
}
async function alternarMemes() {
  if (!S.memeMode) return ativarMemes();
  S.memeOffset = (S.memeOffset + 1) % MEMES.length;
  if (S.memeOffset === 0) { // voltou a volta completa: trio original
    S.memeMode = false;
    for (const e of memesCarregados.values()) e.grupo.visible = false;
    personagens.forEach(p => p.mesh.visible = true);
    toast('Miku, Teto e Neru de volta!');
  } else await aplicarMemes();
}

/* ---------- transporte / sincronia (relógio mestre = áudio) ---------- */
const audio = $('#audio');
let ultimoT = -1, buscando = false;
function tocar() { if (S.pronto) { audio.play(); $('#btn-start').classList.add('hidden'); } }
function pausar() { audio.pause(); }
function buscar(t) {
  t = THREE.MathUtils.clamp(t, 0, DUR - .05);
  audio.currentTime = t; ultimoT = -1;
}
audio.addEventListener('play', () => { S.tocando = true; $('#btn-play').innerHTML = icon('pause-bold'); });
audio.addEventListener('pause', () => { S.tocando = false; $('#btn-play').innerHTML = icon('play-bold'); });
audio.addEventListener('ended', () => { if (S.loop) { buscar(0); tocar(); } });
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function sincronizarPose() {
  const t = Math.min(audio.currentTime, MOTION_DUR - .001);
  const dt = t - ultimoT;
  const mixersMeme = [];
  if (S.memeMode) for (const e of memesCarregados.values())
    if (e.grupo.visible) mixersMeme.push(...e.mixers.values());
  if (ultimoT < 0 || dt < 0 || dt > .6) {
    personagens.forEach(p => p.mixer.setTime(t));
    helper.update(0);
    mixersMeme.forEach(m => m.setTime(t));
  } else if (dt > 0) {
    helper.update(dt);
    mixersMeme.forEach(m => m.update(dt));
  } else helper.update(0);
  ultimoT = t;
}

/* ---------- câmera ---------- */
const PRESETS = {
  frente: { nome: 'Frente', pos: [0, 14, 66], alvo: [0, 10, 0] },
  palco:  { nome: 'Palco', pos: [40, 24, 50], alvo: [0, 10, 0] },
  alto:   { nome: 'Alto', pos: [0, 74, 42], alvo: [0, 6, 0] },
  miku:   { nome: 'Close Miku', slot: 0 },
  teto:   { nome: 'Close Teto', slot: 1 },
  neru:   { nome: 'Close Neru', slot: 2 },
};
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
function posPersonagem(slot) {
  if (S.memeMode) {
    const meme = MEMES[(slot + S.memeOffset) % MEMES.length];
    const e = memesCarregados.get(meme.id);
    if (e) { e.grupo.getWorldPosition(_v); _v.y += 9; return _v; }
  }
  personagens[slot]?.centro.getWorldPosition(_v); _v.y += 4;
  return _v;
}
function preset(nome) {
  const p = PRESETS[nome]; if (!p) return;
  if (p.slot !== undefined) {
    S.follow = p.slot;
    const alvo = posPersonagem(p.slot).clone();
    camera.position.copy(alvo).add(new THREE.Vector3(7, 3.5, 19));
    controls.target.copy(alvo);
  } else {
    S.follow = null;
    camera.position.fromArray(p.pos); controls.target.fromArray(p.alvo);
  }
  document.querySelectorAll('[data-preset]').forEach(b =>
    b.classList.toggle('on', b.dataset.preset === nome));
}
function seguir() {
  if (S.follow === null || !personagens.length) return;
  const alvo = posPersonagem(S.follow);
  _v2.copy(alvo).sub(controls.target);
  camera.position.add(_v2); controls.target.copy(alvo);
}

/* ---------- UI ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}
$('#btn-play').innerHTML = icon('play-bold');
$('#btn-m10').innerHTML = icon('rewind-10-seconds-back-bold');
$('#btn-m5').innerHTML = icon('rewind-5-seconds-back-bold');
$('#btn-p5').innerHTML = icon('rewind-5-seconds-forward-bold');
$('#btn-p10').innerHTML = icon('rewind-10-seconds-forward-bold');
$('#btn-loop').innerHTML = icon('repeat-bold');
$('#btn-panel').innerHTML = icon('tuning-2-bold');
$('#btn-full').innerHTML = icon('full-screen-bold');
$('#btn-meme').innerHTML = icon('magic-stick-3-bold');
$('#btn-close-panel').innerHTML = icon('close-circle-bold');
$('#btn-start').innerHTML = icon('play-bold') + ' Assistir';
$('#btn-play').onclick = () => S.tocando ? pausar() : tocar();
$('#btn-start').onclick = tocar;
$('#btn-m10').onclick = () => buscar(audio.currentTime - 10);
$('#btn-m5').onclick = () => buscar(audio.currentTime - 5);
$('#btn-p5').onclick = () => buscar(audio.currentTime + 5);
$('#btn-p10').onclick = () => buscar(audio.currentTime + 10);
$('#btn-loop').onclick = e => { S.loop = !S.loop; e.currentTarget.classList.toggle('on', S.loop);
  toast(S.loop ? 'Repetição ligada' : 'Repetição desligada'); };
$('#speed').onchange = e => { audio.playbackRate = parseFloat(e.target.value); };
$('#btn-full').onclick = () => document.fullscreenElement
  ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
$('#btn-meme').onclick = alternarMemes;
const seek = $('#seek');
seek.addEventListener('input', () => { buscando = true; buscar(parseFloat(seek.value)); });
seek.addEventListener('change', () => buscando = false);

/* easter egg: 7 toques no título ou digitar "baka" */
let toques = 0, toqueTimer, teclas = '';
$('#title').addEventListener('click', () => {
  clearTimeout(toqueTimer); toqueTimer = setTimeout(() => toques = 0, 2500);
  if (++toques >= 7) { toques = 0; ativarMemes(); }
});
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  teclas = (teclas + e.key.toLowerCase()).slice(-4);
  if (teclas === 'baka') ativarMemes();
  if (e.code === 'Space') { e.preventDefault(); S.tocando ? pausar() : tocar(); }
  else if (e.key === 'ArrowLeft') buscar(audio.currentTime - (e.shiftKey ? 10 : 5));
  else if (e.key === 'ArrowRight') buscar(audio.currentTime + (e.shiftKey ? 10 : 5));
  else if (e.key === 'l' || e.key === 'L') $('#btn-loop').click();
  else if (e.key === 'f' || e.key === 'F') $('#btn-full').click();
  else if ('123456'.includes(e.key)) preset(Object.keys(PRESETS)[+e.key - 1]);
});

/* painel */
const TABS = { camera: ['videocamera-bold', 'Câmera'], luz: ['sun-bold', 'Luz'],
  imagem: ['palette-bold', 'Imagem'], palco: ['music-note-bold', 'Palco'],
  creditos: ['eye-bold', 'Créditos'] };
document.querySelectorAll('#tabs button').forEach(b => {
  b.innerHTML = icon(TABS[b.dataset.tab][0]) + TABS[b.dataset.tab][1];
  b.onclick = () => abrirPainel(b.dataset.tab);
});
function abrirPainel(tab) {
  $('#panel').classList.remove('hidden');
  $('#btn-panel').classList.add('on');
  document.querySelectorAll('#tabs button').forEach(b =>
    b.classList.toggle('on', b.dataset.tab === tab));
  $('#tab-body').innerHTML = PAINEIS[tab]();
  LIGAR[tab]?.();
}
$('#btn-panel').onclick = () => {
  const p = $('#panel');
  if (p.classList.contains('hidden')) abrirPainel('camera');
  else { p.classList.add('hidden'); $('#btn-panel').classList.remove('on'); }
};
$('#btn-close-panel').onclick = () => $('#btn-panel').click();

const slider = (id, rotulo, min, max, step, valor, fmtV = v => v) =>
  `<div class="row"><label for="${id}">${rotulo}</label>
   <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${valor}">
   <output id="${id}-v">${fmtV(valor)}</output></div>`;
const ligaSlider = (id, fn, fmtV = v => v) => {
  const el = document.getElementById(id);
  el.oninput = () => { const v = parseFloat(el.value);
    document.getElementById(id + '-v').textContent = fmtV(v); fn(v); };
};
const pct = v => Math.round(v * 100) + '%';
const graus = v => Math.round(v) + '°';

const PAINEIS = {
  camera: () => `
    <h3>Posições de câmera</h3>
    <div class="chips">${Object.entries(PRESETS).map(([k, p]) =>
      `<button class="chip" data-preset="${k}">${p.nome}</button>`).join('')}</div>
    <h3>Seguir personagem</h3>
    <div class="chips">
      <button class="chip ${S.follow === null ? 'on' : ''}" data-follow="">Ninguém</button>
      ${CHARS.map((c, i) => `<button class="chip ${S.follow === i ? 'on' : ''}" data-follow="${i}">${c.nome}</button>`).join('')}
    </div>
    <h3>Zoom</h3>
    ${slider('fov', 'Campo de visão', 22, 68, 1, S.fov, graus)}
    <p class="hint">Arraste para girar a câmera, dois dedos ou rodinha para aproximar,
    botão direito (ou dois dedos arrastando) para deslocar.</p>`,
  luz: () => `
    <h3>Luz principal</h3>
    ${slider('luz-int', 'Intensidade', 0, 5, .05, S.luzInt, v => v.toFixed(2))}
    <div class="row"><label for="luz-cor">Cor</label>
      <input id="luz-cor" type="color" value="${S.luzCor}"></div>
    ${slider('luz-az', 'Direção', -180, 180, 1, S.luzAz, graus)}
    ${slider('luz-el', 'Altura do ângulo', 5, 88, 1, S.luzEl, graus)}
    <h3>Sombras</h3>
    <div class="row"><label for="sombras">Sombras</label>
      <span class="switch"><input id="sombras" type="checkbox" ${S.sombras ? 'checked' : ''}><i></i></span></div>
    <div class="row"><label for="qualidade">Qualidade</label>
      <select id="qualidade">
        <option value="baixa" ${S.qualidade === 'baixa' ? 'selected' : ''}>Baixa (rápida)</option>
        <option value="media" ${S.qualidade === 'media' ? 'selected' : ''}>Média</option>
        <option value="alta" ${S.qualidade === 'alta' ? 'selected' : ''}>Alta</option>
      </select></div>`,
  imagem: () => `
    <h3>Imagem</h3>
    ${slider('exposicao', 'Exposição', .35, 1.9, .01, S.exposicao, pct)}
    ${slider('saturacao', 'Saturação', 0, 2.2, .01, S.saturacao, pct)}
    ${slider('contraste', 'Contraste', .5, 1.6, .01, S.contraste, pct)}
    ${slider('matiz', 'Matiz', -180, 180, 1, S.matiz, graus)}
    ${slider('desfoque', 'Desfoque', 0, 1, .01, S.desfoque, pct)}
    ${slider('vinheta', 'Vinheta', 0, 1, .01, S.vinheta, pct)}
    <button class="wide-btn" id="fx-reset">Redefinir imagem</button>`,
  palco: () => `
    <h3>Fundo / cenário</h3>
    <div class="swatches">${Object.entries(TEMAS).map(([k, t]) =>
      `<button class="swatch ${S.tema === k ? 'on' : ''}" data-tema="${k}">
       <i style="background:linear-gradient(180deg,${t.topo},${t.baixo})"></i>${t.nome}</button>`).join('')}</div>
    ${slider('reflexo', 'Reflexo do chão', 0, 1, .01, S.reflexo, pct)}
    <div class="row"><label>Holofotes</label>
      <span class="switch"><input id="cones" type="checkbox" ${S.cones ? 'checked' : ''}><i></i></span></div>
    <div class="row"><label>Partículas</label>
      <span class="switch"><input id="particulas" type="checkbox" ${S.particulas ? 'checked' : ''}><i></i></span></div>
    <h3>Som</h3>
    ${slider('volume', 'Volume', 0, 1, .01, S.volume, pct)}`,
  creditos: () => `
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
    </div>`,
};
const LIGAR = {
  camera() {
    document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => preset(b.dataset.preset));
    document.querySelectorAll('[data-follow]').forEach(b => b.onclick = () => {
      S.follow = b.dataset.follow === '' ? null : +b.dataset.follow;
      document.querySelectorAll('[data-follow]').forEach(x => x.classList.toggle('on', x === b));
    });
    ligaSlider('fov', v => { S.fov = v; resize(); }, graus);
  },
  luz() {
    ligaSlider('luz-int', v => { S.luzInt = v; aplicarLuz(); }, v => v.toFixed(2));
    ligaSlider('luz-az', v => { S.luzAz = v; aplicarLuz(); }, graus);
    ligaSlider('luz-el', v => { S.luzEl = v; aplicarLuz(); }, graus);
    document.getElementById('luz-cor').oninput = e => { S.luzCor = e.target.value; aplicarLuz(); };
    document.getElementById('sombras').onchange = e => {
      S.sombras = e.target.checked; sol.castShadow = S.sombras; renderer.shadowMap.needsUpdate = true; };
    document.getElementById('qualidade').onchange = e => {
      S.qualidade = e.target.value;
      const size = { baixa: 1024, media: 2048, alta: 4096 }[S.qualidade];
      if (sol.shadow.mapSize.x !== size) {
        sol.shadow.mapSize.set(size, size);
        sol.shadow.map?.dispose(); sol.shadow.map = null;
      }
      resize();
    };
  },
  imagem() {
    ligaSlider('exposicao', v => { S.exposicao = v; aplicarFx(); }, pct);
    ligaSlider('saturacao', v => { S.saturacao = v; aplicarFx(); }, pct);
    ligaSlider('contraste', v => { S.contraste = v; aplicarFx(); }, pct);
    ligaSlider('matiz', v => { S.matiz = v; aplicarFx(); }, graus);
    ligaSlider('desfoque', v => { S.desfoque = v; aplicarFx(); }, pct);
    ligaSlider('vinheta', v => { S.vinheta = v; aplicarFx(); }, pct);
    document.getElementById('fx-reset').onclick = () => {
      Object.assign(S, { exposicao: 1.05, saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32 });
      aplicarFx(); abrirPainel('imagem');
    };
  },
  palco() {
    document.querySelectorAll('[data-tema]').forEach(b => b.onclick = () => aplicarTema(b.dataset.tema));
    ligaSlider('reflexo', v => { S.reflexo = v;
      chaoMat.roughness = .65 - v * .55; chaoMat.metalness = v * .75; }, pct);
    document.getElementById('cones').onchange = e => { S.cones = e.target.checked; cones.visible = S.cones; };
    document.getElementById('particulas').onchange = e => {
      S.particulas = e.target.checked; particulas.visible = S.particulas; };
    ligaSlider('volume', v => { S.volume = v; audio.volume = v; }, pct);
  },
};
function aplicarTema(nome) {
  S.tema = nome; const t = TEMAS[nome];
  bgUniforms.topo.value.set(t.topo); bgUniforms.baixo.value.set(t.baixo);
  paredeUniforms.cA.value.set(t.parede[0]); paredeUniforms.cB.value.set(t.parede[1]);
  paredeUniforms.cC.value.set(t.parede[2]);
  chaoMat.color.set(t.chao); scene.fog.color.set(t.fog);
  document.querySelectorAll('[data-tema]').forEach(b => b.classList.toggle('on', b.dataset.tema === nome));
}

/* ---------- loop ---------- */
let fpsAtual = 0, frames = 0, fpsT = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const agora = performance.now();
  paredeUniforms.uT.value = agora / 1000;
  particulas.rotation.y = agora / 90000;
  cones.children.forEach((c, i) => c.rotation.z = [0, .16, -.16][i] + Math.sin(agora / 1400 + i * 2.1) * .07);
  if (S.pronto) {
    const antes = ultimoT;
    sincronizarPose();
    if (S.tocando || ultimoT !== antes) renderer.shadowMap.needsUpdate = true;
    if (!buscando) {
      seek.value = audio.currentTime;
      seek.style.setProperty('--fill', (audio.currentTime / DUR * 100) + '%');
      $('#t-cur').textContent = fmt(audio.currentTime);
    }
  }
  seguir();
  controls.update();
  // durante o loading, renderiza 1 a cada 4 frames p/ sobrar CPU pro parse dos modelos
  if (S.pronto || frames % 4 === 0) composer.render();
  if (++frames >= 15) { fpsAtual = Math.round(frames * 1000 / (agora - fpsT));
    frames = 0; fpsT = agora;
    const el = $('#fps'); if (el) el.textContent = fpsAtual + ' fps'; }
}
loop();

carregarTudo().catch(err => {
  console.error(err);
  $('#load-status').innerHTML = `<span id="load-error">Ops, algo falhou ao carregar o show.<br>
    ${err.message || err}<br><button onclick="location.reload()">Tentar de novo</button></span>`;
  $('#load-pct').textContent = '';
});
