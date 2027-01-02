// DUELO — FPS 1v1 (core/integrador). JS puro, sem build.
// Contratos: weapons.js (WEAPONS/WEAPON_CLASSES/weaponById), ai.js (BotBrain),
// multiplayer.js (Coop/Lobby), assets/manifest.json (tolerante a ausência).
// Host autoritativo no PvP; PvE local com BotBrain. Bodycam = opção do host.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { WEAPONS, WEAPON_CLASSES, weaponById } from './weapons.js';
import { BotBrain } from './ai.js';
import { Coop, Lobby, makeRoomCode, sanitizeNickNet, proximityAudio } from './multiplayer.js';
import { createWorld, MAPS } from './world.js';
import { icon } from './icons.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const CLASS_ORDER = WEAPON_CLASSES.map(c => c.id);
const START_MONEY = 800, KILL_PAY = 300, WIN_PAY = 1400, LOSE_PAY = 900, MAX_MONEY = 16000;
const BUY_TIME = 12, ROUND_TIME = 105, FREEZE_END = 3.2;

// fallback se weapons.js vier diferente do contrato (não deve acontecer)
const W = id => weaponById(id) || WEAPONS[0];
const rangeOf = w => (w.range && typeof w.range === 'object') ? w.range : { start: w.falloffStart ?? 18, end: w.falloffEnd ?? 60 };

// ---------------- estado global ----------------
const G = {
  mode: null, // 'pve' | 'host' | 'guest'
  options: { bhop: false, money: true, bodycam: false, voice: true, voiceMode: 'global', map: 'galpao', roundsToWin: 5, difficulty: 'normal' },
  nick: 'bx', enemyNick: 'IA',
  quality: localStorage.getItem('duelo-quality') || (isTouch ? 'media' : 'alta'),
  sens: parseFloat(localStorage.getItem('duelo-sens') || '1'),
  phase: 'menu', // menu|buy|fight|roundEnd|matchEnd
  phaseT: 0, round: 0, score: [0, 0], money: [START_MONEY, START_MONEY],
  kills: [0, 0], deaths: [0, 0],
  world: null, manifest: null, coop: null, lobby: null,
  bot: null, time: 0, lastShotHeard: null,
  guestInput: null, guestShotQueue: [], snapTimer: 0, inputTimer: 0, ready: [false, false],
  remote: { pos: new THREE.Vector3(19.5, 0, 0), yaw: Math.PI / 2, pitch: 0, crouch: false, weaponId: null, hp: 100, alive: true, buf: [] },
  paused: false, shopOpen: false, started: false, currentMap: 'galpao', pendingMap: null, rebuilding: false,
};
// jogador local (índice 0 = eu; 1 = oponente simulado pelo host/IA)
function mkFighter(spawn) {
  return {
    pos: new THREE.Vector3(spawn.pos.x, spawn.pos.y, spawn.pos.z), vel: new THREE.Vector3(),
    yaw: spawn.yaw, pitch: 0, hp: 100, alive: true, crouch: false, onGround: true,
    weapons: {}, current: null, ammo: {}, reloading: 0, fireCd: 0, triggerHeld: false,
    ads: false, bobPhase: 0, landDip: 0, eyeH: 1.62,
  };
}
let me = null, foe = null;

// ---------------- renderer / pós ----------------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(78, 1, 0.05, 400);
scene.add(camera);

let composer = null, bloomPass = null, gradePass = null;
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uBodycam: { value: 0 }, uExposure: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uBodycam; uniform float uExposure;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 c = uv - 0.5;
      float r2 = dot(c,c);
      // bodycam: fisheye leve; normal: nada
      uv = 0.5 + c * (1.0 - uBodycam * 0.16 * r2 * 2.2);
      vec3 col;
      if (uBodycam > 0.5) {
        // artefatos de compressão: blocos 8px quantizados + chroma bleed
        vec2 res = vec2(480.0, 270.0);
        vec2 buv = floor(uv*res)/res;
        col = texture2D(tDiffuse, mix(uv, buv, 0.55)).rgb;
        col.r = texture2D(tDiffuse, uv + vec2(0.0016,0.0)).r;
        col.b = texture2D(tDiffuse, uv - vec2(0.0016,0.0)).b;
        col = floor(col*28.0)/28.0; // banding de codec
      } else {
        // flare anamórfico barato: streak horizontal só nos brilhos
        col = texture2D(tDiffuse, uv).rgb;
        vec3 streak = vec3(0.0);
        for (int i=1;i<=6;i++){
          float o = float(i)*0.012;
          streak += texture2D(tDiffuse, uv+vec2(o,0.0)).rgb + texture2D(tDiffuse, uv-vec2(o,0.0)).rgb;
        }
        streak /= 12.0;
        float lum = dot(streak, vec3(0.299,0.587,0.114));
        col += vec3(0.45,0.62,1.0) * pow(max(lum-0.75,0.0), 2.0) * 0.55;
      }
      col *= uExposure;
      // grão de filme / ruído de sensor (bodycam = mais forte, colorido)
      float n = hash(uv*vec2(1920.0,1080.0) + fract(uTime)*371.0) - 0.5;
      col += n * mix(0.028, 0.075, uBodycam);
      if (uBodycam > 0.5) col += vec3(hash(uv*913.0+uTime)-0.5, hash(uv*717.0-uTime)-0.5, hash(uv*531.0+uTime*2.0)-0.5) * 0.035;
      // vinheta extra bodycam (lente)
      col *= 1.0 - uBodycam * smoothstep(0.32, 0.85, r2) * 0.55;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
function setupRenderer() {
  const pr = G.quality === 'alta' ? Math.min(devicePixelRatio, 2) : G.quality === 'media' ? Math.min(devicePixelRatio, 1.5) : 1;
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = G.quality !== 'baixa';
  if (G.quality === 'baixa' && !G.options.bodycam) { composer = null; return; }
  if (!composer) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.55, 0.92); // só emissivo >1
    composer.addPass(bloomPass);
    gradePass = new ShaderPass(GradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
  }
  if (bloomPass) bloomPass.enabled = G.quality !== 'baixa';
  if (gradePass) gradePass.uniforms.uBodycam.value = G.options.bodycam ? 1 : 0;
  composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', setupRenderer);

// ---------------- assets (manifest tolerante) ----------------
const assetCache = new Map(); // url -> Promise (compartilha load, skill asset_loading)
// No GitHub Pages os binários vão como .b64.txt (push só aceita texto);
// aqui decodifica p/ blob URL. Local, path normal passa direto.
async function fetchAssetBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  if (!url.endsWith('.b64.txt')) return r.arrayBuffer();
  const b64 = (await r.text()).replace(/\s/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function resolveAssetUrl(url) {
  if (!url.startsWith('assets/') || !url.endsWith('.b64.txt')) return url;
  return URL.createObjectURL(new Blob([await fetchAssetBuffer(url)]));
}
function loadShared(url, loaderFn) {
  if (assetCache.has(url)) return assetCache.get(url);
  const p = Promise.race([
    (async () => loaderFn(await resolveAssetUrl(url)))(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + url)), 20000)),
  ]).catch(e => { assetCache.delete(url); throw e; });
  assetCache.set(url, p);
  return p;
}
async function fetchManifest() {
  try {
    const r = await Promise.race([
      fetch('assets/manifest.json', { cache: 'no-cache' }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000)),
    ]);
    if (!r.ok) throw new Error('sem manifest');
    G.manifest = await r.json();
  } catch { G.manifest = { models: {}, sounds: {}, textures: {}, character: null, credits: [] }; }
  return G.manifest;
}
// chave específica '<classe>_<id>' -> cai p/ chave da classe -> null
function manifestPath(kind, key) {
  const table = G.manifest?.[kind] || {};
  if (table[key]) return table[key];
  const cls = String(key).split('_')[0];
  return table[cls] || null;
}
const texLoader = new THREE.TextureLoader();
async function loadManifestTextures() {
  const out = {};
  const wanted = ['concrete', 'brick', 'metal', 'wood', 'floor', 'rust'];
  const loadTex = async (p, srgb) => {
    const t = await loadShared(p, u => texLoader.loadAsync(u));
    const c = t.clone(); c.needsUpdate = true;
    c.wrapS = c.wrapT = THREE.RepeatWrapping; c.anisotropy = 8;
    c.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return c;
  };
  await Promise.all(wanted.map(async k => {
    const set = G.manifest?.textureSets?.[k];
    const single = G.manifest?.textures?.[k];
    try {
      if (set?.map) {
        out[k] = { map: await loadTex(set.map, true) };
        if (set.normalMap) out[k].normalMap = await loadTex(set.normalMap, false);
        if (set.roughnessMap) out[k].roughnessMap = await loadTex(set.roughnessMap, false);
      } else if (single) out[k] = { map: await loadTex(single, true) };
      if (out[k]) {
        const rep = { floor: [12, 12], brick: [14, 3], concrete: [8, 3], metal: [12, 3], rust: [3, 3], wood: [1, 1] }[k] || [4, 4];
        for (const t of Object.values(out[k])) t.repeat.set(rep[0], rep[1]);
      }
    } catch { /* fallback procedural */ }
  }));
  return out;
}
let hdrLoaded = false;
async function loadSkyHdr() {
  const p = G.manifest?.textures?.sky;
  if (!p || hdrLoaded) return;
  try {
    const tex = await loadShared(p, u => new RGBELoader().loadAsync(u));
    tex.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = tex;
    scene.backgroundIntensity = 0.85;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    scene.environmentIntensity = 0.55;
    hdrLoaded = true;
  } catch { /* céu procedural do world */ }
}

// ---------------- áudio ----------------
const AudioSys = {
  ctx: null, buffers: new Map(), master: null,
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.85;
      this.master.connect(this.ctx.destination);
    } catch { /* sem áudio */ }
  },
  async preload() {
    if (!this.ctx) return;
    const sounds = G.manifest?.sounds || {};
    await Promise.all(Object.entries(sounds).slice(0, 60).map(async ([k, p]) => {
      try {
        const buf = await loadShared('snd:' + p, async u => {
          return this.ctx.decodeAudioData(await fetchAssetBuffer(p));
        });
        this.buffers.set(k, buf);
      } catch { /* fallback sintetizado */ }
    }));
  },
  play(key, { vol = 1, pan = 0, rate = 1 } = {}) {
    if (!this.ctx) return false;
    const buf = this.buffers.get(key) || this.buffers.get(String(key).split('_')[0]);
    if (!buf) return false;
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol;
    let node = g;
    if (pan && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    src.connect(g); node.connect(this.master); src.start();
    return true;
  },
  // fallback sintetizado SÓ quando o asset falta
  synthShot(cls, vol = 1, pan = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dur = cls === 'shotgun' ? 0.34 : cls === 'sniper' ? 0.4 : cls === 'lmg' ? 0.16 : 0.13;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.1);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = cls === 'pistol' ? 2600 : cls === 'smg' ? 3400 : 1900;
    const g = this.ctx.createGain(); g.gain.value = vol * 0.8;
    let node = g;
    if (pan && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    src.connect(f); f.connect(g); node.connect(this.master); src.start(t);
    const osc = this.ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(cls === 'sniper' || cls === 'shotgun' ? 110 : 150, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + dur * 0.8);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(vol * 0.55, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(og); og.connect(node === g ? this.master : node); osc.start(t); osc.stop(t + dur);
  },
  shot(weapon, vol = 1, pan = 0) {
    if (!this.play(weapon.soundKey, { vol, pan, rate: rand(0.96, 1.05) })) this.synthShot(weapon.class, vol, pan);
  },
  blip(freq = 880, dur = 0.07, vol = 0.25, type = 'square') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  },
  reload(weapon) { if (!this.play('reload_' + weapon.class) && !this.play('reload')) { this.blip(320, 0.06, 0.2); setTimeout(() => this.blip(520, 0.06, 0.22), 180); } },
  hit(kill) { if (!this.play('hit', { vol: kill ? 0.9 : 0.6, rate: kill ? 1.15 : 1 })) this.blip(kill ? 1320 : 980, kill ? 0.14 : 0.05, 0.22); },
  explosion(dist = 10) {
    if (this.play('explosion', { vol: clamp(1.4 - dist / 30, 0.2, 1) })) return;
    this.synthShot('shotgun', clamp(1.6 - dist / 25, 0.2, 1.2));
  },
};
function spatial(fromPos) { // volume/pan simples do oponente
  const d = fromPos.clone().sub(camera.position);
  const dist = Math.max(1, d.length());
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  return { vol: clamp(14 / dist, 0.06, 1), pan: clamp(d.normalize().dot(right), -1, 1) * 0.8, dist };
}

