// S2 — Engine musical da rodada 2: a timeline real da música, função pura
// de audio.currentTime. Todos os efeitos consomem daqui (BOARD-rodada2);
// BPM vira só tempero (plateia). REGRA DO BX: efeito forte só em pico,
// vale = calmo — por isso pico é esparso (38 cues em 173s), não 1/beat.
//
// Origem dos dados: research/musica/timeline.json do S1 (análise offline do
// "Triple Baka.wav" do zip, script research/musica/analisar.py reproduzível):
// energia = RMS em dB por 0,1s mapeado p2..p99 (intro/fade = 0, refrão
// ~0,9), eventos = onsets fortes (dist. mín. 2 compassos) + drops/builds/
// breaks/silêncios medidos, seções com intensidade = energia média da seção.
// Conferi: wav alinhado com assets/audio opus/mp3 (lag 0ms, corr. >0,998),
// então a timeline vale direto no relógio do app. Camada S2 sobre o S1,
// só isto: (1) `tipo` canônico por seção p/ direção (intro/verso/refrao/
// build/break/outro; `nome` mantém o nome do S1), (2) eventos 'frase' extras na
// grade de 8 compassos onde não há cue do S1 a <1,3s (rotação de padrão).
//
// Integração (coordenador, app.js):
//   import { estadoMusica, criarDiretor } from './musica.js';
//   const diretor = criarDiretor({ aoEvento: ev => direcao.aoEvento(ev) });
//   // no loop(): diretor.atualizar(audio.currentTime);
//   //            const est = estadoMusica(audio.currentTime); // p/ efeitos
// Seek/pausa/velocidade sincronizam de graça: estado é função pura de t e
// o diretor só dispara cruzando p/ frente (seek nunca dispara rajada).
// shortcut: timeline fixa desta faixa; outra música = reanalisar (S1) e
// trocar as 3 tabelas abaixo, a engine não muda.

export const DURACAO = 173.67;

// [inicio, fim, nome (S1), tipo canônico, intensidade (S1)]
export const SECOES = [
  [0, 3.09, 'intro', 'intro', 0.05], [3.09, 5.42, 'build', 'build', 0.63],
  [5.42, 16.09, 'verso', 'verso', 0.72], [16.09, 42.75, 'verso-2', 'verso', 0.65],
  [42.75, 48.42, 'pre-refrao', 'build', 0.7], [48.42, 71.42, 'refrao', 'refrao', 0.91],
  [71.42, 72.09, 'break', 'break', 0.23], [72.09, 92.75, 'verso-3', 'verso', 0.54],
  [92.75, 101.42, 'break', 'break', 0.45], [101.42, 104.42, 'build', 'build', 0.53],
  [104.42, 144.09, 'refrao-2', 'refrao', 0.9],
  [144.09, 149.42, 'pre-refrao-final', 'build', 0.86],
  [149.42, 154.75, 'refrao-final', 'refrao', 0.97],
  [154.75, 162.75, 'outro', 'outro', 0.69], [162.75, 173.67, 'fade', 'outro', 0.05],
].map(([inicio, fim, nome, tipo, bruta]) => ({ inicio, fim, nome, tipo,
  intensidade: ancora(bruta) }));
// Escala de âncoras do S4 (params.md LED/plateia): vale=0,25, média=0,65,
// refrão/drop=1,0. Remapeia a intensidade bruta do S1 (0,05 intro/fade,
// 0,65 verso, 0,91 refrão) linear por trechos entre essas âncoras.
function ancora(x) {
  return x <= .65 ? Math.max(.25, .25 + (x - .05) * (2 / 3))
                  : Math.min(1, .65 + (x - .65) * (.35 / .26));
}

