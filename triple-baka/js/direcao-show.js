// S3 — Direção do show / depoluição (rodada 2). Dono único da pergunta
// "quanto de cada efeito, agora?" — os módulos de efeito só executam.
//
// Problema que resolve (feedback bx): tudo ligado o tempo todo, dirigido por
// BPM — lasers ≥0,16 sempre, pirotecnia a cada 8 beats, confete contínuo,
// fumaça a cada compasso. Aqui: PICOS DE INTERESSE mandam (js/musica.js,
// interface do BOARD-rodada2), vale é calmo de verdade, e efeito de evento
// (fogos/confete/CO2) é raro por construção: limiar alto + cooldown longo +
// seção certa. Menos é mais: no máximo UM protagonista forte por vez — a
// tabela já nasce assim (refrão: lasers+holofotes; LED e fumaça recuam).
//
// Calibrado na timeline real (S1/S2, 61 eventos): pico solto tem força
// 0,58–0,79 e drop 0,85–0,98; drops fora do refrão em 3,09/5,42/72,09
// (entrada forte = CO2/laser, NUNCA fogos/confete — gate por intensidade
// ≥0,75, porque na fronteira a seção do frame anterior ainda é a velha:
// drop de refrão em 48,42 chega com secaoAtual='build'). 'outro' real tem
// intensidade 0,70 (nível de verso); o vale final é 'fade' (secaoNome).
//
// Integração (coordenador, app.js):
//   import { estadoMusica, criarDiretor } from './musica.js';
//   import { criarDirecao } from './direcao-show.js';
//   const direcao = criarDirecao();
//   const diretor = criarDiretor({ aoEvento: ev => direcao.aoEvento(ev) });
//   // no loop(): diretor.atualizar(t);
//   //            const d = direcao.atualizar(t, estadoMusica(t));
//   //   lasers.setIntensidade?.(d.lasers.intensidade, d.lasers.indice) etc.
//   //   if (d.fogos.disparar) fogos.disparar(d.fogos.forca, d.fogos.indice);
// aoEvento() também DEVOLVE a decisão de disparo — use UM caminho só
// (retorno OU flags do atualizar), senão dispara dobrado.
// `padrao` é nome canônico daqui; `indice` é a posição no pool do clima,
// p/ E1/E2/E3/L1 mapearem p/ os padrões deles (indice % totalDeles).
// Sem THREE, sem import: função pura de (t, estado) + memória de cooldown/
// padrão. Seek (dt<0 ou >0,5s) encaixa no alvo e limpa disparo pendente.

const clamp01 = v => Math.min(1, Math.max(0, v ?? 0));

// Seções de musica.js (BOARD) + aliases dos módulos atuais (luzes.js).
const ALIAS = { verso2: 'verso', respiro: 'break', rapido: 'refrao',
  subida: 'build', final: 'refrao', fim: 'outro', silencio: 'break' };
const normalizar = s => ALIAS[String(s ?? '').normalize('NFD')
  .replace(/[̀-ͯ]/g, '').toLowerCase()] ??
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// MAPA seção → intensidade-base 0..1 por efeito contínuo. É A depoluição:
// vale (intro/break/fade) fica ≤0,15 em quase tudo; verso tem UM
// protagonista (holofotes) e lasers de fundo; refrão libera lasers+
// holofotes e RECUa LED/fumaça p/ não somar tudo; drop é o único 1,0.
// plateia nunca zera (bastões acesos no escuro são o vale bonito).
export const MAPA = {
  intro:  { lasers: .06, holofotes: .18, fumaca: .20, led: .30, plateia: .25 },
  verso:  { lasers: .16, holofotes: .55, fumaca: .25, led: .45, plateia: .45 },
  build:  { lasers: .38, holofotes: .65, fumaca: .35, led: .50, plateia: .65 },
  refrao: { lasers: .72, holofotes: .80, fumaca: .30, led: .50, plateia: .90 },
  drop:   { lasers: 1.0, holofotes: 1.0, fumaca: .45, led: .60, plateia: 1.0 },
  break:  { lasers: .02, holofotes: .10, fumaca: .15, led: .22, plateia: .18 },
  outro:  { lasers: .22, holofotes: .50, fumaca: .25, led: .45, plateia: .50 }, // intensidade real 0,70 = verso
  fade:   { lasers: .02, holofotes: .10, fumaca: .15, led: .22, plateia: .18 },
};
// Quanto o envelope do pico (estado.pico) levanta cada efeito acima da base.
// LED quase não sobe (painel não pode virar strobe); lasers/holofotes são
// quem "bate" no pico. Multiplicado pela base: em vale, pico não acende nada.
const ACENTO_PICO = { lasers: .45, holofotes: .35, fumaca: .10, led: .12, plateia: .25 };

