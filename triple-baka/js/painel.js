// G5-2 — Painel do diretor UX (abas câmera/luz/imagem/palco/créditos).
// Substitui TABS/abrirPainel/PAINEIS/LIGAR do app.js (trechos exatos no .md).
// Assume o CSS append-only do G5-5 (alvos ≥44-48px, --on-accent, foco amarelo,
// reduced-motion); aqui só entra CSS do painel: bottom-sheet, slider em
// largura cheia com preenchimento, bolinhas de cor da luz e rodapé.
// Ícones: só os que já existem em icons.js (volume-loud-bold sai do morto,
// como o G5-5 sugeriu; eye-bold dos Créditos continua faltando — é do G5-5).
//
// Integração (coordenador):
//   import { criarPainel } from './painel.js';
//   const painel = criarPainel({ S, icon, toast, aplicar, presetCamera: preset,
//     controls, CHARS, PRESETS, TEMAS, htmlCreditos,
//     qualidadeForcada: Q.get('q'), qualidadePadrao: S.qualidade });
//   // ?panel=luz -> painel.abrir('luz'); __tb: painel
// aplicar(grupo) é do app (código no .md): 'camera'|'luz'|'imagem'|'palco'
// reaplica S na cena reusando aplicarLuz/aplicarFx/aplicarTema/resize.

export const ABAS = ['camera', 'luz', 'imagem', 'palco', 'creditos'];
const ROTULOS = { camera: ['videocamera-bold', 'Câmera'], luz: ['sun-bold', 'Luz'],
  imagem: ['palette-bold', 'Imagem'], palco: ['music-note-bold', 'Palco'],
  creditos: ['eye-bold', 'Créditos'] };

// padrões = valores atuais do S no app.js (não mudar sem mudar lá)
export const PADROES = {
  fov: 42, luzInt: 1.55, luzCor: '#ffffff', luzAz: 25, luzEl: 55, sombras: true,
  exposicao: .98, saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32, brilho: 1,
  tema: 'show', reflexo: .75, cones: true, particulas: true, volume: 1,
  lasers: true, fumaca: true, plateia: true, flash: true, // efeitos G2 (integrador)
};
// slider id -> chave no S + faixa (a mesma dos min/max do app.js)
export const FAIXAS = {
  'fov':       { chave: 'fov',       min: 22,   max: 68 },
  'luz-int':   { chave: 'luzInt',    min: 0,    max: 5 },
  'luz-az':    { chave: 'luzAz',     min: -180, max: 180 },
  'luz-el':    { chave: 'luzEl',     min: 5,    max: 88 },
  'exposicao': { chave: 'exposicao', min: .35,  max: 1.9 },
  'saturacao': { chave: 'saturacao', min: 0,    max: 2.2 },
  'contraste': { chave: 'contraste', min: .5,   max: 1.6 },
  'matiz':     { chave: 'matiz',     min: -180, max: 180 },
  'desfoque':  { chave: 'desfoque',  min: 0,    max: 1 },
  'vinheta':   { chave: 'vinheta',   min: 0,    max: 1 },
  'brilho':    { chave: 'brilho',    min: 0,    max: 2 },
  'reflexo':   { chave: 'reflexo',   min: 0,    max: 1 },
  'volume':    { chave: 'volume',    min: 0,    max: 1 },
};
const QUALIDADES = ['baixa', 'media', 'alta'];
export const CORES_LUZ = [
  ['Branca', '#ffffff'], ['Quente', '#ffd2a8'], ['Fria', '#bcd8ff'],
  ['Miku', '#39c5bb'], ['Teto', '#ff5d8f'], ['Neru', '#ffd23f'],
];

// Visual pronto: mexe em luz (cor/intensidade), imagem e palco de uma vez.
// NÃO mexe em direção da luz, câmera, sombras, qualidade nem volume —
// isso é encenação/aparelho do bx, preset de visual não desfaz.
const CHAVES_VISUAL = ['luzInt', 'luzCor', 'exposicao', 'saturacao', 'contraste',
  'matiz', 'desfoque', 'vinheta', 'brilho', 'tema', 'reflexo', 'cones', 'particulas'];
