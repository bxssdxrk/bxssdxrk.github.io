// balls.js — elenco (100 países), sprite pré-renderizado e imagem custom.
// Entry = { id, name, img, color }  (img: https:// ou data:image/...; pode ser null)
// COUNTRIES traz também `code` (ISO 3166-1 alfa-2). Sem DOM no topo do módulo:
// document/Image só dentro das funções, então importar em Node é seguro.

export const MAX_BALLS = 100;
export const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_IMAGE_DIM = 256;              // maior lado após redimensionar

const FLAG_BASE = 'https://flagcdn.com/w160/';
const DATA_URL_MAX_CHARS = 3_000_000; // teto p/ data:image aceito (~2,2 MiB decodificado)
const FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
const PALETTE = ['#e63946', '#f4845f', '#f2cc8f', '#81b29a', '#3d8bfd', '#7b5ea7',
  '#ef476f', '#06d6a0', '#118ab2', '#ffd166', '#9b5de5', '#00bbf9'];

// nome pt-BR | código ISO | cor de fallback (antes/sem a bandeira carregar)
const RAW_COUNTRIES = `Brasil|BR|#009739
Argentina|AR|#74acdf
Uruguai|UY|#0038a8
Paraguai|PY|#d52b1e
Chile|CL|#0039a6
Peru|PE|#d91023
Colômbia|CO|#fcd116
Venezuela|VE|#cf142b
Bolívia|BO|#007934
Equador|EC|#ffdd00
México|MX|#006847
Estados Unidos|US|#3c3b6e
Canadá|CA|#ff0000
Portugal|PT|#046a38
Espanha|ES|#aa151b
França|FR|#0055a4
Alemanha|DE|#ffce00
Itália|IT|#008c45
Reino Unido|GB|#012169
Irlanda|IE|#169b62
Holanda|NL|#ff4f00
Bélgica|BE|#fdda24
Suíça|CH|#da291c
Áustria|AT|#ed2939
Polônia|PL|#dc143c
Suécia|SE|#006aa7
Noruega|NO|#ba0c2f
Dinamarca|DK|#c8102e
Finlândia|FI|#002f6c
Islândia|IS|#02529c
Grécia|GR|#0d5eaf
Turquia|TR|#e30a17
Rússia|RU|#0039a6
Ucrânia|UA|#005bbb
Croácia|HR|#e8112d
Sérvia|RS|#c6363c
Romênia|RO|#002b7f
Hungria|HU|#436f4d
Tchéquia|CZ|#11457e
Eslováquia|SK|#0b4ea2
Japão|JP|#bc002d
Coreia do Sul|KR|#0047a0
China|CN|#de2910
Índia|IN|#ff9933
Paquistão|PK|#01411c
Tailândia|TH|#a51931
Vietnã|VN|#da251d
Indonésia|ID|#ff0000
Malásia|MY|#010066
Filipinas|PH|#0038a8
Singapura|SG|#ef3340
Austrália|AU|#00247d
Nova Zelândia|NZ|#00247d
Egito|EG|#ce1126
Nigéria|NG|#008751
África do Sul|ZA|#007a4d
Quênia|KE|#bb0000
Marrocos|MA|#c1272d
Argélia|DZ|#006233
Gana|GH|#fcd116
Camarões|CM|#007a5e
Senegal|SN|#00853f
Etiópia|ET|#078930
Angola|AO|#cc092f
Moçambique|MZ|#009a44
Cabo Verde|CV|#003893
Arábia Saudita|SA|#165d31
Irã|IR|#239f40
Iraque|IQ|#ce1126
Israel|IL|#0038b8
Emirados Árabes|AE|#00732f
Catar|QA|#8a1538
Cuba|CU|#002a8f
Jamaica|JM|#009b3a
Panamá|PA|#005293
Costa Rica|CR|#002b7f
Guatemala|GT|#4997d0
Rep. Dominicana|DO|#002d62
Porto Rico|PR|#ef3340
Haiti|HT|#00209f
Nicarágua|NI|#0067c6
Honduras|HN|#0073cf
El Salvador|SV|#0f47af
Guiana|GY|#009e49
Suriname|SR|#377e3f
Bulgária|BG|#00966e
Eslovênia|SI|#005da4
Bósnia|BA|#002395
Albânia|AL|#e41e20
Lituânia|LT|#006a44
Letônia|LV|#9e3039
Estônia|EE|#0072ce
Geórgia|GE|#ff0000
Cazaquistão|KZ|#00afca
Mongólia|MN|#c4272f
Nepal|NP|#dc143c
Bangladesh|BD|#006a4e
Sri Lanka|LK|#8d153a
Tanzânia|TZ|#1eb53a
Uganda|UG|#fcdc04`;