// Clima da seção → pool de padrões. Rotação em frase/drop/troca de seção,
// nunca repete o atual, permanência mínima de 4s (drop fura a regra).
export const PADROES = {
  lasers: {
    calmo: ['leque-lento', 'horizonte', 'respiro'],
    medio: ['varredura', 'ondas', 'tunel', 'cruzado-lento'],
    forte: ['cruzado', 'grade', 'explosao', 'varredura-rapida', 'x'],
  },
  holofotes: { // nomes que luzes.js já conhece onde dá
    calmo: ['lento', 'wash'],
    medio: ['perseguicao', 'pares', 'varredura'],
    forte: ['cruzado', 'perseguicao-rapida', 'pares-rapido'],
  },
  led: {
    calmo: ['respiro', 'texto'],
    medio: ['eq-suave', 'ondas'],
    forte: ['eq', 'aneis', 'matriz'],
  },
  fumaca: { calmo: ['ambiente'], medio: ['jorro-alternado', 'ambiente'],
    forte: ['jorro-sincrono', 'jorro-alternado', 'parede'] },
  fogos: { calmo: [], medio: ['leque'],
    forte: ['esfera', 'leque', 'cascata', 'salva'] },
  confete: { calmo: [], medio: ['chuva'],
    forte: ['chuva', 'canhoes-laterais', 'explosao-central'] },
};
const CLIMA = { intro: 'calmo', break: 'calmo', fade: 'calmo', outro: 'medio',
  verso: 'medio', build: 'medio', refrao: 'forte', drop: 'forte' };
const EFEITOS_CONTINUOS = ['lasers', 'holofotes', 'fumaca', 'led'];

// Regras de disparo (evento). Raro de propósito — ver cabeçalho.
// Fogos limiar 0,66 (rodada 4: com 0,75 eram só 3 disparos/música — os
// drops de refrão — e bx não via nenhum; picos de refrão reais vão
// 0,51–0,69, então 0,66 = terço superior do refrão, cooldown 12s segura
// em 6 disparos/música: 3 drops + 3 picos, nenhum fora de refrão pelo
// gate intensidade≥0,75 no aoEvento). Confete segue só drop. CO2: pico
// forte (≥0,70, terço superior) + cooldown 6s — com 0,65/4s eram 27
// jorros na música, metrônomo disfarçado.
const REGRAS = {
  fogos:   { limiar: .66, cooldown: 12, cooldownDrop: 0, secoes: ['refrao'] },
  confete: { limiar: .80, cooldown: 25, cooldownDrop: 0, secoes: ['refrao'] },
  fumaca:  { limiar: .70, cooldown: 6,  cooldownDrop: 3, secoes: ['verso', 'build', 'refrao', 'outro'] },
};
const GATE_REFRAO = .75; // intensidade mínima p/ fogos/confete (drops reais: 0,79–0,97; fora: 0,44–0,69)

