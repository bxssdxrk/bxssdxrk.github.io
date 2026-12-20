# 🌙 Noite Eterna

Clone descarado da fórmula de *Vampire Survivors*. Sobreviva **15 minutos** até o
amanhecer... se conseguir. Depois, modo infinito.

Sprites **pixel art públicos reais baixados da internet** (Ninja Adventure, pixel-boy & AAA, CC0 — nada gerado por IA nem desenhado
por código), renderizados com smoothing desligado e SFX reais CC0 da Kenney, com música dark
synth procedural. Detalhes e fontes em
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
- Sprites pixel art públicos reais (Ninja Adventure CC0;
  montagem em `tools/build-sprites-ninja.py`, pack completo em
  `assets/packs/ninja-adventure/` p/ expansão futura, créditos por
  sprite em `assets/CREDITS.md`) + SFX reais CC0 da Kenney + música
  dark synth procedural (fallback procedural só se o carregamento falhar).
- **Sem parallax:** o chão rola 1:1 com a câmera, junto das entidades.
- **Zoom:** slider em Opções (50%–150%, salvo), teclas `+`/`-`, pinça de
  dois dedos no touch e **zoom dinâmico** (ligado por padrão) que afasta
  a câmera sozinho quando a tela lota e volta quando acalma. O % atual
  aparece no HUD.

## Coop 2 jogadores (P2P, sem servidor)

Menu → **Coop** → escolha uma sala na **lista pública** com um toque, ou
um cria a sala e passa o **código de 6 caracteres** (ou o link
`#sala=CODIGO`) e o outro entra com o código. Quem cria pode desligar
"Listar minha sala publicamente" para a sala ficar privada (só código).
**Atenção:** sala pública fica visível para qualquer pessoa com o link
do jogo — qualquer um pode entrar nela.

Conexão via [Trystero](https://github.com/dmotz/trystero) com três
estratégias de sinalização em paralelo (MQTT, BitTorrent e Nostr — a
primeira que conectar vence), vários servidores STUN e TURN público do
Open Relay Project (static-auth, sem cadastro) + freeturn.net para atravessar NATs
restritivos. O anfitrião espera até 5 minutos (com contagem regressiva);
quem entra tem 120s e refaz a tentativa uma vez se o ICE falhar em tudo. A tela mostra a fase real da conexão (procurando
sala → negociando P2P → handshake → conectado) e tem um painel de
**diagnóstico** expansível para depurar. "Conectado" só aparece depois
do handshake confirmado dos dois lados; versões diferentes do jogo são
recusadas com pedido para recarregar a página.

O anfitrião simula os monstros; o convidado vê tudo sincronizado e o
dano dele é aplicado pelo anfitrião. XP é compartilhado; cada um escolhe
suas melhorias.

**Limitações honestas do coop:** o TURN público é um serviço
compartilhado gratuito — pode limitar ou sair do ar, e nem ele salva
todas as redes (VPN e alguns NATs de operadora ainda podem bloquear;
desligar a VPN costuma ajudar). É P2P sem autoridade: confie no seu
parceiro. Se o parceiro cair, a partida continua solo.

## Testes

```sh
node tests/multiplayer.test.mjs  # coop/lobby com Trystero mockado (API 0.27)
node tests/sprites.test.mjs      # dimensoes minimas dos sprites-fonte
node tests/sim.test.mjs          # simulação do motor com stubs de DOM/canvas
node tests/scale.test.mjs        # sprite desenhado = hitbox (altura = 2*r)
node tests/zoom.test.mjs         # zoom manual/dinâmico e spawn fora da tela
node tests/layout.test.mjs       # layout mobile sem overflow (360px)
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
js/multiplayer.js coop P2P (Trystero MQTT/torrent/nostr) + lobby público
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


## Novidades da v6

- **Sprites em alta resolução de verdade** (não pixel-art esticada):
  arte original vetorial detalhada, fontes de 96–256px, renderização
  com smoothing ligado.
- **Conexão coop robusta e honesta:** host espera 5 min, guest 60s,
  três estratégias de sinalização em paralelo, STUN múltiplo + TURN
  público, handshake hello/ack com nick e versão, fases reais na UI e
  painel de diagnóstico. (O teste ao vivo da v5 falhou dos dois lados:
  timeout de 30s curto demais, estratégia única e "conectado" falso.)
- **Lista de salas públicas** ("lista de servidores"): entrar com um
  toque, sem digitar código; toggle para sala privada.
- Trocar só o `#sala=` na URL atualiza o campo do código sem reload.

## v17 — a noite ganhou ritmo

- **Fases da Lua**: Cheia (elites+sorte), Sangue (horda feroz, gemas em dobro), Nova (escuridão, +XP) e Eclipse (caos recompensador), com indicador no HUD.
- **Contratos**: objetivo opcional a cada ~3 min (matar, coletar, não tomar dano, derrubar elite) valendo baú + ouro, com rastreador no HUD.
- **Cartas amaldiçoadas**: às vezes surge uma 4ª carta vermelha no level-up — poder grande com preço permanente.
- **Elites com afixo**: Vampírico, Blindado, Explosivo, Congelante, Invocador e Gêmeos, com nome/cor próprios.
- **Novos inimigos**: Crânio Bomba (explode), Lanterna do Luto (cura/acelera a horda), Kappa Ladrão (rouba gemas) e Ciclope (artilharia).
- **Cenário vivo**: barris explosivos e vasos destrutíveis, Mercador Errante (comprar ou roubar), Altar de Risco e Círculo de Defesa.
- **Investida 💨**: Espaço/Shift, botão na tela ou duplo toque — avanço rápido com invencibilidade curta.
- **Modo Turbo ⚡**: noite de 5 minutos, tudo mais rápido e denso (vale no coop, o anfitrião escolhe).
- **Grimório 📖**: 15 conquistas com recompensa em ouro, armas/evoluções descobertas e bestiário.
- **Coop**: emotes e ping 📍; lua, contrato, props, mercador e POI sincronizados pelo anfitrião.
- Juice: hitstop, medidor de combo, HP baixo pulsante, números de dano com pop.