// ---------------- viewmodel (arma na mão) ----------------
const gunGroup = new THREE.Group(); camera.add(gunGroup);
let gunModel = null, gunMuzzle = new THREE.Object3D(), gunParts = {};
const matGun = new THREE.MeshStandardMaterial({ color: 0x2e3236, roughness: 0.38, metalness: 0.82 });
const matGunAccent = new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 0.62, metalness: 0.35 });
const matGlove = new THREE.MeshStandardMaterial({ color: 0x3d4a35, roughness: 0.92 });
const matSight = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff3b2f, emissiveIntensity: 2.6 });
const gltfLoader = new GLTFLoader();
const rbox = (w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.012, h * 0.3)), mat);
  m.position.set(x, y, z); return m;
};
function proceduralGun(w) {
  const g = new THREE.Group();
  const L = { pistol: 0.24, smg: 0.42, rifle: 0.72, shotgun: 0.78, sniper: 0.95, lmg: 0.85 }[w.class] || 0.6;
  const body = rbox(0.055, 0.085, L * 0.62, matGun, 0, 0, -L * 0.2); g.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, L * 0.42, 12), matGun);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.018, -L * 0.68); g.add(barrel);
  const grip = rbox(0.045, 0.13, 0.06, matGunAccent, 0, -0.1, 0.02); grip.rotation.x = 0.32; g.add(grip);
  if (w.class !== 'pistol') {
    const mag = rbox(0.04, w.class === 'lmg' ? 0.17 : 0.15, 0.07, matGun, 0, -0.13, -L * 0.28);
    mag.rotation.x = w.class === 'rifle' ? -0.28 : 0.06; g.add(mag);
    const stock = rbox(0.045, 0.09, L * 0.3, matGunAccent, 0, -0.015, L * 0.26); g.add(stock);
    const guard = rbox(0.06, 0.075, L * 0.34, matGunAccent, 0, -0.005, -L * 0.52); g.add(guard);
  }
  if (w.class === 'sniper') { // luneta
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.19, 14), matGun);
    scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.085, -L * 0.2); g.add(scope);
  } else if (w.class !== 'pistol') { // holographic sight
    g.add(rbox(0.05, 0.055, 0.075, matGun, 0, 0.075, -L * 0.24));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), matSight);
    dot.position.set(0, 0.082, -L * 0.24); g.add(dot);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.042),
      new THREE.MeshPhysicalMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.22, roughness: 0.05 }));
    glass.position.set(0, 0.082, -L * 0.275); g.add(glass);
  } else {
    g.add(rbox(0.012, 0.03, 0.012, matGun, 0, 0.055, -L * 0.78)); // massa de mira
  }
  // luvas (mão no grip + apoio)
  const handR = rbox(0.055, 0.075, 0.085, matGlove, 0.005, -0.115, 0.03); handR.rotation.x = 0.3; g.add(handR);
  if (w.class !== 'pistol') {
    const handL = rbox(0.055, 0.07, 0.09, matGlove, 0.01, -0.045, -L * 0.52); g.add(handL);
    const armL = rbox(0.06, 0.06, 0.3, matGlove, 0.05, -0.12, -L * 0.3); armL.rotation.set(0.5, 0.25, 0); g.add(armL);
  }
  const armR = rbox(0.065, 0.065, 0.34, matGlove, 0.045, -0.2, 0.2); armR.rotation.x = 0.55; g.add(armR);
  const flash = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 2.6, 0.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  flash.rotation.x = -Math.PI / 2; flash.position.set(0, 0.018, -L * 0.95); g.add(flash);
  g.userData = { muzzleZ: -L * 0.9, flash };
  return g;
}
let viewmodelSeq = 0;
async function setViewmodel(weapon) {
  const seq = ++viewmodelSeq;
  if (gunModel) { gunGroup.remove(gunModel); gunModel = null; }
  const path = manifestPath('models', weapon.modelKey);
  let model = null;
  if (path) {
    try {
      const gltf = await loadShared(path, u => gltfLoader.loadAsync(u));
      model = gltf.scene.clone(true);
      const bb = new THREE.Box3().setFromObject(model);
      const size = bb.getSize(new THREE.Vector3());
      const target = { pistol: 0.26, smg: 0.45, rifle: 0.75, shotgun: 0.8, sniper: 0.98, lmg: 0.88 }[weapon.class] || 0.6;
      const s = target / Math.max(size.x, size.y, size.z, 0.001);
      model.scale.setScalar(s);
      const c = bb.getCenter(new THREE.Vector3());
      model.position.set(-c.x * s, -c.y * s, -c.z * s);
      const wrap = new THREE.Group(); wrap.add(model);
      // Quaternius: comprimento no eixo X (cano +X) -> gira p/ -Z; LMG já é Z (cano +Z -> π)
      wrap.rotation.y = size.x >= size.z ? Math.PI / 2 : Math.PI;
      // flash + luvas por cima do modelo real
      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 2.6, 0.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      flash.rotation.x = -Math.PI / 2; flash.position.set(0, 0.02, -target * 0.55); wrap.add(flash);
      const handR = rbox(0.055, 0.075, 0.085, matGlove, 0.005, -0.11, target * 0.18); wrap.add(handR);
      wrap.userData = { muzzleZ: -target * 0.52, flash };
      model = wrap;
    } catch { model = null; }
  }
  if (seq !== viewmodelSeq) return; // troca mais nova venceu enquanto carregava
  if (!model) model = proceduralGun(weapon);
  gunModel = model; gunParts = model.userData;
  gunGroup.add(model);
  gunMuzzle.position.set(0, 0.02, gunParts.muzzleZ || -0.5);
  if (!gunMuzzle.parent) gunGroup.add(gunMuzzle);
}

// ---------------- personagem oponente ----------------
const foeGroup = new THREE.Group(); scene.add(foeGroup);
let foeModel = null, foeParts = null, foeWeaponMesh = null, foeAnim = { phase: 0, death: 0 };
function proceduralCharacter() {
  const g = new THREE.Group();
  const matSuit = new THREE.MeshStandardMaterial({ color: 0x46523e, roughness: 0.9 });
  const matVest = new THREE.MeshStandardMaterial({ color: 0x2c2f2a, roughness: 0.85 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xc9a07a, roughness: 0.75 });
  const torso = rbox(0.44, 0.62, 0.26, matVest, 0, 1.12, 0); g.add(torso);
  const hips = rbox(0.38, 0.24, 0.24, matSuit, 0, 0.74, 0); g.add(hips);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 14), matSkin);
  head.position.y = 1.62; g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), matSuit);
  helmet.position.y = 1.66; g.add(helmet);
  const visor = rbox(0.2, 0.07, 0.03, new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.2, metalness: 0.6 }), 0, 1.63, -0.135);
  g.add(visor);
  const mkLimb = (x, y, len, r, mat) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0);
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
    limb.position.y = -len / 2 - r * 0.4; pivot.add(limb); g.add(pivot); return pivot;
  };
  const armL = mkLimb(-0.3, 1.38, 0.5, 0.07, matSuit), armR = mkLimb(0.3, 1.38, 0.5, 0.07, matSuit);
  const legL = mkLimb(-0.13, 0.72, 0.58, 0.09, matSuit), legR = mkLimb(0.13, 0.72, 0.58, 0.09, matSuit);
  armR.rotation.x = -1.25; armL.rotation.x = -1.05; armL.rotation.z = 0.35; // segurando arma
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: g, parts: { armL, armR, legL, legR, torso, head } };
}
async function buildFoeCharacter() {
  foeGroup.clear(); foeModel = null; foeParts = null;
  const path = G.manifest?.character || G.manifest?.models?.character;
  if (path) {
    try {
      const gltf = await loadShared(path, u => gltfLoader.loadAsync(u));
      const model = skeletonClone(gltf.scene);
      let skinned = false;
      model.traverse(o => { if (o.isSkinnedMesh) skinned = true; });
      if (skinned) {
        // Box3 de SkinnedMesh conta o esqueleto (armature x100) e mente;
        // Quaternius Soldier já vem em ~1,8 m na escala 1.
        model.scale.setScalar(1);
        model.position.y = 0;
      } else {
        const bb = new THREE.Box3().setFromObject(model);
        const h = bb.max.y - bb.min.y || 1.8;
        model.scale.setScalar(1.78 / h);
        model.position.y = -bb.min.y * (1.78 / h);
      }
      model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
      foeGroup.add(model); foeModel = model;
      if (gltf.animations?.length) { // animações do modelo, se houver
        foeParts = { mixer: new THREE.AnimationMixer(model), clips: gltf.animations, current: null };
      }
    } catch { /* fallback abaixo */ }
  }
  if (!foeModel) {
    const c = proceduralCharacter();
    foeGroup.add(c.group); foeModel = c.group; foeParts = c.parts;
  }
  setFoeWeapon(foe?.current || WEAPONS[0]?.id);
}
function setFoeWeapon(weaponId) {
  if (foeWeaponMesh) { foeGroup.remove(foeWeaponMesh); foeWeaponMesh = null; }
  if (!weaponId) return;
  const w = W(weaponId);
  const g = proceduralGun(w);
  g.scale.setScalar(0.92);
  g.position.set(0.16, 1.34, -0.42);
  foeGroup.add(g); foeWeaponMesh = g;
}

// ---------------- input (holds/presses separados) ----------------
const input = {
  keys: new Set(), pressed: new Set(), lookDX: 0, lookDY: 0,
  mouseFire: false, mouseAds: false, joy: { x: 0, y: 0, active: false },
  touch: { fire: false, ads: false, jump: false, crouch: false },
  freeAim: { x: 0, y: 0 }, // bodycam: mira solta dentro da deadzone (rad)
};
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
  if (!e.repeat) input.pressed.add(e.code);
  input.keys.add(e.code);
});
addEventListener('keyup', e => input.keys.delete(e.code));
addEventListener('blur', () => { input.keys.clear(); input.pressed.clear(); input.mouseFire = input.mouseAds = false; });
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  input.lookDX += e.movementX; input.lookDY += e.movementY;
});
renderer.domElement.addEventListener('mousedown', e => {
  if (G.phase === 'menu' || G.shopOpen) return;
  if (!isTouch && document.pointerLockElement !== renderer.domElement && G.started && !G.paused) {
    renderer.domElement.requestPointerLock?.(); return;
  }
  if (e.button === 0) input.mouseFire = true;
  if (e.button === 2) input.mouseAds = true;
});
addEventListener('mouseup', e => { if (e.button === 0) input.mouseFire = false; if (e.button === 2) input.mouseAds = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => {
  if (!G.started || G.shopOpen) return;
  cycleWeapon(e.deltaY > 0 ? 1 : -1);
}, { passive: true });
document.addEventListener('pointerlockchange', () => {
  if (!isTouch && G.started && !G.shopOpen && G.phase !== 'menu' && document.pointerLockElement !== renderer.domElement
      && G.phase !== 'matchEnd' && !justUnlockedForShop) {
    openPause(true);
  }
  justUnlockedForShop = false;
});
let justUnlockedForShop = false;
function lockPointer() { if (!isTouch) renderer.domElement.requestPointerLock?.(); }
function unlockPointer(forShop = false) { justUnlockedForShop = forShop; document.exitPointerLock?.(); }

// touch: joystick + olhar + botões (multi-touch por pointerId)
function setupTouch() {
  const joy = $('joy'), knob = $('joy-knob'), look = $('look-area');
  let joyId = null, lookId = null, lastLX = 0, lastLY = 0;
  const joyCenter = () => { const r = joy.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2]; };
  joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); moveJoy(e); e.preventDefault(); });
  joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
  const endJoy = e => { if (e.pointerId === joyId) { joyId = null; input.joy = { x: 0, y: 0, active: false }; knob.style.transform = ''; } };
  joy.addEventListener('pointerup', endJoy); joy.addEventListener('pointercancel', endJoy);
  function moveJoy(e) {
    const [cx, cy, r] = joyCenter();
    let dx = (e.clientX - cx) / r, dy = (e.clientY - cy) / r;
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    input.joy = { x: dx, y: dy, active: true };
    knob.style.transform = `translate(${dx * r * 0.55}px,${dy * r * 0.55}px)`;
  }
  look.addEventListener('pointerdown', e => { lookId = e.pointerId; lastLX = e.clientX; lastLY = e.clientY; look.setPointerCapture(e.pointerId); });
  look.addEventListener('pointermove', e => {
    if (e.pointerId !== lookId) return;
    input.lookDX += (e.clientX - lastLX) * 2.6; input.lookDY += (e.clientY - lastLY) * 2.6;
    lastLX = e.clientX; lastLY = e.clientY;
  });
  const endLook = e => { if (e.pointerId === lookId) lookId = null; };
  look.addEventListener('pointerup', endLook); look.addEventListener('pointercancel', endLook);
  const bindBtn = (id, key, toggle = false) => {
    const el = $(id);
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      if (toggle) { input.touch[key] = !input.touch[key]; el.classList.toggle('on', input.touch[key]); }
      else { input.touch[key] = true; el.classList.add('on'); if (key === 'jump') input.pressed.add('Space'); }
    });
    const off = () => { if (!toggle) { input.touch[key] = false; el.classList.remove('on'); } };
    el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
  };
  bindBtn('btn-fire', 'fire'); bindBtn('btn-jump', 'jump');
  bindBtn('btn-crouch', 'crouch', true); bindBtn('btn-ads', 'ads', true);
  $('btn-reload').addEventListener('pointerdown', e => { e.preventDefault(); input.pressed.add('KeyR'); });
  $('btn-swap').addEventListener('pointerdown', e => { e.preventDefault(); cycleWeapon(1); });
  $('btn-buy').addEventListener('pointerdown', e => { e.preventDefault(); if (G.phase === 'buy' || !G.options.money) openShop(); });
  $('btn-pause').addEventListener('pointerdown', e => { e.preventDefault(); openPause(true); });
  $('btn-fire').innerHTML = icon('target-bold');
  $('btn-jump').innerHTML = icon('arrow-up-bold');
  $('btn-crouch').innerHTML = icon('arrow-down-bold');
  $('btn-ads').innerHTML = icon('eye-bold');
  $('btn-reload').innerHTML = icon('refresh-bold');
  $('btn-swap').innerHTML = icon('sort-vertical-bold');
  $('btn-buy').innerHTML = icon('cart-large-bold');
  $('btn-pause').innerHTML = icon('pause-bold');
}

