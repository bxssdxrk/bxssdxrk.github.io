# 🌙 Noite Eterna

Clone descarado da fórmula de *Vampire Survivors*. Sobreviva **15 minutos** até o
amanhecer... se conseguir. Depois, modo infinito.

Sprites pixel-art e efeitos sonoros reais dos pacotes gratuitos da
[Kenney](https://kenney.nl) (licença **CC0** — domínio público), com música
dark synth procedural. Detalhes e fontes em
[`assets/CREDITS.md`](assets/CREDITS.md). Se algum sprite/som falhar ao
carregar, o jogo cai pro desenho/som procedural automaticamente.

Os binários vão **embutidos em base64** em `js/assets-data.js` (gerado por
`node tools/embed-assets.js` a partir de `assets/`), porque a rota de
publicação no GitHub Pages só aceita arquivos de texto — o jogo roda inteiro
sem a pasta `assets/` no servidor. `assets/` fica no repositório só como
fonte pra regenerar o embed.

## Como jogar

- **Mover:** WASD, setas ou joystick touch (arraste em qualquer lugar da tela).
  É só isso: as armas atacam sozinhas.
- **Pausar:** Esc, P ou botão ⏸.
- Mate monstros → colete **gemas de XP** → suba de nível e escolha 1 de 3
  melhorias (dá pra **rerolar**, **pular** por ouro ou **banir** uma opção).
- Até **6 armas** + **6 passivas**. Armas vão até o nível 8.
- **Elites e chefes** derrubam **baús** (1, 3 ou 5 recompensas — sorte ajuda).
  Se uma arma estiver no nível máximo e você tiver a passiva que combina, o baú
  **evolui** a arma numa versão absurda.
- No chão aparecem frango (cura), ímã, bomba, ouro, **rosário** (purifica a
  tela), **relógio** (congela o tempo por 5s), **vácuo** (puxa todas as
  gemas) e **saco de tesouro**.
- **Nick:** campo na tela inicial/coop, aparece sobre seu personagem e pro
  parceiro no coop. **FPS:** ligue em Opções pra ver o medidor no canto.
- O **ouro** é permanente: desbloqueie 5 caçadores e compre melhorias eternas
  na loja (dano, armadura, projétil extra, revive...). Progresso salvo no
  navegador (localStorage).

## Conteúdo

- **12 armas:** chicote, míssil arcano, facas, machado, aura de alho, livros
  orbitais, raios, bola de fogo, água benta, cruz bumerangue, traçador
  quicante e pentagrama (limpa a tela... quando funciona).
- **11 evoluções** (chicote sanguinário, devorador de almas, vésperas
  profanas, espiral da morte...).
- **14 passivas:** velocidade, vida, regeneração, armadura, poder, área,
  projéteis, recarga, sorte, ímã, XP, ganância...
- **2 palcos:** Floresta Sombria e Biblioteca Maldita.
- **Inimigos:** morcegos, esqueletos, zumbis, fantasmas, lobos, múmias,
  brutamontes, elites e o Senhor da Noite — com padrões de cerco, parede e
  enxame, escalando sem piedade conforme o relógio anda.
- Sprites CC0 da Kenney (caçadores, monstros, chão, decoração, ícones) +
  SFX reais CC0 + música dark synth procedural (fallback procedural pra tudo).

## Coop 2 jogadores (P2P, sem servidor)

Menu → **Coop** → um cria a sala e passa o **código de 6 caracteres** (ou o
link `#sala=CODIGO`), o outro entra com o código. Conexão via
[Trystero](https://github.com/dmotz/trystero) usando a estratégia **MQTT**
(brokers públicos de sinalização + WebRTC direto entre os navegadores).
O anfitrião simula os monstros; o convidado vê tudo sincronizado e o dano
dele é aplicado pelo anfitrião. XP é compartilhado; cada um escolhe suas
melhorias.

**Limitações honestas do coop:** sem servidor TURN gratuito, redes muito
restritivas (alguns NATs de operadora) podem impedir a conexão direta — nesse
caso o jogo mostra o erro e o solo continua normal. É P2P sem autoridade:
confie no seu parceiro. Se o parceiro cair, a partida continua solo.

## Testes

```sh
node tests/multiplayer.test.mjs  # coop com Trystero mockado (API 0.27)
node tests/sim.test.mjs          # simulação do motor com stubs de DOM/canvas
```

## Rodar localmente / publicar

Site estático puro, caminhos relativos — funciona em qualquer subpasta do
GitHub Pages. Para testar: `python3 -m http.server` na pasta e abra
`http://localhost:8000`. (Abrir o `index.html` direto via `file://` não
funciona por causa dos ES modules.)

## Estrutura

```
index.html        telas e HUD
css/style.css     visual gótico
js/data.js        armas, passivas, evoluções, caçadores, palcos, inimigos
js/game.js        motor (canvas, grade espacial, partículas, render)
js/main.js        menus, meta-progressão, entrada (teclado/touch)
js/audio.js       música e SFX (reais embutidos + fallback procedural)
js/sprites.js     carregamento dos sprites (embutidos + fallback procedural)
js/assets-data.js sprites/SFX em base64 (gerado, não editar na mão)
js/multiplayer.js coop P2P (Trystero/MQTT) com timeout e erros tratados
tools/embed-assets.js  regenera js/assets-data.js a partir de assets/
```


## Novidades da v5

- **Sprites ~3x maiores** (personagem, monstros, gemas, itens, projéteis),
  com câmera, colisões, alcances e densidade reajustados.
- **Performance de fim de partida:** grade espacial sem alocação, pools de
  objetos, culling por viewport, sem `shadowBlur` por entidade, qualidade
  automática de efeitos quando o FPS cai, passo fixo de simulação.
  Benchmark em `tests/perf.test.mjs`.
- **Coop sincronizado de verdade:** o convidado vê inimigos, gemas, itens,
  poças, projéteis, efeitos, aura/livros/familiar do parceiro e os nicks;
  XP é compartilhado, baú do convidado funciona, quem cai pode ser
  revivido pelo parceiro ficando perto. Teste completo em
  `tests/coop-sync.test.mjs` (dois jogos por 60s via mock do Trystero).
- **Variedade:** 5 armas novas (foice, nova glacial, adagas venenosas,
  meteoros, familiar), 4 passivas novas (ressurreição, maldição,
  crescimento, olho onisciente), 6 inimigos novos (aranha, carniçal,
  gosma que se divide, cultista que atira, cavaleiro blindado,
  necromante que invoca), 4 itens novos e 4 evoluções novas.
