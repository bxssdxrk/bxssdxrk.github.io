// Tabelas de dados do jogo: armas, itens, roupas, buffs/debuffs, eventos.
// Tudo aqui é usado de verdade (loot, uso, combate) — nada é decorativo.

// ---------- Armas corpo a corpo ----------
// dmg: dano base · range: alcance (px) · speed: golpes/s · knock: chance de derrubar
// crit: chance de crítico · dur: durabilidade · weight: kg · noise: raio de barulho (px)
export const MELEE = {
  punho:      { name: 'Punhos',          icon: '👊', dmg: 4,  range: 34, speed: 2.2, knock: .18, crit: .05, dur: Infinity, weight: 0,   noise: 30 },
  frigideira: { name: 'Frigideira',      icon: '🍳', dmg: 9,  range: 40, speed: 1.6, knock: .35, crit: .08, dur: 60,  weight: 1.2, noise: 70 },
  chave_fenda:{ name: 'Chave de fenda',  icon: '🪛', dmg: 8,  range: 34, speed: 2.0, knock: .05, crit: .30, dur: 40,  weight: .3,  noise: 25 },
  faca:       { name: 'Faca de cozinha', icon: '🔪', dmg: 12, range: 36, speed: 1.9, knock: .06, crit: .35, dur: 45,  weight: .4,  noise: 25 },
  martelo:    { name: 'Martelo',         icon: '🔨', dmg: 13, range: 38, speed: 1.5, knock: .30, crit: .12, dur: 90,  weight: 1.0, noise: 60 },
  taco:       { name: 'Taco de beisebol',icon: '🏏', dmg: 16, range: 48, speed: 1.25,knock: .45, crit: .15, dur: 70,  weight: 1.4, noise: 45 },
  pe_cabra:   { name: 'Pé de cabra',     icon: '🪝', dmg: 17, range: 44, speed: 1.3, knock: .38, crit: .14, dur: 140, weight: 1.8, noise: 55 },
  cano:       { name: 'Cano de ferro',   icon: '🔩', dmg: 15, range: 46, speed: 1.3, knock: .40, crit: .10, dur: 110, weight: 2.0, noise: 65 },
  machado:    { name: 'Machado',         icon: '🪓', dmg: 24, range: 46, speed: 1.0, knock: .30, crit: .22, dur: 100, weight: 2.6, noise: 50 },
  facao:      { name: 'Facão',           icon: '🗡️', dmg: 21, range: 46, speed: 1.35,knock: .12, crit: .28, dur: 85,  weight: 1.1, noise: 35 },
  katana:     { name: 'Katana',          icon: '⚔️', dmg: 30, range: 50, speed: 1.6, knock: .10, crit: .40, dur: 120, weight: 1.3, noise: 30 },
  marreta:    { name: 'Marreta',         icon: '⚒️', dmg: 34, range: 44, speed: .75, knock: .65, crit: .18, dur: 130, weight: 4.5, noise: 80 },
  serra:      { name: 'Motosserra',      icon: '🪚', dmg: 40, range: 42, speed: 2.4, knock: .20, crit: .15, dur: 55,  weight: 5.5, noise: 420 },
};

// ---------- Armas de fogo ----------
// ammo: tipo de munição · mag: capacidade · pellets: projéteis por tiro
export const GUNS = {
  pistola:   { name: 'Pistola 9mm',    icon: '🔫', dmg: 34, range: 520, speed: 3.2, mag: 12, ammo: 'mun_9mm',   weight: 1.0, noise: 620, spread: .035, pellets: 1, dur: 300 },
  revolver:  { name: 'Revólver .38',   icon: '🔫', dmg: 46, range: 480, speed: 1.6, mag: 6,  ammo: 'mun_38',    weight: 1.2, noise: 660, spread: .03,  pellets: 1, dur: 400 },
  escopeta:  { name: 'Escopeta',       icon: '💥', dmg: 16, range: 340, speed: 1.0, mag: 6,  ammo: 'mun_12',    weight: 3.4, noise: 860, spread: .11,  pellets: 8, dur: 260 },
  rifle:     { name: 'Rifle de caça',  icon: '🎯', dmg: 75, range: 900, speed: 1.1, mag: 5,  ammo: 'mun_308',   weight: 3.8, noise: 900, spread: .008, pellets: 1, dur: 320 },
  smg:       { name: 'Submetralhadora',icon: '🔫', dmg: 22, range: 460, speed: 9.0, mag: 30, ammo: 'mun_9mm',   weight: 2.8, noise: 700, spread: .07,  pellets: 1, dur: 240 },
  besta:     { name: 'Besta',          icon: '🏹', dmg: 55, range: 560, speed: .55, mag: 1,  ammo: 'virote',    weight: 3.0, noise: 90,  spread: .01,  pellets: 1, dur: 200 },
};

