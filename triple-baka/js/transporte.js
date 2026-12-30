// G5-1 — Transporte/player UX (Modo Diretor). Substitui a fiação de transporte
// do app.js (ver g5-1-transporte.md p/ os trechos exatos a remover).
// Sem ícone novo/desenhado: reusa icon() do app (icons-d2). Sem relógio
// próprio de show: audio.currentTime continua o mestre; o rAF daqui só
// atualiza a barra (o loop() do app deixa de fazê-lo).
//
// Integração (coordenador):
//   import { criarTransporte } from './transporte.js';
//   const transporte = criarTransporte({ audio, buscar, icon, toast,
//     pronto: () => S.pronto,
//     aoEstado: ({ tocando, loop }) => { S.tocando = tocando; S.loop = loop !== 'off'; } });
//   // __tb: tocar: transporte.tocar, pausar: transporte.pausar
// Seções: tabela MEDIDA do G2-4 (180 BPM, offset 0,057, compasso 1,333s) —
// quando o módulo do G2 entrar no app, passar secoes dele e apagar esta cópia.

const BAR = 60 / 180 * 4, OFFSET = .085;
const tCompasso = bar => OFFSET + bar * BAR;
// [compasso, nome pt-BR, destaque] — energia/seções do g2-4-luzes.js
const SECOES_BRUTAS = [
  [0, 'Intro', 0], [4, 'Verso', 0], [12, 'Verso 2', 0], [37, 'Refrão', 1],
  [53, 'Respiro', 0], [54, 'Trecho rápido', 0], [69, 'Subida', 0],
  [78, 'Refrão', 1], [111, 'Respiro', 0], [112, 'Final', 1], [122, 'Fim', 0],
];
export const SECOES = SECOES_BRUTAS.map(([bar, nome, destaque], i, a) => ({
  nome, destaque: !!destaque, inicio: tCompasso(bar),
  fim: i + 1 < a.length ? tCompasso(a[i + 1][0]) : Infinity,
}));
export const secaoEm = (t, secoes = SECOES) =>
  secoes.reduce((atual, s) => t >= s.inicio ? s : atual, secoes[0]);
export const fmtTempo = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const MODOS_LOOP = ['off', 'tudo', 'secao'];
export const proximoLoop = modo => MODOS_LOOP[(MODOS_LOOP.indexOf(modo) + 1) % 3];
// gesto: terço esquerdo volta, direito avança, centro alterna play/pause
export const classificarToque = (x, largura) =>
  x < largura * .35 ? 'voltar' : x > largura * .65 ? 'avancar' : 'alternar';

const CSS = `
#transport .seek-wrap{position:relative;flex:1;display:flex;align-items:center}
#transport .seek-wrap #seek{flex:1;width:100%;height:44px} /* G5-5 */
#transport .seek-marcas{position:absolute;left:0;right:0;top:50%;height:7px;
  transform:translateY(-50%);pointer-events:none}
#transport .seek-marcas i{position:absolute;top:0;width:2px;height:7px;margin-left:-1px;
  background:rgba(255,255,255,.55);border-radius:1px}
#transport .seek-marcas i.destaque{height:11px;top:-2px;background:var(--yellow)}
#seek-bubble{position:absolute;bottom:42px;transform:translateX(-50%);white-space:nowrap;
  background:var(--glass2);border:1px solid var(--line);border-radius:99px;
  padding:5px 11px;font-size:12px;font-weight:700;pointer-events:none;
  font-variant-numeric:tabular-nums;box-shadow:0 8px 24px rgba(0,0,0,.5)}
#seek::-webkit-slider-thumb{width:22px;height:22px;margin-top:-7.5px}
#seek::-moz-range-thumb{width:22px;height:22px}
#btn-loop{position:relative}
#btn-loop .loop-badge{position:absolute;bottom:-2px;left:50%;transform:translateX(-50%);
  font-size:9px;font-weight:800;letter-spacing:.04em;color:var(--yellow);pointer-events:none}
#t-dur{background:none;color:inherit;font:inherit;cursor:pointer;padding:4px 2px}
#transport button:focus-visible,#transport select:focus-visible,#seek:focus-visible{
  outline:2px solid var(--yellow) /* anel do G5-5 */;outline-offset:2px}
#transport.carregando .tbtn,#transport.carregando #speed{opacity:.45}
#flash-gesto{position:fixed;z-index:24;left:50%;top:44%;transform:translate(-50%,-50%);
  display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;
  background:rgba(18,12,34,.55);border:1px solid var(--line);border-radius:50%;
  width:92px;height:92px;justify-content:center;font-size:12px;font-weight:800;
  opacity:0}
#flash-gesto .ic{width:34px;height:34px}
#flash-gesto.mostra{animation:flash-gesto .5s ease-out}
@keyframes flash-gesto{0%{opacity:0;transform:translate(-50%,-50%) scale(.8)}
  25%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) scale(1.12)}}
@media (prefers-reduced-motion:reduce){#flash-gesto.mostra{animation-duration:.01s}
  #btn-start{animation:none}}
@media (max-width:480px){
  /* linha atual estoura/espreme em 360-390px (ver .md): alvos de 46px
     (G5-5) e +-5s some no celular (fica seek, duplo toque +-10, setas) */
  #transport{padding:8px 8px 10px}
  #btn-row{gap:2px}
  .tbtn{width:46px;height:46px;flex:0 0 auto}
  .tbtn.main{width:56px;height:56px}
  #btn-m5,#btn-p5{display:none}
  #speed{padding:8px 2px;font-size:13px}
}`;