export const PRESETS_VISUAIS = {
  original: { nome: 'Original', luzInt: 1.55, luzCor: '#ffffff', exposicao: .98,
    saturacao: 1.08, contraste: 1.03, matiz: 0, desfoque: 0, vinheta: .32, brilho: 1,
    tema: 'show', reflexo: .75, cones: true, particulas: true },
  neon: { nome: 'Neon', luzInt: 1.4, luzCor: '#bffcff', exposicao: 1.0,
    saturacao: 1.45, contraste: 1.12, matiz: 0, desfoque: .08, vinheta: .5, brilho: 1.5,
    tema: 'neon', reflexo: .95, cones: true, particulas: true },
  cinema: { nome: 'Cinema', luzInt: 1.9, luzCor: '#ffd2a8', exposicao: 1.0,
    saturacao: 1.15, contraste: 1.1, matiz: -6, desfoque: .12, vinheta: .55, brilho: 1.1,
    tema: 'por', reflexo: .55, cones: true, particulas: true },
  sonho: { nome: 'Sonho', luzInt: 1.5, luzCor: '#ffffff', exposicao: 1.18,
    saturacao: .92, contraste: .94, matiz: 0, desfoque: .35, vinheta: .18, brilho: 1.3,
    tema: 'ceu', reflexo: .35, cones: false, particulas: true },
  estudio: { nome: 'Estúdio', luzInt: 2.2, luzCor: '#ffffff', exposicao: 1.05,
    saturacao: 1.0, contraste: 1.0, matiz: 0, desfoque: 0, vinheta: .08, brilho: .3,
    tema: 'branco', reflexo: .25, cones: false, particulas: false },
  mono: { nome: 'Preto e branco', luzInt: 1.85, luzCor: '#ffffff', exposicao: 1.02,
    saturacao: 0, contraste: 1.18, matiz: 0, desfoque: .05, vinheta: .45, brilho: .7,
    tema: 'show', reflexo: .6, cones: true, particulas: true },
};
export function aplicarPresetVisual(S, nome) {
  const p = PRESETS_VISUAIS[nome]; if (!p) return false;
  for (const k of CHAVES_VISUAL) S[k] = p[k];
  return true;
}
// qual preset está valendo agora (null = ajustou na mão); derivado, não salvo
export function presetVisualAtual(S) {
  for (const [nome, p] of Object.entries(PRESETS_VISUAIS))
    if (CHAVES_VISUAL.every(k => typeof p[k] === 'number'
      ? Math.abs(S[k] - p[k]) < .005 : S[k] === p[k])) return nome;
  return null;
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const pctFill = (v, min, max) => clamp((v - min) / (max - min) * 100, 0, 100);

// prefs salvas são entrada não confiável (versão velha, edição manual):
// só passa chave conhecida, número finito dentro da faixa, enum válido.
export function sanitizarPrefs(raw, { temas = [], qualidadeForcada = null } = {}) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { chave, min, max } of Object.values(FAIXAS))
    if (Number.isFinite(raw[chave])) out[chave] = clamp(raw[chave], min, max);
  if (typeof raw.luzCor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.luzCor))
    out.luzCor = raw.luzCor.toLowerCase();
  for (const k of ['sombras', 'cones', 'particulas', 'lasers', 'fumaca', 'plateia', 'flash'])
    if (typeof raw[k] === 'boolean') out[k] = raw[k];
  if (temas.includes(raw.tema)) out.tema = raw.tema;
  if (!qualidadeForcada && QUALIDADES.includes(raw.qualidade)) out.qualidade = raw.qualidade;
  if (ABAS.includes(raw.aba)) out.aba = raw.aba;
  if (['espiada', 'metade', 'cheio'].includes(raw.snap)) out.snap = raw.snap;
  return out;
}

// migração rodada 3 (puro p/ teste): prefs v1 salvavam a qualidade sempre,
// mesmo sem o usuário tocar, e o padrão antigo no celular era 'media' — isso
// não é escolha explícita, então descarta p/ valer o padrão novo (Alta).
// 'baixa'/'alta' salvos, 'media' no desktop (lá o padrão já era Alta) e prefs
// v2 (escolha sob o padrão novo) são respeitados.
export function migrarPrefs(bruto, ehCelular) {
  if (bruto && bruto.v !== 2 && bruto.qualidade === 'media' && ehCelular)
    delete bruto.qualidade;
  return bruto;
}

