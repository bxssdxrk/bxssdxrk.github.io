# 🧟 Terra Morta — Sobrevivência Zumbi 2D

Jogo de sobrevivência zumbi **2D top-down** (visão de cima, grade de tiles), fortemente inspirado em **Project Zomboid**: realismo punitivo, gerenciamento de recursos, atmosfera tensa — e **multiplayer P2P sem servidor**, hospedável 100% no **GitHub Pages** (site estático, sem backend, sem build).

> *Assim é que você morreu… tente durar mais desta vez.*

## Como jogar

Abra o `index.html` por um servidor estático qualquer (GitHub Pages, `python3 -m http.server`, etc.). Não precisa instalar nada. No multiplayer é preciso internet (para os relays públicos de sinalização e o CDN da biblioteca P2P); o modo solo funciona offline depois de carregado.

### Controles

| Ação | Tecla |
|---|---|
| Andar | `WASD` / setas |
| Correr (faz barulho!) | `Shift` |
| Agachar (furtivo) | `C` |
| Modo mira (anda devagar, encara o mouse) | `Ctrl` ou botão direito |
| Atacar | Clique esquerdo (segurar repete) |
| Empurrar / pisar em zumbi caído | `Espaço` |
| Interagir: abrir porta, saquear, quebrar/pular janela, veículo | `E` |
| Barricar porta/janela (tábua + pregos + martelo) | `B` |
| Lanterna | `F` |
| Recarregar / desemperrar arma | `R` |
| Buzinar (dirigindo) | `H` |
| Trocar de arma | `1`–`5` ou clique na hotbar |
| Mochila | `I` ou `Tab` |
| Chat (multiplayer) | `Enter` |

**No celular (Android):** joystick virtual à esquerda, botões de ação à direita, toque no lado direito da tela para mirar.

## Sistemas do jogo

- **Cone de visão + linha de visão (raycasting):** você só vê o que está na sua frente e desobstruído por paredes/portas fechadas. Áreas exploradas fora do campo de visão ficam escurecidas (fog of war com memória); zumbis e objetos móveis **só aparecem em linha de visão real**. Telhados escondem o interior das casas até você entrar.
- **Dia/noite:** noite muito escura — sem lanterna (que consome bateria) você está praticamente cego. Faróis do carro ajudam.
- **Cidade saqueável:** 15 prédios (casas, mercadinho, farmácia, loja de ferramentas, depósito), ruas, floresta e lago. Saqueie geladeiras, armários, guarda-roupas, prateleiras, porta-malas e corpos de zumbis.
- **Combate letal:** 13 armas corpo a corpo (taco, faca, machado, frigideira, pé de cabra, facão, katana, motosserra…) e 6 de fogo (pistola, revólver, escopeta, rifle, submetralhadora, besta), com durabilidade, peso, crítico, derrubada, empurrão e pisão. Tiro faz **muito** barulho e atrai hordas.
- **Armas emperram:** armas de fogo têm chance rara de emperrar — que cresce muito conforme a condição cai. `R` desemperra (leva tempo). Armas corpo a corpo podem **ficar presas** no zumbi por um instante ou **quebrar** no meio do golpe se negligenciadas.
- **Durabilidade de tudo:** armas, ferramentas, roupas, mochilas e lanterna (bateria) degradam com uso/dano e quebram. Repare com fita adesiva, kit de costura e kit de reparo de arma.
- **Sobrevivência (moodles):** fome, sede, sono, estamina, pânico e tédio. Comida estraga com os dias (geladeira só conserva enquanto há energia). Durma dentro de casa (botão na mochila).
- **Ferimentos localizados:** arranhão, laceração e mordida por parte do corpo, com sangramento e infecção de ferida. Trate com bandagem, álcool/desinfetante, antibiótico, analgésico. **Mordida tem ~96% de chance de infecção mortal** (arranhão ~7%, laceração ~25%) — a infecção progride por dias até matar. Roupas têm proteção que pode segurar o ataque.
- **Inventário por peso** com mochilas de capacidades diferentes (a capacidade cai se a mochila estiver detonada). Latas precisam de abridor. Cozinhe comida crua no fogão de uma casa.
- **Zumbis com IA:** vagam em grupos pequenos; reagem a **visão** (cone) e **som** (corrida, tiros, vidro quebrando, alarmes, buzina, motor); perseguem a última posição conhecida e **batem em portas/janelas/barricadas** até arrombar. Variantes: normal, corredor e brutamontes.
- **Barricadas:** tábuas + pregos + martelo em portas e janelas (até 4 tábuas).
- **Veículos completos:** 26 carros estacionados com **tanque de combustível** (consome ao dirigir; abasteça com galão ou sifone de outros carros), **motor, pneus e bateria** com condição própria, **panes** quando a condição está crítica, **chave ou ligação direta** (com risco de alarme), reparos com chave inglesa + peças de motor/pneu reserva/bateria, direção top-down com aceleração/freio/esterço, dano de colisão, atropelamento, buzina e **painel (dashboard)** com velocidade, combustível e condições.
- **Eventos aleatórios:** helicóptero sobrevoando (atrai a horda pra você), tiros ao longe, queda de energia, chuva, alarme de casa, horda migrando, grito distante, avião, e uma casa-esconderijo de sobrevivente com loot bom (e muitos zumbis).
- **HUD:** barras de vida/estamina/fome/sede/sono, moodles, relógio/dia, hotbar com condição da arma, minimapa (só áreas exploradas), tela de morte com dias sobrevividos e zumbis mortos.