export function criarDirecao() {
  let ultimoT = null, secaoAtual = null, ultimaTrocaPadrao = -99, sorteio = 7;
  let ultimaIntensidade = 0; // do último atualizar; gateia disparo na fronteira de seção
  const ultimoDisparo = { fogos: -99, confete: -99, fumaca: -99 };
  const pendente = { fogos: null, confete: null, fumaca: null }; // {forca} p/ 1 frame
  const atual = {};   // efeito → {padrao, indice}
  const nivel = {};   // efeito contínuo → intensidade suavizada
  for (const e of [...EFEITOS_CONTINUOS, 'fogos', 'confete']) atual[e] = { padrao: null, indice: 0 };
  for (const e of EFEITOS_CONTINUOS) nivel[e] = 0;
  let energiaPlateia = 0;

  // Escolhe padrão do pool do clima, nunca o atual (se pool > 1).
  function escolher(efeito, clima) {
    const pool = PADROES[efeito][clima];
    if (!pool.length) return atual[efeito];
    sorteio = (sorteio * 16807) % 2147483647; // determinístico: mesmo show a cada load
    let i = sorteio % pool.length;
    if (pool.length > 1 && pool[i] === atual[efeito].padrao) i = (i + 1) % pool.length;
    return atual[efeito] = { padrao: pool[i], indice: i };
  }
  let frases = 0;
  function rotacionar(clima, t, forcar = false) {
    if (!forcar && t - ultimaTrocaPadrao < 4) return false;
    ultimaTrocaPadrao = t;
    // frase alterna metades (tudo trocando junto = reset visual a cada frase);
    // troca de seção/drop (forcar) renova todos
    const metade = frases++ % 2 ? ['holofotes', 'fumaca'] : ['lasers', 'led'];
    for (const e of forcar ? EFEITOS_CONTINUOS : metade) escolher(e, clima);
    return true;
  }

  // Evento de musica.js: {t, tipo:'pico'|'drop'|'build'|'break'|'frase'|'silencio', forca}
  // Decide disparo + rotação. Seção vem do último atualizar (evento não a traz).
  function aoEvento(ev) {
    const decisao = { fogos: { disparar: false, forca: 0 },
      confete: { disparar: false, forca: 0 }, fumaca: { disparar: false, forca: 0 },
      trocouPadrao: false };
    if (!ev || typeof ev.t !== 'number') return decisao;
    const clima = CLIMA[secaoAtual] ?? 'medio';
    if (ev.tipo === 'frase') decisao.trocouPadrao = rotacionar(clima, ev.t);
    if (ev.tipo === 'drop') // drop de entrada (3,09) não é clima forte
      decisao.trocouPadrao = rotacionar(ultimaIntensidade >= GATE_REFRAO ? 'forte' : 'medio', ev.t, true);
    if (ev.tipo !== 'pico' && ev.tipo !== 'drop') return decisao;

    const forca = clamp01(ev.forca);
    const forcaEfetiva = ev.tipo === 'drop' ? Math.max(forca, .95) : forca;
    for (const efeito of ['fogos', 'confete', 'fumaca']) {
      const r = REGRAS[efeito];
      // fogos/confete: só refrão de verdade — intensidade manda, não o
      // rótulo do frame anterior (drop 48,42 chega vindo do build).
      // CO2: drop sempre pode (entrada forte), pico precisa de seção viva.
      const secaoOk = efeito === 'fumaca'
        ? ev.tipo === 'drop' || r.secoes.includes(secaoAtual)
        : ultimaIntensidade >= GATE_REFRAO &&
          (ev.tipo === 'drop' || r.secoes.includes(secaoAtual));
      if ((ev.tipo !== 'drop' && forca < r.limiar) || !secaoOk) continue;
      if (ev.t - ultimoDisparo[efeito] < (ev.tipo === 'drop' ? r.cooldownDrop : r.cooldown)) continue;
      // confete só junto de fogos em pico quase máximo; sozinho vira poluição
      if (efeito === 'confete' && !decisao.fogos.disparar && forcaEfetiva < .97) continue;
      ultimoDisparo[efeito] = ev.t;
      pendente[efeito] = { forca, ...escolher(efeito, 'forte') };
      decisao[efeito] = { disparar: true, ...pendente[efeito] };
    }
    return decisao;
  }

  function atualizar(t, estado = {}) {
    const intensidade = clamp01(estado.intensidade ?? estado.energiaSuave ?? estado.energia);
    ultimaIntensidade = intensidade;
    // 'fade' é o vale final mas compartilha tipo 'outro' (nível de verso)
    let secao = estado.secaoNome === 'fade' ? 'fade' : normalizar(estado.secao);
    if (!MAPA[secao]) // seção desconhecida/ausente: deriva da intensidade
      secao = intensidade >= .8 ? 'refrao' : intensidade >= .55 ? 'build'
        : intensidade >= .3 ? 'verso' : 'break';
    const energiaSuave = clamp01(estado.energiaSuave ?? estado.energia ?? intensidade);
    const pico = clamp01(estado.pico);
    const clima = CLIMA[secao];

    const dt = ultimoT === null ? 0 : t - ultimoT;
    const seek = dt < 0 || dt > .5;
    ultimoT = t;
    if (seek) for (const e in pendente) pendente[e] = null;
    if (secao !== secaoAtual) { // troca de seção = cue novo, padrão novo
      const primeira = secaoAtual === null;
      secaoAtual = secao;
      if (!primeira) rotacionar(clima, t, true);
      else for (const e of EFEITOS_CONTINUOS) escolher(e, clima);
    }

    // Trava anti-poluição: energia real baixa manda mais que o rótulo da
    // seção (se S2 rotular errado, o vale continua vale).
    const tetoVale = energiaSuave < .08 ? .15 : 1;
    const escala = Math.min(1.05, Math.max(.75, .7 + .4 * intensidade));
    const saida = { secao, clima };
    for (const e of EFEITOS_CONTINUOS) {
      const base = MAPA[secao][e] * escala;
      // respiro da energia (±20%) + acento do pico proporcional à base
      let alvo = base * (.85 + .3 * energiaSuave) + pico * ACENTO_PICO[e] * Math.min(1, base * 2);
      alvo = Math.min(clamp01(alvo), tetoVale);
      if (seek || dt === 0) nivel[e] = alvo;
      else { // sobe rápido no pico, desce devagar (respira, não pisca)
        const tau = alvo > nivel[e] ? .12 : clima === 'calmo' || tetoVale < 1 ? .15 : .45;
        nivel[e] += (alvo - nivel[e]) * (1 - Math.exp(-dt / tau));
      }
      saida[e] = { intensidade: clamp01(nivel[e]), ...atual[e] };
    }
    // plateia: mesma ideia, inércia maior (multidão não teletransporta)
    const alvoPlateia = clamp01(MAPA[secao].plateia * escala * (.85 + .3 * energiaSuave)
      + pico * ACENTO_PICO.plateia * MAPA[secao].plateia);
    if (seek || dt === 0) energiaPlateia = alvoPlateia;
    else energiaPlateia += (alvoPlateia - energiaPlateia) *
      (1 - Math.exp(-dt / (alvoPlateia > energiaPlateia ? .8 : 1.2)));
    saida.plateia = { energia: clamp01(energiaPlateia) };

    // disparos pendentes valem 1 frame; fumaca junta ambiente + jorro
    for (const e of ['fogos', 'confete']) {
      saida[e] = { disparar: !!pendente[e], forca: pendente[e]?.forca ?? 0,
        padrao: pendente[e]?.padrao ?? atual[e].padrao, indice: pendente[e]?.indice ?? atual[e].indice };
      pendente[e] = null;
    }
    saida.fumaca = { ...saida.fumaca, disparar: !!pendente.fumaca,
      forca: pendente.fumaca?.forca ?? 0,
      ...(pendente.fumaca ? { padrao: pendente.fumaca.padrao, indice: pendente.fumaca.indice } : {}) };
    pendente.fumaca = null;
    return saida;
  }

  return { atualizar, aoEvento };
}
