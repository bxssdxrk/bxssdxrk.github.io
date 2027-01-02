# DUELO — FPS 1v1

FPS 3D 1v1 no navegador, JS puro (sem build, sem TypeScript). Three.js via CDN
(importmap), multiplayer P2P (PeerJS, broker público PeerJS Cloud) host-autoritativo, IA local (BotBrain).

## Como jogar

Sirva a pasta por HTTP (módulos ES não abrem por `file://`) e abra `index.html`:

```sh
python3 -m http.server 8000   # depois http://localhost:8000
```

- **Contra a IA**: dificuldade fácil/normal/difícil/insano.
- **Contra um amigo**: crie a sala e passe o código de 6 letras, ou entre pela
  lista pública de salas. Link direto: `index.html#SALA=ABC123`.
- **Opções do host** (valem pros dois no PvP): bunny hop, dinheiro/loja,
  **bodycam**, **voz** (global ou por proximidade), mapa (Galpão Abandonado /
  Pátio de Contêineres), rounds p/ vencer. **Dá pra mudar tudo no meio da
  partida**: pausa (Esc / botão de pausa) abre o painel de opções — host
  edita e sincroniza na hora pro oponente (guest só vê); no PvE você é o
  host (inclui dificuldade da IA). Bhop/bodycam/voz/dinheiro valem na hora
  (desligar dinheiro encerra a fase de compra; ligar garante saldo mínimo
  de compra pros dois); mapa troca no próximo round. Pausa online **não**
  congela o oponente.

### Controles

| PC | Ação |
|---|---|
| WASD + mouse | mover / mirar (clique trava o mouse) |
| Shift / Espaço / Ctrl ou C | correr / pular / agachar |
| Clique / botão direito | atirar / mirar (ADS) |
| R | recarregar |
| 1–6 / rodinha | trocar de arma (1 por classe) |
| B | loja (fase de compra; sem dinheiro, escolha livre) |
| Tab / Esc | placar / pausa |

Celular: joystick esquerdo, arrastar à direita p/ mirar, botões de
atirar/mirar/pular/agachar/recarregar/trocar/comprar — tudo multi-touch.

### Regras

Rounds 1v1, primeiro a X rounds vence. Com dinheiro: fase de compra de 12s,
saldo inicial R$ 800, kill +300, vitória +1400, derrota +900. Sem dinheiro:
escolha qualquer arma na loja a qualquer hora. Barris vermelhos explodem,
vidro das janelas quebra, headshot multiplica o dano.

### Chat de voz (PvP, opção do host, default ligado/global)

Mesma lib WebRTC da partida (PeerJS `peer.call`/`answer`), sem servidor
de voz. Sinalização pelo broker público do PeerJS Cloud: host registra o
ID `fps-bx-<CÓDIGO>` e o guest conecta direto nele; a lista pública de
salas é um peer-lobby conhecido (`fps-bx-lobby-v1`) hospedado pelo
navegador de um jogador — conveniência, entrar por código não depende
dela. STUN + TURN (static-auth/freeturn) vão no `iceServers` próprio. O microfone só é pedido ao entrar no PvP com voz
ligada (ou ao tocar em **Ativar mic**); negado/sem mic, o jogo segue sem
voz. Botão **Mic** muta/desmuta; os chips no topo acendem pra quem está
falando (nível via AnalyserNode). Modos do host: **global** (volume cheio
sempre) ou **por proximidade** (ganho cheio até 4 m, silêncio a partir de
22 m, pan estéreo pro lado do oponente — atualizado por frame). Host pode
desligar a voz ou trocar o modo no meio da partida pelo painel da pausa.
PvE não tem voz.

### Modo bodycam (opção do host, default desligado)

Câmera no peito com lente olho-de-peixe, mira solta (free aim: a arma aponta
antes da câmera girar), tremor de passo/aterrissagem, exposição automática
estourando nas janelas, ruído de sensor + artefatos de compressão, data/hora
e REC no canto. Sem crosshair, sem flare anamórfico, sem DOF — igual ao
comentário do reel. Desligado = FPS normal com crosshair dinâmica.

## Estrutura

| Arquivo | Dono | O quê |
|---|---|---|
| `index.html`, `css/style.css` | core | menu pt-BR, HUD, loja, touch |
| `js/main.js` | core | jogo, input, física, rounds, rede (host), pós |
| `js/world.js` | core | galpão, luz, poeira, vidro/barris, pools de FX |
| `js/icons.js` | core | ícones icons-d2 (Solar CC BY 4.0) embutidos |
| `js/weapons.js` | armas | 36 armas, 6 classes |
| `js/ai.js` | IA | BotBrain |
| `js/multiplayer.js` | rede | Coop/Lobby PeerJS (dados+voz, peer-lobby) |
| `assets/` | assets | modelos/sons/texturas + `manifest.json` + `CREDITS.md` |

O loader tolera manifest ausente/parcial (fallback procedural/sintetizado),
com timeout e watchdog; prefere asset real quando existe. Chave de modelo/som
`<classe>_<id>` cai pra chave da classe.

## Visual / performance

Versões leves real-time das técnicas do reel: modular kit com bevel, aberturas
nas paredes, texturas PBR (map/normal/roughness) + anisotropia, sol baixo com
sombras suaves, faixas de luz, poeira suspensa, holographic sight, spring
recoil, luz dinâmica de muzzle, cápsulas com física, fumaça, bullet holes,
ricochete, vidro que estilhaça, barris explosivos, auto exposure, flare
anamórfico e grão de filme — tudo num passe de pós só (bloom só emissivo,
ACES). Sem path tracing real: AO é "baked feel" + bounce lights.

Qualidade Alta/Média/Baixa: pixelRatio cap, bloom/sombras/poeira por nível,
pools de partículas/tracers/cápsulas/decais, tick fixo 60 Hz.

## Testes

```sh
node --check js/main.js js/world.js
node --test tests/core.test.mjs
```

Créditos completos dos assets em `assets/CREDITS.md` (e resumidos no menu).
