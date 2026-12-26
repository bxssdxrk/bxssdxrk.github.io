// Noite Eterna — configurações (fonte única: opções + pausa).
// Persistidas em save.settings (localStorage). Uma tabela só: dela saem
// DEFAULT_SETTINGS, sanitizeSettings e SETTINGS_DEFS (UI).
// range: min/max = faixa salva; uiMin/uiMax/step/format/toUi/fromUi = UI.
const pct = v => `${Math.round(v)}%`;
const TABLE = [
  { group: '🎵 Áudio' },
  { key: 'music', label: '🎵 Música', type: 'range', def: 50, min: 0, max: 100, step: 1, format: pct },
  { key: 'sfx', label: '🔊 Efeitos sonoros', type: 'range', def: 80, min: 0, max: 100, step: 1, format: pct },
  { key: 'muteAll', label: '🔇 Silenciar tudo', type: 'check', def: false },
  { group: '🎮 Jogo e tela' },
  { key: 'dmgnum', label: '🔢 Números de dano', type: 'check', def: true },
  { key: 'shakeIntensity', label: '📳 Tremida de tela', type: 'range', def: 100, min: 0, max: 100, step: 5, format: pct },
  { key: 'hitstop', label: '⏸ Micro-pausa ao derrubar elite/chefe', type: 'check', def: true },
  { key: 'comboMeter', label: '🔥 Medidor de combo', type: 'check', def: true },
  { key: 'moonIntensity', label: '🌙 Véu da Lua (escuridão/cor)', type: 'range', def: 100, min: 0, max: 100, step: 5, format: pct },
  { key: 'effectsQuality', label: '✨ Qualidade dos efeitos', type: 'select', def: 'auto',
    options: [['auto', 'Automática'], ['low', 'Baixa (mais leve)'], ['high', 'Alta']] },
  { key: 'fps', label: '📊 Mostrar FPS', type: 'check', def: false },
  { key: 'autoPause', label: '⏸ Pausar ao trocar de app/aba', type: 'check', def: true },
  { key: 'playersPanelOpen', label: '👥 Painel de jogadores aberto', type: 'check', def: false },
  { group: '🔍 Câmera' },
  { key: 'zoom', label: '🔍 Zoom manual', type: 'range', def: 1, min: 0.3, max: 1.5,
    uiMin: 30, uiMax: 150, step: 5, toUi: v => Math.round(v * 100), fromUi: v => v / 100, format: v => pct(v * 100) },
  { key: 'dynamicZoom', label: '🎥 Zoom dinâmico (afasta quando a tela lota)', type: 'check', def: true },
  { group: '🕹 Controles touch' },
  { key: 'joySize', label: '🕹 Tamanho do joystick', type: 'range', def: 100, min: 80, max: 140, step: 5, format: pct },
  { key: 'joyOpacity', label: '👻 Opacidade do joystick', type: 'range', def: 100, min: 30, max: 100, step: 5, format: pct },
  { key: 'joyFixed', label: '📌 Joystick fixo (desligado = flutuante)', type: 'check', def: false },
  { key: 'dashSize', label: '💨 Tamanho do botão de investida', type: 'range', def: 100, min: 80, max: 140, step: 5, format: pct },
  { key: 'dashSide', label: '💨 Lado do botão de investida', type: 'select', def: 'right',
    options: [['right', 'Direita'], ['left', 'Esquerda']] },
  { key: 'doubleTapDash', label: '👆👆 Duplo toque = investida', type: 'check', def: true },
  { key: 'vibration', label: '📳 Vibrar ao tomar dano / chefe', type: 'check', def: false },
];
const FIELDS = TABLE.filter(d => d.key);

export const DEFAULT_SETTINGS = Object.freeze(
  Object.fromEntries(FIELDS.map(d => [d.key, d.def])));

// Definições da UI (mesma lista renderiza em Opções e na Pausa).
export const SETTINGS_DEFS = TABLE.map(d => d.group ? { group: d.group } : {
  key: d.key, label: d.label, type: d.type,
  ...(d.type === 'range' ? { min: d.uiMin ?? d.min, max: d.uiMax ?? d.max, step: d.step, format: d.format,
    ...(d.toUi ? { toUi: d.toUi, fromUi: d.fromUi } : {}) } : {}),
  ...(d.options ? { options: d.options } : {}),
});

const num = (v, lo, hi, dflt) => Number.isFinite(+v) && v !== null && v !== ''
  ? Math.min(hi, Math.max(lo, +v)) : dflt;

// Sanitiza qualquer objeto (save antigo/corrompido).
// Migra o legado `shake: boolean` para shakeIntensity.
export function sanitizeSettings(raw) {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const out = {};
  for (const d of FIELDS) {
    const v = r[d.key];
    out[d.key] = d.type === 'range' ? num(v, d.min, d.max, d.def)
      : d.type === 'check' ? (typeof v === 'boolean' ? v : d.def)
      : (d.options.some(([o]) => o === v) ? v : d.def);
  }
  if (r.shakeIntensity === undefined && r.shake === false) out.shakeIntensity = 0;
  return out;
}