export const WEAPONS = { ...MELEE, ...GUNS };
export const isGun = id => id in GUNS;

// ---------- Itens ----------
// type: food|drink|med|tool|material|ammo|misc · effects aplicados ao usar
export const ITEMS = {
  // Comida (hunger +, alguns estragam: spoilDays)
  lata_feijao:  { name: 'Lata de feijão',    icon: '🥫', type: 'food', weight: .4, hunger: 32, canned: true },
  lata_sopa:    { name: 'Lata de sopa',      icon: '🥫', type: 'food', weight: .4, hunger: 26, thirst: 8, canned: true },
  lata_atum:    { name: 'Lata de atum',      icon: '🐟', type: 'food', weight: .3, hunger: 24, canned: true },
  lata_milho:   { name: 'Lata de milho',     icon: '🌽', type: 'food', weight: .4, hunger: 22, canned: true },
  barra_cereal: { name: 'Barra de cereal',   icon: '🍫', type: 'food', weight: .1, hunger: 12 },
  chocolate:    { name: 'Chocolate',         icon: '🍫', type: 'food', weight: .1, hunger: 10, mood: 8 },
  biscoito:     { name: 'Biscoitos',         icon: '🍪', type: 'food', weight: .2, hunger: 16, thirst: -4 },
  pao:          { name: 'Pão de forma',      icon: '🍞', type: 'food', weight: .5, hunger: 20, spoilDays: 4 },
  maca:         { name: 'Maçã',              icon: '🍎', type: 'food', weight: .2, hunger: 9, thirst: 5, spoilDays: 6 },
  banana:       { name: 'Banana',            icon: '🍌', type: 'food', weight: .2, hunger: 10, spoilDays: 3 },
  queijo:       { name: 'Queijo',            icon: '🧀', type: 'food', weight: .4, hunger: 22, spoilDays: 7, fridge: true },
  presunto:     { name: 'Presunto fatiado',  icon: '🥓', type: 'food', weight: .4, hunger: 24, spoilDays: 4, fridge: true },
  frango_cru:   { name: 'Frango cru',        icon: '🍗', type: 'food', weight: .8, hunger: 5, spoilDays: 2, fridge: true, raw: true, cookTo: 'frango_assado' },
  carne_crua:   { name: 'Carne crua',        icon: '🥩', type: 'food', weight: .8, hunger: 5, spoilDays: 2, fridge: true, raw: true, cookTo: 'carne_assada' },
  frango_assado:{ name: 'Frango assado',     icon: '🍗', type: 'food', weight: .7, hunger: 48, mood: 6, spoilDays: 3 },
  carne_assada: { name: 'Carne assada',      icon: '🥩', type: 'food', weight: .7, hunger: 52, mood: 6, spoilDays: 3 },
  sopa_quente:  { name: 'Sopa quente',       icon: '🍲', type: 'food', weight: .5, hunger: 40, thirst: 14, mood: 10 },
  ovo:          { name: 'Ovo',               icon: '🥚', type: 'food', weight: .1, hunger: 7, spoilDays: 9, fridge: true, raw: true, cookTo: 'ovo_frito' },
  ovo_frito:    { name: 'Ovo frito',         icon: '🍳', type: 'food', weight: .1, hunger: 15 },
  arroz_cru:    { name: 'Arroz cru (pacote)',icon: '🍚', type: 'food', weight: 1.0, hunger: 2, cookTo: 'arroz_cozido' },
  arroz_cozido: { name: 'Arroz cozido',      icon: '🍚', type: 'food', weight: .6, hunger: 38, spoilDays: 2 },
  racao_militar:{ name: 'Ração militar',     icon: '🎖️', type: 'food', weight: .6, hunger: 60, thirst: -6 },
  // Bebidas
  garrafa_agua: { name: 'Garrafa de água',   icon: '💧', type: 'drink', weight: .6, thirst: 45 },
  refrigerante: { name: 'Refrigerante',      icon: '🥤', type: 'drink', weight: .4, thirst: 30, hunger: 6, mood: 5 },
  suco:         { name: 'Suco de caixinha',  icon: '🧃', type: 'drink', weight: .3, thirst: 26, hunger: 8 },
  energetico:   { name: 'Energético',        icon: '⚡', type: 'drink', weight: .3, thirst: 18, stamina: 40, sleep: -18 },
  cafe:         { name: 'Café solúvel',      icon: '☕', type: 'drink', weight: .2, thirst: 10, sleep: -25, mood: 4 },
  cerveja:      { name: 'Cerveja',           icon: '🍺', type: 'drink', weight: .4, thirst: 20, mood: 10, alcohol: 1 },
  vinho:        { name: 'Vinho',             icon: '🍷', type: 'drink', weight: .8, thirst: 16, mood: 12, alcohol: 2 },
  whisky:       { name: 'Whisky',            icon: '🥃', type: 'drink', weight: .8, thirst: 4, mood: 14, alcohol: 3, disinfect: true },
  leite:        { name: 'Leite',             icon: '🥛', type: 'drink', weight: .7, thirst: 24, hunger: 10, spoilDays: 4, fridge: true },
  // Medicina
  bandagem:     { name: 'Bandagem',          icon: '🩹', type: 'med', weight: .1, heal: 'bandage' },
  gaze:         { name: 'Gaze estéril',      icon: '🩹', type: 'med', weight: .1, heal: 'bandage' },
  alcool:       { name: 'Álcool 70%',        icon: '🧴', type: 'med', weight: .4, heal: 'disinfect' },
  desinfetante: { name: 'Desinfetante',      icon: '🧴', type: 'med', weight: .4, heal: 'disinfect' },
  antibiotico:  { name: 'Antibiótico',       icon: '💊', type: 'med', weight: .1, heal: 'antibiotic' },
  analgesico:   { name: 'Analgésico',        icon: '💊', type: 'med', weight: .1, heal: 'painkiller' },
  antidepressivo:{ name: 'Antidepressivo',   icon: '💊', type: 'med', weight: .1, heal: 'antidepressant' },
  vitamina:     { name: 'Vitaminas',         icon: '💊', type: 'med', weight: .1, heal: 'vitamin' },
  soro:         { name: 'Soro fisiológico',  icon: '💉', type: 'med', weight: .5, heal: 'saline' },
  kit_medico:   { name: 'Kit médico',        icon: '🧰', type: 'med', weight: 1.2, heal: 'kit' },
  // Ferramentas / utilidades
  lanterna:     { name: 'Lanterna',          icon: '🔦', type: 'tool', weight: .4 },
  pilha:        { name: 'Pilhas',            icon: '🔋', type: 'tool', weight: .1 },
  abridor:      { name: 'Abridor de latas',  icon: '🥫', type: 'tool', weight: .2 },
  isqueiro:     { name: 'Isqueiro',          icon: '🔥', type: 'tool', weight: .05 },
  fosforo:      { name: 'Caixa de fósforos', icon: '🔥', type: 'tool', weight: .05 },
  relogio:      { name: 'Relógio de pulso',  icon: '⌚', type: 'misc', weight: .1 },
  mapa:         { name: 'Mapa da cidade',    icon: '🗺️', type: 'tool', weight: .1 },
  radio:        { name: 'Rádio portátil',    icon: '📻', type: 'tool', weight: .6 },
  livro:        { name: 'Livro',             icon: '📖', type: 'misc', weight: .5, mood: 16, use: 'read' },
  revista:      { name: 'Revista',           icon: '📰', type: 'misc', weight: .2, mood: 9, use: 'read' },
  cigarro:      { name: 'Cigarros',          icon: '🚬', type: 'misc', weight: .1, mood: 8, use: 'smoke' },
  chave_carro:  { name: 'Chave de carro',    icon: '🔑', type: 'tool', weight: .05 },
  galao:        { name: 'Galão de gasolina', icon: '⛽', type: 'tool', weight: 4.0 },
  // Manutenção de veículos e reparos
  chave_inglesa:{ name: 'Chave inglesa',     icon: '🔧', type: 'tool', weight: .8 },
  pneu_reserva: { name: 'Pneu reserva',      icon: '🛞', type: 'material', weight: 6.0 },
  bateria_carro:{ name: 'Bateria de carro',  icon: '🔋', type: 'material', weight: 8.0 },
  pecas_motor:  { name: 'Peças de motor',    icon: '⚙️', type: 'material', weight: 3.0 },
  kit_costura:  { name: 'Kit de costura',    icon: '🧵', type: 'tool', weight: .2 },
  kit_reparo:   { name: 'Kit de reparo de arma', icon: '🧰', type: 'tool', weight: .8 },
  // Materiais de construção
  tabua:        { name: 'Tábua de madeira',  icon: '🪵', type: 'material', weight: 1.5 },
  prego:        { name: 'Caixa de pregos',   icon: '📌', type: 'material', weight: .5 },
  fita:         { name: 'Fita adesiva',      icon: '🩹', type: 'material', weight: .2 },
  pano:         { name: 'Pano / retalho',    icon: '🧵', type: 'material', weight: .1 },
  corda:        { name: 'Corda',             icon: '🪢', type: 'material', weight: .8 },
  // Munição
  mun_9mm:      { name: 'Munição 9mm',       icon: '🔸', type: 'ammo', weight: .02 },
  mun_38:       { name: 'Munição .38',       icon: '🔸', type: 'ammo', weight: .02 },
  mun_12:       { name: 'Cartuchos calibre 12', icon: '🔸', type: 'ammo', weight: .05 },
  mun_308:      { name: 'Munição .308',      icon: '🔸', type: 'ammo', weight: .04 },
  virote:       { name: 'Virotes de besta',  icon: '🏹', type: 'ammo', weight: .05 },
};

