# Corrida das Bolinhas

Jogo de eliminação em tela cheia, no estilo do vídeo de referência
(https://youtu.be/60UBYjjdXL8): até 100 bolinhas — bandeiras de países
ou **qualquer imagem que você escolher** — descem a arena de cada
stage, e quem fica por último é eliminado, até sobrar o campeão.

Sem instalação, sem conta, sem servidor: é uma página estática
(HTML/CSS/JS, zero dependências) feita para o navegador do Android e
que também roda no PC. Menu inicial antes de jogar, menu de opções,
editor de stages com partes móveis e API pronta para uma futura
integração com live (TikTok).

> **Estado atual, sem maquiagem:** esta é a versão REBUILD2, em
> reconstrução (arquivos separados em `js/`, `css/`, `tests/` — ver
> `docs/architecture.md`). Ela **ainda não foi publicada** no GitHub
> Pages; a publicação é uma etapa separada, feita só com aprovação.
> Enquanto isso, rode localmente com um servidor estático (abaixo).

## Como jogar

Sirva a pasta por HTTP e abra no navegador — módulos JS não abrem
direto do arquivo (`file://`):

```bash
cd bolinhas
python3 -m http.server 8000
# abra http://localhost:8000 no PC ou no celular (mesma rede)
```

No **menu inicial** você escolhe antes de qualquer corrida:

- **Jogar** — começa o torneio com as bolinhas e o modo atuais.
- **Personalizar bolinhas** — trocar as imagens (seção abaixo).
- **Editor de stages** — criar/editar arenas (seção abaixo).
- **Opções** — quantidade de bolinhas, modo, velocidade, qualidade
  gráfica, som e demais ajustes. As opções ficam salvas no navegador.

### Regras

- Até **100 bolinhas** largam juntas de uma grade hexagonal compacta
  no topo/centro da arena, sem contagem regressiva.
- Tocar no **verde** = a bolinha some na hora, classificada. Quando
  resta **uma** bolinha correndo, ela é a **eliminada** da stage:
  aparece o card de eliminação (bolinha enorme, glow vermelho, faixa
  vermelha na base, "STAGE N" e "98. NOME") e corta seco para a
  próxima stage.
- **Vermelho não elimina** — é barreira/chão sólido. A bolinha em
  último lugar fica destacada com aura vermelha.
- O campeão aparece enorme com glow branco sobre fundo preto
  estrelado, "1. NOME", antes do pódio.
- Modos: **Clássico** (1 eliminado por stage — com 100 bolinhas é um
  torneio longo), **Sprint** (elimina ~10% por stage) e **Rápido**
  (metade por stage).
- Ninguém fica travado para sempre: bolinha parada fora de zona por
  mais de 4 s ganha um empurrão suave, e cada stage tem teto de 60 s
  (cai quem estiver mais longe da chegada).
- Durante a corrida a arena ocupa a tela inteira, sem painéis. Toque
  na tela para mostrar os controles mínimos (pausar, velocidade,
  sair); eles somem sozinhos.

## Personalizar as bolinhas (qualquer imagem)

Na tela de personalização dá para colocar **qualquer imagem** nas
bolinhas — foto, avatar, logo, o que for:

- **Enviar arquivos**: escolha várias imagens de uma vez
  (PNG, JPEG ou WebP; GIF entra como imagem parada).
- **Arrastar e soltar** as imagens na página, ou **colar** (Ctrl+V)
  uma imagem copiada.
- **Por URL**: cole o endereço de uma imagem. Se o servidor dela
  bloquear ou estiver fora do ar, a bolinha aparece com cor e
  iniciais em vez de quebrar o jogo.
- Cada imagem vira uma bolinha com recorte circular e nome editável
  (começa como o nome do arquivo). Dá para remover uma a uma, limpar
  todas ou voltar ao preset de 100 países.
- As imagens ficam **salvas só no seu navegador** (IndexedDB) e
  voltam ao reabrir a página. Nada é enviado para servidor nenhum —
  e, pelo mesmo motivo, **não sincroniza** entre celular e PC.
  Limpar os dados do site apaga imagens, stages e opções salvas.

## Editor de stages

O editor abre em tela cheia e edita a arena no mesmo formato que o
jogo roda (coordenadas lógicas 1600×900), então o que você monta é
exatamente o que se joga:

- Adicionar e mover **polígonos, retângulos, círculos, barras**, a
  **zona de chegada** (verde), **zonas de perigo** (vermelhas) e a
  **área de largada**.
- **Partes móveis**: qualquer sólido pode oscilar (`move`) ou girar
  (`spin`) — barras giratórias, plataformas que vão e voltam, etc.
- Mudar cor, tamanho e rotação dos objetos, duplicar e apagar.
- **Testar** roda uma corrida na stage sem sair do editor;
  **Salvar** guarda a stage no navegador para usar nos torneios.
- Stages são JSON simples: dá para exportar/importar o arquivo e
  compartilhar. Stage inválida (sem largada, sem chegada, objeto
  degenerado) é recusada com aviso, em vez de salvar quebrada.

Exemplo mínimo do formato:

```json
{
  "version": 1,
  "name": "Minha stage",
  "gravity": 1800,
  "objects": [
    { "type": "spawn", "x": 650, "y": 40, "w": 300 },
    { "type": "bar", "x1": 400, "y1": 450, "x2": 1200, "y2": 450,
      "thick": 24, "spin": { "speed": 0.8 } },
    { "type": "zone", "kind": "finish", "x": 600, "y": 820, "w": 400, "h": 60 }
  ]
}
```

## Modo vertical / live

`?vertical=1` (ou a opção correspondente) encaixa a arena numa tela
9:16 com interface mínima, pensado para transmitir a live com a tela
do jogo. A arena continua 16:9 — o espaço vertical extra é para
placar/fila, longe das zonas onde o TikTok põe comentários.

## API de integração (preparada para TikTok)

O jogo expõe `window.Bolinhas` e escuta `postMessage`, para um
conector futuro (um servicinho que lê a live) plugar sem reescrever o
jogo. Tudo que entra é validado e limitado: nome/id exatos, imagem só
https pública ou dataURL pequena, tetos de bolinhas/fila, rate-limit
e `eventId` repetido não executa duas vezes.

```js
// Configuração (também via URL, mesmos nomes):
Bolinhas.configure({
  loop: true,          // recomeça sozinho após o campeão
  restartDelay: 8000,  // ms de comemoração antes do próximo torneio
  joinWindow: 30000,   // ms de janela de entrada antes da largada
  speed: 2,            // 0.25–8
  maxBalls: 50,        // teto de bolinhas em pista (2–100)
  controls: true,      // false esconde controles (overlay/OBS)
  hud: true,           // false esconde placar
  bg: 'transparent',   // fundo transparente p/ overlay
  seed: 'live-de-hoje',// mesma seed = mesmo torneio (revanche)
  preset: 'paises',    // 'paises' | 'custom'
  elimPerStage: 1,     // eliminados por stage (0 = pelo modo)
  betweenMs: 2100,     // ms entre fases
  safe: true,          // afasta HUD das zonas de comentário do TikTok
  qty: 50, mode: 'classico', sound: true, vertical: true
})
// URL equivalente: ?vertical=1&autostart=1&loop=1&joinWindow=30000
//   &restartDelay=8000&speed=2&maxBalls=50&controls=0&hud=1
//   &bg=transparent&seed=abc&preset=paises&elimPerStage=1&betweenMs=2100&safe=1

// Fila de entrada (ex.: comentário "entra"): dedupe por userId.
Bolinhas.enqueue({ userId: '123', name: 'Fulano', image: 'https://…' },
                 { when: 'stage' })   // 'now' | 'stage' | 'next'

// Efeitos num alvo (targetId = id, userId ou nome exato):
Bolinhas.effect({ type: 'boost', targetId: '123', power: 1,
                  durationMs: 3000, eventId: 'gift-42' })
// type: 'boost' | 'slow' | 'shield' | 'eliminate'
// shield: o escudo é consumido no lugar da eliminação (anel dourado).

Bolinhas.on('eliminated', e => console.log(e.name)) // retorna unsubscribe
// eventos: tournament-start, stage-start, stage-end, eliminated,
// shield-saved, champion, queue, effect, spawn, join-open, join-close,
// restart-scheduled, paused, resumed-pause, reset, configured, resumed

Bolinhas.start(); Bolinhas.pause(); Bolinhas.resume();
Bolinhas.nextStage();                 // pula a stage
Bolinhas.reset();                     // mantém a fila
Bolinhas.state()                      // stage, vivos, eliminados, fila…
```

**postMessage** (de outra janela/iframe): mesmas ações —
`{ type:'bolinhas', action:'enqueue'|'effect'|'start'|'pause'|'resume'|'reset'|'nextStage'|'configure'|'state'|'ping', ... }`.
Com `requestId`, o jogo responde
`{ type:'bolinhas-ack', requestId, ok, result }`, e os eventos saem
para a janela pai como `{ type:'bolinhas-event', event, ... }`.
Por segurança, só a **mesma origem** é aceita por padrão; amplie com
`?origin=https://seu-host` (repetível) ou `?integration=1` (qualquer
origem — só em ambiente confiável).

**Retomar torneio:** o estado é salvo no navegador a cada stage;
abrir com `?resume=1` retoma de onde parou (no meio de uma stage,
ela recomeça do início — posições não são salvas).

**O que falta para TikTok de verdade:** ler comentários/presentes da
live não dá para fazer de dentro do navegador. Precisa de um serviço
à parte escutando a live e chamando essa API. O jogo está pronto para
receber; o conector **não existe ainda** e nenhuma integração é
simulada aqui.

## Publicar no GitHub Pages

Não há build: publica-se a pasta como está.

1. Coloque o conteúdo desta pasta no repositório do Pages, por
   exemplo na subpasta `bolinhas/` (com `index.html`, `css/`, `js/` e
   `.nojekyll` juntos — os caminhos são relativos, então funciona em
   subpasta).
2. Ative o Pages na branch/pasta escolhida (Settings → Pages).
3. Acesse `https://SEU-USUARIO.github.io/bolinhas/`.

Ao atualizar arquivos já publicados, suba a versão no cache-busting
(`?v=N` no módulo de entrada) para o celular não misturar módulo
velho com novo.

## Testes

```bash
node tests/<arquivo>.mjs   # módulos puros: física, stages
node tests/perf.mjs        # simula 100 bolinhas e reporta ms/step
```

Teste em Node não prova FPS nem toque no Android: performance e
visual só valem medidos/comparados no aparelho, contra as screenshots
de referência em `docs/visual-comparison/`.

## Limitações honestas

- **Ainda não publicado**: esta versão está em reconstrução local; a
  URL do Pages só existe depois da publicação aprovada.
- **Precisa de HTTP(S)**: abrir o `index.html` direto do arquivo
  (`file://`) não funciona, porque o jogo usa módulos JS. Use um
  servidor estático local ou o Pages.
- **Sem backend, sem multiplayer, sem sincronização**: imagens,
  stages e opções vivem no navegador onde foram criadas.
- **Bandeiras do preset vêm da internet** (flagcdn) na primeira
  carga. Sem rede, as bolinhas aparecem com cor e iniciais — o jogo
  continua jogável, só menos bonito.
- **Imagem por URL depende do servidor dela** (disponibilidade e
  CORS); quando falha, entra o fallback de cor/iniciais.
- **GIF não anima** na bolinha: entra o primeiro frame.
- **Armazenamento tem teto**: o navegador limita quanto IndexedDB/
  localStorage um site guarda; imagem gigante ou stages demais podem
  ser recusados com aviso.
- **Torneio clássico com 100 bolinhas é longo** por natureza (99
  stages). Para live ou partida rápida, use Sprint/Rápido.
- **Qualidade gráfica é um compromisso**: no Android o padrão é
  Média (DPR 1.5) para não lagar; Alta (DPR 2) é mais nítida e mais
  pesada. Se travar, baixe a qualidade nas opções antes de culpar a
  física.
- **TikTok ainda não está integrado** — só a API de entrada existe
  (ver acima).

## Créditos

- Ícones da interface: biblioteca **icons-d2** (conjunto Solar,
  CC BY 4.0), SVG embutido — nenhum ícone desenhado à mão.
- Bandeiras do preset de países: flagcdn.
- Referência visual: vídeo https://youtu.be/60UBYjjdXL8 e screenshots
  em `docs/visual-comparison/`.
- Arquitetura e decisões técnicas: `docs/architecture.md`.
