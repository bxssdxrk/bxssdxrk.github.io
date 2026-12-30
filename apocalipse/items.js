'use strict';
/* Catálogo procedural determinístico de coletáveis (seed fixa).
   Bases reais × variantes/materiais/condições; cada variante altera o
   funcionamento (stats), não só o nome. Zero deps, Node + browser. */

// RNG determinístico (mulberry32) — mesma seed => mesmo catálogo.
let _s = 1337 >>> 0;
const rng = () => { _s = (_s + 0x6D2B79F5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const jit = (v, p = 0.03) => v * (1 + (rng() * 2 - 1) * p);       // variação fina por exemplar
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const clamp01 = v => Math.max(0, Math.min(1, v));

const ITEMS = [];
const PALETTE = { firearm: ['#3a3f44', '#2e3436', '#4a4238', '#37474f'], melee: ['#8d6e63', '#90a4ae', '#b0bec5', '#6d4c41'],
  ammo: ['#c9a227', '#b8860b', '#8f7a2e', '#a67c00'], tool: ['#e65100', '#1565c0', '#c62828', '#f9a825'],
  food: ['#ef6c00', '#ad1457', '#2e7d32', '#6a1b9a'], drink: ['#0277bd', '#00838f', '#4527a0', '#ad1457'],
  medicine: ['#eceff1', '#e53935', '#43a047', '#1e88e5'], material: ['#a1887f', '#78909c', '#8d6e63', '#bcaaa4'],
  clothing: ['#455a64', '#5d4037', '#33691e', '#263238'], explosive: ['#33691e', '#b71c1c', '#4e342e', '#212121'],
  electronic: ['#212121', '#37474f', '#f9a825', '#00695c'], container: ['#4e342e', '#33691e', '#263238', '#6a1b9a'],
  survival: ['#ef6c00', '#2e7d32', '#1565c0', '#c62828'] };
const ICON = { firearm: 'gun', melee: 'axe', ammo: 'bullet', tool: 'wrench', food: 'can', drink: 'bottle',
  medicine: 'pill', material: 'plank', clothing: 'shield', explosive: 'bomb', electronic: 'flashlight',
  container: 'backpack', survival: 'compass' }; // nomes semânticos p/ mapear no icons-d2; nunca desenhar
const rarityFor = h => h < 0.4 ? 'common' : h < 0.62 ? 'uncommon' : h < 0.8 ? 'rare' : h < 0.92 ? 'epic' : 'legendary';

function add(category, use, name, weight, hint, stats) {
  const n = ITEMS.length;
  ITEMS.push({ id: category + '-' + String(n + 1).padStart(4, '0'), name, category, use,
    weight: r3(Math.max(0.001, jit(weight, 0.02))), rarity: rarityFor(clamp01(hint + rng() * 0.22)),
    stats, color: PALETTE[category][n % PALETTE[category].length], icon: ICON[category] || null });
}

/* ---------- Armas de fogo: [nome, calibre, rpm, carregador, dispersão°, alcance m, dano, recarga s, ruído dB, kg, raio explosão m] */
const GUNS = [
  ['Pistola Glock 17', '9mm', 400, 17, 1.6, 50, 34, 1.4, 159, 0.62, 0], ['Pistola Beretta 92', '9mm', 380, 15, 1.5, 50, 34, 1.5, 159, 0.95, 0],
  ['Revólver .38 Special', '.38 Special', 120, 6, 1.8, 45, 38, 3.2, 156, 0.85, 0], ['Revólver .357 Magnum', '.357 Magnum', 100, 6, 1.6, 60, 62, 3.4, 164, 1.1, 0],
  ['Pistola 1911', '.45 ACP', 350, 7, 1.7, 50, 48, 1.6, 162, 1.05, 0], ['Pistola Desert Eagle', '.50 AE', 200, 7, 2.2, 70, 92, 1.8, 168, 2.0, 0],
  ['Submetralhadora MP5', '9mm', 800, 30, 2.4, 100, 32, 2.0, 158, 2.9, 0], ['Submetralhadora Uzi', '9mm', 600, 32, 3.6, 80, 32, 2.2, 158, 3.5, 0],
  ['Pistola-metralhadora TEC-9', '9mm', 1000, 32, 4.5, 60, 31, 2.4, 160, 1.4, 0], ['Fuzil AK-47', '7.62x39', 600, 30, 2.6, 350, 58, 2.4, 163, 3.5, 0],
  ['Fuzil AR-15', '5.56 NATO', 750, 30, 1.8, 450, 52, 2.0, 161, 3.1, 0], ['Carabina M4', '5.56 NATO', 800, 30, 2.0, 400, 50, 2.0, 161, 2.9, 0],
  ['Fuzil FAL', '7.62 NATO', 650, 20, 2.2, 550, 66, 2.6, 165, 4.3, 0], ['Fuzil de precisão DMR', '7.62 NATO', 300, 20, 0.7, 800, 74, 2.6, 164, 4.8, 0],
  ['Sniper Remington 700', '.308 Win', 30, 5, 0.25, 1000, 110, 3.0, 166, 4.1, 0], ['Sniper Barrett M82', '.50 BMG', 40, 10, 0.3, 1800, 230, 3.6, 170, 13.5, 0],
  ['Rifle de caça .30-06', '.30-06', 35, 4, 0.5, 700, 96, 3.2, 165, 3.6, 0], ['Rifle .22 LR', '.22 LR', 400, 10, 1.2, 120, 18, 2.0, 140, 2.4, 0],
  ['Escopeta pump 12GA', '12 GA', 60, 6, 5.5, 40, 112, 3.8, 162, 3.4, 0], ['Escopeta semiautomática 12GA', '12 GA', 180, 8, 5.0, 45, 108, 3.4, 162, 3.7, 0],
  ['Escopeta cano serrado 12GA', '12 GA', 50, 2, 9.0, 25, 118, 3.0, 164, 2.2, 0], ['Metralhadora M249', '5.56 NATO', 850, 100, 3.2, 600, 50, 6.0, 163, 10.0, 0],
  ['Metralhadora PKM', '7.62 NATO', 700, 100, 3.4, 800, 64, 6.5, 166, 12.0, 0], ['Lança-granadas M79', '40mm', 6, 1, 2.0, 350, 150, 3.0, 152, 2.9, 6]];
const GUN_MODS = [ // [sufixo, aplica(s), peso extra kg, raridade+]
  ['', s => s, 0, 0],
  [' com supressor', s => { s.noiseDb -= 26; s.rangeM *= 0.9; s.spreadDeg *= 0.95; }, 0.32, 0.18],
  [' com mira holográfica', s => { s.spreadDeg *= 0.72; s.adsTimeS *= 0.8; }, 0.18, 0.12],
  [' com mira telescópica 4x', s => { s.spreadDeg *= 0.45; s.rangeM *= 1.15; s.adsTimeS *= 1.5; }, 0.45, 0.16],
  [' com carregador estendido', s => { s.capacity = Math.round(s.capacity * 1.6); s.reloadS *= 1.15; }, 0.22, 0.1],
  [' cano longo', s => { s.rangeM *= 1.22; s.spreadDeg *= 0.85; s.damage *= 1.06; }, 0.4, 0.08],
  [' cano curto', s => { s.rangeM *= 0.72; s.spreadDeg *= 1.35; s.adsTimeS *= 0.75; s.noiseDb += 3; }, -0.35, 0.05],
  [' com lanterna tática', s => { s.lightRangeM = 60; }, 0.14, 0.09]];
for (const [name, cal, rpm, cap, spread, range, dmg, reload, noise, kg, blast] of GUNS)
  for (const [suf, mod, dkg, dh] of GUN_MODS) {
    const s = { caliber: cal, rpm: Math.round(jit(rpm, 0.02)), capacity: cap, spreadDeg: r2(jit(spread)),
      rangeM: Math.round(jit(range)), damage: r2(jit(dmg)), reloadS: r2(jit(reload)), noiseDb: Math.round(jit(noise, 0.01)),
      adsTimeS: r2(jit(0.35)), lightRangeM: 0, blastRadiusM: blast, durability: Math.round(jit(4000, 0.15)) };
    mod(s); s.spreadDeg = Math.min(12, r2(s.spreadDeg)); s.rangeM = Math.min(2000, Math.round(s.rangeM)); s.damage = r2(s.damage);
    s.noiseRadiusM = Math.max(15, Math.round((s.noiseDb - 70) * 8)); // raio em que zumbis ouvem
    add('firearm', 'shoot', name + suf, kg + dkg, 0.25 + dh + Math.min(0.45, dmg / 500), s);
  }

/* ---------- Armas brancas: [nome, dano, alcance m, golpes/s, durabilidade, kg, ruído dB, tipo] */
const MELEE = [
  ['Machado de lenhador', 68, 0.9, 0.8, 220, 2.4, 52, 'blade'], ['Machadinha', 46, 0.55, 1.3, 200, 0.8, 48, 'blade'],
  ['Facão', 44, 0.7, 1.5, 180, 0.6, 44, 'blade'], ['Faca de caça', 36, 0.35, 2.2, 160, 0.3, 38, 'blade'],
  ['Katana', 72, 1.05, 1.4, 150, 1.1, 42, 'blade'], ['Espada longa', 66, 1.1, 1.1, 190, 1.4, 46, 'blade'],
  ['Foice', 40, 0.8, 1.2, 140, 1.0, 44, 'blade'], ['Canivete', 22, 0.25, 2.6, 120, 0.12, 34, 'blade'],
  ['Taco de beisebol', 42, 0.85, 1.2, 130, 0.9, 50, 'blunt'], ['Pé de cabra', 48, 0.7, 1.1, 300, 1.6, 54, 'blunt'],
  ['Martelo de unha', 38, 0.4, 1.8, 260, 0.7, 52, 'blunt'], ['Marreta', 78, 0.9, 0.6, 280, 4.5, 58, 'blunt'],
  ['Bastão policial', 34, 0.6, 1.9, 240, 0.55, 46, 'blunt'], ['Corrente de moto', 40, 0.95, 1.0, 200, 1.8, 60, 'blunt'],
  ['Chave inglesa grande', 44, 0.5, 1.4, 320, 1.2, 54, 'blunt'], ['Picareta', 62, 0.95, 0.7, 240, 3.2, 56, 'blunt'],
  ['Pá de trincheira', 46, 0.75, 1.2, 210, 1.3, 50, 'blunt'], ['Tesoura de poda', 28, 0.4, 1.6, 150, 0.5, 40, 'blade'],
  ['Lança de caça', 58, 1.9, 0.9, 130, 1.7, 42, 'blade'], ['Motosserra', 95, 0.7, 3.0, 90, 5.5, 104, 'power']];
const MELEE_MAT = { // [sufixo, dano×, durab.×, peso×, ruído+, raridade+]
  blade: [[' de aço carbono', 1, 1, 1, 0, 0], [' de aço inoxidável', 0.96, 1.25, 1.02, 0, 0.08], [' de titânio', 1.05, 1.35, 0.68, -2, 0.3],
    [' de aço damasco', 1.16, 1.2, 1.05, 0, 0.42], [' improvisada de sucata', 0.72, 0.45, 1.15, 4, -0.1]],
  blunt: [[' de madeira de lei', 0.92, 0.7, 0.8, -4, 0], [' de alumínio', 0.95, 0.95, 0.62, 2, 0.1], [' de aço', 1.08, 1.4, 1.25, 3, 0.12],
    [' de fibra de carbono', 1.02, 1.1, 0.55, -2, 0.34], [' improvisado de sucata', 0.75, 0.5, 1.1, 5, -0.1]],
  power: [[' a gasolina 2T', 1, 1, 1, 0, 0.1], [' elétrica a bateria', 0.88, 0.8, 0.85, -14, 0.16], [' elétrica com fio', 0.94, 1.1, 0.9, -10, 0.05],
    [' profissional 50cc', 1.22, 1.3, 1.25, 4, 0.32], [' compacta 30cc', 0.8, 0.85, 0.72, -3, 0.08]] };
for (const [name, dmg, reach, speed, dur, kg, noise, type] of MELEE)
  for (const [suf, dm, du, wm, dn, dh] of MELEE_MAT[type])
    add('melee', 'melee', name + suf, kg * wm, 0.2 + dh, { damage: r2(jit(dmg * dm)), reachM: r2(jit(reach)),
      swingsPerSec: r2(jit(speed)), durability: Math.round(jit(dur * du, 0.08)), noiseDb: Math.round(noise + dn),
      staminaCost: r2(jit(6 + kg * 2.2)), canDecapitate: type === 'blade' && dmg >= 40 });

/* ---------- Munição: [calibre, dano, perfuração 0-1, velocidade m/s, kg/projétil, caixa, tipo] */
const AMMO = [
  ['9mm', 34, 0.32, 360, 0.012, 50, 'bullet'], ['.45 ACP', 48, 0.3, 260, 0.021, 50, 'bullet'], ['.38 Special', 38, 0.3, 270, 0.016, 50, 'bullet'],
  ['.357 Magnum', 62, 0.45, 440, 0.019, 50, 'bullet'], ['.50 AE', 92, 0.52, 470, 0.032, 20, 'bullet'], ['5.56 NATO', 52, 0.58, 940, 0.012, 30, 'bullet'],
  ['7.62x39', 58, 0.6, 715, 0.016, 30, 'bullet'], ['7.62 NATO', 66, 0.68, 840, 0.025, 20, 'bullet'], ['.308 Win', 78, 0.7, 860, 0.026, 20, 'bullet'],
  ['.30-06', 84, 0.72, 880, 0.027, 20, 'bullet'], ['.50 BMG', 230, 0.98, 890, 0.115, 10, 'bullet'], ['.22 LR', 18, 0.18, 330, 0.004, 50, 'bullet'],
  ['12 GA', 112, 0.28, 400, 0.045, 25, 'shell'], ['20 GA', 88, 0.24, 390, 0.036, 25, 'shell'], ['40mm', 150, 0.4, 76, 0.23, 6, 'grenade']];
const AMMO_TYPE = { // [tipo, dano×, perfuração×, ruído dB+, precisão+, raridade+]
  bullet: [['FMJ comum', 1, 1, 0, 0, 0], ['ponta oca', 1.32, 0.55, 0, -0.02, 0.14], ['perfurante', 0.92, 1.65, 1, 0, 0.26],
    ['traçante', 1, 1, 0, 0.04, 0.18], ['subsônica', 0.8, 0.85, -13, -0.03, 0.22], ['match de precisão', 1.06, 1.05, 0, 0.12, 0.3]],
  shell: [['chumbo fino', 0.85, 0.5, 0, 0, 0], ['buckshot 00', 1.1, 0.9, 0, 0, 0.1], ['slug', 1.25, 1.7, 1, 0.1, 0.18],
    ['bean bag não letal', 0.22, 0.05, -2, 0, 0.2], ['incendiária', 0.95, 0.7, 0, 0, 0.4]],
  grenade: [['explosiva', 1, 1, 0, 0, 0.2], ['fumígena', 0.05, 0.05, -20, 0, 0.16], ['iluminativa', 0.02, 0.02, -18, 0, 0.16],
    ['gás lacrimogêneo', 0.08, 0.05, -16, 0, 0.24], ['buckshot', 0.9, 0.6, 2, 0, 0.28]] };
for (const [cal, dmg, pen, vel, kg, box, kind] of AMMO)
  for (const [type, dm, pm, dn, acc, dh] of AMMO_TYPE[kind])
    add('ammo', 'ammo', `Munição ${cal} ${type} (cx. ${box})`, kg * box, 0.15 + dh, { caliber: cal, rounds: box,
      damage: r2(jit(dmg * dm)), penetration: r3(clamp01(jit(pen * pm, 0.04))), velocityMs: Math.round(jit(vel * (type === 'subsônica' ? 0.62 : 1))),
      noiseDb: Math.round(150 + dn + dmg / 12), accuracyBonus: acc, blastRadiusM: kind === 'grenade' && type === 'explosiva' ? 6 : 0 });

/* ---------- Ferramentas: [nome, ação, eficiência, usos até quebrar, kg, ruído dB] */
const TOOLS = [
  ['Chave de fenda', 'repair', 0.6, 300, 0.15, 32], ['Chave Phillips', 'repair', 0.62, 300, 0.15, 32], ['Alicate universal', 'repair', 0.7, 400, 0.35, 36],
  ['Alicate de corte', 'cut', 0.75, 350, 0.3, 34], ['Chave inglesa', 'repair', 0.72, 500, 0.5, 38], ['Jogo de chaves Allen', 'repair', 0.68, 400, 0.4, 30],
  ['Serra manual', 'cut', 0.65, 200, 0.6, 48], ['Serrote', 'cut', 0.7, 220, 0.7, 50], ['Furadeira elétrica', 'build', 0.92, 600, 1.8, 88],
  ['Parafusadeira a bateria', 'build', 0.85, 500, 1.2, 62], ['Esmerilhadeira', 'cut', 0.95, 350, 2.2, 98], ['Soldador portátil', 'build', 0.9, 250, 3.5, 55],
  ['Pé de cabra de oficina', 'pry', 0.88, 600, 1.6, 52], ['Martelo de oficina', 'build', 0.7, 500, 0.7, 58], ['Formão', 'cut', 0.6, 250, 0.25, 40],
  ['Lima de aço', 'repair', 0.55, 400, 0.2, 36], ['Torquês', 'cut', 0.72, 380, 0.45, 38], ['Cortador de vergalhão', 'cut', 0.9, 300, 2.8, 50],
  ['Maçarico a gás', 'cut', 0.93, 120, 1.1, 72], ['Compressor de ar portátil', 'repair', 0.8, 400, 6.0, 82], ['Macaco hidráulico', 'pry', 0.85, 300, 8.0, 44],
  ['Chave de roda', 'repair', 0.74, 500, 0.9, 46], ['Multímetro', 'diagnose', 0.9, 800, 0.3, 28], ['Kit de gazua', 'open', 0.78, 150, 0.1, 26],
  ['Serra tico-tico', 'cut', 0.86, 400, 1.9, 90], ['Chave de grifo', 'pry', 0.8, 450, 1.4, 48]];
const TIERS = [['modelo improvisado', 0.45, 0.35, 1.15, -0.12], ['modelo básico', 0.75, 0.7, 1, 0], ['modelo profissional', 1, 1, 1.05, 0.16],
  ['modelo industrial', 1.22, 1.6, 1.35, 0.3], ['modelo militar', 1.12, 1.9, 1.1, 0.38]]; // [nome, eficiência×, durab.×, peso×, raridade+]
const tiered = (cat, use, bases, tiers, make) => { for (const b of bases) tiers.forEach((t, i) => make(b, t, i)); };
tiered('tool', 'tool', TOOLS, TIERS, ([name, action, eff, uses, kg, noise], [tn, em, um, wm, dh]) =>
  add('tool', 'tool', `${name} ${tn}`, kg * wm, 0.18 + dh, { action, efficiency: r3(Math.min(1.3, jit(eff * em, 0.04))),
    durabilityUses: Math.round(jit(uses * um, 0.08)), noiseDb: Math.round(noise + (em - 1) * 8), needsPower: /elétric|bateria|soldador|compressor|maçarico/.test(name) }));

/* ---------- Comida: [nome, kcal, hidratação ml, validade dias, risco estragado, kg, precisa cozinhar] */
const FOODS = [
  ['Atum enlatado', 290, 60, 1460, 0.02, 0.17, 0], ['Sardinha enlatada', 310, 55, 1460, 0.02, 0.125, 0], ['Feijão enlatado', 330, 180, 1095, 0.03, 0.4, 0],
  ['Milho enlatado', 190, 200, 1095, 0.02, 0.3, 0], ['Ervilha enlatada', 160, 190, 1095, 0.02, 0.3, 0], ['Sopa enlatada', 240, 320, 730, 0.04, 0.42, 0],
  ['Carne enlatada', 720, 80, 1825, 0.02, 0.34, 0], ['Leite condensado', 1280, 90, 730, 0.03, 0.395, 0], ['Barra de cereal', 180, 5, 270, 0.05, 0.045, 0],
  ['Barra de proteína', 240, 5, 365, 0.04, 0.06, 0], ['Chocolate ao leite', 540, 2, 365, 0.04, 0.1, 0], ['Amendoim torrado', 1130, 8, 180, 0.08, 0.2, 0],
  ['Castanha-de-caju', 1100, 6, 180, 0.08, 0.2, 0], ['Uva-passa', 600, 30, 365, 0.05, 0.2, 0], ['Biscoito cream cracker', 860, 4, 270, 0.05, 0.2, 0],
  ['Macarrão instantâneo', 380, 0, 365, 0.04, 0.085, 1], ['Arroz branco cru', 1800, 0, 730, 0.03, 0.5, 1], ['Feijão carioca cru', 1700, 0, 730, 0.03, 0.5, 1],
  ['Aveia em flocos', 1900, 10, 365, 0.05, 0.5, 0], ['Granola', 2100, 12, 270, 0.06, 0.5, 0], ['Mel', 1040, 50, 3650, 0.01, 0.35, 0],
  ['Geleia de morango', 640, 90, 730, 0.03, 0.25, 0], ['Pasta de amendoim', 1880, 10, 365, 0.04, 0.32, 0], ['Carne-seca', 900, 40, 180, 0.1, 0.3, 1],
  ['Linguiça defumada', 950, 60, 90, 0.14, 0.3, 0], ['Maçã', 95, 140, 21, 0.22, 0.18, 0], ['Banana', 105, 90, 7, 0.35, 0.12, 0],
  ['Laranja', 62, 130, 14, 0.28, 0.15, 0], ['Pão de forma', 1250, 120, 10, 0.3, 0.5, 0], ['Queijo muçarela', 840, 70, 30, 0.2, 0.3, 0],
  ['Ovos (dúzia)', 840, 450, 28, 0.18, 0.72, 1], ['Iogurte natural', 120, 150, 21, 0.24, 0.17, 0], ['Ração militar MRE', 1250, 240, 1825, 0.01, 0.55, 0],
  ['Frango desidratado', 620, 10, 730, 0.04, 0.2, 1], ['Sopa desidratada', 320, 0, 730, 0.03, 0.1, 1]];
const PACKS = [['embalagem pequena', 0.5, -0.05], ['embalagem padrão', 1, 0], ['embalagem grande', 2, 0.08], ['embalagem família', 4, 0.16]];
tiered('food', 'eat', FOODS, PACKS, ([name, kcal, hyd, shelf, spoil, kg, cook], [pn, m, dh]) =>
  add('food', 'eat', `${name} (${pn})`, kg * m, 0.12 + dh + (shelf > 1000 ? 0.12 : 0), { calories: Math.round(jit(kcal * m)),
    hydrationMl: Math.round(hyd * m), shelfLifeDays: Math.round(jit(shelf, 0.05)), spoiledRisk: r3(clamp01(jit(spoil, 0.1))),
    requiresCooking: !!cook, waterNeededMl: cook ? Math.round(400 * m) : 0 }));

/* ---------- Bebida: [nome, kcal/500ml, hidratação×, cafeína mg/500ml, álcool %, validade dias] */
const DRINKS = [
  ['Água mineral', 0, 1, 0, 0, 730], ['Água de coco', 95, 1.05, 0, 0, 180], ['Refrigerante cola', 210, 0.82, 45, 0, 270],
  ['Refrigerante guaraná', 200, 0.82, 30, 0, 270], ['Suco de laranja', 225, 0.92, 0, 0, 90], ['Suco de uva', 300, 0.9, 0, 0, 180],
  ['Energético', 225, 0.7, 160, 0, 365], ['Café pronto', 10, 0.85, 190, 0, 90], ['Chá gelado', 120, 0.9, 25, 0, 180],
  ['Leite integral', 305, 0.88, 0, 0, 14], ['Leite achocolatado', 420, 0.85, 8, 0, 60], ['Cerveja lager', 215, 0.75, 0, 4.8, 180],
  ['Vinho tinto', 425, 0.55, 0, 12.5, 1095], ['Vodca', 1155, 0.15, 0, 40, 3650], ['Cachaça', 1155, 0.15, 0, 39, 3650],
  ['Isotônico', 130, 1.1, 0, 0, 270], ['Água tônica', 170, 0.85, 0, 0, 270]];
tiered('drink', 'drink', DRINKS, [250, 500, 1000, 2000], ([name, kcal, hyd, caf, alc, shelf], ml) => {
  const m = ml / 500;
  add('drink', 'drink', `${name} ${ml} ml`, ml / 1000 + 0.03, 0.1 + (alc >= 39 ? 0.25 : 0) + ml / 8000, { volumeMl: ml,
    hydrationMl: Math.round(ml * hyd), calories: Math.round(kcal * m), caffeineMg: Math.round(caf * m),
    alcoholPct: alc, shelfLifeDays: shelf, spoiledRisk: r3(shelf < 30 ? 0.2 : 0.03) });
});

/* ---------- Remédios: [nome, efeito, potência, início min, duração min, risco efeito colateral, kg] */
const MEDS = [
  ['Paracetamol', 'pain', 0.45, 30, 360, 0.03, 0.03], ['Ibuprofeno', 'pain', 0.55, 25, 480, 0.06, 0.03], ['Dipirona', 'pain', 0.6, 20, 360, 0.05, 0.03],
  ['Morfina', 'pain', 0.98, 10, 240, 0.3, 0.02], ['Amoxicilina', 'infection', 0.7, 120, 720, 0.08, 0.04], ['Ciprofloxacino', 'infection', 0.88, 90, 720, 0.12, 0.04],
  ['Antisséptico iodopovidona', 'infection', 0.55, 2, 240, 0.04, 0.12], ['Álcool 70%', 'infection', 0.5, 1, 120, 0.02, 0.25],
  ['Bandagem adesiva', 'heal', 0.12, 1, 1440, 0.01, 0.02], ['Gaze estéril', 'heal', 0.2, 1, 1440, 0.01, 0.03], ['Kit de sutura', 'heal', 0.55, 15, 2880, 0.1, 0.08],
  ['Torniquete', 'heal', 0.7, 1, 120, 0.18, 0.09], ['Soro fisiológico', 'heal', 0.35, 20, 360, 0.02, 0.55], ['Antídoto universal', 'antidote', 0.9, 15, 480, 0.15, 0.06],
  ['Anti-histamínico', 'allergy', 0.75, 30, 720, 0.1, 0.03], ['Cafeína em comprimido', 'stamina', 0.6, 20, 300, 0.12, 0.02],
  ['Vitamina C', 'immunity', 0.4, 240, 1440, 0.01, 0.04], ['Pomada antibiótica', 'infection', 0.48, 10, 480, 0.03, 0.05],
  ['Adrenalina injetável', 'stamina', 0.95, 1, 30, 0.35, 0.03], ['Sais de reidratação oral', 'hydration', 0.8, 30, 720, 0.02, 0.05]];
const DOSES = [['dose leve', 0.6, 1.3, 0.6, -0.05], ['dose padrão', 1, 1, 1, 0], ['dose forte', 1.45, 0.8, 1.7, 0.14], ['dose hospitalar', 1.9, 0.65, 2.4, 0.28]];
tiered('medicine', 'heal', MEDS, DOSES, ([name, effect, pot, onset, dur, risk, kg], [dn, pm, om, rm, dh]) => {
  const p = clamp01(jit(pot * pm, 0.04));
  add('medicine', 'heal', `${name} (${dn})`, kg * (0.7 + pm * 0.3), 0.22 + dh + (pot > 0.9 ? 0.25 : 0), { effect, potency: r3(p),
    healHp: effect === 'heal' ? Math.round(p * 60) : Math.round(p * 6), infectionCure: effect === 'infection' || effect === 'antidote' ? r3(p) : 0,
    painRelief: effect === 'pain' ? r3(p) : 0, onsetMin: Math.max(1, Math.round(onset * om)), durationMin: Math.round(dur * (0.8 + pm * 0.2)),
    sideEffectRisk: r3(clamp01(risk * rm)), doses: Math.max(1, Math.round(10 / pm)) });
});

/* ---------- Materiais de construção: [nome, HP barricada, tempo construir s, kg, inflamável 0-1] */
const MATERIALS = [
  ['Tábua de pinho', 90, 45, 4.5, 0.8], ['Tábua de eucalipto', 120, 50, 6, 0.75], ['Compensado naval', 110, 40, 7, 0.65],
  ['Chapa de aço', 420, 90, 12, 0], ['Chapa de alumínio', 240, 70, 5, 0], ['Barra de ferro', 300, 80, 7, 0],
  ['Tijolo cerâmico', 160, 20, 2.5, 0.05], ['Bloco de concreto', 380, 30, 12, 0], ['Saco de areia', 260, 25, 18, 0.1],
  ['Saco de cimento', 60, 120, 25, 0.05], ['Rolo de arame farpado', 140, 60, 8, 0], ['Tela de alambrado', 180, 75, 9, 0],
  ['Lona plástica', 25, 15, 1.2, 0.9], ['Vidro temperado', 70, 55, 9, 0], ['Porta de madeira maciça', 200, 65, 18, 0.7],
  ['Pneu usado', 150, 20, 9, 0.95], ['Tambor de aço 200L', 320, 35, 19, 0.1], ['Palete de madeira', 100, 30, 14, 0.85],
  ['Rolo de corda de nylon', 40, 20, 2, 0.6], ['Fita metálica perfurada', 90, 25, 1.5, 0]];
const GRADES = [['grau comum', 1, 1, 0], ['grau reforçado', 1.45, 1.25, 0.14], ['grau tratado', 1.2, 1.1, 0.1], ['grau industrial', 1.7, 1.5, 0.26]];
tiered('material', 'build', MATERIALS, GRADES, ([name, hp, time, kg, flam], [gn, hm, wm, dh]) =>
  add('material', 'build', `${name} ${gn}`, kg * wm, 0.12 + dh, { barricadeHp: Math.round(jit(hp * hm, 0.05)),
    buildTimeS: Math.round(time * (0.8 + hm * 0.25)), flammability: flam, stackMax: Math.max(2, Math.round(40 / kg)),
    repairValue: Math.round(hp * hm * 0.4) }));

/* ---------- Vestimenta/proteção: [nome, slot, defesa 0-1, resist. mordida, kg, furtividade 0-1, calor, impermeável] */
const CLOTHES = [
  ['Colete balístico IIIA', 'torso', 0.55, 0.7, 3.2, 0.55, 0.5, 0.4], ['Colete balístico nível III', 'torso', 0.78, 0.85, 6.5, 0.4, 0.6, 0.5],
  ['Capacete balístico', 'head', 0.6, 0.8, 1.5, 0.6, 0.4, 0.7], ['Capacete de moto', 'head', 0.45, 0.75, 1.4, 0.5, 0.5, 0.8],
  ['Jaqueta de couro', 'torso', 0.28, 0.55, 1.8, 0.75, 0.7, 0.5], ['Jaqueta jeans', 'torso', 0.18, 0.35, 1.1, 0.85, 0.5, 0.2],
  ['Calça cargo', 'legs', 0.14, 0.3, 0.7, 0.85, 0.45, 0.25], ['Bota coturno', 'feet', 0.3, 0.6, 1.3, 0.6, 0.55, 0.75],
  ['Tênis de corrida', 'feet', 0.06, 0.12, 0.6, 0.95, 0.25, 0.15], ['Luva de couro', 'hands', 0.16, 0.4, 0.18, 0.9, 0.4, 0.35],
  ['Luva de trabalho', 'hands', 0.2, 0.45, 0.22, 0.85, 0.45, 0.3], ['Máscara de gás', 'head', 0.12, 0.3, 0.9, 0.55, 0.6, 0.9],
  ['Respirador PFF2', 'head', 0.04, 0.1, 0.05, 0.9, 0.2, 0.3], ['Óculos de proteção', 'head', 0.1, 0.15, 0.08, 0.92, 0.1, 0.6],
  ['Boné', 'head', 0.03, 0.05, 0.12, 0.95, 0.2, 0.3], ['Gorro de lã', 'head', 0.05, 0.08, 0.1, 0.95, 0.85, 0.2],
  ['Capa de chuva', 'torso', 0.08, 0.15, 0.45, 0.7, 0.35, 1], ['Macacão de trabalho', 'torso', 0.2, 0.38, 1.2, 0.8, 0.55, 0.35],
  ['Camiseta de algodão', 'torso', 0.03, 0.05, 0.18, 0.97, 0.25, 0.05], ['Moletom com capuz', 'torso', 0.12, 0.22, 0.65, 0.88, 0.8, 0.15],
  ['Joelheira tática', 'legs', 0.22, 0.4, 0.4, 0.75, 0.3, 0.6], ['Cotoveleira tática', 'arms', 0.2, 0.38, 0.35, 0.78, 0.3, 0.6]];
const COND = [['novo', 1, 1, 1, 0.12], ['seminovo', 0.92, 0.8, 1, 0.04], ['usado', 0.8, 0.55, 0.98, -0.04],
  ['remendado', 0.68, 0.4, 1.05, -0.08], ['reforçado', 1.22, 1.35, 1.28, 0.22]]; // [condição, defesa×, durab.×, peso×, raridade+]
tiered('clothing', 'wear', CLOTHES, COND, ([name, slot, def, bite, kg, stealth, warm, water], [cn, dm, du, wm, dh]) =>
  add('clothing', 'wear', `${name} (${cn})`, kg * wm, 0.15 + dh + def * 0.35, { slot, defense: r3(Math.min(0.9, jit(def * dm, 0.04))),
    biteResist: r3(Math.min(0.95, bite * dm)), stealth: r3(clamp01(stealth - (wm - 1) * 0.4)), warmth: warm, waterproof: water,
    durability: Math.round(jit(300 * du, 0.08)), gasProtection: /gás|PFF2/.test(name) ? (name.includes('gás') ? 0.95 : 0.6) : 0 }));

/* ---------- Explosivos/armadilhas: [nome, dano, raio m, gatilho, ruído dB, kg] */
const EXPLOSIVES = [
  ['Granada de fragmentação', 160, 9, 'timer', 165, 0.45], ['Granada de fumaça', 4, 12, 'timer', 120, 0.4], ['Granada incendiária', 90, 6, 'timer', 140, 0.5],
  ['Coquetel molotov', 70, 4, 'impact', 95, 0.7], ['Dinamite', 190, 8, 'fuse', 168, 0.5], ['C4 com detonador', 260, 11, 'remote', 170, 1.1],
  ['Mina terrestre', 220, 7, 'pressure', 168, 3.5], ['Mina de proximidade', 180, 8, 'proximity', 167, 2.2], ['Armadilha de urso', 65, 0.5, 'pressure', 70, 4.5],
  ['Armadilha de pregos', 45, 1.2, 'pressure', 55, 2.0], ['Fio de tropeço com sinos', 0, 0.3, 'tripwire', 82, 0.4], ['Bomba de pregos', 130, 7, 'timer', 162, 1.4],
  ['Frasco de pólvora negra', 80, 4, 'fuse', 158, 0.6], ['Detonador remoto', 0, 0, 'remote', 40, 0.25], ['Armadilha elétrica', 55, 1.5, 'proximity', 65, 3.0],
  ['Armadilha de rede', 5, 2.5, 'tripwire', 60, 2.6]];
const EXP_VAR = [['artesanal', 0.7, 0.8, 0.16, -0.06], ['padrão', 1, 1, 0.04, 0.08], ['militar', 1.16, 1.1, 0.01, 0.3],
  ['reforçado', 1.38, 1.28, 0.05, 0.38], ['com temporizador', 1.05, 1.02, 0.03, 0.22]]; // [variante, dano×, raio×, risco falha, raridade+]
tiered('explosive', 'trap', EXPLOSIVES, EXP_VAR, ([name, dmg, radius, trigger, noise, kg], [vn, dm, rm, misfire, dh]) =>
  add('explosive', 'trap', `${name} ${vn}`, kg * (0.85 + dm * 0.2), 0.25 + dh, { damage: r2(jit(dmg * dm, 0.04)),
    blastRadiusM: r2(radius * rm), trigger: vn === 'com temporizador' ? 'timer' : trigger, noiseDb: Math.round(noise + (dm - 1) * 10),
    armTimeS: r2(jit(4)), misfireRisk: misfire, reusable: /^(Armadilha|Fio de tropeço|Detonador)/.test(name) }));

/* ---------- Eletrônicos: [nome, alcance m (luz/comunicação/sensor), bateria h, potência W, kg, ruído dB] */
const ELECTRONICS = [
  ['Lanterna de mão', 45, 18, 3, 0.25, 30], ['Lanterna de cabeça', 35, 24, 2, 0.12, 28], ['Lanterna tática', 120, 8, 10, 0.3, 30],
  ['Rádio comunicador', 3000, 14, 5, 0.35, 45], ['Rádio AM/FM', 0, 40, 2, 0.5, 55], ['GPS portátil', 0, 22, 1.5, 0.22, 28],
  ['Visão noturna monocular', 220, 20, 2, 0.45, 28], ['Câmera de segurança', 30, 72, 6, 0.6, 30], ['Sensor de movimento', 12, 720, 0.5, 0.2, 35],
  ['Bateria 12V', 0, 100, 720, 14, 28], ['Power bank', 0, 30, 18, 0.35, 28], ['Painel solar portátil', 0, 0, 60, 2.8, 28],
  ['Carregador solar', 0, 10, 21, 0.6, 28], ['Drone de reconhecimento', 4000, 0.55, 120, 1.4, 68], ['Megafone', 400, 10, 25, 1.1, 95],
  ['Detector de metais', 0.4, 16, 3, 1.6, 50], ['Termômetro infravermelho', 0.5, 100, 0.5, 0.18, 28], ['Oxímetro', 0, 60, 0.3, 0.06, 28],
  ['Relógio tático', 0, 720, 0.1, 0.09, 28]];
const ELEC_TIER = [['básico', 0.65, 0.6, -0.06], ['intermediário', 1, 1, 0.06], ['avançado', 1.45, 1.5, 0.24], ['militar', 1.9, 2.1, 0.42]];
tiered('electronic', 'use', ELECTRONICS, ELEC_TIER, ([name, range, batt, watts, kg, noise], [tn, rm, bm, dh]) =>
  add('electronic', 'use', `${name} ${tn}`, kg * (0.85 + rm * 0.15), 0.2 + dh, { rangeM: Math.round(jit(range * rm, 0.04)),
    lightRangeM: /Lanterna/.test(name) ? Math.round(range * rm) : 0, batteryHours: r2(jit(batt * bm, 0.05)), powerW: r2(watts * rm),
    noiseDb: noise, durability: Math.round(jit(500 * bm, 0.08)), waterproof: tn === 'militar' ? 0.95 : tn === 'avançado' ? 0.7 : 0.35 }));

/* ---------- Recipientes/mochilas: [nome, capacidade L, carga máx kg, kg, tempo acesso s] */
const CONTAINERS = [
  ['Mochila cargueira', 65, 28, 1.9, 6], ['Mochila escolar', 22, 12, 0.7, 4], ['Mochila tática MOLLE', 40, 24, 1.6, 3],
  ['Bolsa transversal', 8, 6, 0.4, 2], ['Mala de viagem', 55, 25, 3.4, 8], ['Caixa de munição', 6, 18, 1.8, 2.5],
  ['Caixa de ferramentas', 14, 20, 2.4, 3], ['Galão de combustível', 20, 17, 1.6, 4], ['Galão de água', 20, 21, 1.2, 4],
  ['Balde com tampa', 15, 14, 0.8, 3], ['Saco estanque', 30, 16, 0.5, 5], ['Cesto de vime', 18, 10, 0.9, 2],
  ['Carrinho de mão', 85, 90, 11, 1], ['Bolsa térmica', 16, 12, 0.8, 3], ['Estojo rígido', 12, 16, 2.2, 3.5], ['Cinto utilitário', 4, 8, 0.5, 1]];
const CONT_MAT = [['de lona', 0.45, 1, 0.8, 0], ['de nylon', 0.7, 0.85, 1, 0.08], ['de couro', 0.55, 1.2, 1.2, 0.16], ['impermeável reforçado', 0.97, 1.3, 1.15, 0.26]];
tiered('container', 'carry', CONTAINERS, CONT_MAT, ([name, capL, load, kg, access], [mn, water, wm, dm, dh]) =>
  add('container', 'carry', `${name} ${mn}`, kg * wm, 0.14 + dh + capL / 300, { capacityL: r2(jit(capL, 0.03)), maxLoadKg: r2(load * dm),
    waterproof: water, accessTimeS: access, noiseDb: Math.round(34 + (wm - 0.8) * 18), durability: Math.round(jit(400 * dm, 0.08)),
    keepsColdHours: /térmica/.test(name) ? 12 : 0, liquidCapacityL: /Galão/.test(name) ? capL : 0 }));

/* ---------- Sobrevivência diversa: [nome, usos, eficácia 0-1, validade dias, kg] */
const SURVIVAL = [
  ['Isqueiro a gás', 800, 0.92, 730, 0.03], ['Caixa de fósforos', 40, 0.8, 365, 0.02], ['Pederneira firesteel', 3000, 0.85, 3650, 0.05],
  ['Corda paracord 15m', 60, 0.9, 1825, 0.25], ['Fita adesiva reforçada', 45, 0.88, 730, 0.28], ['Supercola', 25, 0.85, 365, 0.03],
  ['Kit de pesca', 120, 0.75, 1825, 0.35], ['Kit de anzóis', 80, 0.7, 3650, 0.05], ['Filtro de água portátil', 400, 0.96, 1095, 0.12],
  ['Pastilhas purificadoras de água', 50, 0.94, 1095, 0.04], ['Bússola', 9999, 0.95, 3650, 0.06], ['Apito de emergência', 9999, 0.9, 3650, 0.02],
  ['Manta térmica', 12, 0.86, 1825, 0.08], ['Vela de parafina', 30, 0.7, 1095, 0.15], ['Repelente de insetos', 60, 0.84, 730, 0.14],
  ['Protetor solar', 40, 0.82, 365, 0.12], ['Pilhas AA (pack 4)', 4, 0.9, 1825, 0.1], ['Pilhas AAA (pack 4)', 4, 0.9, 1825, 0.05],
  ['Kit de costura', 90, 0.78, 3650, 0.1], ['Espelho de sinalização', 9999, 0.88, 3650, 0.04], ['Canivete multiuso', 500, 0.82, 3650, 0.14],
  ['Abridor de latas', 9999, 0.95, 3650, 0.09], ['Panela de camping', 9999, 0.9, 3650, 0.55], ['Fogareiro portátil', 90, 0.92, 1825, 0.8],
  ['Rede de dormir', 300, 0.88, 1825, 0.7], ['Saco de dormir', 400, 0.92, 1825, 1.4], ['Barraca 2 pessoas', 250, 0.9, 1825, 2.6],
  ['Mapa rodoviário', 9999, 0.8, 730, 0.05], ['Binóculo 10x42', 9999, 0.93, 3650, 0.65]];
const SURV_VAR = [['compacto', 0.6, 0.92, 0.65, -0.04], ['padrão', 1, 1, 1, 0.04], ['completo', 1.7, 1.05, 1.35, 0.18], ['profissional', 2.4, 1.1, 1.5, 0.32]];
tiered('survival', 'use', SURVIVAL, SURV_VAR, ([name, uses, eff, shelf, kg], [vn, um, em, wm, dh]) =>
  add('survival', 'use', `${name} ${vn}`, kg * wm, 0.14 + dh, { uses: Math.round(uses * um), effectiveness: r3(clamp01(jit(eff * em, 0.03))),
    shelfLifeDays: shelf, durability: Math.round(jit(300 * um, 0.08)) }));

/* ---------- API */
const byCategory = {};
for (const it of ITEMS) (byCategory[it.category] = byCategory[it.category] || []).push(it);
const CATEGORIES = Object.keys(byCategory);
const countDistinct = () => new Set(ITEMS.map(i => i.name + '|' + JSON.stringify(i.stats))).size;
// rng: função ()=>[0,1). weights opcional: {categoria: peso} p/ viesar o sorteio.
const _weightTables = new WeakMap(); // weights -> {cats,total} (spawn chama centenas de vezes)
function randomItem(rand = Math.random, weights) {
  if (weights) {
    let table = _weightTables.get(weights);
    if (!table) {
      const cats = CATEGORIES.filter(c => weights[c] > 0);
      table = { cats, total: cats.reduce((a, c) => a + weights[c], 0) };
      _weightTables.set(weights, table);
    }
    if (table.cats.length) {
      let roll = rand() * table.total;
      for (const c of table.cats) { if ((roll -= weights[c]) <= 0) { const pool = byCategory[c]; return pool[Math.floor(rand() * pool.length)]; } }
    }
  }
  return ITEMS[Math.floor(rand() * ITEMS.length)];
}
const api = { ITEMS, byCategory, CATEGORIES, randomItem, countDistinct };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else if (typeof window !== 'undefined') window.ApocalipseItems = api;