// ---------------- física / movimento ----------------
const RADIUS = 0.34, STAND_H = 1.78, CROUCH_H = 1.18;
function groundHeightAt(f) {
  let g = 0;
  for (const c of G.world.colliders) {
    if (c.kind === 'glass' && c.broken) continue;
    if (c.kind === 'barrel' && c.dead) continue;
    if (f.pos.x < c.x1 - RADIUS * 0.6 || f.pos.x > c.x2 + RADIUS * 0.6 ||
        f.pos.z < c.z1 - RADIUS * 0.6 || f.pos.z > c.z2 + RADIUS * 0.6) continue;
    if (c.kind === 'ramp') {
      const t = clamp((f.pos.z - c.z1) / (c.z2 - c.z1), 0, 1);
      const h = (c.dirZ > 0 ? t : 1 - t) * c.y2;
      if (h <= f.pos.y + 0.55 && h > g) g = h;
    } else if (c.y2 <= f.pos.y + 0.55 && c.y2 > g) g = c.y2;
  }
  return g;
}
function collideHorizontal(f) {
  const h = f.crouch ? CROUCH_H : STAND_H;
  for (const c of G.world.colliders) {
    if (c.kind === 'ramp') continue;
    if (c.kind === 'glass' && c.broken) continue;
    if (c.kind === 'barrel' && c.dead) continue;
    if (f.pos.y + 0.42 >= c.y2 || f.pos.y + h <= c.y1) continue; // degrau / acima
    const nx = clamp(f.pos.x, c.x1, c.x2), nz = clamp(f.pos.z, c.z1, c.z2);
    let dx = f.pos.x - nx, dz = f.pos.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= RADIUS * RADIUS) continue;
    if (d2 < 1e-8) { // centro dentro: empurra pelo eixo menor
      const pl = f.pos.x - c.x1, pr = c.x2 - f.pos.x, pn = f.pos.z - c.z1, pf = c.z2 - f.pos.z;
      const m = Math.min(pl, pr, pn, pf);
      if (m === pl) f.pos.x = c.x1 - RADIUS; else if (m === pr) f.pos.x = c.x2 + RADIUS;
      else if (m === pn) f.pos.z = c.z1 - RADIUS; else f.pos.z = c.z2 + RADIUS;
    } else {
      const d = Math.sqrt(d2);
      f.pos.x = nx + dx / d * RADIUS; f.pos.z = nz + dz / d * RADIUS;
    }
  }
  f.pos.x = clamp(f.pos.x, -G.world.bounds.x, G.world.bounds.x);
  f.pos.z = clamp(f.pos.z, -G.world.bounds.z, G.world.bounds.z);
}
// wishDir em espaço do mundo (x,z normalizado), speed alvo
function moveFighter(f, dt, wish, opts = {}) {
  const { jump = false, crouch = false, sprint = false, ads = false } = opts;
  f.crouch = crouch;
  const maxSpeed = (crouch ? 2.1 : sprint ? 6.6 : 4.9) * (ads ? 0.55 : 1);
  const wasGround = f.onGround, vyBefore = f.vel.y;
  if (f.onGround) {
    const accel = 42, fric = 11;
    const sp = Math.hypot(f.vel.x, f.vel.z);
    if (sp > 0.01) { const drop = Math.min(sp, fric * dt * (wish.mag > 0.1 ? 0.55 : 1)); f.vel.x -= f.vel.x / sp * drop; f.vel.z -= f.vel.z / sp * drop; }
    f.vel.x += wish.x * accel * dt * wish.mag; f.vel.z += wish.z * accel * dt * wish.mag;
    const sp2 = Math.hypot(f.vel.x, f.vel.z);
    const cap = G.options.bhop ? Math.max(maxSpeed, sp) : maxSpeed; // bhop: mantém velocidade extra no chão só no instante do pulo
    if (sp2 > cap && !(G.options.bhop && jump)) { f.vel.x *= cap / sp2; f.vel.z *= cap / sp2; }
    if (jump) {
      f.vel.y = 5.4; f.onGround = false;
      if (G.options.bhop && wish.mag > 0.1) {
        // ganho: strafe perpendicular à velocidade + olhar virando = acelera (clássico)
        const sp3 = Math.hypot(f.vel.x, f.vel.z) || 1;
        const dot = (wish.x * f.vel.x + wish.z * f.vel.z) / sp3;
        const gain = clamp(1 - Math.abs(dot), 0, 1) * 0.55 + 0.12;
        f.vel.x += wish.x * gain; f.vel.z += wish.z * gain;
      }
    } else f.vel.y = 0;
  } else {
    // ar: bhop = air-accel estilo Quake (projeção capada); sem bhop = controle normal sem ganho
    if (G.options.bhop) {
      const wishSpeed = Math.min(maxSpeed, 1.1);
      const cur = f.vel.x * wish.x + f.vel.z * wish.z;
      const add = clamp(wishSpeed - cur, 0, 30 * dt);
      f.vel.x += wish.x * add * wish.mag; f.vel.z += wish.z * add * wish.mag;
    } else {
      f.vel.x += wish.x * 14 * dt * wish.mag; f.vel.z += wish.z * 14 * dt * wish.mag;
      const sp = Math.hypot(f.vel.x, f.vel.z);
      if (sp > maxSpeed * 1.05) { f.vel.x *= maxSpeed * 1.05 / sp; f.vel.z *= maxSpeed * 1.05 / sp; }
    }
    f.vel.y -= 15.5 * dt;
  }
  f.pos.x += f.vel.x * dt; f.pos.z += f.vel.z * dt; f.pos.y += f.vel.y * dt;
  collideHorizontal(f);
  const g = groundHeightAt(f);
  if (f.pos.y <= g) {
    if (!wasGround && vyBefore < -3.5) f.landDip = clamp(-vyBefore * 0.016, 0.05, 0.22);
    f.pos.y = g; f.vel.y = 0; f.onGround = true;
  } else f.onGround = f.pos.y - g < 0.02 && f.vel.y <= 0;
  if (f.pos.y < 0) { f.pos.y = 0; f.vel.y = 0; f.onGround = true; }
  const hSpeed = Math.hypot(f.vel.x, f.vel.z);
  if (f.onGround && hSpeed > 0.4) f.bobPhase += dt * hSpeed * 1.55;
  f.landDip = Math.max(0, f.landDip - dt * 0.55);
  f.eyeH = lerp(f.eyeH, crouch ? 1.02 : 1.62, 1 - Math.exp(-dt * 13));
  return hSpeed;
}
function wishFromInput(f) {
  let ix = 0, iz = 0;
  if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) iz += 1;
  if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) iz -= 1;
  if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) ix -= 1;
  if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) ix += 1;
  if (input.joy.active) { ix += input.joy.x; iz -= input.joy.y; }
  const mag = Math.min(1, Math.hypot(ix, iz));
  if (mag < 0.01) return { x: 0, z: 0, mag: 0 };
  const sin = Math.sin(f.yaw), cos = Math.cos(f.yaw);
  // frente = (-sin,-cos); direita = (cos,-sin)
  let wx = (-sin) * iz + cos * ix, wz = (-cos) * iz + (-sin) * ix;
  const m = Math.hypot(wx, wz) || 1;
  return { x: wx / m, z: wz / m, mag };
}

// ---------------- raycast contra colliders/personagem ----------------
function rayBox(o, d, c) {
  let tmin = 0, tmax = Infinity, axis = -1, sign = 0;
  const mins = [c.x1, c.y1, c.z1], maxs = [c.x2, c.y2, c.z2];
  const oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dd[i]) < 1e-9) { if (oo[i] < mins[i] || oo[i] > maxs[i]) return null; continue; }
    let t1 = (mins[i] - oo[i]) / dd[i], t2 = (maxs[i] - oo[i]) / dd[i], s = -1;
    if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  const normal = new THREE.Vector3();
  if (axis >= 0) normal.setComponent(axis, sign);
  return { t: tmin, normal };
}
function raycastWorld(o, d, maxDist = 140) {
  let best = null;
  // chão
  if (d.y < -1e-6) {
    const t = -o.y / d.y;
    if (t > 0 && t < maxDist) best = { t, normal: new THREE.Vector3(0, 1, 0), kind: 'floor', collider: null };
  }
  for (const c of G.world.colliders) {
    if (c.kind === 'glass' && c.broken) continue;
    if (c.kind === 'barrel' && c.dead) continue;
    const hit = rayBox(o, d, c);
    if (hit && hit.t > 0.01 && hit.t < (best?.t ?? maxDist)) {
      const kind = c.kind === 'glass' ? 'glass' : c.kind === 'barrel' ? 'metal' : (c.mesh?.material?.map ? 'concrete' : 'metal');
      best = { t: hit.t, normal: hit.normal, kind, collider: c };
    }
  }
  return best;
}
function raycastFighter(o, d, f) {
  if (!f.alive) return null;
  const h = f.crouch ? CROUCH_H : STAND_H;
  const c = { x1: f.pos.x - 0.36, y1: f.pos.y, z1: f.pos.z - 0.36, x2: f.pos.x + 0.36, y2: f.pos.y + h, z2: f.pos.z + 0.36 };
  const hit = rayBox(o, d, c);
  if (!hit || hit.t < 0.01) return null;
  const y = o.y + d.y * hit.t;
  const headshot = y > f.pos.y + h - 0.34;
  return { t: hit.t, headshot, normal: hit.normal };
}
const hasLOS = (a, b) => {
  const d = b.clone().sub(a); const dist = d.length();
  const hit = raycastWorld(a, d.normalize(), dist);
  return !hit || hit.t >= dist - 0.15 || hit.kind === 'glass';
};

// ---------------- armas / tiro ----------------
function giveWeapon(f, weaponId, refill = true) {
  const w = W(weaponId);
  f.weapons[w.class] = w.id;
  if (refill || !f.ammo[w.id]) f.ammo[w.id] = { mag: w.mag, reserve: w.reserve };
  if (!f.current) f.current = w.id;
}
function equip(f, weaponId, isMe = false) {
  if (!weaponId || f.current === weaponId) return;
  f.current = weaponId; f.reloading = 0; f.fireCd = Math.max(f.fireCd, 0.28);
  if (isMe) { setViewmodel(W(weaponId)); updateHud(); AudioSys.blip(640, 0.05, 0.15); }
  else setFoeWeapon(weaponId);
}
function cycleWeapon(dir) {
  if (!me?.alive) return;
  const owned = CLASS_ORDER.map(c => me.weapons[c]).filter(Boolean);
  if (owned.length < 2) return;
  const i = owned.indexOf(me.current);
  equip(me, owned[(i + dir + owned.length) % owned.length], true);
}
function startReload(f) {
  const w = W(f.current), a = f.ammo[f.current];
  if (!a || f.reloading > 0 || a.mag >= w.mag || a.reserve <= 0) return false;
  f.reloading = w.reload;
  if (f === me) { AudioSys.reload(w); $('reload-hint').classList.remove('hidden'); }
  return true;
}
let recoil = { p: 0, v: 0, yaw: 0 }, sway = { x: 0, y: 0 }, spreadHeat = 0, flashT = 0;
function eyePos(f) { return new THREE.Vector3(f.pos.x, f.pos.y + f.eyeH, f.pos.z); }
function aimDir(f, extraYaw = 0, extraPitch = 0) {
  const yaw = f.yaw + extraYaw, pitch = f.pitch + extraPitch;
  return new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).normalize();
}
// atira (autoridade: quem simula). Retorna eventos p/ rede/HUD.
function fireWeapon(shooter, target, shooterIdx) {
  const w = W(shooter.current), a = shooter.ammo[shooter.current];
  if (!a || a.mag <= 0) { if (shooter === me) { AudioSys.blip(220, 0.05, 0.2); startReload(shooter); } return null; }
  a.mag--;
  shooter.fireCd = 60 / w.rpm;
  const isMe = shooter === me;
  const origin = eyePos(shooter);
  const baseDir = aimDir(shooter, isMe ? input.freeAim.x : 0, isMe ? input.freeAim.y : 0);
  const moving = Math.hypot(shooter.vel.x, shooter.vel.z);
  const spreadDeg = shooter.ads ? (w.adsSpread ?? (w.spread || 1) * 0.35) : (w.spread || 1);
  let spread = spreadDeg * Math.PI / 180 * 0.55 * (1 + moving * 0.09) * (shooter.onGround ? 1 : 1.9);
  if (isMe) spread *= 1 + spreadHeat * 1.6;
  const pellets = w.pellets || 1;
  const events = [];
  // origem visual do tracer
  let muzzleWorld;
  if (isMe) { gunMuzzle.getWorldPosition(muzzleWorld = new THREE.Vector3()); }
  else muzzleWorld = origin.clone().addScaledVector(baseDir, 0.55).add(new THREE.Vector3(0, -0.14, 0));
  for (let i = 0; i < pellets; i++) {
    const d = baseDir.clone();
    d.x += rand(-spread, spread); d.y += rand(-spread, spread); d.z += rand(-spread, spread);
    d.normalize();
    const hitW = raycastWorld(origin, d);
    const hitF = raycastFighter(origin, d, target);
    let end, hitKind = null, dmg = 0, headshot = false, colliderId = null;
    if (hitF && (!hitW || hitF.t < hitW.t)) {
      end = origin.clone().addScaledVector(d, hitF.t);
      const { start, end: fallEnd } = rangeOf(w);
      const fall = hitF.t <= start ? 1 : clamp(1 - (hitF.t - start) / Math.max(1, fallEnd - start) * 0.65, 0.35, 1);
      dmg = Math.round(w.damage * fall * (hitF.headshot ? (w.headshotMult || 2.1) : 1));
      headshot = hitF.headshot; hitKind = 'flesh';
    } else if (hitW) {
      end = origin.clone().addScaledVector(d, hitW.t);
      hitKind = hitW.kind; colliderId = hitW.collider?.id ?? null;
      if (hitW.collider) damageCollider(hitW.collider, w.damage, end, shooterIdx);
      G.world.fx.impact(end, hitW.normal, hitKind);
    } else end = origin.clone().addScaledVector(d, 120);
    if (hitKind === 'flesh') G.world.fx.blood(end);
    G.world.fx.tracer(muzzleWorld, end);
    events.push({ end: [end.x, end.y, end.z], kind: hitKind, dmg, headshot, colliderId });
    if (dmg > 0) applyDamage(target, dmg, shooterIdx, headshot, w);
  }
  G.world.fx.muzzle(muzzleWorld, baseDir);
  if (isMe) {
    flashT = 0.045;
    if (gunParts.flash) { gunParts.flash.material.opacity = 0.95; gunParts.flash.rotation.z = rand(0, 6.28); gunParts.flash.scale.setScalar(rand(0.85, 1.3)); }
    recoil.v += (w.recoil || 0.5) * Math.PI / 180 * 11; recoil.yaw += rand(-0.35, 0.35) * (w.recoil || 0.5) * Math.PI / 180;
    spreadHeat = Math.min(1, spreadHeat + 0.16);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    G.world.fx.ejectShell(muzzleWorld.clone().addScaledVector(baseDir, -0.25), right, up);
    AudioSys.shot(w, 0.9);
    updateHud();
  } else {
    const sp = spatial(origin);
    AudioSys.shot(w, sp.vol, sp.pan);
    if (foeWeaponMesh?.userData.flash) foeWeaponMesh.userData.flash.material.opacity = 0.9;
    G.lastShotHeard = { pos: { x: shooter.pos.x, y: shooter.pos.y, z: shooter.pos.z }, at: G.time };
  }
  if (a.mag === 0) startReload(shooter);
  return { weaponId: w.id, from: [muzzleWorld.x, muzzleWorld.y, muzzleWorld.z], events };
}
function damageCollider(c, dmg, at, byIdx) {
  if (c.kind === 'glass' && !c.broken) {
    c.broken = true; if (c.mesh) c.mesh.visible = false;
    G.world.fx.shatterGlass(at);
    if (!AudioSys.play('glass_break', { vol: 0.7 })) AudioSys.blip(2100, 0.16, 0.18, 'triangle');
    netEvt({ t: 'glass', id: c.id });
  } else if (c.kind === 'barrel' && !c.dead) {
    c.hp -= dmg;
    if (c.hp <= 0) explodeBarrel(c, byIdx);
  }
}
function explodeBarrel(c, byIdx) {
  if (c.dead) return;
  c.dead = true; if (c.mesh) c.mesh.visible = false;
  const center = new THREE.Vector3((c.x1 + c.x2) / 2, c.y1 + 0.5, (c.z1 + c.z2) / 2);
  G.world.fx.explosion(center);
  AudioSys.explosion(camera.position.distanceTo(center));
  shakeCam(0.35);
  netEvt({ t: 'barrel', id: c.id });
  // dano em área (autoridade local/host)
  if (G.mode !== 'guest') {
    for (const [f, idx] of [[me, 0], [foe, 1]]) {
      if (!f?.alive) continue;
      const d = f.pos.clone().add(new THREE.Vector3(0, 0.9, 0)).distanceTo(center);
      if (d < 5.2) applyDamage(f, Math.round(95 * (1 - d / 5.2) + 8), byIdx, false, null, 'explosão');
    }
    for (const b of G.world.barrels) {
      if (b !== c && !b.dead) {
        const bc = new THREE.Vector3((b.x1 + b.x2) / 2, b.y1 + 0.5, (b.z1 + b.z2) / 2);
        if (bc.distanceTo(center) < 4.2) setTimeout(() => explodeBarrel(b, byIdx), rand(90, 260));
      }
    }
  }
}
let camShake = 0;
function shakeCam(v) { camShake = Math.min(0.6, camShake + v); }