// bottom-sheet: alturas dos encaixes e escolha ao soltar (puro, testável)
export const alturaSnap = (snap, vh, safeB = 0) =>
  snap === 'espiada' ? 152 : snap === 'cheio' ? vh - 182 - safeB : vh * .52;
export function escolherSnap(altura, velocidade, vh, safeB = 0) {
  // velocidade px/ms, positiva = arrastando p/ baixo (encolhendo)
  const nomes = ['espiada', 'metade', 'cheio'];
  const alturas = nomes.map(n => alturaSnap(n, vh, safeB));
  if (altura < alturas[0] - 36 || (velocidade > .6 && altura <= alturas[0] + 8))
    return 'fechar';
  let i = alturas.reduce((m, a, j) =>
    Math.abs(a - altura) < Math.abs(alturas[m] - altura) ? j : m, 0);
  if (velocidade < -.5) i = Math.min(2, i + 1);       // flick p/ cima abre mais
  else if (velocidade > .5) i = Math.max(0, i - 1);   // flick p/ baixo recolhe
  return nomes[i];
}

const CSS = `
#panel-alca{display:none}
#panel-salvo{font-size:11px;opacity:0;transition:opacity .3s;color:var(--teal);font-weight:700}
#panel-salvo.mostra{opacity:.9}
#panel-foot{display:flex;align-items:center;gap:10px;padding:8px 14px 10px;
  border-top:1px solid var(--line);font-size:11.5px;opacity:.95}
#panel-foot span{flex:1;opacity:.65;line-height:1.35}
#panel-foot button{min-height:44px;padding:8px 12px;border-radius:11px;font-weight:700;
  background:rgba(255,255,255,.09);border:1px solid var(--line)}
#panel-foot button.confirma{background:var(--pink);color:var(--on-accent,#1a0b2e);border-color:transparent}
/* slider em largura cheia: rótulo+valor em cima, trilha inteira embaixo
   (antes a trilha tinha ~118px no painel de 320 — direção/matiz andavam 3°/px) */
#panel .row.slider-row{display:grid;grid-template-columns:1fr auto;gap:0 10px;margin:4px 0}
#panel .row.slider-row label{flex:none;display:flex;align-items:center;gap:6px}
#panel .row.slider-row label .ic{width:19px;height:19px}
#panel .row.slider-row input[type=range]{grid-column:1/-1;width:100%}
#panel .row input[type=range]::-webkit-slider-runnable-track{
  background:linear-gradient(90deg,var(--teal),var(--pink) var(--fill,0%),rgba(255,255,255,.2) var(--fill,0%))}
#panel .row input[type=range]::-moz-range-progress{
  background:linear-gradient(90deg,var(--teal),var(--pink))}
#panel .row input[type=range]::-webkit-slider-thumb{width:22px;height:22px;margin-top:-8px;
  box-shadow:0 2px 10px rgba(0,0,0,.5)}
#panel .row input[type=range]::-moz-range-thumb{width:22px;height:22px}
#panel .row:not(.slider-row){min-height:48px}
.cor-dots{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cor-dot{width:44px;height:44px;border-radius:50%;border:2px solid var(--line);padding:0}
.cor-dot.on{border-color:#fff;box-shadow:0 0 0 2px var(--pink)}
@media(max-width:760px){
  /* bottom-sheet acima do transporte (play/seek continuam visíveis) */
  #panel{transition:height .24s cubic-bezier(.2,.8,.25,1)}
  #panel.arrastando{transition:none}
  #panel[data-snap="espiada"]{height:152px;max-height:152px}
  #panel[data-snap="metade"]{height:52dvh;max-height:52dvh}
  #panel[data-snap="cheio"]{height:calc(100dvh - 182px - var(--safe-b));
    max-height:calc(100dvh - 182px - var(--safe-b))}
  #panel[data-snap="espiada"] #panel-foot{display:none}
  #panel-alca{display:flex;align-items:center;justify-content:center;width:100%;
    min-height:32px;padding:10px 0 2px;touch-action:none;cursor:grab;flex:none}
  #panel-alca i{display:block;width:44px;height:5px;border-radius:99px;background:rgba(255,255,255,.45)}
  #panel-head{padding-top:2px}
}
`;