export function flagUrl(code) {
  const c = String(code || '').trim().toLowerCase();
  return /^[a-z]{2}$/.test(c) ? FLAG_BASE + c + '.png' : null;
}

export const COUNTRIES = RAW_COUNTRIES.split('\n').map((line) => {
  const [name, code, color] = line.split('|');
  return { id: 'pais-' + code.toLowerCase(), name, code, img: flagUrl(code), color };
});

// Primeiros n países (cópias: mexer no elenco não altera COUNTRIES).
// Sem n = 100. Ordem fixa; quem embaralha a largada é o app.
export function defaultRoster(n) {
  const count = n == null || !Number.isFinite(Number(n))
    ? COUNTRIES.length
    : Math.min(COUNTRIES.length, Math.max(0, Math.floor(Number(n))));
  return COUNTRIES.slice(0, count).map((c) => ({ ...c }));
}

// ---------- validação / carga de imagem ----------

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h || h === 'localhost' || /\.(local|internal|lan|home|corp|intranet)$/.test(h)) return true;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = h.replace(/^\[|\]$/g, '');
  return v6 === '::1' || /^fe[89ab]/.test(v6) || /^f[cd]/.test(v6);
}

// Só https:// público ou data:image raster em base64 (sem SVG, que pode ter script).
export function isSafeImageSrc(src) {
  if (typeof src !== 'string' || !src || src.length > DATA_URL_MAX_CHARS) return false;
  if (src.startsWith('data:')) {
    return /^data:image\/(png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(src);
  }
  try {
    const u = new URL(src);
    return u.protocol === 'https:' && !u.username && !u.password && !isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}

const imageCache = new Map(); // src -> Promise<HTMLImageElement|null> (só sucesso fica)

// Carrega a imagem se a origem for segura; resolve null em qualquer falha
// (origem inválida, rede, timeout) — nunca rejeita. Dedup por src.
export function loadImageSafe(src, timeoutMs = 8000) {
  if (!isSafeImageSrc(src) || typeof Image === 'undefined') return Promise.resolve(null);
  const hit = imageCache.get(src);
  if (hit) return hit;
  const attempt = (cors) => new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ''; resolve(null); }, timeoutMs);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth ? img : null); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    if (cors && src.startsWith('https:')) img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.src = src;
  });
  // 1ª tentativa com CORS (canvas limpo); host sem CORS: repete sem — o sprite
  // só é desenhado, nunca lido de volta, então canvas "tainted" não atrapalha.
  const p = attempt(true).then((img) => img || (src.startsWith('https:') ? attempt(false) : null));
  imageCache.set(src, p);
  p.then((img) => { if (!img && imageCache.get(src) === p) imageCache.delete(src); });
  return p;
}

// ---------- sprite pré-renderizado ----------

const spriteCache = new Map(); // id|img|nome|cor|diâmetro -> canvas
const SPRITE_CACHE_MAX = 300;

export function clearBallSpriteCache() {
  spriteCache.clear();
}

function validColor(color, seed) {
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) return color;
  let h = 0;
  const s = String(seed || '?');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initialsOf(name) {
  const words = String(name || '?').trim().split(/\s+/)
    .filter((w) => w && !/^(do|da|de|dos|das|e)$/i.test(w));
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function textOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#1a1a1a' : '#ffffff';
}