// ---------------- dano / rounds ----------------
function applyDamage(target, dmg, byIdx, headshot, weapon, cause) {
  if (!target.alive || G.phase !== 'fight') return;
  target.hp -= dmg;
  const targetIdx = target === me ? 0 : 1;
  if (target === me) {
    $('dmgflash').style.opacity = clamp(0.35 + dmg / 90, 0, 0.9);
    const shooter = byIdx === 0 ? me : foe;
    const ang = Math.atan2(-(shooter.pos.x - me.pos.x), -(shooter.pos.z - me.pos.z));
    let rel = ang - me.yaw;
    $('dmgdir').style.transform = `rotate(${rel}rad)`;
    $('dmgdir').style.opacity = 1;
    shakeCam(clamp(dmg / 260, 0.05, 0.3));
    if (!AudioSys.play('hurt', { vol: 0.8 })) AudioSys.blip(140, 0.1, 0.3, 'sawtooth');
  } else if (byIdx === 0) {
    showHitmarker(target.hp <= 0, headshot);
    AudioSys.hit(target.hp <= 0);
  }
  updateHud();
  if (target.hp <= 0) {
    target.hp = 0; target.alive = false;
    G.deaths[targetIdx]++; if (byIdx !== targetIdx) G.kills[byIdx]++;
    if (G.options.money && byIdx !== targetIdx) G.money[byIdx] = Math.min(MAX_MONEY, G.money[byIdx] + KILL_PAY);
    const killerName = byIdx === 0 ? G.nick : G.enemyNick;
    const victimName = targetIdx === 0 ? G.nick : G.enemyNick;
    killfeed(`${killerName} ${headshot ? '⌖' : '✕'} ${victimName}${cause ? ' (' + cause + ')' : weapon ? ' · ' + weapon.name : ''}`);
    endRound(byIdx === targetIdx ? 1 - targetIdx : byIdx);
  }
  if (G.mode === 'host') sendSnapshot(true);
}
function showHitmarker(kill, headshot) {
  if (G.options.bodycam) return; // bodycam: sem crosshair, sem hitmarker
  const h = $('hitmarker');
  h.className = kill ? 'kill' : '';
  h.style.opacity = 1; h.style.transform = `scale(${headshot ? 1.35 : 1})`;
  clearTimeout(showHitmarker._t);
  showHitmarker._t = setTimeout(() => h.style.opacity = 0, kill ? 320 : 130);
}
function killfeed(text) {
  const el = document.createElement('div'); el.textContent = text;
  $('killfeed').appendChild(el);
  setTimeout(() => el.remove(), 4200);
  while ($('killfeed').children.length > 4) $('killfeed').firstChild.remove();
}
function banner(text, ms = 2200) {
  const b = $('phase-banner'); b.textContent = text; b.classList.remove('hidden');
  clearTimeout(banner._t); banner._t = setTimeout(() => b.classList.add('hidden'), ms);
}
function centerMsg(text) { const c = $('center-msg'); c.textContent = text || ''; c.classList.toggle('hidden', !text); }

function resetFighter(f, spawn, keepWeapons) {
  const weapons = keepWeapons ? f.weapons : {};
  const ammo = keepWeapons ? f.ammo : {};
  Object.assign(f, mkFighter(spawn));
  f.weapons = weapons; f.ammo = ammo;
  // munição reserva renova a cada round; pente completa
  for (const id of Object.values(f.weapons)) { const w = W(id); f.ammo[id] = { mag: w.mag, reserve: w.reserve }; }
  f.current = f.weapons.rifle || f.weapons.smg || f.weapons.pistol || Object.values(f.weapons)[0] || null;
}
function ensureStarter(f) {
  if (!Object.keys(f.weapons).length) {
    const pistol = WEAPONS.find(w => w.class === 'pistol');
    if (pistol) giveWeapon(f, pistol.id);
  }
  if (!f.current) f.current = Object.values(f.weapons)[0];
}
function startRound(first = false) {
  G.round++;
  G.world.resetDynamics();
  const spawns = G.world.spawns;
  const mySpawn = G.mode === 'guest' ? spawns[1] : spawns[0];
  const foeSpawn = G.mode === 'guest' ? spawns[0] : spawns[1];
  // troca de lado a cada metade
  const swap = G.round > G.options.roundsToWin;
  resetFighter(me, swap ? foeSpawn : mySpawn, !first);
  resetFighter(foe, swap ? mySpawn : foeSpawn, !first);
  ensureStarter(me); ensureStarter(foe);
  equip(me, me.current, true); setViewmodel(W(me.current)); setFoeWeapon(foe.current);
  foeAnim.death = 0;
  if (G.bot) G.bot.reset({ pos: { ...foe.pos }, yaw: foe.yaw });
  input.freeAim = { x: 0, y: 0 };
  G.phase = G.options.money ? 'buy' : 'fight';
  G.phaseT = G.options.money ? BUY_TIME : ROUND_TIME;
  G.ready = [false, false];
  if (!G.options.money) {
    banner(`Round ${G.round} — LUTA!`); openShop(true);
    if (G.mode === 'pve') botBuy(); // sem fase de compra, IA escolhe aqui
  } else { banner(`Round ${G.round} — compra!`); openShop(); }
  updateHud();
  if (G.mode === 'host') { G.coop?.send('round', snapshot()); }
}
function endRound(winnerIdx) {
  if (G.phase !== 'fight') return;
  G.phase = 'roundEnd'; G.phaseT = FREEZE_END;
  G.score[winnerIdx]++;
  if (G.options.money) {
    G.money[winnerIdx] = Math.min(MAX_MONEY, G.money[winnerIdx] + WIN_PAY);
    G.money[1 - winnerIdx] = Math.min(MAX_MONEY, G.money[1 - winnerIdx] + LOSE_PAY);
  }
  banner(winnerIdx === 0 ? 'Round seu!' : `Round de ${G.enemyNick}`, 2600);
  if (!AudioSys.play('round', { vol: 0.85, rate: winnerIdx === 0 ? 1 : 0.8 })) AudioSys.blip(winnerIdx === 0 ? 880 : 330, 0.25, 0.3, 'triangle');
  updateHud();
  if (G.mode === 'host') G.coop?.send('round', snapshot());
}
function endMatch() {
  G.phase = 'matchEnd';
  const won = G.score[0] > G.score[1];
  $('end-title').textContent = won ? 'Vitória!' : 'Derrota';
  $('end-score').textContent = `${G.nick} ${G.score[0]} × ${G.score[1]} ${G.enemyNick} · ${G.kills[0]} kills`;
  $('match-end').classList.remove('hidden');
  $('touch').classList.add('hidden');
  unlockPointer(true);
  if (G.mode === 'host') G.coop?.send('round', snapshot());
}
function startMatch() {
  G.score = [0, 0]; G.kills = [0, 0]; G.deaths = [0, 0];
  G.money = [START_MONEY, START_MONEY]; G.round = 0;
  me = mkFighter(G.world.spawns[0]); foe = mkFighter(G.world.spawns[1]);
  $('match-end').classList.add('hidden');
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touch').classList.remove('hidden');
  G.started = true; G.paused = false; G.pendingMap = null;
  setupRenderer(); // bodycam precisa do passe de pós mesmo em qualidade baixa
  applyBodycamUi();
  syncPauseOptions(); updateVoiceUi();
  buildFoeCharacter();
  startRound(true);
  lockPointer();
}

// ---------------- loja ----------------
function openShop(freePick = false) {
  if (G.mode === 'guest' && G.phase !== 'buy' && G.options.money) return;
  G.shopOpen = true;
  renderShop();
  $('shop').classList.remove('hidden');
  unlockPointer(true);
}
function closeShop() {
  G.shopOpen = false;
  $('shop').classList.add('hidden');
  if (G.started && G.phase !== 'matchEnd') lockPointer();
}
function renderShop() {
  const scrollKeep = $('shop').scrollTop;
  $('shop-money').innerHTML = G.options.money ? `${icon('wallet-bold')} R$ ${G.money[0]}` : 'Escolha livre';
  const grid = $('shop-grid'); grid.innerHTML = '';
  for (const cls of WEAPON_CLASSES) {
    const sec = document.createElement('div'); sec.className = 'shop-class';
    sec.innerHTML = `<h3>${cls.name}</h3>`;
    const cards = document.createElement('div'); cards.className = 'shop-cards';
    for (const w of WEAPONS.filter(x => x.class === cls.id)) {
      const owned = me.weapons[cls.id] === w.id;
      const cant = G.options.money && !owned && G.money[0] < w.price;
      const b = document.createElement('button');
      b.className = 'wcard' + (owned ? ' owned' : '') + (cant ? ' cant' : '');
      const dmgBar = clamp(w.damage * (w.pellets || 1) / 1.1, 4, 100);
      const rpmBar = clamp(w.rpm / 11, 4, 100);
      b.innerHTML = `<div class="wname">${w.name}</div>
        <div class="wprice">${owned ? 'Equipada' : G.options.money ? 'R$ ' + w.price : 'Grátis'}</div>
        <div class="wstats">Dano ${w.damage}${w.pellets > 1 ? '×' + w.pellets : ''} · ${w.rpm} rpm · pente ${w.mag}${w.auto ? ' · auto' : ' · semi'}${w.zoom > 1 ? ' · zoom ' + w.zoom + '×' : ''}</div>
        <div class="wbar"><i style="width:${dmgBar}%"></i></div>
        <div class="wbar"><i style="width:${rpmBar}%"></i></div>`;
      b.onclick = () => buyWeapon(w.id);
      cards.appendChild(b);
    }
    sec.appendChild(cards); grid.appendChild(sec);
  }
  $('shop').scrollTop = scrollKeep;
}
function buyWeapon(weaponId) {
  const w = W(weaponId);
  if (G.mode === 'guest') { G.coop?.send('buy', { weaponId }); return; }
  if (me.weapons[w.class] === w.id) { equip(me, w.id, true); renderShop(); return; }
  if (G.options.money) {
    if (G.money[0] < w.price) { toast('Sem grana pra essa.'); AudioSys.blip(200, 0.12, 0.25); return; }
    G.money[0] -= w.price;
  }
  giveWeapon(me, w.id);
  equip(me, w.id, true);
  if (!AudioSys.play('buy', { vol: 0.8 })) AudioSys.blip(1180, 0.09, 0.25);
  renderShop(); updateHud();
}
function botBuy() {
  // IA compra a melhor arma que cabe no bolso (prioriza rifle/smg)
  if (!G.options.money) {
    const pick = WEAPONS.filter(w => ['rifle', 'smg', 'shotgun'].includes(w.class));
    giveWeapon(foe, pick[(Math.random() * pick.length) | 0].id);
    equip(foe, foe.weapons.rifle || foe.weapons.smg || foe.weapons.shotgun);
    return;
  }
  let budget = G.money[1];
  const order = ['rifle', 'smg', 'shotgun', 'sniper', 'lmg', 'pistol'];
  for (const cls of order) {
    if (foe.weapons[cls] && cls !== 'pistol') continue;
    const options = WEAPONS.filter(w => w.class === cls && w.price <= budget)
      .sort((a, b) => b.price - a.price);
    if (options.length && (cls === 'rifle' || Math.random() > 0.45)) {
      giveWeapon(foe, options[0].id); budget -= options[0].price;
      if (cls === 'rifle' || cls === 'smg') break;
    }
  }
  G.money[1] = budget;
  equip(foe, foe.weapons.rifle || foe.weapons.smg || foe.weapons.shotgun || foe.current);
}

// ---------------- HUD ----------------
function updateHud() {
  if (!me) return;
  $('hp-num').textContent = Math.max(0, Math.ceil(me.hp));
  const bar = $('hp-bar');
  bar.style.width = clamp(me.hp, 0, 100) + '%';
  bar.classList.toggle('low', me.hp <= 30);
  $('score-me').textContent = G.score[0];
  $('score-enemy').textContent = G.score[1];
  $('round-label').textContent = `Round ${Math.max(1, G.round)} · primeiro a ${G.options.roundsToWin}`;
  const moneyEl = $('money');
  moneyEl.classList.toggle('hidden', !G.options.money);
  moneyEl.innerHTML = `${icon('wallet-bold')}R$ ${G.money[0]}`;
  const w = me.current ? W(me.current) : null;
  const a = me.current ? me.ammo[me.current] : null;
  $('weapon-name').textContent = w ? w.name : '';
  $('ammo-mag').textContent = a ? a.mag : 0;
  $('ammo-mag').style.color = a && a.mag === 0 ? '#ff5040' : '';
  $('ammo-res').textContent = a ? '/ ' + a.reserve : '';
  const slots = $('weapon-slots'); slots.innerHTML = '';
  CLASS_ORDER.forEach((cls, i) => {
    if (!me.weapons[cls]) return;
    const s = document.createElement('span');
    s.textContent = `${i + 1} ${W(me.weapons[cls]).name.split(' ')[0]}`;
    if (me.current === me.weapons[cls]) s.className = 'sel';
    slots.appendChild(s);
  });
  if (G.shopOpen) renderShop();
}
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function toast(msg, ms = 3200) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function applyBodycamUi() {
  const bc = G.options.bodycam;
  $('crosshair').classList.toggle('hidden', bc);
  $('bodycam-ts').classList.toggle('hidden', !bc);
  $('bodycam-rec').classList.toggle('hidden', !bc);
  $('minimap').style.display = bc ? 'none' : '';
  if (gradePass) gradePass.uniforms.uBodycam.value = bc ? 1 : 0;
}
function renderScoreboard() {
  $('scoreboard').innerHTML = `<table>
    <tr><th>Jogador</th><th>Rounds</th><th>Kills</th><th>Mortes</th>${G.options.money ? '<th>Grana</th>' : ''}</tr>
    <tr><td>${G.nick} (você)</td><td>${G.score[0]}</td><td>${G.kills[0]}</td><td>${G.deaths[0]}</td>${G.options.money ? `<td>R$ ${G.money[0]}</td>` : ''}</tr>
    <tr><td>${G.enemyNick}</td><td>${G.score[1]}</td><td>${G.kills[1]}</td><td>${G.deaths[1]}</td>${G.options.money ? `<td>R$ ${G.money[1]}</td>` : ''}</tr>
  </table>`;
}