export function criarTransporte({ audio, buscar, icon, toast = () => {},
  pronto = () => true, aoEstado = () => {}, secoes = SECOES,
  duracao = 173.67, canvas = document.querySelector('#gl') }) {
  const $ = s => document.querySelector(s);
  const seek = $('#seek'), tCur = $('#t-cur'), btnPlay = $('#btn-play'),
    btnLoop = $('#btn-loop'), speed = $('#speed'), btnStart = $('#btn-start'),
    transporte = $('#transport');
  const estilo = document.createElement('style');
  estilo.textContent = CSS; estilo.dataset.g5 = 'transporte';
  document.head.append(estilo);

  /* --- barra: wrapper + marcadores de seção + bolha de tempo --- */
  const wrap = document.createElement('div'); wrap.className = 'seek-wrap';
  seek.replaceWith(wrap); wrap.append(seek);
  const marcas = document.createElement('div'); marcas.className = 'seek-marcas';
  marcas.setAttribute('aria-hidden', 'true');
  for (const s of secoes.slice(1)) {
    const i = document.createElement('i');
    i.style.left = (s.inicio / duracao * 100) + '%';
    if (s.destaque) i.className = 'destaque';
    i.title = `${s.nome} · ${fmtTempo(s.inicio)}`;
    marcas.append(i);
  }
  const bubble = document.createElement('div');
  bubble.id = 'seek-bubble'; bubble.className = 'hidden';
  wrap.append(marcas, bubble);
  seek.max = duracao; // fonte única: some o 173.67 duplicado do HTML
  // t-dur vira botão (alterna total / restante)
  const tDur = document.createElement('button');
  tDur.id = 't-dur'; tDur.title = 'Alternar tempo total / restante';
  $('#t-dur').replaceWith(tDur);
  let restante = false;
  tDur.onclick = () => { restante = !restante; pintar(audio.currentTime, true); };

  /* --- estado + persistência (velocidade/loop sobrevivem ao reload) --- */
  let loopModo = 'off', secaoLoop = null, buscando = false, ultimoCommit = 0;
  const salvo = (() => { try { return JSON.parse(localStorage.getItem('tb-transporte')) || {}; }
    catch { return {}; } })();
  const persistir = () => { try {
    localStorage.setItem('tb-transporte', JSON.stringify({ loopModo, rate: audio.playbackRate }));
  } catch { /* modo privado: segue sem persistir */ } };

  const flash = document.createElement('div'); flash.id = 'flash-gesto';
  flash.setAttribute('aria-hidden', 'true'); document.body.append(flash);
  function mostrarFlash(icone, rotulo = '') {
    flash.innerHTML = icon(icone) + (rotulo ? `<span>${rotulo}</span>` : '');
    flash.classList.remove('mostra'); void flash.offsetWidth; // reinicia animação
    flash.classList.add('mostra');
  }

  function estado() { aoEstado({ tocando: !audio.paused && !audio.ended, loop: loopModo }); }
  function pintar(t, forcar = false) {
    if (!buscando || forcar) {
      seek.value = t;
      seek.style.setProperty('--fill', (t / duracao * 100) + '%');
    }
    tCur.textContent = fmtTempo(t);
    tDur.textContent = restante ? '-' + fmtTempo(Math.max(0, duracao - t)) : fmtTempo(duracao);
    seek.setAttribute('aria-valuetext',
      `${fmtTempo(t)} de ${fmtTempo(duracao)}, ${secaoEm(t, secoes).nome}`);
  }
  function bolha(t, mostrar = true) {
    bubble.textContent = `${fmtTempo(t)} · ${secaoEm(t, secoes).nome}`;
    bubble.style.left = `clamp(52px, ${t / duracao * 100}%, calc(100% - 52px))`;
    bubble.classList.toggle('hidden', !mostrar);
  }

  /* --- play/pause/seek (corrige fim-de-faixa e play rejeitado) --- */
  function tocar() {
    if (!pronto()) { toast('Ainda carregando o palco…'); return; }
    if (audio.ended) buscar(0);
    // AbortError = pause interrompeu o play: não é erro p/ mostrar
    audio.play()?.catch(e => { if (e.name !== 'AbortError')
      toast('Não consegui tocar — toca de novo'); });
  }
  const pausar = () => audio.pause();
  const alternar = () => audio.paused || audio.ended ? tocar() : pausar();
  function buscarPara(t, rotuloFlash) {
    buscar(t); // clamp + currentTime + ultimoT=-1 ficam no app (pose)
    if (loopModo === 'secao') secaoLoop = secaoEm(audio.currentTime, secoes);
    pintar(audio.currentTime, true); sessaoMidia();
    if (rotuloFlash) mostrarFlash(
      rotuloFlash.startsWith('-') ? 'rewind-10-seconds-back-bold'
        : 'rewind-10-seconds-forward-bold', rotuloFlash);
  }
  audio.addEventListener('play', () => {
    btnPlay.innerHTML = icon('pause-bold');
    btnPlay.setAttribute('aria-label', 'Pausar');
    btnStart.classList.add('hidden'); estado(); sessaoMidia();
  });
  const aoParar = () => {
    btnPlay.innerHTML = icon('play-bold');
    btnPlay.setAttribute('aria-label', 'Tocar'); estado(); sessaoMidia();
  };
  audio.addEventListener('pause', aoParar);
  audio.addEventListener('ended', () => { // 'pause' não dispara no fim:
    aoParar();                            // sem isto ícone/S.tocando travam
    if (loopModo === 'off') {
      btnStart.innerHTML = icon('play-bold') + ' Assistir de novo';
      btnStart.classList.remove('hidden');
    }
  });
  audio.addEventListener('ratechange', sessaoMidia);

  /* --- botões --- */
  const rotulos = { 'btn-m10': 'Voltar 10 segundos', 'btn-m5': 'Voltar 5 segundos',
    'btn-p5': 'Avançar 5 segundos', 'btn-p10': 'Avançar 10 segundos' };
  for (const [id, rotulo] of Object.entries(rotulos))
    $('#' + id).setAttribute('aria-label', rotulo);
  $('#btn-m10').innerHTML = icon('rewind-10-seconds-back-bold');
  $('#btn-m5').innerHTML = icon('rewind-5-seconds-back-bold');
  $('#btn-p5').innerHTML = icon('rewind-5-seconds-forward-bold');
  $('#btn-p10').innerHTML = icon('rewind-10-seconds-forward-bold');
  btnPlay.innerHTML = icon('play-bold'); btnPlay.setAttribute('aria-label', 'Tocar');
  btnPlay.onclick = alternar;
  btnStart.onclick = tocar;
  $('#btn-m10').onclick = () => buscarPara(audio.currentTime - 10);
  $('#btn-m5').onclick = () => buscarPara(audio.currentTime - 5);
  $('#btn-p5').onclick = () => buscarPara(audio.currentTime + 5);
  $('#btn-p10').onclick = () => buscarPara(audio.currentTime + 10);

  /* --- loop: desligado -> tudo (audio.loop, sem buraco) -> seção atual --- */
  function definirLoop(modo, avisar = true) {
    loopModo = modo;
    audio.loop = modo === 'tudo';
    secaoLoop = modo === 'secao' ? secaoEm(audio.currentTime, secoes) : null;
    btnLoop.classList.toggle('on', modo !== 'off');
    btnLoop.setAttribute('aria-pressed', String(modo !== 'off'));
    btnLoop.setAttribute('aria-label', modo === 'off' ? 'Repetir: desligado'
      : modo === 'tudo' ? 'Repetir: música toda' : `Repetir: seção ${secaoLoop.nome}`);
    btnLoop.innerHTML = icon('repeat-bold') +
      (modo === 'secao' ? '<span class="loop-badge">seção</span>' : '');
    if (avisar) toast(modo === 'off' ? 'Repetição desligada'
      : modo === 'tudo' ? 'Repetir a música toda'
      : `Repetir a seção: ${secaoLoop.nome} (${fmtTempo(secaoLoop.inicio)}–${fmtTempo(Math.min(secaoLoop.fim, duracao))})`);
    persistir(); estado();
  }
  btnLoop.onclick = () => definirLoop(proximoLoop(loopModo));

  /* --- velocidade --- */
  function definirVelocidade(rate, avisar = true) {
    audio.preservesPitch = true;
    audio.playbackRate = rate;
    if ([...speed.options].some(o => +o.value === rate)) speed.value = String(rate);
    if (avisar) toast(`Velocidade ${String(rate).replace('.', ',')}×`);
    persistir();
  }
  speed.onchange = () => definirVelocidade(parseFloat(speed.value));
  if (salvo.rate) definirVelocidade(salvo.rate, false);
  definirLoop(MODOS_LOOP.includes(salvo.loopModo) ? salvo.loopModo : 'off', false);

  /* --- seek: prévia imediata, commit com throttle (pose é cara) --- */
  seek.addEventListener('input', () => {
    buscando = true;
    const t = parseFloat(seek.value);
    pintar(t, true); bolha(t);
    const agora = performance.now();
    if (agora - ultimoCommit > 80) { ultimoCommit = agora; buscar(t); }
  });
  const fimSeek = () => {
    if (!buscando) return;
    buscando = false; bolha(0, false);
    buscarPara(parseFloat(seek.value));
  };
  seek.addEventListener('change', fimSeek);
  seek.addEventListener('pointerup', fimSeek);
  seek.addEventListener('pointercancel', fimSeek); // sem isto buscando trava
  seek.addEventListener('blur', fimSeek);
  // hover no desktop mostra onde vai cair (sem arrastar)
  seek.addEventListener('pointermove', e => {
    if (buscando || e.pointerType !== 'mouse') return;
    const r = seek.getBoundingClientRect();
    bolha(Math.min(duracao, Math.max(0, (e.clientX - r.left) / r.width * duracao)));
  });
  seek.addEventListener('pointerleave', () => { if (!buscando) bolha(0, false); });

  /* --- gestos no palco: duplo toque (toque simples é da câmera) --- */
  let toque = null, ultimoToque = null;
  canvas?.addEventListener('pointerdown', e => {
    toque = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  }, { passive: true });
  canvas?.addEventListener('pointerup', e => {
    if (!toque || !e.isPrimary) return;
    const dt = performance.now() - toque.t,
      dist = Math.hypot(e.clientX - toque.x, e.clientY - toque.y);
    toque = null;
    if (dt > 260 || dist > 12) { ultimoToque = null; return; } // foi arrasto
    const agora = performance.now();
    if (ultimoToque && agora - ultimoToque.t < 320 &&
        Math.hypot(e.clientX - ultimoToque.x, e.clientY - ultimoToque.y) < 64) {
      ultimoToque = null;
      const acao = classificarToque(e.clientX, innerWidth);
      if (acao === 'voltar') buscarPara(audio.currentTime - 10, '-10s');
      else if (acao === 'avancar') buscarPara(audio.currentTime + 10, '+10s');
      else { alternar(); mostrarFlash(audio.paused ? 'pause-bold' : 'play-bold'); }
    } else ultimoToque = { x: e.clientX, y: e.clientY, t: agora };
  }, { passive: true });
  canvas?.addEventListener('pointercancel', () => { toque = ultimoToque = null; },
    { passive: true });

  /* --- teclado (espaço com foco em botão é nativo: não duplicar) --- */
  addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const alvo = e.target;
    if (alvo.matches?.('select,textarea,[contenteditable]')) return;
    if (alvo.matches?.('input') && alvo !== seek) return;
    const passo = e.shiftKey ? 10 : 5;
    if (e.code === 'Space' && !alvo.matches?.('button')) {
      e.preventDefault(); alternar();
      mostrarFlash(audio.paused ? 'pause-bold' : 'play-bold');
    } else if (e.key === 'ArrowLeft') { e.preventDefault(); buscarPara(audio.currentTime - passo); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); buscarPara(audio.currentTime + passo); }
    else if (e.key === 'l' || e.key === 'L') definirLoop(proximoLoop(loopModo));
    else if (e.key === 'm' || e.key === 'M') {
      audio.muted = !audio.muted; toast(audio.muted ? 'Som desligado' : 'Som ligado');
    } else if (e.key === ',' || e.key === '.') { // quadro a quadro (diretor)
      pausar(); buscarPara(audio.currentTime + (e.key === '.' ? 1 : -1) / 30);
    } else if (e.key === '<' || e.key === '>') {
      const taxas = [...speed.options].map(o => +o.value);
      const i = taxas.indexOf(audio.playbackRate);
      const j = Math.min(taxas.length - 1, Math.max(0, i + (e.key === '>' ? 1 : -1)));
      if (taxas[j] !== audio.playbackRate) definirVelocidade(taxas[j]);
    } else if (e.key === '0' || e.key === 'Home') buscarPara(0);
    else if (e.key === 'End') buscarPara(duracao - .1);
  });

  /* --- Media Session: fone/tela de bloqueio do Android --- */
  function sessaoMidia() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
      navigator.mediaSession.setPositionState?.({
        duration: audio.duration || duracao, position: Math.min(audio.currentTime, duracao),
        playbackRate: audio.playbackRate });
    } catch { /* posição fora da duração real: ignora */ }
  }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'Triple Baka', artist: 'Miku × Teto × Neru — Modo Diretor' });
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', tocar); ms.setActionHandler('pause', pausar);
    ms.setActionHandler('seekbackward', d => buscarPara(audio.currentTime - (d.seekOffset || 10)));
    ms.setActionHandler('seekforward', d => buscarPara(audio.currentTime + (d.seekOffset || 10)));
    ms.setActionHandler('seekto', d => d.seekTime != null && buscarPara(d.seekTime));
    ms.setActionHandler('stop', () => { pausar(); buscarPara(0); });
  }
  $('#toast')?.setAttribute('aria-live', 'polite');

  /* --- encolhe pra bolinha: 5s sem mouse sobre a barra OU 15s inativo;
     hover na bolinha (desktop) ou toque/clique nela reabre --- */
  const bolinha = document.createElement('button');
  bolinha.id = 'transport-bolinha'; bolinha.type = 'button';
  bolinha.title = 'Mostrar controles';
  bolinha.setAttribute('aria-label', 'Mostrar controles');
  bolinha.setAttribute('aria-controls', 'transport');
  bolinha.setAttribute('aria-expanded', 'true');
  bolinha.innerHTML = icon('tuning-2-bold');
  document.body.append(bolinha);
  let encolhido = false, sobreBarra = false, tHover = 0, tInativo = 0, tAnim = 0;
  const comHover = matchMedia('(hover:hover) and (pointer:fine)');
  const painel = $('#panel');
  const bloqueado = () => buscando || transporte.matches(':hover') ||
    (painel && !painel.classList.contains('hidden')) ||
    transporte.contains(document.activeElement) || !pronto() ||
    !btnStart.classList.contains('hidden'); // carregando/antes de começar/fim: à vista
  function agendar() {
    clearTimeout(tHover); clearTimeout(tInativo);
    if (encolhido) return;
    if (comHover.matches && !sobreBarra) tHover = setTimeout(encolher, 5000);
    tInativo = setTimeout(encolher, 15000);
  }
  function animando() {
    transporte.classList.add('animando'); // overflow hidden só na transição (bolha do seek vaza)
    clearTimeout(tAnim);
    tAnim = setTimeout(() => transporte.classList.remove('animando'), 500);
  }
  function encolher() {
    if (encolhido) return;
    if (bloqueado()) { // arrastando/painel/foco/hover: tenta de novo já já
      clearTimeout(tHover); clearTimeout(tInativo);
      tInativo = setTimeout(encolher, 1000); return;
    }
    encolhido = true;
    transporte.classList.add('encolhido'); animando();
    transporte.inert = true; // fora de clique/tab enquanto é bolinha
    bolinha.classList.add('mostra');
    bolinha.setAttribute('aria-expanded', 'false');
  }
  function expandir() {
    if (!encolhido) { agendar(); return; }
    const focoNaBolinha = document.activeElement === bolinha;
    encolhido = false;
    transporte.classList.remove('encolhido'); animando();
    transporte.inert = false;
    bolinha.classList.remove('mostra');
    bolinha.setAttribute('aria-expanded', 'true');
    if (focoNaBolinha) btnPlay.focus({ preventScroll: true }); // teclado não perde o foco
    agendar();
  }
  transporte.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') { sobreBarra = true; agendar(); }
  });
  transporte.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') { sobreBarra = false; agendar(); }
  });
  transporte.addEventListener('focusin', expandir); // foco/teclado reabre e segura
  transporte.addEventListener('focusout', () => setTimeout(agendar, 0));
  bolinha.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') { sobreBarra = true; expandir(); }
  });
  bolinha.addEventListener('click', e => {
    if (e.pointerType === 'touch') sobreBarra = true; // toque: vale os 15s, não os 5s
    expandir();
  });
  // interagir em qualquer lugar reseta os timers (o de 5s volta a contar daqui)
  for (const ev of ['pointerdown', 'pointerup', 'keydown', 'wheel', 'touchstart'])
    addEventListener(ev, e => {
      if (e.pointerType === 'touch') sobreBarra = true;
      if (!encolhido) agendar();
    }, { passive: true });
  addEventListener('pointermove', e => {
    if (encolhido || e.pointerType !== 'mouse') return;
    const dentro = transporte.contains(e.target);
    if (dentro !== sobreBarra) { sobreBarra = dentro; agendar(); return; }
    // mouse mexendo fora da barra = ativo (15s), mas os 5s sem hover correm
    clearTimeout(tInativo); tInativo = setTimeout(encolher, 15000);
  }, { passive: true });
  if (painel) new MutationObserver(agendar)
    .observe(painel, { attributes: true, attributeFilter: ['class'] });
  agendar();

  /* --- rAF da barra + wrap do loop de seção --- */
  let raf = 0, ultimoPintado = -1;
  (function quadro() {
    raf = requestAnimationFrame(quadro);
    transporte.classList.toggle('carregando', !pronto());
    if (!buscando && Math.abs(audio.currentTime - ultimoPintado) > .01) {
      ultimoPintado = audio.currentTime; pintar(audio.currentTime);
    }
    if (loopModo === 'secao' && secaoLoop && !audio.paused &&
        audio.currentTime >= Math.min(secaoLoop.fim, duracao) - .03)
      buscar(secaoLoop.inicio);
  })();
  pintar(0, true); estado();

  return { tocar, pausar, alternar, buscarPara, definirLoop, definirVelocidade,
    get loopModo() { return loopModo; },
    destroy() { cancelAnimationFrame(raf); flash.remove(); bolinha.remove();
      clearTimeout(tHover); clearTimeout(tInativo); clearTimeout(tAnim); } };
}
