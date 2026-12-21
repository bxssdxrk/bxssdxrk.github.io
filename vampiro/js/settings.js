// Noite Eterna v20 — configurações (fonte única: opções + pausa).
// Persistidas em save.settings (localStorage). Defaults = comportamento
// atual do jogo, salvo auto-pausa (melhoria v20 pedida, ligada por padrão).
export const DEFAULT_SETTINGS = Object.freeze({
  music: 50,            // volume da música 0-100
  sfx: 80,              // volume dos efeitos 0-100
  muteAll: false,       // silencia tudo
  dmgnum: true,         // números de dano
  shakeIntensity: 100,  // tremida de tela 0-100 (legado: shake bool)
  fps: false,           // mostrar FPS
  zoom: 1,              // zoom manual 0.3-1.5
  dynamicZoom: true,    // zoom dinâmico
  joySize: 100,         // tamanho do joystick 80-140 (%)
  joyOpacity: 100,      // opacidade do joystick 30-100 (%)
  joyFixed: false,      // joystick fixo (false = flutuante)
  dashSize: 100,        // tamanho do botão de investida 80-140 (%)
  dashSide: 'right',    // lado do botão: 'left' | 'right'
  vibration: false,     // vibrar ao tomar dano / chefe
  effectsQuality: 'auto', // 'auto' | 'low' | 'high'
  autoPause: true,      // pausar ao trocar de app/aba
  playersPanelOpen: false, // painel de jogadores aberto por padrão (só coop; v21 fechado)
  comboMeter: true,     // medidor de combo no HUD
  moonIntensity: 100,   // intensidade do véu da Lua 0-100
  hitstop: true,        // micro-pausa ao derrubar elite/chefe
  doubleTapDash: true,  // duplo toque = investida
});

const num = (v, lo, hi, dflt) => Number.isFinite(+v) && v !== null && v !== ''
  ? Math.min(hi, Math.max(lo, +v)) : dflt;
const bool = (v, dflt) => typeof v === 'boolean' ? v : dflt;

// Sanitiza qualquer objeto (save antigo/corrompido) para o formato v20.
// Migra o legado `shake: boolean` para shakeIntensity.
export function sanitizeSettings(raw) {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const d = DEFAULT_SETTINGS;
  const shakeIntensity = r.shakeIntensity !== undefined
    ? num(r.shakeIntensity, 0, 100, d.shakeIntensity)
    : (r.shake === false ? 0 : d.shakeIntensity);
  return {
    music: num(r.music, 0, 100, d.music),
    sfx: num(r.sfx, 0, 100, d.sfx),
    muteAll: bool(r.muteAll, d.muteAll),
    dmgnum: bool(r.dmgnum, d.dmgnum),
    shakeIntensity,
    fps: bool(r.fps, d.fps),
    zoom: num(r.zoom, 0.3, 1.5, d.zoom),
    dynamicZoom: bool(r.dynamicZoom, d.dynamicZoom),
    joySize: num(r.joySize, 80, 140, d.joySize),
    joyOpacity: num(r.joyOpacity, 30, 100, d.joyOpacity),
    joyFixed: bool(r.joyFixed, d.joyFixed),
    dashSize: num(r.dashSize, 80, 140, d.dashSize),
    dashSide: r.dashSide === 'left' ? 'left' : 'right',
    vibration: bool(r.vibration, d.vibration),
    effectsQuality: ['auto', 'low', 'high'].includes(r.effectsQuality) ? r.effectsQuality : d.effectsQuality,
    autoPause: bool(r.autoPause, d.autoPause),
    playersPanelOpen: bool(r.playersPanelOpen, d.playersPanelOpen),
    comboMeter: bool(r.comboMeter, d.comboMeter),
    moonIntensity: num(r.moonIntensity, 0, 100, d.moonIntensity),
    hitstop: bool(r.hitstop, d.hitstop),
    doubleTapDash: bool(r.doubleTapDash, d.doubleTapDash),
  };
}

// Definições da UI (mesma lista renderiza em Opções e na Pausa).
// type: range | check | select. format: como mostrar o valor ao lado.
export const SETTINGS_DEFS = [
  { group: '🎵 Áudio' },
  { key: 'music', label: '🎵 Música', type: 'range', min: 0, max: 100, step: 1, format: v => `${Math.round(v)}%` },
  { key: 'sfx', label: '🔊 Efeitos sonoros', type: 'range', min: 0, max: 100, step: 1, format: v => `${Math.round(v)}%` },
  { key: 'muteAll', label: '🔇 Silenciar tudo', type: 'check' },
  { group: '🎮 Jogo e tela' },
  { key: 'dmgnum', label: '🔢 Números de dano', type: 'check' },
  { key: 'shakeIntensity', label: '📳 Tremida de tela', type: 'range', min: 0, max: 100, step: 5, format: v => `${Math.round(v)}%` },
  { key: 'hitstop', label: '⏸ Micro-pausa ao derrubar elite/chefe', type: 'check' },
  { key: 'comboMeter', label: '🔥 Medidor de combo', type: 'check' },
  { key: 'moonIntensity', label: '🌙 Véu da Lua (escuridão/cor)', type: 'range', min: 0, max: 100, step: 5, format: v => `${Math.round(v)}%` },
  { key: 'effectsQuality', label: '✨ Qualidade dos efeitos', type: 'select',
    options: [['auto', 'Automática'], ['low', 'Baixa (mais leve)'], ['high', 'Alta']] },
  { key: 'fps', label: '📊 Mostrar FPS', type: 'check' },
  { key: 'autoPause', label: '⏸ Pausar ao trocar de app/aba', type: 'check' },
  { key: 'playersPanelOpen', label: '👥 Painel de jogadores aberto', type: 'check' },
  { group: '🔍 Câmera' },
  { key: 'zoom', label: '🔍 Zoom manual', type: 'range', min: 30, max: 150, step: 5,
    toUi: v => Math.round(v * 100), fromUi: v => v / 100, format: v => `${Math.round(v * 100)}%` },
  { key: 'dynamicZoom', label: '🎥 Zoom dinâmico (afasta quando a tela lota)', type: 'check' },
  { group: '🕹 Controles touch' },
  { key: 'joySize', label: '🕹 Tamanho do joystick', type: 'range', min: 80, max: 140, step: 5, format: v => `${Math.round(v)}%` },
  { key: 'joyOpacity', label: '👻 Opacidade do joystick', type: 'range', min: 30, max: 100, step: 5, format: v => `${Math.round(v)}%` },
  { key: 'joyFixed', label: '📌 Joystick fixo (desligado = flutuante)', type: 'check' },
  { key: 'dashSize', label: '💨 Tamanho do botão de investida', type: 'range', min: 80, max: 140, step: 5, format: v => `${Math.round(v)}%` },
  { key: 'dashSide', label: '💨 Lado do botão de investida', type: 'select',
    options: [['right', 'Direita'], ['left', 'Esquerda']] },
  { key: 'doubleTapDash', label: '👆👆 Duplo toque = investida', type: 'check' },
  { key: 'vibration', label: '📳 Vibrar ao tomar dano / chefe', type: 'check' },
];