// ---------------- IA (PvE) ----------------
let foeLastSeen = { pos: null, at: -99 };
function updateBot(dt) {
  if (!G.bot || !foe.alive) return;
  const myEye = eyePos(me), foeEye = eyePos(foe);
  const visible = me.alive && hasLOS(foeEye, myEye);
  if (visible) foeLastSeen = { pos: { x: me.pos.x, y: me.pos.y, z: me.pos.z }, at: G.time };
  const obs = {
    self: {
      pos: { x: foe.pos.x, y: foe.pos.y, z: foe.pos.z },
      vel: { x: foe.vel.x, y: foe.vel.y, z: foe.vel.z },
      yaw: foe.yaw, pitch: foe.pitch, hp: foe.hp,
      weaponId: foe.current, ammo: foe.ammo[foe.current]?.mag ?? 0,
      reserve: foe.ammo[foe.current]?.reserve ?? 0,
      grounded: foe.onGround, money: G.money[1],
      weapons: Object.values(foe.weapons), inventory: { ...foe.weapons },
    },
    enemy: {
      pos: { x: me.pos.x, y: me.pos.y, z: me.pos.z },
      vel: { x: me.vel.x, y: me.vel.y, z: me.vel.z },
      hp: me.hp, visible,
      lastSeenPos: foeLastSeen.pos, lastSeenAt: foeLastSeen.at,
      heardPos: G.lastShotHeard?.pos ?? null, heardAt: G.lastShotHeard?.at ?? -99,
    },
    coverPoints: G.world.coverPoints, waypoints: G.world.waypoints,
    colliders: G.world.colliders, time: G.time,
    bhop: G.options.bhop, difficulty: G.options.difficulty,
  };
  let act;
  try { act = G.bot.update(dt, obs); } catch (e) { console.warn('BotBrain', e); return; }
  if (!act) return;
  if (act.weaponId && Object.values(foe.weapons).includes(act.weaponId)) equip(foe, act.weaponId);
  if (typeof act.aimYaw === 'number') foe.yaw = act.aimYaw;
  if (typeof act.aimPitch === 'number') foe.pitch = clamp(act.aimPitch, -1.2, 1.2);
  foe.ads = !!act.ads;
  const mv = act.move || { x: 0, z: 0 };
  const mag = Math.min(1, Math.hypot(mv.x, mv.z));
  const wish = mag > 0.01 ? { x: mv.x / (Math.hypot(mv.x, mv.z) || 1), z: mv.z / (Math.hypot(mv.x, mv.z) || 1), mag } : { x: 0, z: 0, mag: 0 };
  if (G.phase === 'fight') {
    moveFighter(foe, dt, wish, { jump: !!act.jump, crouch: !!act.crouch, sprint: !!act.sprint && !act.ads, ads: foe.ads });
    if (act.reload) startReload(foe);
    foe.triggerHeld = !!act.fire;
  }
}


// ---------------- voz PvP (WebRTC) + opções ao vivo ----------------
// Mic só é pedido ao entrar no PvP com voz ligada (ou ao tocar no botão
// Mic). Negado/sem mic: jogo segue sem voz, botão tenta de novo.
const Voice = {
  stream: null, remote: null, muted: false, denied: false, starting: false,
  ctx: null, gain: null, pan: null, el: null,
  localAnalyser: null, remoteAnalyser: null, lastUi: 0,
};
function voiceCtx() {
  if (!Voice.ctx) {
    AudioSys.init();
    Voice.ctx = AudioSys.ctx || new (window.AudioContext || window.webkitAudioContext)();
  }
  Voice.ctx.resume?.();
  return Voice.ctx;
}
function analyserOf(source) {
  const an = Voice.ctx.createAnalyser();
  an.fftSize = 512;
  source.connect(an);
  return an;
}
async function startVoice() {
  if (G.mode === 'pve' || !G.options.voice || Voice.stream || Voice.starting) { updateVoiceUi(); return false; }
  if (!navigator.mediaDevices?.getUserMedia) {
    Voice.denied = true; toast('Este aparelho/navegador não liberou microfone. Jogo segue sem voz.'); updateVoiceUi(); return false;
  }
  Voice.starting = true; updateVoiceUi();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false,
    });
    Voice.stream = stream; Voice.denied = false; Voice.muted = false;
    for (const t of stream.getAudioTracks()) t.enabled = true;
    voiceCtx();
    Voice.localAnalyser = analyserOf(Voice.ctx.createMediaStreamSource(stream));
    G.coop?.addStream(stream);
    toast('Voz ligada — o oponente te ouve. Botão Mic muta.');
  } catch (e) {
    Voice.denied = true;
    toast('Microfone negado/indisponível — jogo segue sem a sua voz. Toque em Mic p/ tentar de novo.', 4600);
  } finally { Voice.starting = false; updateVoiceUi(); }
  return !!Voice.stream;
}
function attachRemoteVoice(stream) {
  if (!stream || stream === Voice.remote) return;
  const live = Voice.remote?.getAudioTracks?.().some(t => t.readyState === 'live');
  if (live) return; // duplicata de outra estratégia: toca só a primeira
  Voice.remote = stream;
  try {
    voiceCtx();
    // elemento mudo tocando: sem ele o Chrome pode silenciar a fonte WebRTC
    if (!Voice.el) { Voice.el = document.createElement('audio'); Voice.el.autoplay = true; Voice.el.playsInline = true; Voice.el.muted = true; }
    Voice.el.srcObject = stream;
    Voice.el.play?.().catch(() => {});
    const src = Voice.ctx.createMediaStreamSource(stream);
    Voice.gain = Voice.ctx.createGain();
    Voice.pan = Voice.ctx.createStereoPanner ? Voice.ctx.createStereoPanner() : null;
    src.connect(Voice.gain);
    if (Voice.pan) { Voice.gain.connect(Voice.pan); Voice.pan.connect(Voice.ctx.destination); }
    else Voice.gain.connect(Voice.ctx.destination);
    Voice.remoteAnalyser = analyserOf(Voice.gain);
  } catch (e) { /* sem WebAudio: tenta direto no elemento */ 
    if (Voice.el) { Voice.el.muted = false; Voice.el.volume = 1; }
  }
  updateVoiceUi();
}
function stopVoice() {
  try { G.coop?.removeStream(Voice.stream); } catch (e) {}
  for (const t of Voice.stream?.getTracks?.() || []) t.stop();
  if (Voice.el) { Voice.el.pause?.(); Voice.el.srcObject = null; }
  Voice.stream = null; Voice.remote = null; Voice.muted = false; Voice.denied = false;
  Voice.gain = Voice.pan = Voice.localAnalyser = Voice.remoteAnalyser = null;
  updateVoiceUi();
}
function toggleMic() {
  if (G.mode === 'pve') { toast('Voz é só no PvP contra um amigo.'); return; }
  if (!G.options.voice) { toast('O host desligou a voz nesta partida.'); return; }
  if (!Voice.stream) { Voice.denied = false; startVoice(); return; }
  Voice.muted = !Voice.muted;
  for (const t of Voice.stream.getAudioTracks()) t.enabled = !Voice.muted;
  updateVoiceUi();
}
function updateVoiceUi() {
  const bar = $('voice-bar'); if (!bar) return;
  const show = G.started && G.mode !== 'pve' && G.mode != null;
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  const btn = $('btn-mic');
  btn.textContent = !G.options.voice ? 'Voz off (host)'
    : Voice.starting ? 'Mic…'
    : !Voice.stream ? 'Ativar mic'
    : Voice.muted ? 'Mutado' : 'Mic ligado';
  btn.classList.toggle('muted', Voice.muted || !G.options.voice);
  btn.classList.toggle('off', !Voice.stream && !Voice.muted);
  if (!G.options.voice || Voice.muted) $('voice-me').classList.remove('speaking');
  if (!G.options.voice) $('voice-foe').classList.remove('speaking');
  $('voice-me').textContent = G.nick + (Voice.muted ? ' (mutado)' : '');
  $('voice-foe').textContent = G.enemyNick + (G.options.voice
    ? (G.options.voiceMode === 'proximity' ? ' · proximidade' : ' · global') : ' · voz off');
}
function levelOf(analyser) {
  if (!analyser) return 0;
  const buf = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
  return Math.sqrt(sum / buf.length);
}
function updateVoice(now) {
  if (!G.started || G.mode === 'pve') return;
  // ganho/pan por frame (proximidade) — barato e suave
  if (Voice.gain && me && foe) {
    let gain = 0, pan = 0;
    if (G.options.voice) {
      if (G.options.voiceMode === 'proximity') {
        const dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z;
        const dist = Math.hypot(dx, dz);
        const lateral = dist > 0.01 ? (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)) / dist : 0;
        ({ gain, pan } = proximityAudio(dist, lateral));
      } else gain = 1;
    }
    Voice.gain.gain.value = gain;
    if (Voice.pan) Voice.pan.pan.value = pan;
    Voice._gain = gain; Voice._pan = pan;
  }
  if (now - Voice.lastUi < 90) return; // indicador ~11x/s
  Voice.lastUi = now;
  $('voice-me')?.classList.toggle('speaking', !!Voice.stream && !Voice.muted && levelOf(Voice.localAnalyser) > 0.035);
  $('voice-foe')?.classList.toggle('speaking', !!Voice.remote && G.options.voice && levelOf(Voice.remoteAnalyser) > 0.03);
}
// Aplica opções (host mudando na pausa, guest recebendo, PvE local).
// Efeitos: bhop/bodycam/voz na hora; dinheiro na hora (desligar encerra
// fase de compra); mapa no próximo round; rounds vale já no placar.
function applyOptionsChange(next, { announce = false } = {}) {
  if (!next || typeof next !== 'object') return;
  const prev = { ...G.options };
  const merged = { ...G.options, ...next };
  merged.money = next.money === undefined ? prev.money : (next.money === true || next.money > 0);
  merged.voice = next.voice === undefined ? prev.voice : !!next.voice;
  merged.voiceMode = merged.voiceMode === 'proximity' ? 'proximity' : 'global';
  if (!MAPS.some(m => m.id === merged.map)) merged.map = prev.map;
  G.options = merged;
  if (prev.bodycam !== merged.bodycam) { setupRenderer(); applyBodycamUi(); }
  if (prev.money !== merged.money) {
    if (!merged.money && G.phase === 'buy' && G.mode !== 'guest') {
      G.phase = 'fight'; G.phaseT = ROUND_TIME; banner('Dinheiro desligado — LUTA!');
      if (G.mode === 'pve') botBuy();
      if (G.shopOpen) closeShop();
    }
    if (merged.money) { // ligar no meio: ninguém fica sem poder comprar
      G.money = [Math.max(G.money[0], START_MONEY), Math.max(G.money[1], START_MONEY)];
    }
    updateHud();
  }
  if (merged.map !== G.currentMap) G.pendingMap = merged.map; else G.pendingMap = null;
  if (prev.difficulty !== merged.difficulty && G.mode === 'pve') {
    G.bot = new BotBrain({ difficulty: merged.difficulty, bhop: merged.bhop });
    if (foe) G.bot.reset({ pos: { ...foe.pos }, yaw: foe.yaw });
  }
  if (prev.voice !== merged.voice || prev.voiceMode !== merged.voiceMode) {
    if (!merged.voice) {
      for (const t of Voice.stream?.getAudioTracks?.() || []) t.enabled = false;
    } else if (G.started && G.mode !== 'pve' && G.coop?.connected && !Voice.stream && !Voice.denied) {
      startVoice();
    } else if (Voice.stream) {
      for (const t of Voice.stream.getAudioTracks()) t.enabled = !Voice.muted;
    }
  }
  syncPauseOptions();
  updateVoiceUi();
  if (announce) {
    const parts = [];
    if (prev.bhop !== merged.bhop) parts.push('bhop ' + (merged.bhop ? 'on' : 'off'));
    if (prev.money !== merged.money) parts.push('dinheiro ' + (merged.money ? 'on' : 'off'));
    if (prev.bodycam !== merged.bodycam) parts.push('bodycam ' + (merged.bodycam ? 'on' : 'off'));
    if (prev.voice !== merged.voice) parts.push('voz ' + (merged.voice ? 'on' : 'off'));
    if (prev.voiceMode !== merged.voiceMode) parts.push('voz ' + (merged.voiceMode === 'proximity' ? 'por proximidade' : 'global'));
    if (G.pendingMap) parts.push('mapa novo no próximo round');
    if (parts.length) toast('Host mudou: ' + parts.join(' · '), 4200);
  }
}
function syncPauseOptions() {
  const o = G.options, guest = G.mode === 'guest';
  const set = (id, v) => { const el = $(id); if (el) { el.checked = !!v; el.disabled = guest; } };
  set('opt-bhop', o.bhop); set('opt-money', o.money); set('opt-bodycam', o.bodycam);
  set('opt-voice', o.voice);
  for (const [id, v] of [['opt-voice-mode', o.voiceMode], ['opt-map', G.pendingMap || o.map],
    ['opt-rounds', String(o.roundsToWin)], ['opt-diff', o.difficulty || 'normal']]) {
    const el = $(id); if (el) { el.value = v; el.disabled = guest; }
  }
  const diffWrap = $('opt-diff-wrap');
  if (diffWrap) diffWrap.style.display = G.mode === 'pve' ? '' : 'none';
  const voiceEls = [$('opt-voice'), $('opt-voice-mode')];
  for (const el of voiceEls) if (el) el.disabled = guest || G.mode === 'pve';
  const note = $('pause-options-note');
  if (note) note.textContent = guest
    ? 'Só o host muda as opções — você vê o estado atual aqui.'
    : G.mode === 'pve'
      ? 'Valem na hora. Mapa troca no próximo round.'
      : 'Valem na hora pros dois (sincroniza com o oponente). Mapa troca no próximo round. Pausa online não congela o oponente!';
}