export function criarPainel(ctx) {
  const { S, icon, toast, aplicar, presetCamera, controls,
    CHARS, PRESETS, TEMAS, htmlCreditos } = ctx;
  const $ = s => document.querySelector(s);
  const painel = $('#panel'), corpo = $('#tab-body'), btnPainel = $('#btn-panel');
  const qualidadePadrao = ctx.qualidadePadrao || S.qualidade;
  let aba = 'camera', snap = 'metade', aberto = false;
  const scrolls = {};

  const estilo = document.createElement('style');
  estilo.textContent = CSS; document.head.appendChild(estilo);
  painel.insertAdjacentHTML('afterbegin',
    '<button id="panel-alca" aria-label="Expandir ou recolher o painel" aria-expanded="false"><i></i></button>');
  $('#panel-head strong').insertAdjacentHTML('afterend',
    '<span id="panel-salvo" aria-hidden="true">salvo</span>');
  painel.insertAdjacentHTML('beforeend',
    `<div id="panel-foot"><span>Suas preferências salvam sozinhas neste aparelho.</span>
     <button id="panel-reset-tudo">Restaurar padrões</button></div>`);
  const alca = $('#panel-alca'), salvoEl = $('#panel-salvo');

  /* ---------- preferências ---------- */
  let salvarTimer, salvoTimer;
  function salvar(mostrar = true) {
    clearTimeout(salvarTimer);
    salvarTimer = setTimeout(() => {
      try {
        const prefs = { v: 2, aba, snap, qualidade: S.qualidade };
        for (const k of Object.keys(PADROES)) prefs[k] = S[k];
        localStorage.setItem('tb-painel', JSON.stringify(prefs));
        if (mostrar) salvoEl.classList.add('mostra');
        clearTimeout(salvoTimer);
        salvoTimer = setTimeout(() => salvoEl.classList.remove('mostra'), 1400);
      } catch { /* modo privado: segue sem salvar */ }
    }, 300);
  }
  try {
    const prefs = sanitizarPrefs(migrarPrefs(JSON.parse(localStorage.getItem('tb-painel')),
        matchMedia('(pointer:coarse)').matches),
      { temas: Object.keys(TEMAS), qualidadeForcada: ctx.qualidadeForcada });
    aba = prefs.aba || aba; snap = prefs.snap || snap;
    delete prefs.aba; delete prefs.snap;
    Object.assign(S, prefs);
  } catch { /* sem prefs/corrompido: padrões */ }
  // reaplica tudo uma vez: restaura o salvo e corrige o reflexo inicial
  // (chaoMat nasce .18/.6, mas o slider diz .75 = .2375/.5625)
  for (const g of ['camera', 'luz', 'imagem', 'palco']) aplicar(g);
  painel.dataset.snap = snap;

  /* ---------- templates (ids iguais aos do app.js: harness do G4-3 segue valendo) ---------- */
  const pct = v => Math.round(v * 100) + '%';
  const graus = v => Math.round(v) + '°';
  const slider = (id, rotulo, step, fmtV) => {
    const f = FAIXAS[id], v = S[f.chave];
    return `<div class="row slider-row"><label for="${id}">${rotulo}</label>
      <output id="${id}-v" for="${id}">${fmtV(v)}</output>
      <input id="${id}" type="range" min="${f.min}" max="${f.max}" step="${step}"
        value="${v}" style="--fill:${pctFill(v, f.min, f.max)}%"
        aria-valuetext="${fmtV(v)}" title="Toque duas vezes p/ voltar ao padrão"></div>`;
  };
  const interruptor = (id, rotulo, ligado) =>
    `<div class="row"><label for="${id}">${rotulo}</label>
     <span class="switch"><input id="${id}" type="checkbox" ${ligado ? 'checked' : ''}><i></i></span></div>`;
  const resetBtn = (grupo, rotulo, id = '') =>
    `<button class="wide-btn" ${id ? `id="${id}"` : ''} data-reset="${grupo}">${rotulo}</button>`;

  const PAINEIS = {
    camera: () => `
      <h3>Posições de câmera</h3>
      <div class="chips">${Object.entries(PRESETS).map(([k, p]) =>
        `<button class="chip" data-preset="${k}" aria-pressed="false">${p.nome}</button>`).join('')}</div>
      <h3>Seguir personagem</h3>
      <div class="chips">
        <button class="chip ${S.follow === null ? 'on' : ''}" data-follow=""
          aria-pressed="${S.follow === null}">Ninguém</button>
        ${CHARS.map((c, i) => `<button class="chip ${S.follow === i ? 'on' : ''}" data-follow="${i}"
          aria-pressed="${S.follow === i}">${c.nome}</button>`).join('')}
      </div>
      <h3>Lente</h3>
      ${slider('fov', 'Campo de visão', 1, graus)}
      ${resetBtn('camera', 'Redefinir câmera')}
      <p class="hint">Arraste para girar a câmera, dois dedos ou rodinha para aproximar,
      botão direito (ou dois dedos arrastando) para deslocar. Toque duas vezes num
      controle para voltar ao padrão.</p>`,
    luz: () => `
      <h3>Luz principal</h3>
      ${slider('luz-int', 'Intensidade', .05, v => v.toFixed(2))}
      <div class="row"><label>Cor</label>
        <div class="cor-dots">${CORES_LUZ.map(([nome, cor]) =>
          `<button class="cor-dot ${S.luzCor === cor ? 'on' : ''}" data-cor="${cor}"
            style="background:${cor}" aria-label="Luz ${nome.toLowerCase()}"
            aria-pressed="${S.luzCor === cor}"></button>`).join('')}
          <input id="luz-cor" type="color" value="${S.luzCor}" aria-label="Outra cor da luz">
        </div></div>
      ${slider('luz-az', 'Direção', 1, graus)}
      ${slider('luz-el', 'Altura do ângulo', 1, graus)}
      <h3>Sombras e desempenho</h3>
      ${interruptor('sombras', 'Sombras', S.sombras)}
      <div class="row"><label for="qualidade">Qualidade</label>
        <select id="qualidade">
          <option value="baixa" ${S.qualidade === 'baixa' ? 'selected' : ''}>Baixa (rápida)</option>
          <option value="media" ${S.qualidade === 'media' ? 'selected' : ''}>Média</option>
          <option value="alta" ${S.qualidade === 'alta' ? 'selected' : ''}>Alta</option>
        </select></div>
      <p class="hint">Qualidade mexe na sombra e na resolução. Se travar no celular, baixe.</p>
      ${ctx.extraLuz?.html() || ''}
      ${resetBtn('luz', 'Redefinir luz')}`,
    imagem: () => `
      <h3>Visual pronto</h3>
      <div class="chips">${Object.entries(PRESETS_VISUAIS).map(([k, p]) =>
        `<button class="chip ${presetVisualAtual(S) === k ? 'on' : ''}" data-visual="${k}"
          aria-pressed="${presetVisualAtual(S) === k}">${p.nome}</button>`).join('')}</div>
      <p class="hint">Mexe em luz, imagem e palco de uma vez. Ajustar qualquer
      controle na mão desmarca o visual.</p>
      <h3>Imagem</h3>
      ${slider('exposicao', 'Exposição', .01, pct)}
      ${slider('saturacao', 'Saturação', .01, pct)}
      ${slider('contraste', 'Contraste', .01, pct)}
      ${slider('matiz', 'Matiz', 1, graus)}
      ${slider('desfoque', 'Desfoque', .01, pct)}
      ${slider('vinheta', 'Vinheta', .01, pct)}
      ${slider('brilho', 'Brilho neon (bloom)', .01, pct)}
      ${resetBtn('imagem', 'Redefinir imagem', 'fx-reset')}`,
    palco: () => `
      <h3>Fundo / cenário</h3>
      <div class="swatches">${Object.entries(TEMAS).map(([k, t]) =>
        `<button class="swatch ${S.tema === k ? 'on' : ''}" data-tema="${k}"
          aria-pressed="${S.tema === k}">
         <i style="background:linear-gradient(180deg,${t.topo},${t.baixo})"></i>${t.nome}</button>`).join('')}</div>
      ${slider('reflexo', 'Reflexo do chão', .01, pct)}
      ${interruptor('cones', 'Holofotes', S.cones)}
      ${interruptor('lasers', 'Lasers', S.lasers)}
      ${interruptor('fumaca', 'Fumaça', S.fumaca)}
      ${interruptor('plateia', 'Plateia e confete', S.plateia)}
      ${interruptor('particulas', 'Partículas', S.particulas)}
      ${interruptor('flash', 'Flash nos drops', S.flash)}
      <h3>Som</h3>
      ${slider('volume', icon('volume-loud-bold') + 'Volume', .01, pct)}
      ${resetBtn('palco', 'Redefinir palco')}`,
    creditos: () => htmlCreditos,
  };

  /* ---------- ligação ---------- */
  function sincronizarVisual() {
    const atual = presetVisualAtual(S);
    document.querySelectorAll('[data-visual]').forEach(b => {
      b.classList.toggle('on', b.dataset.visual === atual);
      b.setAttribute('aria-pressed', b.dataset.visual === atual);
    });
  }
  function limparPresetCamera() {
    document.querySelectorAll('[data-preset]').forEach(b => {
      b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
    });
  }
  function ligaSlider(id, grupo, fmtV) {
    const el = document.getElementById(id), f = FAIXAS[id];
    const pintar = v => {
      document.getElementById(id + '-v').textContent = fmtV(v);
      el.style.setProperty('--fill', pctFill(v, f.min, f.max) + '%');
      el.setAttribute('aria-valuetext', fmtV(v));
    };
    el.oninput = () => {
      S[f.chave] = parseFloat(el.value); pintar(S[f.chave]);
      aplicar(grupo); sincronizarVisual(); salvar();
    };
    el.ondblclick = () => {           // voltar ao padrão sem caçar o valor
      el.value = PADROES[f.chave]; el.oninput();
      toast('Voltou ao padrão');
    };
  }
  const LIGAR = {
    camera() {
      document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
        presetCamera(b.dataset.preset);
        document.querySelectorAll('[data-preset]').forEach(x => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', x === b);
        });
        // preset de close liga o seguir: chip tem que acompanhar (antes ficava velho)
        document.querySelectorAll('[data-follow]').forEach(x => {
          const on = (x.dataset.follow === '' ? null : +x.dataset.follow) === S.follow;
          x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
        });
      });
      document.querySelectorAll('[data-follow]').forEach(b => b.onclick = () => {
        const slot = b.dataset.follow === '' ? null : +b.dataset.follow;
        if (ctx.seguirCamera) ctx.seguirCamera(slot); else S.follow = slot;
        document.querySelectorAll('[data-follow]').forEach(x => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', x === b);
        });
        limparPresetCamera();
      });
      ligaSlider('fov', 'camera', ctx.fmtFov || graus);
    },
    luz() {
      ligaSlider('luz-int', 'luz', v => v.toFixed(2));
      ligaSlider('luz-az', 'luz', graus);
      ligaSlider('luz-el', 'luz', graus);
      const corInput = document.getElementById('luz-cor');
      const pintarCor = () => document.querySelectorAll('[data-cor]').forEach(b => {
        const on = b.dataset.cor === S.luzCor;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      });
      document.querySelectorAll('[data-cor]').forEach(b => b.onclick = () => {
        S.luzCor = b.dataset.cor; corInput.value = S.luzCor;
        aplicar('luz'); pintarCor(); sincronizarVisual(); salvar();
      });
      corInput.oninput = e => {
        S.luzCor = e.target.value; aplicar('luz');
        pintarCor(); sincronizarVisual(); salvar();
      };
      document.getElementById('sombras').onchange = e => {
        S.sombras = e.target.checked; aplicar('luz'); salvar();
      };
      document.getElementById('qualidade').onchange = e => {
        S.qualidade = e.target.value; aplicar('luz'); salvar();
        toast('Qualidade: ' + e.target.selectedOptions[0].textContent);
      };
      ctx.extraLuz?.ligar();
    },
    imagem() {
      document.querySelectorAll('[data-visual]').forEach(b => b.onclick = () => {
        aplicarPresetVisual(S, b.dataset.visual);
        aplicar('luz'); aplicar('imagem'); aplicar('palco');
        render(true); salvar();
        toast('Visual: ' + PRESETS_VISUAIS[b.dataset.visual].nome);
      });
      for (const id of ['exposicao', 'saturacao', 'contraste', 'desfoque', 'vinheta', 'brilho'])
        ligaSlider(id, 'imagem', pct);
      ligaSlider('matiz', 'imagem', graus);
    },
    palco() {
      document.querySelectorAll('[data-tema]').forEach(b => b.onclick = () => {
        S.tema = b.dataset.tema; aplicar('palco');
        document.querySelectorAll('[data-tema]').forEach(x => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', x === b);
        });
        sincronizarVisual(); salvar();
      });
      ligaSlider('reflexo', 'palco', pct);
      ligaSlider('volume', 'palco', pct);
      document.getElementById('cones').onchange = e => {
        S.cones = e.target.checked; aplicar('palco'); sincronizarVisual(); salvar();
      };
      document.getElementById('particulas').onchange = e => {
        S.particulas = e.target.checked; aplicar('palco'); sincronizarVisual(); salvar();
      };
      for (const k of ['lasers', 'fumaca', 'plateia', 'flash'])
        document.getElementById(k).onchange = e => {
          S[k] = e.target.checked; aplicar('palco'); salvar();
        };
    },
    creditos() {},
  };

  const REDEFINIR = {
    camera() {
      S.fov = PADROES.fov; S.follow = null; aplicar('camera'); presetCamera('frente');
    },
    luz() {
      Object.assign(S, { luzInt: PADROES.luzInt, luzCor: PADROES.luzCor,
        luzAz: PADROES.luzAz, luzEl: PADROES.luzEl, sombras: PADROES.sombras,
        qualidade: qualidadePadrao });
      aplicar('luz');
    },
    imagem() {
      for (const k of ['exposicao', 'saturacao', 'contraste', 'matiz', 'desfoque', 'vinheta', 'brilho'])
        S[k] = PADROES[k];
      aplicar('imagem');
    },
    palco() {
      Object.assign(S, { tema: PADROES.tema, reflexo: PADROES.reflexo,
        cones: PADROES.cones, particulas: PADROES.particulas, volume: PADROES.volume,
        lasers: PADROES.lasers, fumaca: PADROES.fumaca, plateia: PADROES.plateia, flash: PADROES.flash });
      aplicar('palco');
    },
  };

  /* ---------- abas / abrir / fechar ---------- */
  const botoesAba = [...document.querySelectorAll('#tabs button')];
  $('#tabs').setAttribute('role', 'tablist');
  botoesAba.forEach(b => {
    b.setAttribute('role', 'tab');
    b.innerHTML = icon(ROTULOS[b.dataset.tab][0]) + ROTULOS[b.dataset.tab][1];
    b.onclick = () => abrir(b.dataset.tab);
    b.onkeydown = e => {
      const i = ABAS.indexOf(b.dataset.tab);
      const alvo = e.key === 'ArrowRight' ? ABAS[(i + 1) % ABAS.length]
        : e.key === 'ArrowLeft' ? ABAS[(i + ABAS.length - 1) % ABAS.length]
        : e.key === 'Home' ? ABAS[0] : e.key === 'End' ? ABAS.at(-1) : null;
      if (alvo) { e.preventDefault(); abrir(alvo);
        botoesAba.find(x => x.dataset.tab === alvo)?.focus(); }
    };
  });
  function render(manterScroll = false) {
    const y = manterScroll ? corpo.scrollTop : (scrolls[aba] || 0);
    corpo.innerHTML = PAINEIS[aba]();
    LIGAR[aba]?.();
    corpo.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => {
      REDEFINIR[b.dataset.reset](); render(true);
      if (b.dataset.reset === 'camera') marcarFrente();
      salvar();
      toast('Redefinido');
    });
    corpo.scrollTop = y;
  }
  function abrir(tab = aba) {
    if (!ABAS.includes(tab)) tab = 'camera';
    if (aberto) scrolls[aba] = corpo.scrollTop;
    aba = tab; aberto = true;
    painel.classList.remove('hidden');
    btnPainel.classList.add('on');
    btnPainel.setAttribute('aria-expanded', 'true');
    botoesAba.forEach(b => {
      const on = b.dataset.tab === aba;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
    });
    render();
    salvar(false);
  }
  function fechar() {
    if (!aberto) return;
    scrolls[aba] = corpo.scrollTop;
    aberto = false;
    painel.classList.add('hidden');
    btnPainel.classList.remove('on');
    btnPainel.setAttribute('aria-expanded', 'false');
    if (painel.contains(document.activeElement)) btnPainel.focus();
    salvar(false);
  }
  btnPainel.setAttribute('aria-expanded', 'false');
  btnPainel.setAttribute('aria-controls', 'panel');
  btnPainel.onclick = () => aberto ? fechar() : abrir();
  $('#btn-close-panel').onclick = fechar;
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && aberto && !e.target.matches('input,select,textarea')) fechar();
  });
  // girar a câmera na mão invalida o chip de posição (antes o .on ficava mentindo)
  controls?.addEventListener('start', limparPresetCamera);

  function marcarFrente() {
    document.querySelectorAll('[data-preset]').forEach(b => {
      const on = b.dataset.preset === 'frente';
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
  }
  /* restaurar tudo: dois toques, sem modal */
  const btnResetTudo = $('#panel-reset-tudo');
  let confirmaTimer;
  btnResetTudo.onclick = () => {
    if (!btnResetTudo.classList.contains('confirma')) {
      btnResetTudo.classList.add('confirma');
      btnResetTudo.textContent = 'Toque de novo p/ restaurar tudo';
      confirmaTimer = setTimeout(() => {
        btnResetTudo.classList.remove('confirma');
        btnResetTudo.textContent = 'Restaurar padrões';
      }, 3000);
      return;
    }
    clearTimeout(confirmaTimer);
    btnResetTudo.classList.remove('confirma');
    btnResetTudo.textContent = 'Restaurar padrões';
    for (const g of ['camera', 'luz', 'imagem', 'palco']) REDEFINIR[g]();
    render(true); marcarFrente(); salvar();
    toast('Tudo voltou ao padrão');
  };

  /* ---------- bottom-sheet (só celular; arrasto só na alça p/ não
     brigar com scroll da aba nem com slider) ---------- */
  const ehCelular = () => matchMedia('(max-width:760px)').matches;
  function irParaSnap(novo) {
    snap = novo; painel.dataset.snap = snap;
    painel.style.height = '';
    alca.setAttribute('aria-expanded', snap === 'cheio');
    salvar(false);
  }
  let arrasto = null;
  alca.addEventListener('pointerdown', e => {
    if (!ehCelular()) return;
    arrasto = { y0: e.clientY, h0: painel.getBoundingClientRect().height,
      t0: performance.now(), y: e.clientY, t: performance.now(), v: 0 };
    alca.setPointerCapture(e.pointerId);
    painel.classList.add('arrastando');
  });
  alca.addEventListener('pointermove', e => {
    if (!arrasto) return;
    const agora = performance.now();
    if (agora > arrasto.t) arrasto.v = (e.clientY - arrasto.y) / (agora - arrasto.t);
    arrasto.y = e.clientY; arrasto.t = agora;
    const h = clamp(arrasto.h0 - (e.clientY - arrasto.y0),
      alturaSnap('espiada', innerHeight) - 60, alturaSnap('cheio', innerHeight));
    painel.style.height = h + 'px';
    painel.style.maxHeight = 'none';
  });
  const soltar = e => {
    if (!arrasto) return;
    const dy = e.clientY - arrasto.y0, dt = performance.now() - arrasto.t0;
    const h = painel.getBoundingClientRect().height, v = arrasto.v;
    painel.classList.remove('arrastando');
    painel.style.maxHeight = '';
    arrasto = null;
    if (Math.abs(dy) < 6 && dt < 300)   // toque na alça: alterna tamanho
      return irParaSnap(snap === 'cheio' ? 'metade' : snap === 'espiada' ? 'metade' : 'cheio');
    const destino = escolherSnap(h, v, innerHeight);
    if (destino === 'fechar') { painel.style.height = ''; snap = 'metade';
      painel.dataset.snap = snap; fechar(); }
    else irParaSnap(destino);
  };
  alca.addEventListener('pointerup', soltar);
  alca.addEventListener('pointercancel', soltar);

  return { abrir, fechar, alternar: () => aberto ? fechar() : abrir(),
    get aba() { return aba; }, get aberto() { return aberto; } };
}
