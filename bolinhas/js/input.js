// input.js — toque/mouse/teclado unificados (Android + PC), zero dependências.
//
// Contrato (ver docs/controls.md):
//   const unbind = bindInput(arenaEl, {
//     onTap(detail),          // toque/clique curto na arena -> mostrar HUD
//     onKey(action, event),   // 'pause' | 'speed-1'|'speed-2'|'speed-3' |
//                             // 'speed-up'|'speed-down' | 'menu' |
//                             // 'fullscreen' | 'mute'
//     onSwipe(detail),        // opcional; sem ele, swipe vira speed-up/down via onKey
//   });
//   unbind();                 // remove todos os listeners
//
// Este módulo NÃO muda estado do jogo: só traduz gestos/teclas em ações.
// Quem integra decide o que 'fullscreen'/'mute'/etc. fazem (há helpers abaixo).
// Gestos que começam num botão/link/campo são ignorados por completo:
// nenhum preventDefault, nenhum callback — o botão funciona normalmente.

const INTERACTIVE =
  'button, a, input, select, textarea, label, summary, ' +
  '[role="button"], [role="slider"], [role="switch"], [contenteditable], ' +
  '[data-no-input]';

function isInteractive(target) {
  return !!(target && typeof target.closest === 'function' && target.closest(INTERACTIVE));
}

function isTyping(target) {
  if (!target) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
    target.isContentEditable === true
  );
}

// Tecla -> ação. e.code (posição física) p/ letras; e.key p/ dígitos/símbolos.
function actionForKey(e) {
  switch (e.code) {
    case 'Space': return 'pause';
    case 'KeyP': return 'pause';
    case 'Escape': return 'menu';
    case 'KeyF': return 'fullscreen';
    case 'KeyM': return 'mute';
    case 'Digit1': case 'Numpad1': return 'speed-1';
    case 'Digit2': case 'Numpad2': return 'speed-2';
    case 'Digit3': case 'Numpad3': return 'speed-3';
    case 'ArrowRight': case 'ArrowUp': return 'speed-up';
    case 'ArrowLeft': case 'ArrowDown': return 'speed-down';
    case 'Equal': case 'NumpadAdd': return 'speed-up';
    case 'Minus': case 'NumpadSubtract': return 'speed-down';
    default: return null;
  }
}

/**
 * Liga gestos em `el` (a arena/canvas, não a raiz dos menus) e teclado na janela.
 * Opções: { onTap, onKey, onSwipe, keyboard=true,
 *           tapMaxMs=350, tapMaxMove=12, swipeMin=48, swipeMaxMs=600 }
 * Retorna unbind() (com .destroy como alias).
 */