// Eventos "t<tipo><força×100>": p=pico d=drop b=build k=break f=frase s=silencio
const EVENTOS_BRUTOS = '3.09d98 5.42d96 8.06p71 10.75f72 13.40p70 17.40p71 20.06p69 21.42f68 24.06p70 26.73p74 30.73p71 32.09f63 33.40p68 37.23p79 40.10s63 42.75b62 45.40s41 48.42d94 51.40p58 53.42f80 54.73p66 60.06p66 64.08f78 65.40p67 69.23f64 71.42k98 72.09d85 74.73p77 77.40p74 81.73p77 84.39p77 87.06p77 90.06p76 90.75b66 92.74p70 93.75k89 96.10s54 98.80s63 101.42b79 104.42d97 106.75f79 108.74p61 112.06p69 114.73f51 117.40p67 121.40p67 126.73p67 128.09f79 129.40p64 133.40p67 137.40p67 138.75f80 142.73p68 144.09b51 145.90f66 149.42d94 153.40p68 157.40p71 160.09f61 161.90p73 162.75k97';
const TIPOS = { p: 'pico', d: 'drop', b: 'build', k: 'break', f: 'frase', s: 'silencio' };
export const EVENTOS = EVENTOS_BRUTOS.split(' ').map(s => ({
  t: +s.slice(0, -3), tipo: TIPOS[s.at(-3)], forca: +s.slice(-2) / 100,
}));
const PICOS = EVENTOS.filter(e => e.tipo === 'pico' || e.tipo === 'drop');

// Energia por 0,1s (1737 pts), dígito base36 = valor×35. Suave = média
// móvel ±0,75s pré-computada (a do S1 já vem suavizada 0,5s em dB).
const ENERGIA_BRUTA =
  '0000000000000000000000000000000002258610000ahinmmmmoqrstsrqrqpqpmnonopnopqppomlmlmnmlnnmoonmonmn' +
  'mklnmoppnppqrssrsrqrqopqnopnnppoonlkmnmnnmmnnmoonoqoppnnpnnppoqrrrromlkijmjknnmoommmlmnkjkiglkik' +
  'mmike86a79dcdhkknnmkmlnqrrttmmmiippqqpljiihjkkmnmnprsvvtrmd9976cc8cgdeiifjlmmmjkkhjmmkprqrtpnppo' +
  'opmkkjjmiikmnnnicab9cdacgghmnloqnnqonpoklkhgihfiieeigfjfcggdghegjjlniiklmpqrrttsphfhghmmgfghhjlj' +
  'klnnppmlnkjmmkg00000egijnommonmmnlkkiklkjd00000hjkmnkjkllllllnppqpmk81013fkmlmnllnmmpqsvwzzzuron' +
  'd00005srtsstsrrssuyyyxwrqrrtuvtutwvwxxxywttrquwvxxvwxvuvwvwyzyzzxxwvrtttswwutsrrsrsutvvusssuxxxx' +
  'onmnmtstttsrsrprtsstsrttssttuxzyyxwvwvvuvuuvvvwxxxywttttwzxwvtsttsusssuuuwwuvwvwxtttutwyusuuqtww' +
  'xywvusuvvvvrqqoprssuuvusonnnorrmnomntstwupib000006dihifdgiejmjgjdadfefgjflljdhbacdcej8ijhal97acb' +
  'gieimlknifihfghjglljdgbbddcfj8hjgal98bdbgiejmigidaefefhjgllljnihhecfjdmomhncbdedgifjmjgjd9dfdfgj' +
  'hnmmfideffegjcmmmipfeeedgifknkikebegefgjglmkfhcdfedgkeopnjoghjonrsuwyzyvnhfebcfcaefcfgcbggegaa90' +
  '0321efgdegb8cb9deacebac77500000ghgfhhddgdeheaefdedbb40454aggefjhgihhjlloonlgabefc12019srssrtrrqs' +
  'rsxzxxwtrtrttusuuvuvwwxyxutstvwvwxwyzxvvwvwxxwxywwvuqsrssvuuttsturrsstututtwzywumljmntuuvuussrqr' +
  'trrtsrtsrrsstwyxxwututttvuuvvuvwvvwutuvuxzyxwututrrrrruuuwwuvutvwuwxxwxxusutsuwxxzwvuvvwwvuqqpoq' +
  'rrrttuuusstusttqrsqpqpquwyyxwvvvwvvuuuwvvwwvwwusutvxxvutsrsrpqpqsuttuutturqtstvvuvuuuuuuvvwvutsr' +
  'ruvvsqnnpqtvtuwwwwvsssrrssrttsstsuyzzzyvtutrtuuvwxwvvvuwwwxxxxxxxxwxwvtsrrrtvvuuqqopptqrrutvwvtu' +
  'vttvuvxxwwvwxxwvppnnmrsssturspnmnmpqrrutttrrrrqrpnlkjnpswzzzzzzzzzzyzzyxywwwwvvvvvvuuvuuwwxxywxv' +
  'ussrqqqqoqrqrttssqopollnmorpoonmnommoonoomnomnonlnoopqnnonmopoprrrnhhgfhnmmklmlg8899clmmllmmlle9' +
  '000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000' +
  '000000000';;