// ---------- Roupas (proteção contra arranhão/mordida + calor) ----------
export const CLOTHING = {
  camiseta:    { name: 'Camiseta',            icon: '👕', slot: 'torso', armor: 2,  warmth: 1, weight: .2 },
  jaqueta_couro:{ name: 'Jaqueta de couro',   icon: '🧥', slot: 'torso', armor: 22, warmth: 3, weight: 1.6 },
  casaco:      { name: 'Casaco pesado',       icon: '🧥', slot: 'torso', armor: 14, warmth: 5, weight: 2.0 },
  colete:      { name: 'Colete balístico',    icon: '🦺', slot: 'torso', armor: 45, warmth: 2, weight: 4.0 },
  calca_jeans: { name: 'Calça jeans',         icon: '👖', slot: 'pernas', armor: 10, warmth: 2, weight: .7 },
  calca_couro: { name: 'Calça de couro',      icon: '👖', slot: 'pernas', armor: 20, warmth: 3, weight: 1.2 },
  shorts:      { name: 'Shorts',              icon: '🩳', slot: 'pernas', armor: 0,  warmth: 0, weight: .3 },
  bone:        { name: 'Boné',                icon: '🧢', slot: 'cabeca', armor: 3,  warmth: 1, weight: .1 },
  capacete:    { name: 'Capacete de moto',    icon: '⛑️', slot: 'cabeca', armor: 35, warmth: 2, weight: 1.4 },
  luvas:       { name: 'Luvas de trabalho',   icon: '🧤', slot: 'maos', armor: 16, warmth: 2, weight: .2 },
  botas:       { name: 'Botas',               icon: '🥾', slot: 'pes', armor: 18, warmth: 2, weight: 1.0 },
  tenis:       { name: 'Tênis',               icon: '👟', slot: 'pes', armor: 5,  warmth: 1, weight: .6, speedBonus: .06 },
};

