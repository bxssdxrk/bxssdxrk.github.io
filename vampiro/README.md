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
- **Baús:** o **premium** (grande, dourado) é raro — chefe sempre derruba,
  elite só ~12% das vezes — e é o único que **evolui** arma no nível máximo
  com a passiva que combina. O **baú comum** (pequeno) é frequente e dá uma
  recompensa modesta na hora (ouro, cura, XP ou rerolar), sem pausar.
- No chão aparecem frango (cura), ímã, bomba, ouro, **rosário** (purifica a
  tela), **relógio** (congela o tempo por 5s), **vácuo** (puxa todas as
  gemas) e **saco de tesouro**.
- **Nick:** campo na tela inicial/coop, aparece sobre seu personagem e pro
  parceiro no coop. **FPS:** ligue em Opções pra ver o medidor no canto.
- O **ouro** é permanente: desbloqueie 5 caçadores e compre melhorias eternas
  na loja (dano, armadura, projétil extra, revive...). Progresso salvo no
  navegador (localStorage).

## Conteúdo

- **21 armas:** chicote, míssil arcano, facas, machado, aura de alho, livros
  orbitais, raios, bola de fogo, água benta, cruz bumerangue, traçador
  quicante, pentagrama, foice, nova glacial, adagas venenosas, meteoros,
  familiar, **estrepes, arco sniper, totem ancestral e égide giratória**.
- **21 evoluções**, uma por arma (só via baú premium).
- **22 passivas:** velocidade, vida, regeneração, armadura, poder, área,
  projéteis, recarga, sorte, ímã, XP, ganância, **crítico, reflexo
  (investida), espinhos e cura ampliada**...
- **Dificuldades:** Normal, **Pesadelo** (recompensa +45%) e **Inferno**
  (+110%) — vida/dano/velocidade/spawn/elites escalam de verdade.
- **Modos:** Clássica (15 min), Turbo (5 min), **Horda Infinita** (sem
  amanhecer), **Sobrevivência Extrema** (10 min de pressão máxima) e
  **Sem Evolução**. No coop o anfitrião escolhe e sincroniza pros dois.
- **2 palcos:** Floresta Sombria e Biblioteca Maldita.
- **Inimigos:** morcegos, esqueletos, zumbis, fantasmas, lobos, múmias,
  brutamontes, aranhas, carniçais, slimes, cultistas, cavaleiros,
  necromantes, crânios bomba, lanternas, kappas, ciclopes, **olhos vigia
  (atiram), tengus (investem), serpentes (ziguezague) e samurais caídos
  (dash + armadura)**, elites com afixos, variantes **ancestrais** (grandes
  e tanques, anel prateado) e o Senhor da Noite.
- Sprites pixel art públicos reais (Ninja Adventure CC0;
  montagem em `tools/build-sprites-ninja.py`, pack completo em
  `assets/packs/ninja-adventure/` p/ expansão futura, créditos por
  sprite em `assets/CREDITS.md`) + SFX reais CC0 da Kenney + música
  dark synth procedural (fallback procedural só se o carregamento falhar).
- **Sem parallax:** o chão rola 1:1 com a câmera, junto das entidades.
- **Zoom:** slider em Opções (30%–150%, salvo), teclas `+`/`-`, pinça de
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
node tests/v21.test.mjs          # zoom/machado/HUD/dificuldade/baús v21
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


## v21 — última atualização por enquanto

- **Zoom:** mínimo manual 30%; dinâmico refeito (densidade em raio fixo de
  mundo, sem zona morta, afasta até 45%) e HUD mostra manual + câmera efetiva.
- **HUD sem sobreposição:** grade com áreas próprias (retrato/paisagem/PC),
  Lua/contrato compactos num lugar só (sem toast duplicado), combo na coluna
  direita, **HP exato** seu e do parceiro, painel de jogadores **recolhido e
  só no coop**.
- **Dificuldade de verdade:** Normal/Pesadelo/Inferno + modos Horda Infinita,
  Sobrevivência Extrema e Sem Evolução (além de Clássica/Turbo).
- **Conteúdo:** 4 armas com evolução (estrepes, arco, totem, égide), 4
  passivas (crítico, reflexo, espinhos, cura ampliada), 4 inimigos novos e
  variantes ancestrais — sprites reais do pack Ninja Adventure (CC0).
- **Baús:** premium raro (chefe sempre, elite ~12%) e único que evolui;
  baú comum pequeno com recompensa modesta imediata.
- Machado Giratório verificado: arco coerente com velocidade de projétil,
  leque determinístico e queda limitada ao retorno.