// ---------------- rede (host autoritativo) ----------------
function snapshot() {
  const f = x => ({
    p: [+x.pos.x.toFixed(2), +x.pos.y.toFixed(2), +x.pos.z.toFixed(2)],
    v: [+x.vel.x.toFixed(2), +x.vel.z.toFixed(2)],
    yaw: +x.yaw.toFixed(3), pitch: +x.pitch.toFixed(3),
    hp: Math.ceil(x.hp), alive: x.alive, crouch: x.crouch, weaponId: x.current,
    ammo: x.ammo[x.current] ? [x.ammo[x.current].mag, x.ammo[x.current].reserve] : [0, 0],
  });
  return {
    phase: G.phase, phaseT: +G.phaseT.toFixed(2), round: G.round,
    score: G.score, money: G.money, kills: G.kills, deaths: G.deaths,
    host: f(me), guest: f(foe), options: G.options, t: Date.now(),
  };
}
function sendSnapshot(force = false) {
  if (G.mode !== 'host' || !G.coop?.connected) return;
  G.coop.send('state', snapshot());
}
function netEvt(e) { if (G.mode === 'host') G.coop?.send('evt', e); }
function applySnapshot(s) {
  // guest: host manda em rounds/dinheiro/opções; eu sou 'guest' no snapshot
  const prevPhase = G.phase;
  if (s.options) applyOptionsChange(s.options);
  G.phase = s.phase; G.phaseT = s.phaseT; G.round = s.round;
  G.score = [s.score[1], s.score[0]]; G.money = [s.money[1], s.money[0]];
  G.kills = [s.kills[1], s.kills[0]]; G.deaths = [s.deaths[1], s.deaths[0]];
  const mine = s.guest, theirs = s.host;
  if (me) {
    const wasAlive = me.alive;
    me.hp = mine.hp; me.alive = mine.alive;
    if (mine.weaponId && me.current !== mine.weaponId) {
      giveWeapon(me, mine.weaponId, false);
      me.ammo[mine.weaponId] = { mag: mine.ammo[0], reserve: mine.ammo[1] };
      equip(me, mine.weaponId, true);
    } else if (me.current) me.ammo[me.current] = { mag: mine.ammo[0], reserve: mine.ammo[1] };
    if (!wasAlive && me.alive) { me.pos.set(...mine.p); me.yaw = mine.yaw; me.pitch = mine.pitch; }
    if (G.phase === 'buy' && prevPhase !== 'buy' && !G.shopOpen && G.started) openShop();
    if (G.phase === 'fight' && G.shopOpen && G.options.money) closeShop();
    if (G.phase !== 'matchEnd') $('match-end').classList.add('hidden');
  }
  // oponente interpolado
  G.remote.buf.push({ t: performance.now(), p: theirs.p, yaw: theirs.yaw, pitch: theirs.pitch, crouch: theirs.crouch, weaponId: theirs.weaponId, hp: theirs.hp, alive: theirs.alive });
  if (G.remote.buf.length > 12) G.remote.buf.shift();
  if (foe) { foe.hp = theirs.hp; foe.alive = theirs.alive; if (theirs.weaponId && foe.current !== theirs.weaponId) { foe.current = theirs.weaponId; setFoeWeapon(theirs.weaponId); } }
  applyBodycamUi();
  updateHud();
  if (G.phase === 'matchEnd' && $('match-end').classList.contains('hidden')) {
    const won = G.score[0] > G.score[1];
    $('end-title').textContent = won ? 'Vitória!' : 'Derrota';
    $('end-score').textContent = `${G.nick} ${G.score[0]} × ${G.score[1]} ${G.enemyNick}`;
    $('match-end').classList.remove('hidden');
    $('touch').classList.add('hidden'); unlockPointer(true);
  }
}
function wireCoop(coop, isHost) {
  coop.on('status', st => {
    if (G.started) return;
    $('net-msg').textContent = st.message || '';
    if (st.code && isHost) { $('net-code').textContent = st.code; $('net-code').classList.remove('hidden'); }
  });
  coop.on('hello', data => {
    G.enemyNick = sanitizeNickNet(data?.nick) || 'Oponente';
    if (!isHost && data?.options) { applyOptionsChange(data.options); G.options._fromHost = true; }
  });
  coop.on('state', s => {
    if (!isHost) { applySnapshot(s); return; }
    // host recebe input/estado do guest (posição validada por bounds + passo máx)
    if (!s || !Array.isArray(s.p) || !foe) return;
    const np = new THREE.Vector3(
      clamp(+s.p[0] || 0, -G.world.bounds.x, G.world.bounds.x),
      clamp(+s.p[1] || 0, 0, 6),
      clamp(+s.p[2] || 0, -G.world.bounds.z, G.world.bounds.z));
    if (foe.alive && G.phase === 'fight' && np.distanceTo(foe.pos) < 3.2) {
      foe.vel.set((np.x - foe.pos.x) * 12, 0, (np.z - foe.pos.z) * 12);
      foe.pos.copy(np);
    }
    if (s.weaponId && foe.weapons[W(s.weaponId).class] === s.weaponId && foe.current !== s.weaponId) equip(foe, s.weaponId);
    if (typeof s.yaw === 'number') foe.yaw = s.yaw;
    if (typeof s.pitch === 'number') foe.pitch = clamp(s.pitch, -1.4, 1.4);
    foe.crouch = !!s.crouch; foe.ads = !!s.ads;
    foe.onGround = foe.pos.y <= groundHeightAt(foe) + 0.05;
  });
  coop.on('round', s => {
    if (isHost) return;
    const prevRound = G.round;
    applySnapshot(s);
    if (s.round !== prevRound) {
      if (G.pendingMap && !G.rebuilding) {
        G.rebuilding = true;
        buildWorld(G.pendingMap).then(() => { G.pendingMap = null; G.rebuilding = false; G.world?.resetDynamics(); });
      }
      G.world?.resetDynamics();
      foeAnim.death = 0;
      if (me && s.guest) { me.pos.set(...s.guest.p); me.yaw = s.guest.yaw; me.pitch = 0; me.vel.set(0, 0, 0); }
      banner(G.phase === 'buy' ? `Round ${G.round} — compra!` : `Round ${G.round} — LUTA!`);
    }
    if (G.phase === 'roundEnd') banner(G.score[0] > G.score[1] || (s.score[1] > s.score[0]) ? 'Round seu!' : `Round de ${G.enemyNick}`, 2400);
  });
  coop.on('shot', data => {
    // host: guest atirou (valida com raycast do host); guest: host atirou (só FX)
    if (isHost) {
      foe.yaw = data.yaw; foe.pitch = data.pitch; foe.ads = !!data.ads;
      if (data.weaponId && foe.weapons[W(data.weaponId).class] === data.weaponId) equip(foe, data.weaponId);
      if (G.phase === 'fight' && foe.alive && foe.fireCd <= 0) {
        const res = fireWeapon(foe, me, 1);
        if (res) coop.send('shot', res);
      }
    } else playRemoteShot(data);
  });
  coop.on('hit', data => { if (data?.dmg) { $('dmgflash').style.opacity = 0.5; } });
  coop.on('buy', data => {
    if (!isHost || !data?.weaponId) return;
    const w = W(data.weaponId);
    if (foe.weapons[w.class] === w.id) { equip(foe, w.id); }
    else if (!G.options.money || G.money[1] >= w.price) {
      if (G.options.money) G.money[1] -= w.price;
      giveWeapon(foe, w.id); equip(foe, w.id);
    }
    sendSnapshot(true);
  });
  coop.on('evt', e => {
    if (e?.t === 'options' && !isHost && e.options) {
      applyOptionsChange(e.options, { announce: G.started });
      G.options._fromHost = true;
      return;
    }
    if (e?.t === 'reload' && isHost) { startReload(foe); return; }
    if (e?.t === 'ready' && isHost) {
      G.ready[1] = true;
      if (G.ready[0] && G.phase === 'buy') G.phaseT = Math.min(G.phaseT, 0.05);
      else toast(`${G.enemyNick} está pronto!`);
      return;
    }
    if (e?.t === 'rematch') {
      if (isHost) { startMatch(); }
      else toast('Host pediu revanche…');
      return;
    }
    if (isHost) return;
    const c = G.world?.colliders.find(x => x.id === e.id);
    if (!c) return;
    if (e.t === 'glass' && !c.broken) { c.broken = true; if (c.mesh) c.mesh.visible = false; }
    if (e.t === 'barrel' && !c.dead) {
      c.dead = true; if (c.mesh) c.mesh.visible = false;
      const center = new THREE.Vector3((c.x1 + c.x2) / 2, c.y1 + 0.5, (c.z1 + c.z2) / 2);
      G.world.fx.explosion(center); AudioSys.explosion(camera.position.distanceTo(center)); shakeCam(0.3);
    }
  });
  coop.on('peerStream', ({ stream }) => attachRemoteVoice(stream));
  coop.on('bye', () => {
    toast(`${G.enemyNick} saiu da partida.`);
    if (G.started) quitToMenu();
  });
}
function playRemoteShot(data) {
  if (!data?.events) return;
  const from = new THREE.Vector3(...data.from);
  const w = W(data.weaponId);
  const sp = spatial(from);
  AudioSys.shot(w, sp.vol, sp.pan);
  G.world.fx.muzzle(from, aimDir(foe));
  if (foeWeaponMesh?.userData.flash) foeWeaponMesh.userData.flash.material.opacity = 0.9;
  for (const ev of data.events) {
    const end = new THREE.Vector3(...ev.end);
    G.world.fx.tracer(from, end);
    if (ev.kind === 'flesh') {
      G.world.fx.blood(end);
      // se o flesh sou eu, o dano vem no snapshot; hitmarker se acertei não se aplica aqui
    } else if (ev.kind) {
      G.world.fx.impact(end, new THREE.Vector3(0, 1, 0), ev.kind);
    }
  }
}

// ---------------- modos / menu ----------------
async function buildWorld(mapId) {
  if (G.world) { G.world.dispose(); G.world = null; }
  const textures = await loadManifestTextures();
  await loadSkyHdr();
  G.world = createWorld(scene, { quality: G.quality, mapId, textures, skyDome: !hdrLoaded });
  G.currentMap = mapId;
}
function readOptions(prefix) {
  return {
    bhop: $(prefix + '-bhop').checked,
    money: $(prefix + '-money').checked,
    bodycam: $(prefix + '-bodycam').checked,
    voice: prefix === 'pvp' ? !!$(prefix + '-voice')?.checked : false,
    voiceMode: prefix === 'pvp' ? ($(prefix + '-voice-mode')?.value || 'global') : 'global',
    map: $(prefix + '-map').value,
    roundsToWin: parseInt($(prefix + '-rounds').value, 10) || 5,
  };
}
async function startPve() {
  AudioSys.init();
  G.nick = $('nick').value.trim() ? sanitizeNickNet($('nick').value) : 'bx';
  localStorage.setItem('duelo-nick', G.nick);
  G.options = { ...readOptions('pve'), difficulty: document.querySelector('#diff-seg .sel')?.dataset.diff || 'normal' };
  G.mode = 'pve'; G.enemyNick = 'IA ' + G.options.difficulty;
  showLoading('Montando o galpão…');
  await buildWorld(G.options.map);
  await AudioSys.preload();
  G.bot = new BotBrain({ difficulty: G.options.difficulty, bhop: G.options.bhop });
  hideLoading();
  startMatch(); // IA compra no fim da fase de compra (ou no startRound sem dinheiro)
}
async function startHost() {
  AudioSys.init();
  G.nick = $('nick').value.trim() ? sanitizeNickNet($('nick').value) : 'bx';
  localStorage.setItem('duelo-nick', G.nick);
  G.options = { ...readOptions('pvp'), difficulty: 'normal' };
  G.mode = 'host';
  showLoading('Montando o galpão…');
  await buildWorld(G.options.map);
  await AudioSys.preload();
  hideLoading();
  const code = makeRoomCode();
  G.coop = new Coop({ nick: G.nick });
  wireCoop(G.coop, true);
  $('net-title').textContent = 'Sala criada — esperando oponente';
  $('net-msg').textContent = 'Passa o código pro amigo ou espera alguém entrar pela lista pública.';
  $('net-code').textContent = code; $('net-code').classList.remove('hidden');
  $('net-status').classList.remove('hidden');
  if ($('pvp-public').checked) {
    G.lobby?.announce({
      code, nick: G.nick, players: 1, createdAt: Date.now(),
      map: G.options.map, bhop: G.options.bhop, bodycam: G.options.bodycam,
      voice: G.options.voice, voiceMode: G.options.voiceMode,
      money: G.options.money ? START_MONEY : 0,
      roundsToWin: G.options.roundsToWin, difficulty: 'normal',
    });
  }
  try {
    await G.coop.connect(code, true, { nick: G.nick, bhop: G.options.bhop, bodycam: G.options.bodycam, voice: G.options.voice, voiceMode: G.options.voiceMode, money: G.options.money ? START_MONEY : 0, map: G.options.map, roundsToWin: G.options.roundsToWin });
    G.lobby?.close();
    G.coop.send('evt', { t: 'options', options: G.options });
    $('net-status').classList.add('hidden');
    toast(`Conectado com ${G.enemyNick}!`);
    startMatch();
    if (G.options.voice) startVoice(); // pede mic só agora, já no PvP
  } catch (e) {
    $('net-status').classList.add('hidden');
    G.lobby?.close();
    toast('Não rolou conectar: ' + (e.message || e), 5200);
    G.mode = null;
  }
}
async function startGuest(code) {
  code = String(code || '').toUpperCase().trim();
  if (code.length < 4) { toast('Digita o código da sala.'); return; }
  AudioSys.init();
  G.nick = $('nick').value.trim() ? sanitizeNickNet($('nick').value) : 'bx';
  localStorage.setItem('duelo-nick', G.nick);
  G.mode = 'guest';
  $('net-title').textContent = 'Entrando na sala ' + code;
  $('net-msg').textContent = 'Procurando o host…';
  $('net-code').classList.add('hidden');
  $('net-status').classList.remove('hidden');
  G.coop = new Coop({ nick: G.nick });
  wireCoop(G.coop, false);
  try {
    await G.coop.connect(code, false, { nick: G.nick });
    const ro = G.coop.roomOptions || {};
    G.options = { ...G.options, bhop: !!ro.bhop, bodycam: !!ro.bodycam, voice: ro.voice !== false, voiceMode: ro.voiceMode === 'proximity' ? 'proximity' : 'global', money: (ro.money ?? 800) > 0, map: ro.map || 'galpao', roundsToWin: ro.roundsToWin || 5 };
    if (!MAPS.some(m => m.id === G.options.map)) G.options.map = 'galpao';
    // bodycam chega por evt/snapshot do host (watchdog curto, sem travar)
    const t0 = Date.now();
    while (!G.options._fromHost && Date.now() - t0 < 1500) await new Promise(r => setTimeout(r, 100));
    showLoading('Montando o galpão…');
    await buildWorld(G.options.map);
    await AudioSys.preload();
    hideLoading();
    $('net-status').classList.add('hidden');
    startMatch();
    if (G.options.voice) startVoice(); // pede mic só agora, já no PvP
  } catch (e) {
    $('net-status').classList.add('hidden'); hideLoading();
    toast('Não rolou entrar: ' + (e.message || e), 5200);
    G.mode = null;
  }
}
function quitToMenu() {
  stopVoice();
  G.started = false; G.phase = 'menu'; G.paused = false; G.pendingMap = null;
  closeShopSilent();
  $('pause').classList.add('hidden'); $('match-end').classList.add('hidden');
  $('hud').classList.add('hidden'); $('touch').classList.add('hidden');
  $('menu').classList.remove('hidden');
  unlockPointer(true);
  try { G.coop?.send('bye', {}); G.coop?.leave(); } catch {}
  G.coop = null; G.bot = null; G.mode = null;
  startLobbyBrowser();
}
function closeShopSilent() { G.shopOpen = false; $('shop').classList.add('hidden'); }
function openPause(on) {
  if (!G.started || G.phase === 'matchEnd') return;
  G.paused = on && G.mode === 'pve'; // online não congela: painel aberto = vulnerável
  if (on) syncPauseOptions();
  $('pause').classList.toggle('hidden', !on);
  if (on) unlockPointer(true);
  else lockPointer();
}
function showLoading(msg) { $('loading-msg').textContent = msg; $('loading').classList.remove('hidden'); }
function hideLoading() { $('loading').classList.add('hidden'); }

