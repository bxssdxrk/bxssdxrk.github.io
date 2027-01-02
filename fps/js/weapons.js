// Armas do FPS 1v1. Stats pensados p/ 100 HP, duelo (mapa pequeno/médio).
// damage = por projétil (escopeta: por pellet, total = damage*pellets de perto).
// spread/adsSpread em graus (cone), recoil = graus de subida por tiro,
// range = {start,end} em metros: dano cheio até start, cai até ~35% em end.
// price estilo CS (usado só com dinheiro ligado). zoom = multiplicador ADS.
export const WEAPON_CLASSES = [
  { id: 'pistol',  name: 'Pistola',              desc: 'Leve, rápida de sacar, boa de perto.' },
  { id: 'smg',     name: 'SMG',                  desc: 'Cadência alta e mobilidade, perde de longe.' },
  { id: 'rifle',   name: 'Rifle de assalto',     desc: 'Equilíbrio geral, o padrão do duelo.' },
  { id: 'shotgun', name: 'Escopeta',             desc: 'Devastadora de perto, inútil de longe.' },
  { id: 'sniper',  name: 'Rifle de precisão',    desc: 'Dano brutal e mira longa, lenta e pesada.' },
  { id: 'lmg',     name: 'Metralhadora leve',    desc: 'Pente enorme e supressão, recarrega devagar.' },
];

