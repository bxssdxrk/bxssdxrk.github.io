# 🌙 Noite Eterna

Clone descarado da fórmula de *Vampire Survivors* (nome, arte e sons originais e
100% procedurais — nenhum asset externo). Sobreviva **15 minutos** até o
amanhecer... se conseguir. Depois, modo infinito.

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
- No chão aparecem frango (cura), ímã (puxa todas as gemas), bomba (limpa a
  tela) e ouro.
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
- Música dark synth procedural + SFX sintetizados (WebAudio, sem arquivos).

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
js/audio.js       música e SFX procedurais
js/multiplayer.js coop P2P (Trystero/MQTT) com timeout e erros tratados
```
