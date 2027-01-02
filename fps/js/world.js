// Mundo: galpão industrial ensolarado (reel Dhqt7ZRyYy0 em versão leve
// real-time) — modular kit de caixas/pilares/contêineres, aberturas nas
// paredes (boolean fake por segmentos), texturas procedurais com desgaste,
// luz baixa por janelas, poeira suspensa, vidro Voronoi-ish quebrável,
// barris explosivos, pools de partículas/tracers/cápsulas/decais.
// Sem path tracing: AO "baked feel" via gradiente nas texturas + sombras
// suaves + bounce lights. Colisores AABB em objetos planos (sem THREE aqui
// na lógica de colisão, só nos meshes).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const MAPS = [
  { id: 'galpao', name: 'Galpão Abandonado', desc: 'Interior industrial, sol baixo pelas janelas, mezanino e coberturas.' },
  { id: 'patio', name: 'Pátio de Contêineres', desc: 'Mesmo galpão ao entardecer, labirinto de contêineres e barris.' },
];

// ---------- texturas procedurais (canvas) ----------
function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function speckle(g, s, n, cols, rMin = 1, rMax = 3, alpha = 0.25) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = rnd(0.05, alpha); g.fillStyle = cols[(Math.random() * cols.length) | 0];
    const r = rnd(rMin, rMax); g.fillRect(Math.random() * s, Math.random() * s, r, r);
  }
  g.globalAlpha = 1;
}
function stains(g, s, n, col) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * s, y = Math.random() * s, r = rnd(20, 90);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
export function makeTextures(external = {}) {
  // external: {key: THREE.Texture} ou {key: {map,normalMap,roughnessMap}}
  const ext = {};
  for (const [k, v] of Object.entries(external)) ext[k] = v?.isTexture ? v : v?.map;
  external = ext;
  const T = {};
  T.concrete = external.concrete || canvasTex(512, (g, s) => {
    g.fillStyle = '#8d8578'; g.fillRect(0, 0, s, s);
    stains(g, s, 26, 'rgba(60,52,40,0.35)'); stains(g, s, 14, 'rgba(210,200,180,0.25)');
    speckle(g, s, 9000, ['#6e665a', '#a39a89', '#7c7466', '#5b5347']);
    g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 3;
    g.strokeRect(0, 0, s, s); g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke();
    // rachaduras
    g.strokeStyle = 'rgba(35,30,25,0.55)'; g.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) { let x = Math.random() * s, y = Math.random() * s; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += rnd(-28, 28); y += rnd(0, 34); g.lineTo(x, y); } g.stroke(); }
    // AO falso na base (baked feel)
    const gr = g.createLinearGradient(0, s * 0.72, 0, s);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(20,16,10,0.42)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  T.brick = external.brick || canvasTex(512, (g, s) => {
    g.fillStyle = '#7a6a5c'; g.fillRect(0, 0, s, s);
    const bh = 32, bw = 96;
    for (let y = 0, row = 0; y < s; y += bh, row++)
      for (let x = -bw; x < s; x += bw) {
        const ox = x + (row % 2 ? bw / 2 : 0);
        g.fillStyle = ['#96543e', '#a05a40', '#8a4c38', '#9d6248'][(Math.random() * 4) | 0];
        g.fillRect(ox + 3, y + 3, bw - 6, bh - 6);
        g.fillStyle = 'rgba(255,220,190,0.13)'; g.fillRect(ox + 3, y + 3, bw - 6, 4); // edge wear topo
      }
    stains(g, s, 20, 'rgba(40,30,22,0.4)'); speckle(g, s, 5000, ['#5e4636', '#c08a68']);
    const gr = g.createLinearGradient(0, s * 0.7, 0, s);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(15,10,6,0.45)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  T.metal = external.metal || canvasTex(512, (g, s) => {
    g.fillStyle = '#5d666d'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 64) { // chapa ondulada
      const gr = g.createLinearGradient(x, 0, x + 64, 0);
      gr.addColorStop(0, '#454d54'); gr.addColorStop(0.5, '#79838c'); gr.addColorStop(1, '#454d54');
      g.fillStyle = gr; g.fillRect(x, 0, 64, s);
    }
    stains(g, s, 30, 'rgba(122,66,32,0.5)'); stains(g, s, 12, 'rgba(30,32,34,0.5)'); // ferrugem
    speckle(g, s, 6000, ['#8a4f2c', '#394047', '#9aa4ad']);
    g.fillStyle = 'rgba(20,20,22,0.8)';
    for (let x = 32; x < s; x += 64) for (let y = 24; y < s; y += 96) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  });
  T.wood = external.wood || canvasTex(512, (g, s) => {
    g.fillStyle = '#9a7748'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 86) {
      g.fillStyle = ['#a37f4e', '#8f6d40', '#ab8754'][(Math.random() * 3) | 0];
      g.fillRect(0, y + 2, s, 82);
      g.strokeStyle = 'rgba(70,48,24,0.35)';
      for (let i = 0; i < 9; i++) { g.beginPath(); const yy = y + rnd(6, 80); g.moveTo(0, yy); g.bezierCurveTo(s * 0.3, yy + rnd(-4, 4), s * 0.7, yy + rnd(-4, 4), s, yy); g.stroke(); }
    }
    // moldura da caixa + stencil
    g.strokeStyle = 'rgba(60,40,20,0.85)'; g.lineWidth = 26; g.strokeRect(13, 13, s - 26, s - 26);
    g.fillStyle = 'rgba(40,28,16,0.55)'; g.font = 'bold 54px monospace'; g.textAlign = 'center';
    g.fillText('FRÁGIL', s / 2, s / 2 + 18);
    speckle(g, s, 2500, ['#6e5230', '#c39c62']);
  });
  T.floor = external.floor || canvasTex(512, (g, s) => {
    g.fillStyle = '#6f6a60'; g.fillRect(0, 0, s, s);
    stains(g, s, 34, 'rgba(35,32,26,0.45)'); stains(g, s, 10, 'rgba(20,18,16,0.55)');
    speckle(g, s, 11000, ['#575349', '#8a8474', '#4a463d']);
    g.strokeStyle = 'rgba(30,28,24,0.65)'; g.lineWidth = 4; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(200,170,60,0.28)'; g.lineWidth = 10; // faixa desgastada
    g.beginPath(); g.moveTo(0, s * 0.78); g.lineTo(s, s * 0.78); g.stroke();
    speckle(g, s, 900, ['#6f6a60'], 2, 7, 0.8);
  }, 10);
  // normal-ish barato: reaproveita speckle como bump
  T.bump = canvasTex(256, (g, s) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
    speckle(g, s, 7000, ['#5a5a5a', '#a8a8a8', '#6c6c6c', '#969696'], 1, 4, 0.9);
  }, 4);
  T.bump.colorSpace = THREE.NoColorSpace;
  return T;
}