function startLobbyBrowser() {
  try {
    if (!G.lobby) G.lobby = new Lobby({});
    G.lobby.startBrowser(list => {
      const el = $('lobby-list');
      const rooms = (list || []).filter(r => r.players < 2);
      $('lobby-status').textContent = rooms.length ? `${rooms.length} sala(s)` : 'nenhuma agora';
      el.innerHTML = rooms.length ? '' : '<p class="muted">Nenhuma sala pública agora. Cria uma e chama o amigo pelo código.</p>';
      for (const r of rooms.slice(0, 12)) {
        const div = document.createElement('div'); div.className = 'lobby-room';
        const mapName = MAPS.find(m => m.id === r.map)?.name || r.map;
        const tags = [mapName, r.bhop ? 'bhop' : null, r.bodycam ? 'bodycam' : null, r.voice ? (r.voiceMode === 'proximity' ? 'voz proximidade' : 'voz global') : 'sem voz', r.money > 0 ? 'dinheiro' : 'sem dinheiro',
          r.roundsToWin ? `primeiro a ${r.roundsToWin}` : null].filter(Boolean).join(' · ');
        div.innerHTML = `<div><b></b><div class="meta"></div></div>`;
        div.querySelector('b').textContent = `${r.nick} · ${r.code}`;
        div.querySelector('.meta').textContent = tags;
        const btn = document.createElement('button');
        btn.textContent = 'Entrar';
        btn.onclick = () => startGuest(r.code);
        div.appendChild(btn);
        el.appendChild(div);
      }
    });
  } catch (e) { $('lobby-status').textContent = 'lobby indisponível'; }
}

// ---------------- câmera / viewmodel ----------------
let fovCur = 78, exposure = 1;
function updateCamera(dt) {
  if (!me) return;
  const bc = G.options.bodycam;
  const speed = Math.hypot(me.vel.x, me.vel.z);
  const bobAmp = me.onGround ? clamp(speed / 6.6, 0, 1) : 0;
  const bobY = Math.sin(me.bobPhase * 2) * 0.028 * bobAmp * (bc ? 1.9 : 1);
  const bobX = Math.cos(me.bobPhase) * 0.02 * bobAmp * (bc ? 1.7 : 1);
  camShake = Math.max(0, camShake - dt * 2.4);
  const shake = camShake * camShake;
  const chestDrop = bc ? 0.34 : 0; // câmera no peito
  camera.position.set(
    me.pos.x + Math.cos(me.yaw) * bobX + rand(-shake, shake) * 0.05,
    me.pos.y + me.eyeH - chestDrop + bobY - me.landDip + rand(-shake, shake) * 0.05,
    me.pos.z - Math.sin(me.yaw) * bobX + rand(-shake, shake) * 0.05,
  );
  // spring recoil
  recoil.v += (-recoil.p * 130 - recoil.v * 15) * dt;
  recoil.p += recoil.v * dt;
  recoil.yaw *= Math.exp(-dt * 9);
  const lagYaw = bc ? input.freeAim.x * -0.55 : 0;   // câmera segue a mira com atraso/offset
  const lagPitch = bc ? input.freeAim.y * -0.55 : 0;
  const roll = clamp(-strafeLean * 0.022, -0.05, 0.05) + (bc ? Math.sin(me.bobPhase) * 0.014 * bobAmp : 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(
    me.pitch + recoil.p + lagPitch + rand(-shake, shake) * 0.03,
    me.yaw + recoil.yaw + lagYaw,
    roll,
  );
  // FOV: ADS zoom / corrida / bodycam aberto
  const w = me.current ? W(me.current) : null;
  const zoom = me.ads && w ? (w.zoom || 1.35) : 1;
  const baseFov = bc ? 96 : 78;
  const targetFov = baseFov / Math.sqrt(zoom) + (speed > 5.6 && me.onGround ? 4.5 : 0);
  fovCur = lerp(fovCur, targetFov, 1 - Math.exp(-dt * 11));
  if (Math.abs(camera.fov - fovCur) > 0.05) { camera.fov = fovCur; camera.updateProjectionMatrix(); }
  $('scope').classList.toggle('hidden', !(me.ads && w && (w.zoom || 1) >= 2.4 && !bc));
  // viewmodel: posição, sway, ADS, free-aim desloca a arma
  const adsK = me.ads ? 1 : 0;
  gunAdsK = lerp(gunAdsK, adsK, 1 - Math.exp(-dt * 13));
  sway.x = lerp(sway.x, clamp(-input.lookDX * 0.00035, -0.03, 0.03), 1 - Math.exp(-dt * 8));
  sway.y = lerp(sway.y, clamp(input.lookDY * 0.0003, -0.025, 0.025), 1 - Math.exp(-dt * 8));
  const gx = lerp(camera.aspect < 1 ? 0.075 : 0.24, 0, gunAdsK) + sway.x + bobX * 0.7 + (bc ? input.freeAim.x * 0.85 : 0);
  const gy = lerp(-0.235, -0.148, gunAdsK) + sway.y + bobY * 0.8 - me.landDip * 0.7 + (bc ? input.freeAim.y * 0.85 : 0)
    + (me.reloading > 0 ? -0.09 : 0);
  const gz = lerp(-0.45, -0.34, gunAdsK) + recoil.p * 1.4;
  gunGroup.position.set(gx, gy, gz);
  gunGroup.rotation.set(recoil.p * 2.4 + (me.reloading > 0 ? 0.5 : 0), (bc ? input.freeAim.x * 1.6 : 0) + sway.x * 2, 0);
  gunGroup.visible = me.alive && !(me.ads && w && (w.zoom || 1) >= 2.4);
  if (flashT > 0) { flashT -= dt; if (flashT <= 0 && gunParts.flash) gunParts.flash.material.opacity = 0; }
  if (foeWeaponMesh?.userData.flash?.material.opacity > 0) foeWeaponMesh.userData.flash.material.opacity = Math.max(0, foeWeaponMesh.userData.flash.material.opacity - dt * 16);
  // crosshair dinâmica (sem bodycam)
  if (!bc) {
    const spreadPx = 7 + spreadHeat * 26 + speed * 1.7 + (me.onGround ? 0 : 12) - gunAdsK * 5;
    const ch = $('crosshair').children;
    ch[0].style.transform = `translateY(${-spreadPx - 9}px)`;
    ch[1].style.transform = `translateY(${spreadPx}px)`;
    ch[2].style.transform = `translateX(${-spreadPx - 9}px)`;
    ch[3].style.transform = `translateX(${spreadPx}px)`;
    $('crosshair').style.opacity = me.ads && w && (w.zoom || 1) >= 2.4 ? 0 : 1;
  }
  // auto exposure: olhando p/ janela/sol estoura (bodycam bem mais agressivo)
  const dir = aimDir(me);
  const sunDir = G.world ? G.world.sun.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const glare = Math.pow(clamp(dir.dot(sunDir), 0, 1), 3);
  const targetExp = bc ? 1.06 + glare * 0.85 : 1.0 + glare * 0.16;
  exposure = lerp(exposure, targetExp, 1 - Math.exp(-dt * (bc ? 2.2 : 4)));
  renderer.toneMappingExposure = 1.12 * exposure;
  if (gradePass) gradePass.uniforms.uExposure.value = bc ? 0.96 + glare * 0.35 : 1;
  if (bc) {
    const now = new Date();
    $('bodycam-ts').textContent =
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ` +
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}  CAM 01`;
  }
}
let gunAdsK = 0, strafeLean = 0;

// ---------------- oponente visual ----------------
function updateFoeVisual(dt) {
  if (!foe) return;
  let px = foe.pos.x, py = foe.pos.y, pz = foe.pos.z, yaw = foe.yaw, crouch = foe.crouch;
  if (G.mode === 'guest' && G.remote.buf.length) {
    // interpolação 110ms atrás
    const renderT = performance.now() - 110;
    const buf = G.remote.buf;
    let a = buf[0], b = buf[buf.length - 1];
    for (let i = 0; i < buf.length - 1; i++) if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; b = buf[i + 1]; break; }
    const span = Math.max(1, b.t - a.t), k = clamp((renderT - a.t) / span, 0, 1);
    px = lerp(a.p[0], b.p[0], k); py = lerp(a.p[1], b.p[1], k); pz = lerp(a.p[2], b.p[2], k);
    let dy = b.yaw - a.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    yaw = a.yaw + dy * k; crouch = b.crouch;
    foe.pos.set(px, py, pz); foe.yaw = yaw; foe.crouch = crouch;
  }
  foeGroup.position.set(px, py, pz);
  foeGroup.rotation.y = yaw + Math.PI; // modelo olha -Z local
  const speed = Math.hypot(foe.vel.x, foe.vel.z);
  foeAnim.phase += dt * (2 + speed * 1.7);
  if (!foe.alive) foeAnim.death = Math.min(1, foeAnim.death + dt * 2.6);
  else foeAnim.death = 0;
  foeGroup.rotation.x = -foeAnim.death * Math.PI / 2 * 0.92;
  foeGroup.position.y = py + foeAnim.death * 0.12;
  foeGroup.visible = true;
  const crouchK = crouch ? 0.72 : 1;
  foeGroup.scale.y = lerp(foeGroup.scale.y, crouchK, 1 - Math.exp(-dt * 12));
  if (foeParts?.mixer) {
    foeParts.mixer.update(dt);
    const want = !foe.alive ? /death|die/i
      : foe.triggerHeld && speed > 0.4 ? /run_shoot/i
      : speed > 3.4 ? /run(?!_shoot)/i : speed > 0.4 ? /walk/i : /idle_gun$/i;
    const clip = foeParts.clips.find(c => want.test(c.name)) || foeParts.clips[0];
    if (clip && foeParts.current !== clip.name) {
      foeParts.mixer.stopAllAction();
      foeParts.mixer.clipAction(clip).play();
      foeParts.current = clip.name;
    }
  } else if (foeParts?.legL) {
    const sw = clamp(speed / 5, 0, 1) * 0.75;
    const s = Math.sin(foeAnim.phase);
    foeParts.legL.rotation.x = s * sw; foeParts.legR.rotation.x = -s * sw;
    foeParts.armL.rotation.x = -1.05 + Math.cos(foeAnim.phase) * sw * 0.25;
    foeParts.armR.rotation.x = -1.25 - (foe.pitch || 0) * 0.7;
    if (foeParts.torso) foeParts.torso.rotation.x = (foe.pitch || 0) * 0.35;
  }
  if (foeWeaponMesh) foeWeaponMesh.rotation.x = -(foe.pitch || 0) * 0.8;
}

// ---------------- minimapa ----------------
function drawMinimap() {
  if (!G.world || !me || G.options.bodycam) return;
  const c = $('minimap'), g = c.getContext('2d');
  const S = c.width, sx = S / 50, sz = S / 34;
  g.clearRect(0, 0, S, S);
  g.fillStyle = 'rgba(24,18,12,0.85)'; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(190,160,115,0.5)';
  for (const col of G.world.colliders) {
    if (col.kind !== 'solid' || col.y2 < 1.2) continue;
    g.fillRect((col.x1 + 25) * sx, (col.z1 + 17) * sz, Math.max(1.5, (col.x2 - col.x1) * sx), Math.max(1.5, (col.z2 - col.z1) * sz));
  }
  const dot = (x, z, color, r = 3.4) => { g.fillStyle = color; g.beginPath(); g.arc((x + 25) * sx, (z + 17) * sz, r, 0, 7); g.fill(); };
  // oponente nunca aparece no minimapa (nem PvE, nem PvP)
  dot(me.pos.x, me.pos.z, '#8fe388', 4);
  g.strokeStyle = '#8fe388'; g.lineWidth = 2; g.beginPath();
  g.moveTo((me.pos.x + 25) * sx, (me.pos.z + 17) * sz);
  g.lineTo((me.pos.x - Math.sin(me.yaw) * 2.4 + 25) * sx, (me.pos.z - Math.cos(me.yaw) * 2.4 + 17) * sz);
  g.stroke();
}

// ---------------- loop principal (tick fixo 60Hz + render) ----------------
const DT = 1 / 60;
let lastT = performance.now(), accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (G.paused) dt = 0;
  accumulator += dt;
  let steps = 0;
  while (accumulator >= DT && steps < 5) { tick(DT); accumulator -= DT; steps++; }
  if (steps === 5) accumulator = 0;
  if (G.world) G.world.update(dt, now / 1000);
  if (G.started && me) {
    updateVoice(now);
    updateCamera(Math.max(dt, 0.001));
    updateFoeVisual(Math.max(dt, 0.001));
    drawMinimap();
    $('dmgflash').style.opacity = Math.max(0, parseFloat($('dmgflash').style.opacity || 0) - dt * 1.5);
    $('dmgdir').style.opacity = Math.max(0, parseFloat($('dmgdir').style.opacity || 0) - dt * 0.9);
    $('speed').textContent = G.options.bhop ? `${Math.hypot(me.vel.x, me.vel.z).toFixed(1)} m/s` : '';
    $('round-timer').textContent = fmtTime(G.phaseT);
    if (G.shopOpen && G.phase === 'buy') $('shop-timer').textContent = fmtTime(G.phaseT);
    else if (G.shopOpen) $('shop-timer').textContent = '';
  } else if (G.world) {
    // câmera orbital do menu sobre o galpão
    const t = now / 1000;
    camera.position.set(Math.sin(t * 0.07) * 17, 5.5 + Math.sin(t * 0.11) * 1.2, Math.cos(t * 0.07) * 12);
    camera.lookAt(0, 1.4, 0);
    camera.fov = lerp(camera.fov, 62, 0.03); camera.updateProjectionMatrix();
    gunGroup.visible = false; foeGroup.visible = false;
  }
  if (gradePass) gradePass.uniforms.uTime.value = now / 1000;
  if (composer && (G.quality !== 'baixa' || G.options.bodycam)) composer.render();
  else renderer.render(scene, camera);
}