// [id,name,class,damage,headshotMult,rpm,mag,reserve,reload,spread,adsSpread,
//  recoil,rangeStart,rangeEnd,price,auto,pellets,zoom,moveSpeedMult,desc]
const ROWS = [
  // pistolas
  ['usp','USP-S','pistol',34,3,352,12,100,2.2,1.6,0.5,0.55,22,55,200,false,1,1.15,1.0,'Precisa e silenciosa, 3 tiros no corpo.'],
  ['glock','Glock-18','pistol',28,3,400,20,120,2.1,1.9,0.7,0.45,18,48,200,false,1,1.15,1.0,'Pente grande e cadência rápida.'],
  ['p250','P250','pistol',32,3,400,13,104,2.2,1.7,0.6,0.6,20,50,300,false,1,1.15,1.0,'Barata e confiável em qualquer distância curta.'],
  ['fiveseven','Five-SeveN','pistol',30,3,400,20,100,2.2,1.5,0.45,0.5,24,60,500,false,1,1.2,1.0,'Precisa, fura colete, ótima de longe p/ pistola.'],
  ['deagle','Desert Eagle','pistol',53,2.2,267,7,35,2.2,2.2,0.35,1.6,30,75,700,false,1,1.25,0.98,'Dois tiros no corpo, um na cabeça. Recuo forte.'],
  ['r8','R8 Revolver','pistol',86,1.6,150,8,40,2.6,2.4,0.3,2.2,28,70,600,false,1,1.25,0.97,'Quase uma sniper de bolso, mas bem lenta.'],
  // SMGs
  ['mp9','MP9','smg',26,2.6,857,30,120,2.1,2.6,1.1,0.5,16,42,1250,true,1,1.15,1.0,'A mais rápida da classe, derrete de perto.'],
  ['mac10','MAC-10','smg',29,2.6,800,30,100,2.6,3.0,1.4,0.65,14,38,1050,true,1,1.1,1.0,'Dano alto e barata, espalha bastante.'],
  ['mp5','MP5-SD','smg',27,2.6,750,30,120,2.4,2.1,0.8,0.45,19,50,1500,true,1,1.2,1.0,'Controlada e silenciosa, boa até média distância.'],
  ['ump','UMP-45','smg',35,2.4,600,25,100,2.7,2.2,0.9,0.7,20,52,1200,true,1,1.2,0.98,'Poucos tiros p/ matar, cadência menor.'],
  ['p90','P90','smg',26,2.6,857,50,100,3.3,2.8,1.3,0.5,16,44,2350,true,1,1.15,0.98,'50 balas: segura o gatilho e avança.'],
  ['bizon','PP-Bizon','smg',24,2.6,750,64,120,2.6,2.5,1.2,0.4,15,40,1400,true,1,1.15,0.99,'Pente gigante, dano por tiro baixo.'],
  // rifles de assalto
  ['galil','Galil AR','rifle',30,3.2,666,35,90,3.0,2.0,0.7,0.75,28,70,1800,true,1,1.25,0.96,'Rifle barato com pente generoso.'],
  ['famas','FAMAS','rifle',30,3.2,666,25,90,3.3,1.8,0.55,0.7,30,75,2050,true,1,1.3,0.96,'Preciso, pente pequeno.'],
  ['ak47','AK-47','rifle',36,3.2,600,30,90,2.5,2.1,0.65,0.95,32,80,2700,true,1,1.25,0.95,'Um tiro na cabeça mata. Recuo pesado.'],
  ['m4a4','M4A4','rifle',33,3.2,666,30,90,3.1,1.8,0.55,0.8,32,80,2900,true,1,1.25,0.96,'Spray controlado e cadência boa.'],
  ['m4a1s','M4A1-S','rifle',38,3.2,600,20,80,3.1,1.5,0.4,0.7,34,85,2900,true,1,1.3,0.96,'Silenciosa e precisa, só 20 balas.'],
  ['aug','AUG','rifle',28,3.2,600,30,90,3.8,1.7,0.35,0.75,34,85,3300,true,1,2.0,0.95,'Mira com zoom, ótima segurando ângulo.'],
  // escopetas
  ['nova','Nova','shotgun',26,2,68,8,32,3.8,4.5,3.6,2.4,8,22,1050,false,8,1.1,0.97,'Pump barata, um tiro de perto resolve.'],
  ['xm1014','XM1014','shotgun',20,2,171,7,32,2.9,4.8,3.9,1.8,8,22,2000,true,6,1.1,0.96,'Automática: perdoa erro de mira.'],
  ['mag7','MAG-7','shotgun',30,2,71,5,32,2.5,4.0,3.2,2.6,9,24,1300,false,8,1.15,0.97,'Dano enorme, pente de só 5.'],
  ['sawedoff','Sawed-Off','shotgun',32,2,71,7,32,3.7,6.0,5.0,3.0,6,16,1100,false,8,1.05,0.98,'Cano serrado: só funciona colado no alvo.'],
  ['m870','M870','shotgun',27,2,65,6,30,3.5,4.2,3.4,2.5,9,25,1200,false,8,1.1,0.97,'Clássica pump, alcance um pouco maior.'],
  ['spas12','SPAS-12','shotgun',22,2,150,8,32,3.2,4.6,3.7,2.0,8,23,1900,true,7,1.1,0.95,'Semiautomática pesada e rápida.'],
  // rifles de precisão
  ['ssg08','SSG 08','sniper',88,2,48,10,90,3.7,1.2,0.05,3.2,60,140,1700,false,1,4.0,0.97,'Leve e rápida, mata na cabeça ou 2 no corpo.'],
  ['kar98','Kar98k','sniper',95,1.8,40,5,40,3.9,1.3,0.05,3.6,65,150,2100,false,1,4.0,0.95,'Ferrolho clássico, dano altíssimo.'],
  ['awp','AWP','sniper',115,1.8,41,5,30,3.7,1.5,0.03,4.5,70,170,4750,false,1,5.0,0.9,'Um tiro no peito e acabou. Lenta e cara.'],
  ['scar20','SCAR-20','sniper',80,2,240,20,90,3.1,1.6,0.15,2.2,55,130,5000,true,1,4.0,0.92,'Automática: errou o primeiro, tem o segundo.'],
  ['g3sg1','G3SG1','sniper',80,2,240,20,90,4.7,1.7,0.15,2.3,55,130,5000,true,1,4.0,0.92,'Igual à SCAR, recarrega mais devagar.'],
  ['barrett','Barrett M82','sniper',150,1.6,30,5,25,4.5,1.8,0.04,5.5,80,200,6000,false,1,5.0,0.86,'Anti-material: mata de qualquer jeito, move igual tartaruga.'],
  // metralhadoras leves
  ['negev','Negev','lmg',35,2.6,800,150,200,5.7,3.2,1.6,0.8,26,65,1700,true,1,1.2,0.9,'150 balas de supressão, spray melhora segurando.'],
  ['m249','M249','lmg',32,2.6,750,100,200,5.7,2.9,1.4,0.75,28,70,5200,true,1,1.2,0.9,'Cara, mas precisa p/ uma LMG.'],
  ['rpk','RPK','lmg',36,3,600,75,150,3.6,2.2,0.8,0.9,32,80,2600,true,1,1.25,0.92,'Quase um AK com pente de 75.'],
  ['mg4','MG4','lmg',30,2.6,800,100,200,5.0,2.7,1.3,0.7,27,68,3200,true,1,1.2,0.9,'Cadência alta e recuo administrável.'],
  ['pkm','PKM','lmg',40,2.8,650,100,200,6.5,2.8,1.4,1.0,34,85,3800,true,1,1.25,0.88,'Calibre grande, dano de rifle pesado.'],
  ['bren','Bren','lmg',38,2.8,500,30,120,3.4,2.0,0.7,0.85,34,85,2400,true,1,1.3,0.93,'Precisa e leve p/ LMG, pente pequeno.'],
];

export const WEAPONS = ROWS.map(([id, name, cls, damage, headshotMult, rpm, mag, reserve,
  reload, spread, adsSpread, recoil, rs, re, price, auto, pellets, zoom, moveSpeedMult, desc]) => ({
  id, name, class: cls, damage, headshotMult, rpm, mag, reserve, reload,
  spread, adsSpread, recoil,
  range: { start: rs, end: re }, falloffStart: rs, falloffEnd: re,
  price, auto, pellets, zoom, moveSpeedMult,
  modelKey: `${cls}_${id}`, soundKey: `${cls}_${id}`, desc,
}));

const BY_ID = new Map(WEAPONS.map(w => [w.id, w]));
export function weaponById(id) { return BY_ID.get(id) ?? null; }