export function bindInput(el, opts = {}) {
  const {
    onTap, onKey, onSwipe,
    keyboard = true,
    tapMaxMs = 350,
    tapMaxMove = 12,   // px: acima disso não é tap
    swipeMin = 48,     // px: deslocamento mínimo do swipe
    swipeMaxMs = 600,  // swipe é gesto rápido; arrastar devagar não conta
  } = opts;

  if (!el || typeof el.addEventListener !== 'function') {
    throw new TypeError('bindInput: el precisa ser um elemento');
  }

  // Sem isto o navegador rouba o gesto (scroll/pull-to-refresh/zoom) e
  // dispara pointercancel no meio do swipe. Restaurado no unbind.
  const prevTouchAction = el.style ? el.style.touchAction : undefined;
  if (el.style) el.style.touchAction = 'none';

  let active = null; // { id, x0, y0, t0, pointerType }

  function detail(e, extra) {
    const r = typeof el.getBoundingClientRect === 'function'
      ? el.getBoundingClientRect() : { left: 0, top: 0, width: 1, height: 1 };
    return {
      // Normalizado 0..1 dentro da arena (útil p/ vertical 9:16 e resize).
      x: r.width ? (e.clientX - r.left) / r.width : 0,
      y: r.height ? (e.clientY - r.top) / r.height : 0,
      clientX: e.clientX,
      clientY: e.clientY,
      pointerType: e.pointerType || 'mouse',
      originalEvent: e,
      ...extra,
    };
  }

  function onPointerDown(e) {
    if (isInteractive(e.target)) return;      // botão: não interfere
    if (e.button !== undefined && e.button !== 0) return; // só botão principal
    if (active) { active = null; return; }    // 2º dedo: cancela (pinça não é gesto nosso)
    active = {
      id: e.pointerId, x0: e.clientX, y0: e.clientY,
      t0: e.timeStamp || performance.now(), pointerType: e.pointerType,
    };
  }

  function onPointerUp(e) {
    if (!active || e.pointerId !== active.id) return;
    const dx = e.clientX - active.x0;
    const dy = e.clientY - active.y0;
    const dt = (e.timeStamp || performance.now()) - active.t0;
    active = null;
    if (isInteractive(e.target)) return; // soltou em cima de botão: é do botão

    const dist = Math.hypot(dx, dy);
    if (dist <= tapMaxMove && dt <= tapMaxMs) {
      if (onTap) onTap(detail(e, { durationMs: dt }));
      return;
    }
    if (dist >= swipeMin && dt <= swipeMaxMs) {
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const direction = horizontal
        ? (dx > 0 ? 'right' : 'left')
        : (dy > 0 ? 'down' : 'up');
      // Direita/cima = mais rápido; esquerda/baixo = mais devagar.
      const faster = direction === 'right' || direction === 'up';
      if (onSwipe) {
        onSwipe(detail(e, { direction, dx, dy, durationMs: dt, faster }));
      } else if (onKey) {
        onKey(faster ? 'speed-up' : 'speed-down', e);
      }
    }
    // Nem tap nem swipe (arrasto longo/devagar): silêncio, de propósito.
  }

  function onPointerCancel() { active = null; }

  function onKeyDown(e) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTyping(e.target)) return; // digitando em campo: tecla é do campo
    const action = actionForKey(e);
    if (!action) return;
    // Espaço com botão focado é o clique nativo dele; não pausar junto.
    if (action === 'pause' && e.code === 'Space' && isInteractive(e.target)) return;
    // Só previne o que tem efeito colateral no navegador (scroll do espaço/setas).
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (onKey) onKey(action, e);
  }

  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerCancel);
  const keyTarget = keyboard && typeof window !== 'undefined' ? window : null;
  if (keyTarget) keyTarget.addEventListener('keydown', onKeyDown);

  function unbind() {
    el.removeEventListener('pointerdown', onPointerDown);
    el.removeEventListener('pointerup', onPointerUp);
    el.removeEventListener('pointercancel', onPointerCancel);
    if (keyTarget) keyTarget.removeEventListener('keydown', onKeyDown);
    if (el.style) el.style.touchAction = prevTouchAction || '';
    active = null;
  }
  unbind.destroy = unbind;
  return unbind;
}

// ---------------------------------------------------------------- fullscreen

export function isFullscreen() {
  if (typeof document === 'undefined') return false;
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

/**
 * Alterna tela cheia de `el` (default: documento inteiro).
 * Precisa vir de gesto do usuário (tap/tecla F servem).
 * Resolve true se ficou em tela cheia, false se saiu ou se não deu
 * (ex.: iPhone Safari não tem fullscreen de elemento) — nunca rejeita.
 */
export async function toggleFullscreen(el) {
  if (typeof document === 'undefined') return false;
  try {
    if (isFullscreen()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) await exit.call(document);
      return false;
    }
    const target = el || document.documentElement;
    const request = target.requestFullscreen || target.webkitRequestFullscreen;
    if (!request) return false;
    try {
      // navigationUI:'hide' some com a barra no Android; nem todo
      // navegador aceita opções, daí o fallback sem argumento.
      await request.call(target, { navigationUI: 'hide' });
    } catch {
      await request.call(target);
    }
    return isFullscreen();
  } catch {
    return isFullscreen();
  }
}

// ----------------------------------------------------------------- wake lock
// Segura a tela acesa durante a corrida (Android apaga sozinho e a live cai).
// O navegador solta o lock ao esconder a aba; reacquirimos ao voltar,
// enquanto ninguém chamar releaseWakeLock().

let wakeSentinel = null;
let wakeWanted = false;
let wakeListening = false;

async function acquireWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock) return null;
  if (wakeSentinel) return wakeSentinel;
  try {
    wakeSentinel = await navigator.wakeLock.request('screen');
    wakeSentinel.addEventListener('release', () => { wakeSentinel = null; });
    return wakeSentinel;
  } catch {
    wakeSentinel = null; // sem permissão/aba oculta: segue sem lock
    return null;
  }
}

/** Pede wake lock. Resolve o sentinel ou null (sem suporte/negado). Nunca rejeita. */
export async function requestWakeLock() {
  wakeWanted = true;
  if (!wakeListening && typeof document !== 'undefined') {
    wakeListening = true;
    document.addEventListener('visibilitychange', () => {
      if (wakeWanted && document.visibilityState === 'visible') acquireWakeLock();
    });
  }
  return acquireWakeLock();
}

/** Solta o wake lock e para de reacquirir. Nunca rejeita. */
export async function releaseWakeLock() {
  wakeWanted = false;
  const sentinel = wakeSentinel;
  wakeSentinel = null;
  try { if (sentinel) await sentinel.release(); } catch { /* já solto */ }
}

export function isWakeLockActive() {
  return !!wakeSentinel;
}