// ---------- construção do mapa ----------
const box = (w, h, d, mat, x, y, z, ry = 0) => {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.03, h * 0.08)), mat);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = true; m.receiveShadow = true;
  return m;
};

export function createWorld(scene, { quality = 'alta', mapId = 'galpao', textures = {}, skyDome = true } = {}) {
  const patio = mapId === 'patio';
  const T = makeTextures(textures);
  const group = new THREE.Group(); scene.add(group);
  const colliders = [], coverPoints = [], waypoints = [];
  const glassPanes = [], barrels = [];
  let uid = 1;

  const pbr = (key, rough, metal = 0) => {
    const ext = textures[key];
    if (ext?.map) return new THREE.MeshStandardMaterial({
      map: ext.map, normalMap: ext.normalMap || null, roughnessMap: ext.roughnessMap || null,
      roughness: rough, metalness: metal,
    });
    return new THREE.MeshStandardMaterial({ map: T[key], bumpMap: T.bump, bumpScale: 0.5, roughness: rough, metalness: metal });
  };
  const mat = {
    concrete: pbr('concrete', 0.94),
    brick: pbr('brick', 0.96),
    metal: (() => { const m = pbr('metal', 0.55, 0.55); m.color.set(0xa8b2ba); return m; })(),
    wood: pbr('wood', 0.85),
    floor: pbr('floor', 0.9),
    steel: new THREE.MeshStandardMaterial({ color: 0x3d454d, roughness: 0.42, metalness: 0.8 }),
    rust: textures.rust?.map ? pbr('rust', 0.85, 0.25) : new THREE.MeshStandardMaterial({ color: 0x7c4a2c, roughness: 0.8, metalness: 0.3 }),
    barrelRed: new THREE.MeshStandardMaterial({ color: 0x9e2f22, roughness: 0.5, metalness: 0.45 }),
    barrelBlue: new THREE.MeshStandardMaterial({ color: 0x2c4d6e, roughness: 0.55, metalness: 0.45 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfe0e8, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.9 }),
    emissiveLamp: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffc37a, emissiveIntensity: 3.2 }),
  };

  function solid(mesh, kind = 'solid', extra = {}) {
    group.add(mesh);
    mesh.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(mesh);
    const c = { id: uid++, kind, x1: bb.min.x, y1: bb.min.y, z1: bb.min.z, x2: bb.max.x, y2: bb.max.y, z2: bb.max.z, mesh, ...extra };
    colliders.push(c);
    return c;
  }
  const addCover = (x, z, y = 0) => coverPoints.push({ x, y, z });

  // chão + céu/fog
  const W = 46, D = 30, H = 8; // galpão 46x30, pé-direito 8
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 30, D + 30), mat.floor);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  scene.fog = new THREE.FogExp2(patio ? 0xc7a184 : 0xaebfc4, patio ? 0.009 : 0.0058);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(220, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(patio ? 0x5d7ea6 : 0x7fb2dd) }, bot: { value: new THREE.Color(patio ? 0xf2b27c : 0xe8e2cf) } },
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float h=clamp(normalize(vP).y*1.6+0.25,0.0,1.0); gl_FragColor=vec4(mix(bot,top,h),1.0); }',
  }));
  if (skyDome) group.add(sky);

  // luz: sol baixo + bounce (baked feel) + hemisfério
  const sun = new THREE.DirectionalLight(patio ? 0xffb27a : 0xffe3b3, 3.4);
  sun.position.set(patio ? -34 : 30, patio ? 15 : 26, patio ? 18 : -22);
  sun.castShadow = quality !== 'baixa';
  const shSize = quality === 'alta' ? 2048 : 1024;
  sun.shadow.mapSize.set(shSize, shSize);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 2, far: 110 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
  group.add(sun, sun.target);
  group.add(new THREE.HemisphereLight(0xbfd6e8, 0x6b5a44, 0.9));
  const bounce = new THREE.PointLight(0xffd9a8, 52, 46, 1.9); bounce.position.set(0, 4.5, 0); group.add(bounce);
  const bounce2 = new THREE.PointLight(0xa8c4de, 26, 34, 1.9); bounce2.position.set(-16, 5, 8); group.add(bounce2);

  // paredes com aberturas (boolean por segmentos): sul (z=-D/2) janelas altas
  function wallWithWindows(zSide) {
    const z = zSide * D / 2, t = 0.5;
    solid(box(W, 2.6, t, mat.brick, 0, 1.3, z));                 // faixa baixa
    solid(box(W, H - 5.6, t, mat.brick, 0, (H + 5.6) / 2, z));   // faixa alta
    for (let x = -W / 2; x <= W / 2; x += 5.75)                  // montantes entre janelas
      solid(box(1.15, 3.0, t, mat.concrete, x, 4.1, z));
    // vidros quebráveis nas janelas
    for (let x = -W / 2 + 2.875; x < W / 2; x += 5.75) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.0), mat.glass.clone());
      pane.position.set(x, 4.1, z); group.add(pane);
      const c = { id: uid++, kind: 'glass', x1: x - 2.3, y1: 2.6, z1: z - 0.06, x2: x + 2.3, y2: 5.6, z2: z + 0.06, mesh: pane, hp: 1, broken: false };
      colliders.push(c); glassPanes.push(c);
      // caixilho
      const frame = box(4.7, 0.12, 0.14, mat.steel, x, 4.1, z); group.add(frame);
    }
  }
  wallWithWindows(-1); wallWithWindows(1);
  // paredes laterais (x=±W/2) com portão
  for (const s of [-1, 1]) {
    const x = s * W / 2;
    solid(box(0.5, H, D / 2 - 2.4, mat.metal, x, H / 2, -(D / 4 + 1.2)));
    solid(box(0.5, H, D / 2 - 2.4, mat.metal, x, H / 2, D / 4 + 1.2));
    solid(box(0.5, H - 4.2, 4.8, mat.metal, x, (H + 4.2) / 2, 0)); // verga do portão
    const gate = box(0.18, 4.2, 4.8, mat.rust, x + s * 0.1, 2.1, 1.6); solid(gate); // portão entreaberto
  }
  // telhado: vigas + chapas com claraboias (faixas emissivas de luz)
  for (let x = -W / 2 + 3; x < W / 2; x += 6) {
    const beam = box(0.35, 0.5, D, mat.steel, x, H - 0.25, 0); group.add(beam);
  }
  for (const z of [-D / 2 + 4.5, 0, D / 2 - 4.5]) {
    const roof = box(W, 0.18, 7.5, mat.metal, 0, H + 0.1, z); roof.castShadow = true; group.add(roof);
  }
  const skyStrip = new THREE.Mesh(new THREE.PlaneGeometry(W, 3.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.7), fog: false }));
  skyStrip.rotation.x = Math.PI / 2; skyStrip.position.y = H + 0.05; group.add(skyStrip); // bloom só aqui/lâmpadas

  // pilares internos
  for (const x of [-15, -5, 5, 15]) for (const z of [-9, 9]) {
    solid(box(0.7, H, 0.7, mat.concrete, x, H / 2, z));
    addCover(x + 1.1, z); addCover(x - 1.1, z); addCover(x, z + 1.1); addCover(x, z - 1.1);
  }

  // props: caixas, contêiner, barris, paletes, prateleiras, empilhadeira fake
  function crate(x, z, s = 1.2, y = null, ry = 0) {
    const m = box(s, s, s, mat.wood, x, (y ?? s / 2), z, ry); solid(m);
    addCover(x + s * 0.9, z); addCover(x - s * 0.9, z); addCover(x, z + s * 0.9); addCover(x, z - s * 0.9);
    return m;
  }
  function container(x, z, ry, color) {
    const m = new THREE.MeshStandardMaterial({ map: T.metal, color, roughness: 0.6, metalness: 0.5 });
    const body = box(6, 2.6, 2.44, m, x, 1.3, z, ry); solid(body);
    const top = box(6.05, 0.1, 2.5, mat.steel, x, 2.65, z, ry); group.add(top);
    addCover(x + 3.6, z); addCover(x - 3.6, z); addCover(x, z + 1.9); addCover(x, z - 1.9);
  }
  function barrel(x, z, explosive = true) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 18), explosive ? mat.barrelRed : mat.barrelBlue);
    body.castShadow = body.receiveShadow = true; g.add(body);
    for (const y of [-0.28, 0, 0.28]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.022, 8, 24), mat.steel);
      ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring);
    }
    g.position.set(x, 0.475, z); group.add(g);
    const c = { id: uid++, kind: explosive ? 'barrel' : 'solid', x1: x - 0.36, y1: 0, z1: z - 0.36, x2: x + 0.36, y2: 0.95, z2: z + 0.36, mesh: g, hp: 30, dead: false };
    colliders.push(c); if (explosive) barrels.push(c);
    addCover(x + 0.8, z); addCover(x - 0.8, z);
    return c;
  }
  function shelf(x, z, ry) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
    for (const sx of [-1.9, 1.9]) for (const sz of [-0.45, 0.45]) {
      const leg = box(0.12, 3.2, 0.12, mat.steel, sx, 1.6, sz); g.add(leg);
    }
    for (const y of [0.5, 1.5, 2.5]) {
      g.add(box(4, 0.1, 1.05, mat.rust, 0, y, 0));
      for (let i = 0; i < 4; i++) if (Math.random() > 0.25)
        g.add(box(rnd(0.5, 0.8), rnd(0.4, 0.75), 0.7, Math.random() > 0.5 ? mat.wood : mat.dark, -1.5 + i, y + 0.35, 0));
    }
    group.add(g);
    const c = { id: uid++, kind: 'solid', x1: x - (ry ? 0.55 : 2.05), y1: 0, z1: z - (ry ? 2.05 : 0.55), x2: x + (ry ? 0.55 : 2.05), y2: 3.2, z2: z + (ry ? 2.05 : 0.55), mesh: g };
    colliders.push(c); addCover(x, z + (ry ? 2.6 : 1.2)); addCover(x, z - (ry ? 2.6 : 1.2));
  }
  function ramp(x, z, len, h, dirZ) { // rampa simples p/ mezanino/caixas
    const geo = new THREE.BoxGeometry(2.2, 0.18, len);
    const m = new THREE.Mesh(geo, mat.metal);
    const ang = Math.atan2(h, len);
    m.position.set(x, h / 2, z); m.rotation.x = dirZ * ang;
    m.castShadow = m.receiveShadow = true; group.add(m);
    colliders.push({ id: uid++, kind: 'ramp', x1: x - 1.1, y1: 0, z1: z - len / 2, x2: x + 1.1, y2: h, z2: z + len / 2, dirZ, mesh: m });
  }
  function mezzanine(x, z, w, d) {
    solid(box(w, 0.25, d, mat.metal, x, 2.9, z));
    for (const sx of [-w / 2 + 0.3, w / 2 - 0.3]) for (const sz of [-d / 2 + 0.3, d / 2 - 0.3])
      solid(box(0.25, 2.9, 0.25, mat.steel, x + sx, 1.45, z + sz));
    const rail = box(w, 0.08, 0.08, mat.steel, x, 3.95, z - d / 2); group.add(rail);
    crate(x - w / 2 + 1, z + 0.5, 1.1, 3.6); barrelOn(x + w / 2 - 1, z - 0.5, 3.03);
    addCover(x, z, 3.03);
  }
  function barrelOn(x, z, y) { const c = barrel(x, z); c.mesh.position.y = y + 0.475; c.y1 = y; c.y2 = y + 0.95; }

  if (!patio) {
    crate(-8, 0, 1.6); crate(-8, 0, 1.2, 2.2); crate(8, 0, 1.6); crate(8, 0, 1.2, 2.2);
    crate(0, -6, 1.4); crate(0, 6, 1.4); crate(-14, 5); crate(14, -5); crate(-14, -5); crate(14, 5);
    crate(-3.5, 0, 1.1); crate(3.5, 0, 1.1);
    container(-11, -10.5, 0, 0x7a8b99); container(11, 10.5, 0, 0x99826a);
    shelf(-19, -8, Math.PI / 2); shelf(19, 8, Math.PI / 2); shelf(-19, 8, Math.PI / 2); shelf(19, -8, Math.PI / 2);
    mezzanine(0, 11.5, 10, 4); ramp(-6.5, 8.2, 6.4, 3.03, 1); ramp(6.5, 8.2, 6.4, 3.03, 1);
    mezzanine(0, -11.5, 10, 4); ramp(-6.5, -8.2, 6.4, 3.03, -1); ramp(6.5, -8.2, 6.4, 3.03, -1);
    barrel(-5.5, -3); barrel(5.5, 3); barrel(0, 0, false); barrel(-16.5, 2.6); barrel(16.5, -2.6);
    barrel(-8.9, 1.6, false); barrel(8.9, -1.6, false);
  } else {
    container(-12, -6, 0, 0x7a8b99); container(-12, 6, 0, 0x99826a); container(12, -6, 0, 0xa35f4a);
    container(12, 6, 0, 0x5f7a6a); container(0, -10.5, 0, 0x7a8b99); container(0, 10.5, 0, 0x99826a);
    container(-4, 0, Math.PI / 2, 0xa35f4a); container(4, 0, Math.PI / 2, 0x5f7a6a);
    crate(-8, 0, 1.5); crate(8, 0, 1.5); crate(0, 5, 1.3); crate(0, -5, 1.3);
    shelf(-20, 0, Math.PI / 2); shelf(20, 0, Math.PI / 2);
    barrel(-6, -3.4); barrel(6, 3.4); barrel(-6, 3.4); barrel(6, -3.4); barrel(0, 0);
    ramp(-9.5, -6, 5.6, 2.7, -1); ramp(9.5, 6, 5.6, 2.7, 1);
  }
  // set dressing: paletes, pneus, lâmpadas penduradas, cabos
  for (const [x, z] of [[-18, 3], [18, -3], [-2, 12.5], [2, -12.5]]) {
    const p = box(1.4, 0.16, 1.4, mat.wood, x, 0.08, z, rnd(0, 1)); solid(p);
  }
  for (const [x, z] of [[-16.5, -11], [16.5, 11]]) for (let i = 0; i < 3; i++) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.17, 10, 22), mat.dark);
    tire.rotation.x = Math.PI / 2; tire.position.set(x, 0.18 + i * 0.34, z);
    tire.castShadow = tire.receiveShadow = true; group.add(tire);
  }
  const lampLights = [];
  for (const x of [-12, 0, 12]) {
    const cable = box(0.04, 1.6, 0.04, mat.dark, x, H - 0.8, 0); group.add(cable);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.5, 18, 1, true), mat.steel);
    shade.position.set(x, H - 1.7, 0); group.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), mat.emissiveLamp);
    bulb.position.set(x, H - 1.95, 0); group.add(bulb);
    if (quality === 'alta') { const pl = new THREE.PointLight(0xffc37a, 18, 17, 1.9); pl.position.copy(bulb.position); group.add(pl); lampLights.push(pl); }
  }
  // faixas de luz (volumétrico barato) das janelas sul
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0xffe0ae, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  if (quality !== 'baixa') for (let x = -17.25; x <= 17.25; x += 11.5) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 15), shaftMat);
    shaft.position.set(x + 2.6, 2.6, -D / 2 + 5.4);
    shaft.rotation.set(0.62, 0.32, 0.18); group.add(shaft);
  }
  // poeira suspensa
  const dustN = quality === 'alta' ? 900 : quality === 'media' ? 450 : 0;
  let dust = null, dustPos = null;
  if (dustN) {
    dustPos = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) {
      dustPos[i * 3] = rnd(-W / 2, W / 2); dustPos[i * 3 + 1] = rnd(0.2, 6.5); dustPos[i * 3 + 2] = rnd(-D / 2, D / 2);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustTex = canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s/2, s/2, 0, s/2, s/2, s/2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    });
    dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffe6bb, size: 0.045, map: dustTex, alphaTest: 0.01, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending }));
    group.add(dust);
  }
  // waypoints p/ IA (grade livre + mezanino)
  for (let x = -20; x <= 20; x += 4) for (let z = -12; z <= 12; z += 4) {
    const blocked = colliders.some(c => c.kind === 'solid' && c.y1 < 1.6 && x > c.x1 - 0.6 && x < c.x2 + 0.6 && z > c.z1 - 0.6 && z < c.z2 + 0.6);
    if (!blocked) waypoints.push({ x, y: 0, z });
  }
  waypoints.push({ x: 0, y: 3.03, z: 11.5 }, { x: 0, y: 3.03, z: -11.5 }, { x: -6.5, y: 1.5, z: 8.2 }, { x: 6.5, y: 1.5, z: -8.2 });

  const spawns = [
    { pos: { x: -19.5, y: 0, z: 0 }, yaw: -Math.PI / 2 },
    { pos: { x: 19.5, y: 0, z: 0 }, yaw: Math.PI / 2 },
  ];

  // ---------- FX pools ----------
  const fx = createFx(scene, quality);

  function resetDynamics() {
    for (const g of glassPanes) { g.broken = false; g.hp = 1; if (g.mesh) g.mesh.visible = true; }
    for (const b of barrels) { b.dead = false; b.hp = 30; if (b.mesh) b.mesh.visible = true; }
    fx.clearDecals();
  }
  let flicker = 0;
  function update(dt, t) {
    if (dust) {
      dust.rotation.y = t * 0.004;
      dust.position.y = Math.sin(t * 0.12) * 0.15;
    }
    flicker += dt;
    if (lampLights[1] && Math.random() < 0.02) lampLights[1].intensity = rnd(4, 20); // lâmpada falhando
    fx.update(dt);
  }
  return {
    group, colliders, coverPoints, waypoints, spawns, glassPanes, barrels,
    bounds: { x: W / 2 - 0.6, z: D / 2 - 0.6, h: H }, fx, sun, resetDynamics, update,
    dispose() { scene.remove(group); scene.remove(fx.group); },
  };
}