## Multiplayer P2P (sem servidor)

Infraestrutura reutilizável em `js/multiplayer/` (config, connection, room, players, events, synchronization), usando **[Trystero](https://github.com/dmotz/trystero)** (WebRTC + relays públicos de sinalização Nostr), carregado de CDN como ES module — sem backend, sem WebSocket próprio, sem npm para os jogadores.

- **Criar sala** gera um código de convite de 6 caracteres; **entrar** usa o código. Botões para **copiar** o convite e **compartilhar** (Web Share API no Android). Links com `#sala=CODIGO` preenchem o código automaticamente.
- O código vira nome da sala **e senha** da sinalização: quem não tem o código não descobre a sala nos relays.
- O mundo é **determinístico a partir do código** (mesma seed = mesmo mapa/loot/carros para todos, sem servidor).
- O **host simula os zumbis** e transmite snapshots (10×/s); cada jogador sincroniza posição/mira/vida (12×/s, com interpolação). Ações (ataque, barulho, saque, portas, janelas, barricadas, veículos, chat) são eventos validados.
- **Migração de host:** se o host sair, o próximo jogador assume a simulação dos zumbis automaticamente.
- Estados de conexão, lista de jogadores, avisos de entrada/saída e chat simples (`Enter`).
- **Segurança:** toda mensagem recebida passa por validação de tipo/campos/faixas, limite de tamanho (64 KB) e rate limit por jogador (anti-flood). Mesmo assim, **P2P sem servidor autoritativo não é à prova de trapaça**: um jogador malicioso pode, em tese, falsificar o próprio estado. Jogue com amigos.
- **Limitações de rede:** a conexão usa STUN público; **não há TURN gratuito confiável** embutido. Em redes com NAT muito restritivo (alguns 4G/roteadores), dois jogadores podem não conseguir conectar diretamente — nesses casos, trocar de rede (ex.: Wi-Fi) costuma resolver. Máximo de 8 jogadores por sala.

### Usar a biblioteca em outro jogo

```js
import { createMultiplayer } from './js/multiplayer/index.js';

const mp = createMultiplayer();
const code = await mp.createRoom();        // ou await mp.joinRoom('ABC123')
mp.on('playerJoin', player => console.log('entrou', player));
mp.on('playerLeave', player => console.log('saiu', player));
mp.on('state', ({ state }) => console.log(state)); // connecting|connected|disconnected|error
mp.onMessage('chat', (data, fromId) => console.log(fromId, data));
mp.send('chat', { text: 'oi', name: 'bx' });
await mp.copyInvite();                     // ou mp.shareInvite()
await mp.leaveRoom();
```

> Novos tipos de mensagem precisam de um schema em `js/multiplayer/events.js` (`MESSAGE_SCHEMAS`) — tipos desconhecidos são descartados por segurança.

### Testar com dois dispositivos

1. Publique a pasta no GitHub Pages (ou sirva localmente e exponha na rede).
2. No aparelho A: **Criar sala** → copie/compartilhe o código.
3. No aparelho B (outro celular/PC, pode ser outra rede): digite o código → **Entrar**.
4. Vocês nascem no cruzamento central da mesma cidade. Ande, saqueie, atire — e veja os zumbis reagindo nos dois.

## Estrutura

```
zombie-survival/
├── index.html
├── css/            style.css · multiplayer.css
├── js/
│   ├── main.js             menu, loop, interações, sincronização
│   ├── multiplayer/        biblioteca P2P reutilizável (Trystero)
│   │   ├── config.js  connection.js  room.js
│   │   ├── players.js events.js      synchronization.js  index.js
│   └── game/
│       ├── data.js     armas/itens/roupas/buffs/eventos/loot
│       ├── world.js    geração determinística, colisão, LOS
│       ├── game.js     simulação (jogador, zumbis, veículos…)
│       ├── render.js   canvas, cone de visão, fog, dia/noite
│       ├── input.js    teclado/mouse + touch
│       ├── ui.js       HUD, mochila, saque, dashboard
│       └── audio.js    sons procedurais (WebAudio)
└── README.md
```

Todos os caminhos são **relativos** — funciona em subpasta do GitHub Pages (ex.: `usuario.github.io/repo/zombie-survival/`).

## Limitações conhecidas

- Sem TURN: NAT restritivo pode impedir a conexão P2P (ver acima).
- P2P sem autoridade: anti-trapaça é validação + rate limit, não garantia.
- O convidado não simula zumbis: se o host tiver conexão ruim, os zumbis "pulam" um pouco (interpolação ameniza).
- Itens largados no chão não são sincronizados (saque de containers, portas, barricadas e veículos são).
- Sem salvamento persistente: fechou a aba, acabou a partida.
- Arte 100% procedural em canvas (sem assets externos) — legível e atmosférica, mas simples.