// ---------- Mochilas (capacidade extra de peso) ----------
export const BACKPACKS = {
  sacola:       { name: 'Sacola plástica',   icon: '🛍️', capacity: 4,  weight: .1 },
  mochila_escolar:{ name: 'Mochila escolar', icon: '🎒', capacity: 10, weight: .8 },
  mochila_trilha:{ name: 'Mochila de trilha', icon: '🎒', capacity: 18, weight: 1.6 },
  mochila_militar:{ name: 'Mochila militar',  icon: '🎒', capacity: 26, weight: 2.4 },
};

// ---------- Buffs / debuffs (moodles) ----------
export const MOODLES = {
  bem_alimentado: { name: 'Bem alimentado', icon: '😋', good: true,  desc: 'Regeneração e força melhores.' },
  hidratado:      { name: 'Hidratado',      icon: '💧', good: true,  desc: 'Estamina recupera mais rápido.' },
  faminto:        { name: 'Faminto',        icon: '🍗', good: false, desc: 'Fraqueza e perda de vida aos poucos.' },
  sedento:        { name: 'Sedento',        icon: '🏜️', good: false, desc: 'Visão turva e fraqueza.' },
  exausto:        { name: 'Exausto',        icon: '😩', good: false, desc: 'Quase sem estamina. Durma.' },
  sonolento:      { name: 'Sonolento',      icon: '🥱', good: false, desc: 'Precisa dormir logo.' },
  panico:         { name: 'Em pânico',      icon: '😱', good: false, desc: 'Mira tremendo, barulho atrai mais.' },
  entediado:      { name: 'Entediado',      icon: '😑', good: false, desc: 'Humor caindo. Leia algo.' },
  deprimido:      { name: 'Deprimido',      icon: '😞', good: false, desc: 'Tudo fica mais lento.' },
  sangrando:      { name: 'Sangrando',      icon: '🩸', good: false, desc: 'Perdendo vida! Faça um curativo.' },
  ferido:         { name: 'Ferido',         icon: '🤕', good: false, desc: 'Ferimento aberto pode infeccionar.' },
  infectado:      { name: 'Infectado',      icon: '☣️', good: false, desc: 'A infecção está se espalhando…' },
  febre:          { name: 'Febre',          icon: '🤒', good: false, desc: 'Temperatura alta, visão pior.' },
  bebado:         { name: 'Bêbado',         icon: '🥴', good: false, desc: 'Andando torto, mas sem pânico.' },
  analgesico:     { name: 'Sob analgésico', icon: '💊', good: true,  desc: 'Dor ignorada por um tempo.' },
  molhado:        { name: 'Molhado',        icon: '🌧️', good: false, desc: 'Chuva: frio e mais barulho ao andar.' },
  sobrecarregado: { name: 'Sobrecarregado', icon: '🏋️', good: false, desc: 'Peso demais: lento e cansando rápido.' },
  adrenalina:     { name: 'Adrenalina',     icon: '🔥', good: true,  desc: 'Fuga ou luta: velocidade extra.' },
};