function drawSprite(canvas, entry, img) {
  const d = canvas.width;
  const ctx = canvas.getContext('2d');
  const r = d / 2;
  const border = Math.max(1, Math.round(d * 0.035));
  ctx.clearRect(0, 0, d, d);
  // borda fina escura por baixo do recorte circular
  ctx.beginPath();
  ctx.arc(r, r, r - border / 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r - border, 0, Math.PI * 2);
  ctx.clip();
  if (img && img.naturalWidth) {
    // cover-crop: cobre o círculo inteiro, corta o excesso, sem deformar
    const side = d - border * 2;
    const scale = Math.max(side / img.naturalWidth, side / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, r - w / 2, r - h / 2, w, h);
  } else {
    const color = validColor(entry.color, entry.id || entry.name);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, d, d);
    const initials = initialsOf(entry.name);
    ctx.fillStyle = textOn(color);
    ctx.font = `700 ${Math.round(d * (initials.length > 1 ? 0.34 : 0.44))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, r, r + d * 0.02);
  }
  ctx.restore();
}

// Canvas offscreen pronto p/ drawImage(sprite, x-r, y-r, 2r, 2r) a cada frame.
// Devolve na hora com o fallback (cor + iniciais); quando a imagem carrega,
// redesenha o MESMO canvas, então quem já guarda a referência vê a troca.
// Cache por entry.id + img (+ nome/cor/diâmetro, que mudam o desenho).
// Sem DOM (Node) devolve null.
export function makeBallSprite(entry, radiusPx) {
  if (typeof document === 'undefined' || !entry) return null;
  const radius = Number.isFinite(Number(radiusPx)) && Number(radiusPx) > 0 ? Number(radiusPx) : 18;
  // 1,5x o diâmetro lógico: nítido no DPR cap sem custo de downscale grande
  const d = Math.min(512, Math.max(48, Math.round(radius * 3)));
  const src = entry.img || entry.image || null; // `image` = nome antigo, aceito
  const key = [entry.id || '', src || '', entry.name || '', entry.color || '', d].join('|');
  const hit = spriteCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = d;
  canvas.height = d;
  drawSprite(canvas, entry, null);
  spriteCache.set(key, canvas);
  if (spriteCache.size > SPRITE_CACHE_MAX) {
    spriteCache.delete(spriteCache.keys().next().value); // fora o mais antigo
  }
  if (src) {
    loadImageSafe(src).then((img) => { if (img) drawSprite(canvas, entry, img); });
  }
  return canvas;
}

// ---------- upload: arquivo -> dataURL redimensionado ----------

function encodeCanvas(canvas) {
  let data = canvas.toDataURL('image/webp', 0.85);
  if (!data.startsWith('data:image/webp')) {
    // navegador sem WebP no canvas: compõe sobre fundo escuro e sai JPEG
    const flat = document.createElement('canvas');
    flat.width = canvas.width;
    flat.height = canvas.height;
    const ctx = flat.getContext('2d');
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    data = flat.toDataURL('image/jpeg', 0.85);
  }
  return data;
}

async function decodeFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* cai pro <img> abaixo */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('imagem inválida'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Valida tipo (PNG/JPEG/WebP/GIF/AVIF) e tamanho (<= 8 MiB), redimensiona
// mantendo a proporção p/ maior lado <= 256px (sem ampliar) e devolve
// dataURL WebP (JPEG se o navegador não codificar WebP). Rejeita com
// Error em pt-BR em qualquer problema.
export async function fileToDataURL(file) {
  if (!file || typeof file.size !== 'number') throw new Error('arquivo inválido');
  if (!FILE_TYPES.includes(file.type)) {
    throw new Error('tipo não suportado: use PNG, JPEG, WebP, GIF ou AVIF');
  }
  if (file.size > MAX_FILE_BYTES) throw new Error('imagem maior que 8 MiB');
  if (typeof document === 'undefined') throw new Error('sem DOM para processar a imagem');

  const bmp = await decodeFile(file);
  try {
    const w = bmp.naturalWidth || bmp.width;
    const h = bmp.naturalHeight || bmp.height;
    if (!w || !h || w > 8192 || h > 8192 || w * h > 40e6) {
      throw new Error('dimensões da imagem inválidas');
    }
    // 256px normalmente; se o dataURL ficar grande demais p/ guardar, encolhe
    for (const maxDim of [MAX_IMAGE_DIM, 192, 128]) {
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const data = encodeCanvas(canvas);
      if (data.length <= 600_000 || maxDim === 128) return data;
    }
    throw new Error('imagem grande demais');
  } finally {
    if (bmp && typeof bmp.close === 'function') bmp.close();
  }
}