const ENERGIA = [...ENERGIA_BRUTA].map(c => parseInt(c, 36) / 35);
const SUAVE = ENERGIA.map((_, i) => {
  let soma = 0, n = 0;
  for (let j = Math.max(0, i - 7); j <= Math.min(ENERGIA.length - 1, i + 7); j++)
    soma += ENERGIA[j], n++;
  return soma / n;
});

// Último índice com chave <= t (ou -1). Busca binária: estadoMusica é
// chamado por efeito, por frame.
function ultimoEm(lista, t, chave) {
  let lo = 0, hi = lista.length - 1, achou = -1;
  while (lo <= hi) {
    const meio = (lo + hi) >> 1;
    if (chave(lista[meio]) <= t) achou = meio, lo = meio + 1; else hi = meio - 1;
  }
  return achou;
}
const interp = (curva, t) => {
  const x = Math.min(curva.length - 1.001, Math.max(0, t * 10)), i = Math.floor(x);
  return curva[i] + (curva[i + 1] - curva[i]) * (x - i);
};

// Estado musical no tempo t (s). Puro, testável em node, sem WebGL/áudio.
// - energia: instantânea 0..1 (cai a 0 nos dips reais, ex. 48,3s pré-drop;
//   p/ ganho contínuo prefira energiaSuave/intensidade)
// - energiaSuave: ±0,75s, o "nível" da música agora
// - intensidade: da seção na escala de âncoras do S4 (vale 0,25 / média
//   0,65 / refrão 1,0), transição suave de 1s centrada na fronteira
// - pico: envelope 0..1 = força do último pico/drop × exp(-desdePico/0,35)
// - desdePico/proximoPicoEm: segundos; 99 = não há (antes do 1º/depois do
//   último) — proximoPicoEm serve p/ antecipar (build visual pré-drop)
// - secao: tipo canônico; secaoNome: nome fino do S1 (verso-2, fade...)
export function estadoMusica(tBruto) {
  const t = Math.min(DURACAO, Math.max(0, tBruto || 0));
  const iSec = Math.max(0, ultimoEm(SECOES, t, s => s.inicio));
  const sec = SECOES[iSec], prox = SECOES[iSec + 1];
  let intensidade = sec.intensidade;
  const suaveK = k => k * k * (3 - 2 * k); // 1s centrado na fronteira
  if (prox && t > prox.inicio - .5)
    intensidade += (prox.intensidade - intensidade) * suaveK(t - prox.inicio + .5);
  else if (iSec > 0 && t < sec.inicio + .5) {
    const ant = SECOES[iSec - 1].intensidade;
    intensidade = ant + (intensidade - ant) * suaveK(t - sec.inicio + .5);
  }
  const iPico = ultimoEm(PICOS, t, e => e.t);
  const ultimo = PICOS[iPico], proximo = PICOS[iPico + 1];
  const desdePico = ultimo ? t - ultimo.t : 99;
  return {
    t, energia: interp(ENERGIA, t), energiaSuave: interp(SUAVE, t),
    intensidade, pico: ultimo ? ultimo.forca * Math.exp(-desdePico / .35) : 0,
    desdePico, proximoPicoEm: proximo ? proximo.t - t : 99,
    secao: sec.tipo, secaoNome: sec.nome,
  };
}

// Dispara aoEvento(ev) ao cruzar cada evento tocando p/ frente. Seek
// (dt<0 ou >0,5s, mesmo limiar da direção S3), pausa e 1ª chamada nunca
// disparam. atualizar(t) devolve estadoMusica(t) p/ quem quiser um caminho só.
export function criarDiretor({ aoEvento } = {}) {
  let ultimoT = null;
  return {
    atualizar(t) {
      const dt = ultimoT === null ? 0 : t - ultimoT, de = ultimoT;
      ultimoT = t;
      if (aoEvento && de !== null && dt > 0 && dt <= .5)
        for (let i = ultimoEm(EVENTOS, de, e => e.t) + 1;
             i < EVENTOS.length && EVENTOS[i].t <= t; i++) aoEvento(EVENTOS[i]);
      return estadoMusica(t);
    },
  };
}