// ---------- Tabelas de loot por tipo de container ----------
// [id, peso relativo, qtdMin, qtdMax] — id pode ser item, arma, roupa ou mochila.
export const LOOT = {
  geladeira: [['leite',3,1,1],['queijo',3,1,1],['presunto',3,1,1],['frango_cru',2,1,1],['carne_crua',2,1,1],
    ['ovo',4,1,3],['maca',3,1,2],['garrafa_agua',3,1,2],['refrigerante',3,1,2],['cerveja',2,1,3],['suco',2,1,2]],
  armario_cozinha: [['lata_feijao',4,1,2],['lata_sopa',4,1,2],['lata_atum',3,1,2],['lata_milho',3,1,2],
    ['barra_cereal',3,1,3],['biscoito',3,1,1],['pao',2,1,1],['arroz_cru',2,1,1],['cafe',2,1,1],['abridor',2,1,1],
    ['faca',2,1,1],['frigideira',2,1,1],['chocolate',3,1,2]],
  guarda_roupa: [['camiseta',3,1,1],['calca_jeans',3,1,1],['shorts',2,1,1],['bone',2,1,1],['tenis',2,1,1],
    ['jaqueta_couro',1,1,1],['casaco',2,1,1],['mochila_escolar',2,1,1],['sacola',3,1,1],['livro',2,1,1],['revista',3,1,2]],
  banheiro: [['bandagem',4,1,2],['alcool',3,1,1],['analgesico',3,1,1],['desinfetante',2,1,1],['vitamina',2,1,1],
    ['antidepressivo',1,1,1],['gaze',3,1,2]],
  farmacia: [['bandagem',5,2,4],['gaze',5,2,4],['alcool',4,1,2],['antibiotico',3,1,2],['analgesico',4,1,2],
    ['antidepressivo',2,1,1],['vitamina',3,1,2],['soro',2,1,1],['kit_medico',1,1,1],['desinfetante',3,1,2]],
  mercado: [['lata_feijao',4,1,3],['lata_sopa',4,1,3],['barra_cereal',4,2,4],['biscoito',3,1,2],['chocolate',3,1,3],
    ['refrigerante',4,1,3],['garrafa_agua',4,1,3],['energetico',2,1,2],['cerveja',3,1,4],['vinho',1,1,1],
    ['cigarro',2,1,1],['isqueiro',2,1,1],['pilha',2,1,2],['lanterna',1,1,1],['mapa',1,1,1],['radio',1,1,1],['kit_costura',1,1,1]],
  garagem: [['martelo',3,1,1],['pe_cabra',2,1,1],['machado',2,1,1],['chave_fenda',3,1,1],['cano',2,1,1],
    ['tabua',4,1,3],['prego',3,1,2],['fita',2,1,1],['corda',2,1,1],['galao',1,1,1],['chave_inglesa',3,1,1],['pneu_reserva',1,1,1],['bateria_carro',1,1,1],['pecas_motor',2,1,1],['lanterna',2,1,1],
    ['pilha',2,1,2],['luvas',2,1,1],['botas',2,1,1],['mochila_trilha',1,1,1],['marreta',1,1,1],['serra',1,1,1]],
  deposito: [['tabua',4,2,4],['prego',3,1,2],['taco',2,1,1],['facao',1,1,1],['mochila_militar',1,1,1],
    ['racao_militar',2,1,2],['garrafa_agua',3,1,2],['lata_feijao',3,1,2]],
  armas: [['pistola',3,1,1],['revolver',2,1,1],['escopeta',2,1,1],['rifle',1,1,1],['smg',1,1,1],['besta',1,1,1],
    ['mun_9mm',4,6,18],['mun_38',3,6,12],['mun_12',3,4,10],['mun_308',2,5,10],['virote',2,3,8],
    ['colete',1,1,1],['capacete',1,1,1],['katana',1,1,1],['kit_reparo',2,1,1]],
  porta_malas: [['tabua',2,1,2],['prego',2,1,1],['lanterna',2,1,1],['garrafa_agua',2,1,1],['barra_cereal',2,1,2],
    ['pe_cabra',1,1,1],['galao',1,1,1],['chave_inglesa',2,1,1],['pneu_reserva',1,1,1],['mochila_escolar',1,1,1],['chave_carro',1,1,1],['bandagem',2,1,1]],
  zumbi: [['relogio',2,1,1],['cigarro',2,1,1],['isqueiro',2,1,1],['chocolate',1,1,1],['chave_carro',1,1,1],
    ['bandagem',1,1,1],['garrafa_agua',1,1,1]],
  esconderijo: [['katana',1,1,1],['rifle',1,1,1],['mun_308',2,10,20],['racao_militar',3,2,4],['kit_medico',2,1,1],
    ['mochila_militar',1,1,1],['colete',1,1,1],['whisky',2,1,1],['antibiotico',2,1,2]],
};