// ---------- efeitos (pools, sem alocação por frame) ----------
function createFx(scene, quality) {
  const group = new THREE.Group(); scene.add(group);
  const maxP = quality === 'alta' ? 1400 : 700;
  // partículas: um Points com atributos por partícula em arrays JS
  const pPos = new Float32Array(maxP * 3), pCol = new Float32Array(maxP * 3);
  const pVel = new Float32Array(maxP * 3), pLife = new Float32Array(maxP), pGrav = new Float32Array(maxP), pDrag = new Float32Array(maxP);
  let pHead = 0;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.055, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  points.frustumCulled = false; group.add(points);
  for (let i = 0; i < maxP; i++) pPos[i * 3 + 1] = -50;

  function spawn(x, y, z, vx, vy, vz, life, r, g, b, grav = 6, drag = 0.6) {
    const i = pHead; pHead = (pHead + 1) % maxP;
    pPos.set([x, y, z], i * 3); pVel.set([vx, vy, vz], i * 3); pCol.set([r, g, b], i * 3);
    pLife[i] = life; pGrav[i] = grav; pDrag[i] = drag;
  }
  function burst(p, n, speed, life, col, spread = 1, up = 0.4, grav = 6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = rnd(-spread, spread), s = speed * rnd(0.3, 1);
      spawn(p.x, p.y, p.z, Math.cos(a) * s, e * s + up * speed, Math.sin(a) * s,
        life * rnd(0.5, 1.15), col[0] * rnd(0.7, 1.15), col[1] * rnd(0.7, 1.15), col[2] * rnd(0.7, 1.15), grav);
    }
  }
  // fumaça: sprites macios
  const smokeTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    for (let i = 0; i < 26; i++) {
      const x = 64 + rnd(-26, 26), y = 64 + rnd(-26, 26), r = rnd(14, 40);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(c);
  })();
  const smokes = [];
  for (let i = 0; i < 42; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0x9a948c, transparent: true, opacity: 0, depthWrite: false }));
    s.visible = false; group.add(s);
    smokes.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, grow: 1, baseO: 0.3 });
  }
  let smokeHead = 0;
  function smoke(p, scale = 0.5, life = 1.6, color = 0x9a948c, opacity = 0.32, vy = 0.55) {
    const it = smokes[smokeHead]; smokeHead = (smokeHead + 1) % smokes.length;
    it.s.position.set(p.x + rnd(-0.05, 0.05), p.y, p.z + rnd(-0.05, 0.05));
    it.s.material.color.setHex(color); it.s.visible = true;
    it.life = it.max = life * rnd(0.75, 1.25); it.baseO = opacity;
    it.vx = rnd(-0.14, 0.14); it.vy = vy; it.vz = rnd(-0.14, 0.14);
    it.grow = scale; it.s.scale.setScalar(scale * 0.45);
    it.s.material.rotation = rnd(0, 6.28);
  }
  // tracers: cilindros finos aditivos reutilizados
  const tracers = [];
  const tracerGeo = new THREE.CylinderGeometry(0.008, 0.008, 1, 5, 1, true);
  tracerGeo.translate(0, 0.5, 0);
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 0.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; m.frustumCulled = false; group.add(m);
    tracers.push({ m, life: 0 });
  }
  let tracerHead = 0;
  const _dir = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
  function tracer(from, to) {
    const it = tracers[tracerHead]; tracerHead = (tracerHead + 1) % tracers.length;
    _dir.subVectors(to, from); const len = _dir.length(); if (len < 0.1) return;
    it.m.position.copy(from);
    _q.setFromUnitVectors(_up, _dir.normalize()); it.m.quaternion.copy(_q);
    it.m.scale.set(1, len, 1); it.m.visible = true; it.m.material.opacity = 0.85; it.life = 0.055;
  }
  // cápsulas ejetadas com física simples (InstancedMesh)
  const shellN = 48;
  const shells = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.013, 0.045, 6),
    new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.3, metalness: 0.9 }), shellN);
  shells.frustumCulled = false; group.add(shells);
  const shellState = Array.from({ length: shellN }, () => ({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), rot: rnd(0, 6), vr: 0, life: 0 }));
  let shellHead = 0;
  const _m4 = new THREE.Matrix4(), _e = new THREE.Euler(), _s1 = new THREE.Vector3(1, 1, 1);
  function ejectShell(p, right, up) {
    const it = shellState[shellHead]; shellHead = (shellHead + 1) % shellN;
    it.p.copy(p);
    it.v.copy(right).multiplyScalar(rnd(1.1, 1.7)).addScaledVector(up, rnd(1.6, 2.3));
    it.v.x += rnd(-0.3, 0.3); it.v.z += rnd(-0.3, 0.3);
    it.vr = rnd(9, 18); it.life = 2.6;
  }
  // bullet holes: decals instanciados com parallax fake (normal map radial)
  const decalN = 220;
  const decalTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 30);
    gr.addColorStop(0, 'rgba(8,6,5,0.95)'); gr.addColorStop(0.28, 'rgba(20,16,12,0.85)');
    gr.addColorStop(0.55, 'rgba(60,52,44,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(30,26,20,0.6)';
    for (let i = 0; i < 7; i++) { const a = rnd(0, 6.28); g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * rnd(16, 30), 32 + Math.sin(a) * rnd(16, 30)); g.stroke(); }
    return new THREE.CanvasTexture(c);
  })();
  const decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 0.14),
    new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), decalN);
  decals.frustumCulled = false; decals.renderOrder = 2; group.add(decals);
  let decalHead = 0;
  const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < decalN; i++) decals.setMatrixAt(i, _zero);
  function bulletHole(p, normal) {
    _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const pos = p.clone().addScaledVector(normal, 0.012);
    _m4.compose(pos, _q, _s1);
    decals.setMatrixAt(decalHead, _m4); decalHead = (decalHead + 1) % decalN;
    decals.instanceMatrix.needsUpdate = true;
  }
  function clearDecals() { for (let i = 0; i < decalN; i++) decals.setMatrixAt(i, _zero); decals.instanceMatrix.needsUpdate = true; decalHead = 0; }
  // luz dinâmica do muzzle / explosão
  const flashLight = new THREE.PointLight(0xffb45e, 0, 13, 1.8); group.add(flashLight);
  const boomLight = new THREE.PointLight(0xff8a3d, 0, 26, 1.7); group.add(boomLight);

  const IMPACT = {
    concrete: [0.62, 0.58, 0.5], brick: [0.6, 0.36, 0.26], metal: [1.0, 0.72, 0.3],
    wood: [0.66, 0.5, 0.3], glass: [0.75, 0.9, 0.95], flesh: [0.55, 0.08, 0.06], floor: [0.55, 0.52, 0.46],
  };
  function impact(p, normal, kind = 'concrete') {
    const col = IMPACT[kind] || IMPACT.concrete;
    const n = quality === 'baixa' ? 5 : 11;
    for (let i = 0; i < n; i++) {
      // ricochete: reflete parte da velocidade na normal
      const rx = normal.x * rnd(0.6, 2.2) + rnd(-1.1, 1.1);
      const ry = Math.abs(normal.y) * rnd(0.6, 2) + rnd(0.2, 1.6);
      const rz = normal.z * rnd(0.6, 2.2) + rnd(-1.1, 1.1);
      spawn(p.x, p.y, p.z, rx, ry, rz, rnd(0.25, 0.7), col[0], col[1], col[2], kind === 'metal' ? 4 : 7);
    }
    if (kind === 'metal') burst(p, 6, 2.6, 0.32, [1.6, 1.0, 0.35], 0.8, 0.5, 5); // faíscas
    if (kind !== 'flesh' && kind !== 'glass') { bulletHole(p, normal); smoke(p, 0.34, 0.9, 0xb0a894, 0.2, 0.35); }
  }
  function muzzle(p, dir) {
    flashLight.position.copy(p); flashLight.intensity = rnd(26, 40);
    for (let i = 0; i < 4; i++)
      spawn(p.x, p.y, p.z, dir.x * rnd(2, 5) + rnd(-0.7, 0.7), dir.y * 3 + rnd(0, 0.8), dir.z * rnd(2, 5) + rnd(-0.7, 0.7),
        rnd(0.08, 0.2), 1.8, 1.05, 0.4, -1, 2.2);
    smoke(p.clone().addScaledVector(dir, 0.35), 0.42, 1.15, 0xcfc8ba, 0.16, 0.42); // fumaça do cano
  }
  function explosion(p) {
    boomLight.position.set(p.x, p.y + 0.7, p.z); boomLight.intensity = 260;
    burst(p, quality === 'baixa' ? 40 : 90, 7.5, 0.85, [1.9, 0.95, 0.32], 1, 0.75, 5.5);
    burst(p, 34, 4.5, 1.15, [0.32, 0.29, 0.26], 1, 0.9, 2.2);
    for (let i = 0; i < 7; i++) smoke(p, rnd(1.5, 2.6), rnd(1.8, 3), 0x4c463f, 0.5, 1.5);
    smoke(p, 2.2, 0.7, 0xffa050, 0.55, 0.8);
  }
  function shatterGlass(p) { // cacos Voronoi-ish: triângulos caindo
    burst(p, 46, 2.6, 1.05, [0.8, 0.93, 0.98], 1, 0.15, 9);
    smoke(p, 0.8, 0.6, 0xd6e6ea, 0.14, 0.1);
  }
  function blood(p) { burst(p, 14, 1.7, 0.55, [0.6, 0.07, 0.05], 1, 0.3, 8); }

  function update(dt) {
    flashLight.intensity = Math.max(0, flashLight.intensity - dt * 340);
    boomLight.intensity = Math.max(0, boomLight.intensity - dt * 620);
    for (let i = 0; i < maxP; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      if (pLife[i] <= 0) { pPos[i * 3 + 1] = -50; continue; }
      const d = Math.max(0, 1 - pDrag[i] * dt);
      pVel[i * 3] *= d; pVel[i * 3 + 2] *= d;
      pVel[i * 3 + 1] = pVel[i * 3 + 1] * d - pGrav[i] * dt;
      pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      if (pPos[i * 3 + 1] < 0.02 && pVel[i * 3 + 1] < 0) { pPos[i * 3 + 1] = 0.02; pVel[i * 3 + 1] *= -0.38; }
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
    for (const it of smokes) {
      if (it.life <= 0) continue;
      it.life -= dt;
      if (it.life <= 0) { it.s.visible = false; it.s.material.opacity = 0; continue; }
      const k = 1 - it.life / it.max;
      it.s.position.x += it.vx * dt; it.s.position.y += it.vy * dt; it.s.position.z += it.vz * dt;
      it.s.scale.setScalar(it.grow * (0.45 + k * 1.5));
      it.s.material.opacity = it.baseO * Math.sin(Math.min(1, k * 1.15) * Math.PI);
    }
    for (const it of tracers) {
      if (it.life <= 0) continue;
      it.life -= dt; it.m.material.opacity = Math.max(0, it.life / 0.055) * 0.85;
      if (it.life <= 0) it.m.visible = false;
    }
    let shellDirty = false;
    for (let i = 0; i < shellN; i++) {
      const it = shellState[i];
      if (it.life <= 0) continue;
      shellDirty = true; it.life -= dt;
      it.v.y -= 12 * dt; it.p.addScaledVector(it.v, dt); it.rot += it.vr * dt;
      if (it.p.y < 0.025) { it.p.y = 0.025; it.v.y = Math.abs(it.v.y) * 0.35; it.v.x *= 0.6; it.v.z *= 0.6; it.vr *= 0.5; }
      if (it.life <= 0) it.p.y = -50;
      _e.set(it.rot, it.rot * 0.7, 0); _q.setFromEuler(_e);
      _m4.compose(it.p, _q, _s1); shells.setMatrixAt(i, _m4);
    }
    if (shellDirty) shells.instanceMatrix.needsUpdate = true;
  }
  return { group, spawn, burst, smoke, tracer, ejectShell, impact, muzzle, explosion, shatterGlass, blood, clearDecals, update };
}