function tick(dt) {
  if (!G.started || !me || G.paused || !G.world) return;
  G.time += dt;
  // ---- olhar ----
  const sens = 0.0021 * G.sens * (me.ads ? 0.55 : 1);
  const dx = input.lookDX, dy = input.lookDY;
  input.lookDX = 0; input.lookDY = 0;
  if (!G.shopOpen && me.alive) {
    if (G.options.bodycam) {
      // free aim: mira anda na deadzone; câmera só gira quando encosta na borda
      const DZ_X = 0.34, DZ_Y = 0.24;
      input.freeAim.x = clamp(input.freeAim.x - dx * sens, -DZ_X, DZ_X);
      input.freeAim.y = clamp(input.freeAim.y - dy * sens, -DZ_Y, DZ_Y);
      const overX = Math.abs(input.freeAim.x) >= DZ_X - 1e-4 ? -dx * sens * 0.92 : 0;
      const overY = Math.abs(input.freeAim.y) >= DZ_Y - 1e-4 ? -dy * sens * 0.92 : 0;
      me.yaw += overX; me.pitch = clamp(me.pitch + overY, -1.35, 1.35);
      // mira recentra devagar quando para de mexer
      input.freeAim.x *= Math.exp(-dt * 0.55); input.freeAim.y *= Math.exp(-dt * 0.55);
    } else {
      me.yaw -= dx * sens;
      me.pitch = clamp(me.pitch - dy * sens, -1.45, 1.45);
    }
  }
  strafeLean = lerp(strafeLean, (input.keys.has('KeyD') ? 1 : 0) - (input.keys.has('KeyA') ? 1 : 0) + input.joy.x, 1 - Math.exp(-dt * 8));
  spreadHeat = Math.max(0, spreadHeat - dt * 2.6);

  // ---- teclas de ação ----
  if (input.pressed.has('KeyB') && (G.phase === 'buy' || !G.options.money)) G.shopOpen ? closeShop() : openShop();
  if (input.pressed.has('KeyR') && startReload(me) && G.mode === 'guest') G.coop?.send('evt', { t: 'reload' });
  if (input.pressed.has('Escape') && G.shopOpen) closeShop();
  for (let i = 0; i < 6; i++) {
    if (input.pressed.has('Digit' + (i + 1))) {
      const id = me.weapons[CLASS_ORDER[i]];
      if (id) equip(me, id, true);
    }
  }
  const tab = input.keys.has('Tab');
  $('scoreboard').classList.toggle('hidden', !tab);
  if (tab) renderScoreboard();

  // ---- fases ----
  if (G.mode !== 'guest') {
    G.phaseT -= dt;
    if (G.phase === 'buy' && G.phaseT <= 0) {
      G.phase = 'fight'; G.phaseT = ROUND_TIME;
      banner('LUTA!');
      if (G.mode === 'pve') botBuy();
      if (G.shopOpen) closeShop();
      if (G.mode === 'host') G.coop?.send('round', snapshot());
    } else if (G.phase === 'fight' && G.phaseT <= 0) {
      banner('Tempo esgotado — empate no round');
      G.phase = 'roundEnd'; G.phaseT = FREEZE_END;
      if (G.mode === 'host') G.coop?.send('round', snapshot());
    } else if (G.phase === 'roundEnd' && G.phaseT <= 0) {
      if (G.score[0] >= G.options.roundsToWin || G.score[1] >= G.options.roundsToWin) endMatch();
      else if (G.pendingMap && !G.rebuilding) {
        G.rebuilding = true; G.phaseT = 0.4; // segura o freeze enquanto troca o mapa
        buildWorld(G.pendingMap).then(() => { G.pendingMap = null; G.rebuilding = false; startRound(); });
        return; // mundo em rebuild: resto do tick usaria colliders null
      } else if (!G.rebuilding) startRound();
    }
  } else {
    G.phaseT = Math.max(0, G.phaseT - dt); // só exibição; host manda
  }
  centerMsg(G.phase === 'buy' ? (G.shopOpen ? '' : 'Fase de compra — B abre a loja') : '');

  // ---- meu movimento ----
  const frozen = G.phase === 'buy' || G.phase === 'roundEnd' || G.phase === 'matchEnd' || !me.alive || G.shopOpen;
  const wish = frozen ? { x: 0, z: 0, mag: 0 } : wishFromInput(me);
  const jumpPressed = input.pressed.has('Space') || input.touch.jump;
  const jumpHeld = input.keys.has('Space') || input.touch.jump;
  me.ads = (input.mouseAds || input.touch.ads) && me.alive && !G.shopOpen;
  moveFighter(me, dt, wish, {
    jump: G.options.bhop ? jumpHeld : jumpPressed, // bhop: segurar espaço encadeia
    crouch: input.keys.has('ControlLeft') || input.keys.has('KeyC') || input.touch.crouch,
    sprint: input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') || (input.joy.active && Math.hypot(input.joy.x, input.joy.y) > 0.92),
    ads: me.ads,
  });
  if (me.reloading > 0) {
    me.reloading -= dt;
    if (me.reloading <= 0) {
      const w = W(me.current), a = me.ammo[me.current];
      const take = Math.min(w.mag - a.mag, a.reserve);
      a.mag += take; a.reserve -= take;
      $('reload-hint').classList.add('hidden');
      updateHud();
    }
  }
  me.fireCd -= dt;
  // ---- meu tiro ----
  const trigger = (input.mouseFire || input.touch.fire) && me.alive && G.phase === 'fight' && !G.shopOpen;
  const w = me.current ? W(me.current) : null;
  if (trigger && w && me.fireCd <= 0 && me.reloading <= 0 && (w.auto || !me.triggerHeld)) {
    if (G.mode === 'guest') {
      // feedback local imediato + intenção pro host validar
      const a = me.ammo[me.current];
      if (a.mag > 0) {
        a.mag--; me.fireCd = 60 / w.rpm;
        flashT = 0.045;
        if (gunParts.flash) gunParts.flash.material.opacity = 0.95;
        recoil.v += (w.recoil || 0.5) * Math.PI / 180 * 11;
        spreadHeat = Math.min(1, spreadHeat + 0.16);
        AudioSys.shot(w, 0.9);
        const origin = eyePos(me);
        G.world.fx.muzzle(origin.clone().addScaledVector(aimDir(me), 0.6), aimDir(me));
        updateHud();
        G.coop?.send('shot', { yaw: me.yaw + input.freeAim.x, pitch: me.pitch + input.freeAim.y, ads: me.ads, weaponId: me.current });
        if (a.mag === 0 && startReload(me)) G.coop?.send('evt', { t: 'reload' });
      } else { AudioSys.blip(220, 0.05, 0.2); startReload(me); me.fireCd = 0.25; }
    } else {
      const res = fireWeapon(me, foe, 0);
      if (res && G.mode === 'host') G.coop?.send('shot', res);
    }
  }
  me.triggerHeld = trigger;

  // ---- oponente ----
  if (G.mode === 'pve') {
    foe.fireCd -= dt;
    if (foe.reloading > 0) {
      foe.reloading -= dt;
      if (foe.reloading <= 0) {
        const fw = W(foe.current), a = foe.ammo[foe.current];
        const take = Math.min(fw.mag - a.mag, a.reserve);
        a.mag += take; a.reserve -= take;
      }
    }
    updateBot(dt);
    const fw = foe.current ? W(foe.current) : null;
    if (foe.triggerHeld && foe.alive && G.phase === 'fight' && foe.fireCd <= 0 && foe.reloading <= 0 && fw && (fw.auto || !foe._trigPrev)) {
      fireWeapon(foe, me, 1);
    }
    foe._trigPrev = foe.triggerHeld;
  } else if (G.mode === 'host') {
    foe.fireCd -= dt;
    if (foe.reloading > 0) {
      foe.reloading -= dt;
      if (foe.reloading <= 0 && foe.current) {
        const fw = W(foe.current), a = foe.ammo[foe.current];
        if (a) { const take = Math.min(fw.mag - a.mag, a.reserve); a.mag += take; a.reserve -= take; }
      }
    }
    G.snapTimer -= dt;
    if (G.snapTimer <= 0) { G.snapTimer = 1 / 18; sendSnapshot(); }
  } else if (G.mode === 'guest') {
    G.inputTimer -= dt;
    if (G.inputTimer <= 0) {
      G.inputTimer = 1 / 20;
      G.coop?.send('state', {
        p: [+me.pos.x.toFixed(2), +me.pos.y.toFixed(2), +me.pos.z.toFixed(2)],
        yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3),
        crouch: me.crouch, ads: me.ads, weaponId: me.current,
      });
    }
  }
  input.pressed.clear();
}

// ---------------- init / menu wiring ----------------
function wireMenu() {
  document.querySelectorAll('[data-icon]').forEach(el => {
    el.innerHTML = icon(el.dataset.icon) + el.textContent;
  });
  for (const sel of [$('pve-map'), $('pvp-map'), $('opt-map')])
    for (const m of MAPS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; sel.appendChild(o); }
  $('nick').value = localStorage.getItem('duelo-nick') || '';
  $('quality').value = G.quality;
  $('sens').value = G.sens;
  $('diff-seg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#diff-seg button').forEach(x => x.classList.toggle('sel', x === b));
  });
  $('quality').addEventListener('change', async e => {
    G.quality = e.target.value;
    localStorage.setItem('duelo-quality', G.quality);
    setupRenderer();
    if (!G.started) await buildWorld($('pve-map').value);
    toast('Qualidade: ' + G.quality);
  });
  $('sens').addEventListener('input', e => { G.sens = parseFloat(e.target.value); localStorage.setItem('duelo-sens', G.sens); });
  $('btn-pve').onclick = startPve;
  $('btn-host').onclick = startHost;
  $('btn-join').onclick = () => startGuest($('join-code').value);
  $('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') startGuest($('join-code').value); });
  $('btn-how').onclick = () => $('howto').classList.remove('hidden');
  $('btn-how-close').onclick = () => $('howto').classList.add('hidden');
  $('btn-fs').onclick = () => document.documentElement.requestFullscreen?.().catch(() => {});
  $('btn-net-cancel').onclick = () => {
    try { G.coop?.leave(); } catch {}
    G.lobby?.close();
    $('net-status').classList.add('hidden');
    G.mode = null;
  };
  $('btn-shop-done').onclick = () => {
    closeShop();
    if (G.phase !== 'buy') return;
    if (G.mode === 'pve') G.phaseT = Math.min(G.phaseT, 0.05);
    else if (G.mode === 'host') { G.ready[0] = true; if (G.ready[1]) G.phaseT = Math.min(G.phaseT, 0.05); else toast('Pronto! Esperando o oponente ficar pronto…'); }
    else if (G.mode === 'guest') { G.coop?.send('evt', { t: 'ready' }); toast('Pronto! Esperando o host…'); }
  };
  $('btn-resume').onclick = () => openPause(false);
  $('btn-mic').onclick = toggleMic;
  // opções no meio da partida: host/PvE edita e sincroniza; guest só vê
  const pauseOptChanged = () => {
    if (G.mode === 'guest') { syncPauseOptions(); return; }
    applyOptionsChange({
      bhop: $('opt-bhop').checked, money: $('opt-money').checked,
      bodycam: $('opt-bodycam').checked, voice: $('opt-voice').checked,
      voiceMode: $('opt-voice-mode').value, map: $('opt-map').value,
      roundsToWin: parseInt($('opt-rounds').value, 10) || 5,
      difficulty: $('opt-diff').value,
    });
    if (G.mode === 'host') { G.coop?.send('evt', { t: 'options', options: G.options }); sendSnapshot(true); }
    toast(G.pendingMap ? 'Opções aplicadas — mapa troca no próximo round.' : 'Opções aplicadas.');
  };
  for (const id of ['opt-bhop', 'opt-money', 'opt-bodycam', 'opt-voice', 'opt-voice-mode', 'opt-map', 'opt-rounds', 'opt-diff'])
    $(id).addEventListener('change', pauseOptChanged);
  $('btn-pause-shop').onclick = () => { openPause(false); if (G.phase === 'buy' || !G.options.money) openShop(); else toast('Loja só na fase de compra.'); };
  $('btn-quit').onclick = quitToMenu;
  $('btn-end-menu').onclick = quitToMenu;
  $('btn-rematch').onclick = () => {
    if (G.mode === 'guest') { G.coop?.send('evt', { t: 'rematch' }); toast('Pedido de revanche enviado pro host.'); }
    else { if (G.mode === 'host') G.coop?.send('evt', { t: 'rematch' }); startMatch(); }
  };
  // hash #SALA=XXXXXX entra direto
  const m = location.hash.match(/SALA=([A-Za-z0-9]{4,8})/);
  if (m) $('join-code').value = m[1].toUpperCase();
}
async function init() {
  setupRenderer();
  wireMenu();
  setupTouch();
  await fetchManifest();
  const credits = (G.manifest.credits || []).join(' · ');
  $('credits').textContent = (credits ? 'Créditos: ' + credits + ' · ' : '') + 'Ícones icons-d2 (Solar, CC BY 4.0). Detalhes em assets/CREDITS.md.';
  await buildWorld('galpao'); // fundo vivo do menu
  startLobbyBrowser();
  requestAnimationFrame(frame);
  // gancho de teste (headless): window.__duelo
  window.__duelo = { G, input, foeGroup, startPve, startHost, startGuest, applyOptionsChange, Voice, toggleMic, startVoice, attachRemoteVoice, updateVoice, proximityAudio, get me() { return me; }, get foe() { return foe; }, WEAPONS };
}
init().catch(e => { console.error(e); toast('Erro ao iniciar: ' + e.message, 6000); });