// ---------- Eventos aleatórios ----------
export const RANDOM_EVENTS = [
  { id: 'helicoptero', name: 'Helicóptero sobrevoando', desc: 'Um helicóptero passa baixo — o barulho atrai a horda para perto de você!', weight: 3 },
  { id: 'tiros_distantes', name: 'Tiros ao longe', desc: 'Tiros ecoam ao longe. Os zumbis se viram naquela direção.', weight: 4 },
  { id: 'queda_energia', name: 'Queda de energia', desc: 'A energia da cidade acabou. Geladeiras vão parar de conservar comida.', weight: 2 },
  { id: 'chuva', name: 'Chuva', desc: 'Começou a chover. Você fica molhado e faz mais barulho.', weight: 4 },
  { id: 'casa_alarme', name: 'Alarme disparado', desc: 'Um alarme de casa disparou por perto!', weight: 3 },
  { id: 'horda_migrando', name: 'Horda migrando', desc: 'Uma horda está migrando pela cidade…', weight: 3 },
  { id: 'grito', name: 'Grito distante', desc: 'Alguém gritou ao longe. Depois, silêncio.', weight: 3 },
  { id: 'aviao', name: 'Avião passando', desc: 'Um avião cruza o céu, indiferente ao fim do mundo.', weight: 2 },
];

// Partes do corpo para ferimentos localizados.
export const BODY_PARTS = ['cabeça', 'pescoço', 'torso', 'braço esquerdo', 'braço direito', 'mão esquerda', 'mão direita', 'perna esquerda', 'perna direita', 'pé esquerdo', 'pé direito'];
export const PART_ARMOR_SLOT = { 'cabeça': 'cabeca', 'pescoço': 'torso', 'torso': 'torso', 'braço esquerdo': 'torso', 'braço direito': 'torso', 'mão esquerda': 'maos', 'mão direita': 'maos', 'perna esquerda': 'pernas', 'perna direita': 'pernas', 'pé esquerdo': 'pes', 'pé direito': 'pes' };
