// Sprites reais (Ninja Adventure, pixel-boy & AAA, CC0 — ver assets/CREDITS.md).
// Embutidos em base64 em assets-data.js (publicação só aceita texto);
// fallback pro arquivo em assets/sprites/, depois pro desenho procedural.
// Carrega tudo em segundo plano; qualquer falha vira null. Nunca quebra o jogo.
import { SPRITE_DATA } from './assets-data.js?v=21';
const NAMES = 'decor_altar,decor_bush,decor_candle,decor_circle,decor_grave,decor_rock,decor_shelf,decor_torch,decor_tree,decor_tree2,enemy_bat,enemy_bat_2,enemy_bombskull,enemy_bombskull_2,enemy_boss,enemy_boss_2,enemy_brute,enemy_brute_2,enemy_cultist,enemy_cultist_2,enemy_cyclops,enemy_cyclops_2,enemy_elite,enemy_elite_2,enemy_eye,enemy_eye_2,enemy_ghost,enemy_ghost_2,enemy_ghoul,enemy_ghoul_2,enemy_kappa,enemy_kappa_2,enemy_knight,enemy_knight_2,enemy_lantern,enemy_lantern_2,enemy_mummy,enemy_mummy_2,enemy_necromancer,enemy_necromancer_2,enemy_samurai,enemy_samurai_2,enemy_skeleton,enemy_skeleton_2,enemy_slime,enemy_slime_2,enemy_snake,enemy_snake_2,enemy_spider,enemy_spider_2,enemy_tengu,enemy_tengu_2,enemy_wolf,enemy_wolf_2,enemy_zombie,enemy_zombie_2,fx_lightning,fx_whip,gem_blue,gem_green,gem_red,ground_forest,ground_library,icon_aegis,icon_amount,icon_area,icon_armor,icon_axe,icon_books,icon_bow,icon_caltrops,icon_cooldown,icon_crit,icon_cross,icon_curse,icon_dashcd,icon_duration,icon_familiar,icon_fireball,icon_frost,icon_garlic,icon_greed,icon_growth,icon_healing,icon_heart,icon_holy,icon_knives,icon_lightning,icon_luck,icon_magnet,icon_meteor,icon_might,icon_missile,icon_omni,icon_pentagram,icon_poison,icon_projSpeed,icon_regen,icon_revival,icon_scythe,icon_speed,icon_thorns,icon_totem,icon_tracer,icon_whip,icon_xp,npc_merchant,npc_merchant_2,pickup_bag,pickup_bomb,pickup_chest,pickup_chest_small,pickup_chicken,pickup_clock,pickup_coin,pickup_magnet,pickup_rosary,pickup_vacuum,player_barbarian,player_barbarian_2,player_hunter,player_hunter_2,player_mage,player_mage_2,player_priest,player_priest_2,player_rogue,player_rogue_2,proj_aegis,proj_arrow,proj_axe,proj_book,proj_caltrop,proj_cross,proj_eshot,proj_familiar,proj_familiar_2,proj_fireball,proj_holy,proj_knife,proj_meteor,proj_missile,proj_poison,proj_scythe,proj_totem,proj_totem_2,proj_tracer,prop_barrel,prop_vase,title_moon'.split(',');

const cache = new Map();      // nome -> HTMLImageElement | null
const whiteCache = new Map(); // nome -> canvas silhueta branca (flash de dano)
let loadPromise = null;

export function spriteUrl(name) { return SPRITE_DATA[name] || `assets/sprites/${name}.png`; }
export function sprite(name) { return cache.get(name) || null; }
export function spritesReady() { return cache.size > 0; }

// Timeout por sprite: se onload/onerror nunca dispararem (aconteceu no
// aparelho do bx — tela de loading eterna), desiste e usa o fallback.
// Loading NUNCA pode travar o jogo.
const SPRITE_TIMEOUT_MS = 2500;

export function loadSprites(onProgress) {
  if (loadPromise) return loadPromise;
  let done = 0;
  loadPromise = Promise.all(NAMES.map(name => new Promise(resolve => {
    const img = new Image();
    let triedFile = false;
    let settled = false;
    const settle = (value) => {
      if (settled) return; // onload atrasado depois do timeout não conta 2x
      settled = true;
      clearTimeout(timer);
      cache.set(name, value);
      done++;
      try { onProgress?.(done, NAMES.length); } catch (e) {}
      resolve(!!value);
    };
    const timer = setTimeout(() => settle(null), SPRITE_TIMEOUT_MS);
    img.onload = () => settle(img);
    img.onerror = () => {
      // Embutido falhou? Tenta o arquivo solto antes de desistir.
      if (!settled && !triedFile && SPRITE_DATA[name]) { triedFile = true; img.src = `assets/sprites/${name}.png`; return; }
      settle(null);
    };
    try { img.src = spriteUrl(name); } catch (e) { settle(null); }
  }))).then(() => cache);
  return loadPromise;
}

// Silhueta branca do sprite (flash ao tomar dano), gerada uma vez.
export function spriteWhite(name) {
  if (whiteCache.has(name)) return whiteCache.get(name);
  const img = sprite(name);
  if (!img) { whiteCache.set(name, null); return null; }
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    whiteCache.set(name, c);
    return c;
  } catch (e) { whiteCache.set(name, null); return null; }
}

// Desenha sprite centrado em (x,y) com altura h (largura proporcional).
export function drawSprite(ctx, name, x, y, h, flip = false) {
  const img = sprite(name);
  if (!img) return false;
  const w = h * (img.naturalWidth / img.naturalHeight);
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
  return true;
}
