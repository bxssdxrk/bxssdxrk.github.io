# Auditoria de armas — Noite Eterna v19 (para v20)

Método: leitura de `js/data.js`, `js/game.js`, `js/main.js`, `js/audio.js`, `js/sprites.js`;
`node tests/weapons.test.mjs` → **WEAPONS OK** (17 armas disparam/danificam, guest knives ok);
script de repro em `/tmp/audit.mjs` (importa `Game`/`data.js`, replica `weaponStats` que não é
exportado, roda simulações ao vivo). Nenhum código do jogo foi editado.

## Mecânica global (vale pra todas)

- `weaponStats` (game.js:97-103): `base + per*(lvl-1)`; **amount +1 nos níveis 4 e 7**
  (`floor((lvl-1)/3)`, exceto pentagram/garlic); evoluída: `dmg×1.9, cd×0.72, amount+1,
  area×1.35, dur×1.4, pierce+2` (só alcançável no lvl 8, via baú).
- `fireWeapons` (game.js:595-601): `dmg = s.dmg×might`, `amount = s.amount + stats.amount`,
  **`area = s.area × stats.area × 1.85`** (multiplicador escondido), `dur = s.dur×duration`.
  Timer: `w.timer -= dt; if >0 continue; w.timer = cd×cooldown` — o resto negativo é
  descartado, cd efetivo é até +1 frame (16,7ms) maior que o nominal.
- **pierce = acertos − 1**: projétil só morre quando `pierce < 0` (game.js:846-849).
  Repro: míssil pierce=1 danificou **2** inimigos. O comentário em data.js:9
  ("pierce = quantos inimigos atravessa") está errado/desatualizado.
- Projéteis com `hitSet: Map` (axe/cross/scythe/tracer) reacertam o mesmo inimigo a cada
  **0,38s**; com `Set` (missile/knives/fireball/poison) nunca reacertam.
- Crítico global em `damageEnemy` (game.js:510): 8%×luck, ×1.9 — inclusive pentagrama
  (% de maxHp também crita) e ticks de aura/poça.
- Velocidade real de projétil = `s.speed × 1.35 × projSpeed` (familiar ×1.3 sem projSpeed).
- Caps: `projs > 220` e `pools > 48` apagam os **mais antigos** (game.js:764-765), FIFO
  entre todas as armas. Sfx `hit` a cada acerto, com rate-limit de 30ms/nome (audio.js:286).
- Sprite de projétil desenhado com altura `2×pr.r` (game.js:2622+, sprites.js drawSprite) —
  sprite = hitbox quando o sprite existe (todos os `proj_*` existem). Fallback procedural é
  menor que a hitbox (missile r11 vs 17, fireball 15 vs 24, axe/cross ~34 vs 60/56) e
  **scythe/poison/meteor não têm fallback** (invisíveis se o sprite falhar).

## Tabela por arma

DPS nominal = dmg×amount/cd (alvo único, sem passivas/might, lvl1/lvl8/evo), salvo nota.
Área real já inclui ×1.85.

| Arma | Veredito | O que está errado (números exatos) | Correção sugerida |
|---|---|---|---|
| Chicote de Prata (whip) | **BROKEN (evo)** | Card: "Golpeia horizontalmente na direção do olhar, alternando os lados." OK no base (dir alterna ×face, game.js:622; alcance real 1,4×area = 233px lvl1, 360px lvl8). Mas **amount é binário**: amount≥2 só adiciona o golpe do outro lado; amount 3 (lvl7), 4 (evo) e passiva amount são desperdiçados. **Evo "roubam vida a cada acerto" sem teto**: `healPlayer(0.6)` por inimigo (game.js:628) — repro: 1 golpe em 40 inimigos curou **24 HP** (cd evo 0,72s → até ~33 HP/s). 2º golpe não cura nem tem cor de evo. dur/per-dur mortos (fx fixo 0,22s). DPS real/lado 8,9/33/87 (não 99/348 da fórmula com amount). Sfx slash ✓. | Cap de cura como garlic evo (acumular, máx 2,5/golpe) e curar nos dois lados; amount≥3 = +dmg ou 3º golpe; ou remover amount do whip e compensar dmg. |
| Míssil Arcano (missile) | MISMATCH | Card: "Dispara um projétil mágico contra o inimigo mais próximo." Sem homing (reta com jitter ±0,14 rad); todos os `amount` miram o **mesmo** inimigo no mesmo frame. `area` (26→40) é morta: r fixo 17, sem explosão — passiva area não faz nada. `dur` morta: life fixo 2,4s (passiva duration idem). pierce 1 = 2 acertos (evo 3 = 4, "atravessam fileiras" ✓). DPS 8,3/105,8/372. Sfx shoot ✓. | Mirar alvos distintos por projétil (como lightning) ou homing leve; usar `life = dur` e `r = 17×stats.area`. |
| Adagas Velozes (knives) | MISMATCH leve | Card confere (direção do movimento/face, leque 0,13 rad). `area` morta (r fixo 15), `dur` morta (life 1,6s), knock hardcoded 90 vs stat 30→58. pierce 1 = 2 acertos. Evo "enxurrada contínua em todas as direções": continua leque frontal de 4 adagas/0,42s — **não** é todas as direções. DPS 7,0/101,4/356,7. | Evo: distribuir ângulos em 360°; `life = dur+0,5`; knock = s.knock. |
| Machado Giratório (axe) | MISMATCH | Card confere no espírito (arco, gravidade 620, vy −430×projSpeed). `speed` stat morta (vx rand ±90); `area` morta: r = 30×stats.area — **evo "Machados gigantes que cobrem o céu inteiro" não aumenta o machado** (area×1,35 ignorado). knock fixo 200 vs 90→160. projSpeed muda a trajetória (sobe mais, gravidade fixa). DPS 8,2/94,6/332,8 (reacerto 0,38s). Sfx slash ✓. | `r = 30×stats.area×(evolved?1.35:1)` ou usar s.area/…; knock = s.knock. |
| Aura de Alho (garlic) | MISMATCH | Card confere. Mas tick **fixo 0,45s** (game.js:606): cd stat (0,50→0,36), passiva cooldown, duration e amount **não fazem nada**. knock fixo 60 vs 55→111. R real 157→274→370(evo). DPS em área 11,1/32,9/62,5 — a mais fraca em DPS, mas acerta todos no raio. Evo cura com teto 2,5/tick (5,5 HP/s) ✓. **Sem sfx** de tick. | `w.tick = s.cd × stats.cooldown` (recalibrar base pra ~0,45); sfx suave com rate-limit. |
| Tomos Orbitais (books) | MISMATCH | Card confere. cd/dur/speed/area stats **todos mortos**: giro fixo 2,6 rad/s (evo 3,4), órbita R=(155+11×lvl)×stats.area (166→243), sem pausa **já no base** — evo "sem pausa, girando sem parar" promete o que já existe; evo só dmg×1,9, +1 livro, giro mais rápido (R não cresce). Passivas cooldown/duration/projSpeed mortas; area só afasta a órbita (pode piorar a cobertura, hitbox do livro fixa 52). Reacerto por inimigo 0,42s compartilhado entre livros → DPS/inimigo 28,6/78,6/149,3 independente do nº de livros. amount 2→3(lvl4)→4(lvl7)→5(evo). Sem sfx. | Usar s.speed no giro e s.area na órbita (×1,85 daria 144→222, perto do atual); evo: R×1,35 e/ou bookCd menor. |
| Raio Celeste (lightning) | MISMATCH (evo) | Card: "Raios caem sobre inimigos aleatórios com dano brutal." Real: alvos distintos aleatórios a ≤1120px + splash 50% em raio area×1,85 (96→148→200) — splash não está no card (bônus). knock fixo 140 vs 40→75; dur morta (fx 0,24s). **Evo "Raios em cadeia que saltam de inimigo em inimigo": não há cadeia nenhuma**, só multiplicadores genéricos. DPS 8,8/104,9/369,1 (+splash). Sfx thunder ✓; sprite do raio fixo 220px vs splash 96–200 de raio. | Implementar cadeia (2–3 saltos, 60% dmg) ou reescrever desc da evo. |
| Bola de Fogo (fireball) | OK c/ ressalvas | Card confere; explode **a cada acerto** (pierce 2 = 3 acertos = 3 explosões, splash 60% em raio 115→192→260). dur morta (life 2,4s). Todos os projéteis miram o mesmo inimigo. Evo "incendeiam o campo": sem DoT de fogo, só maior. DPS nominal 12,5/148,6/**523** — topo do ranking (sem contar splash). Sfx shoot+explosion ✓. Sprite 48px vs explosão Ø230–520 (sem indicador de raio). | `life = dur+0,6`; talvez pierce 1 pra compensar DPS; burn na evo se manter a desc. |
| Água Benta (holy) | MISMATCH leve | Card confere. speed morta (voo fixo 0,55s interpolado da posição **atual** do jogador — a garrafa "segue" o jogador em movimento). Poça: tick fixo 0,4s com dmg cheio → DPS/poça 20/58,5/111,3, poças sobrepostas empilham; raio 130→220→297; slow 0,5s não documentado. knock da poça fixo 30 vs stat 25→53. Sem sfx no arremesso (`hit` ao pousar). Garrafa sprite Ø18px vs poça Ø260+. | Travar origem do voo no lançamento; sfx shoot no arremesso; documentar slow no card. |
| Cruz Bumerangue (cross) | MISMATCH (evo) | Card confere (vai e volta, homing pro jogador após dur×0,5, reacerto 0,38s). area morta (r=28×stats.area), knock fixo 220 vs 80→143. **Evo "perseguem os ímpios e nunca erram": não persegue inimigo nenhum**, idêntica ao base + genéricos. DPS 7,8/94,8/333,7. | Homing em inimigo na evo ou reescrever desc. |
| Lâmina Ricochete (tracer) | **MISMATCH (card)** | Card: "ricocheteia **entre inimigos**". Real: direção aleatória, atravessa inimigos (pierce 999, reacerto 0,38s) e **quica nas bordas da tela** (game.js:812-816). area morta (r 19), knock fixo 60 vs 45→80. Evo "Ricochetes eternos": dur×1,4 (7,34s), não eterno. Bounce sem clamp de posição: se a câmera/zoom empurrar a borda pra dentro além de 1 passo, oscila presa na borda (repro com overshoot < passo escapou; risco é condicional). DPS 7,9/93,7/329,6. | Ricochete real em inimigo (ao acertar, redirecionar pro próximo) ou corrigir card pra "quica nas bordas da tela"; clamp na borda ao quicar. |
| Pentagrama Final (pentagram) | **BROKEN (coop) + MISMATCH** | Card: "Raramente apaga todos os inimigos da tela de uma vez." Real: chance (0,35+0,08×lvl)×luck = **43% lvl1 → 99% lvl8**, cd 45→20,5s; mata não-elites a ≤1400px (não é "a tela": com zoom out a tela passa disso; zoom normal cobre), elite/boss −25% maxHp. Comentário data.js:146-147 ("amount = chance em %") é falso: amount/dmg/area/might/duration/projSpeed mortos; só cd (passiva cooldown ✓) e luck importam. **Sem evolução.** **Guest: elite/boss recebe 25% de maxHp=100 do snapshot = 25 de dano** (repro: fila `dmg:48` com crit) em vez de 25% do HP real do host. Sfx evolve ✓. | Guest mandar flag `pct:0.25` e host calcular; corrigir comentário; card mencionar chance/cd ou reduzir chance lvl8. |
| Foice do Ceifador (scythe) | MISMATCH leve | Igual à cruz (home dur×0,55, life dur+1,4, reacerto 0,38s, knock = s.knock ✓). area morta (r=34×stats.area) → evo "Foices colossais" não cresce. DPS 9,5/112,2/394,9. Sfx slash ✓. | `r ×= 1.35` na evo (idem axe/cross). |
| Nova Glacial (frost) | MISMATCH | Card confere (congela 0,9s, evo 1,6s, +slow 1,6s). **amount totalmente ignorado**: 1 nova só, mesmo lvl8 (amount 3) + passiva amount — repro confirmou dmg único 43,1. duration morta (freeze fixo), speed morta. Raio 278→446→602. DPS real 5,4/20,6/54,4 (fórmula com amount daria 61,9/217,8 — ilusão). Evo "congela a horda inteira": só raio×1,35 + freeze maior. Sfx thunder (genérico). **Guest: freeze/slow não são transmitidos** (repro: só `dmg` na fila) — no host o inimigo não congela. | amount = novas em sequência ou +freeze/dmg por amount; transmitir freeze no batch de dano (`frz` no host). |
| Adagas Venenosas (poison) | OK c/ ressalvas | Card confere: veneno = 55% do dmg/s por 3s (total +165% do acerto), via `poisonDps` (game.js:710, 519). Metade mira o mais próximo, metade vai na direção do movimento. area/dur mortos (r 16, life 1,7s), knock fixo 60 vs 35→63. pierce 2 = 3 acertos. **Sem evolução** (única além do pentagrama). Veneno ignora armadura/blindado e mata via killEnemy ✓; guest transmite `ps` ✓. DPS direto 16,4/143,5/473,4 (+veneno) — 2ª maior. | Criar evo (ex.: exige luck/might) ou aceitar; `life = dur+0,5`. |
| Chuva de Meteoros (meteor) | OK c/ ressalvas | Card confere: cai em 0,62s no alvo ±50px, explosão raio 176→279→377, dmg cheio em todos. speed/dur mortos, knock fixo 380 vs 300→440. Sem sfx no lançamento (explosion ao cair ✓); marca no chão é elipse (ry=0,7r) mas o acerto é círculo r — subestima a área vertical. DPS 11,3/125/439,8 (×alvos na área). | Marca circular = raio real; sfx de lançamento. |
| Familiar Sombrio (familiar) | **BROKEN (balanceamento)** | Card confere no base. area/dur mortos (mordida r34 fixo, busca 900px); projSpeed/area/duration passivas mortas; cooldown afeta mordida (mín 0,18s). **Evo conta em dobro**: amount lvl8=3, +1 genérico da evo, +2 hardcoded (game.js:875) = **6 morcegos** (repro), cada um 67,3 dmg/0,245s. DPS teórico total: 23,6 / 312 (3×104) / **~1650 (6×275)** — 3–5× qualquer outra arma (limitado na prática por tempo de voo, todos perseguem o mesmo alvo). Sem sfx de mordida. Sprite Ø68 = hitbox ✓ (bob ±7px visual). | Remover o +2 hardcoded (evo = 4 morcegos) ou reduzir dmg/cd da evo; espalhar alvos entre familiares. |

Escala por nível: toda arma muda algo a cada nível (dmg↑ e cd↓ sempre; pentagram cd↓ +
chance +8pp; garlic dmg↑/área↑; books **só dmg** nos níveis sem amount — cd/speed/dur/area
mortos, órbita +11px escondida). Monotônico em tudo que é usado; nenhum nível é regressão,
mas vários `per` são decorativos (speed/dur/area/knock conforme a arma, tabela acima).

## Evoluções (15/17 — faltam pentagram e poison)

Gatilho (game.js:1083-1100): baú, arma lvl 8 + passivo exigido ≥1, prioridade sobre outros
prêmios, várias evos por baú até o nº de prêmios (1/3/5 por roll×luck; boss 3/5). Repro:
baú de boss evoluiu whip e ignorou poison lvl8 (sem evo). Hint no card (main.js:496) aparece
já no lvl7→8, correto após a escolha. Passivo exigido confere com data.js:326-452 em todos.

| Evo | Receita | Promessa vs real |
|---|---|---|
| Chicote Sanguinário | whip+heart | Rouba vida ✓ mas **sem teto** (ver whip) |
| Aura Devoradora | garlic+regen | Maior + drena ✓ (teto 2,5/tick) |
| Biblioteca Viva | books+cooldown | "Sem pausa" já era verdade; só +dmg/+1 livro/giro 3,4 |
| Machados do Juízo | axe+area | "Gigantes" ✗ tamanho igual |
| Cometa Arcano | missile+duration | Maior ✗ (r fixo); rápido ✓; atravessa ✓ (pierce 3=4 acertos) |
| Tempestade de Adagas | knives+projSpeed | "Todas as direções" ✗ leque frontal |
| Fúria dos Céus | lightning+cooldown | "Cadeia" ✗ não implementado |
| Inferno Portátil | fireball+might | "Incendeiam" ✗ sem burn; explosão colossal ✓ |
| Dilúvio Sagrado | holy+duration | ✓ poças maiores e mais longas |
| Cruz do Destino | cross+luck | "Perseguem/nunca erram" ✗ |
| Lâmina Infinita | tracer+speed | "Eternos" ✗ dur 7,34s |
| Ceifa do Abismo | scythe+curse | "Colossais" ✗ tamanho igual |
| Zero Absoluto | frost+growth | Parcial: raio 602 + freeze 1,6s |
| Enxame do Familiar | familiar+omni | Multiplica ✓ **demais** (3→6, dobro do genérico) |
| Apocalipse Ígneo | meteor+area | ✓ genéricos bastam |

## Passivas que afetam armas (recalcStats game.js:194-218)

| Passiva | Card | Real |
|---|---|---|
| Força Bruta (might +10%×5) | "todo o dano" | ✓ todas via dmg pré-multiplicado (incl. poça/veneno/livros/familiar); ✗ pentagrama |
| Círculo Ampliado (area +10%×5) | "área de efeito das armas" | Parcial: whip/garlic/lightning/fireball/holy/frost/meteor (raio), axe/cross/scythe (r do projétil), books (só órbita); **morta** em missile/knives/tracer/poison/familiar/pentagram |
| Projéteis Velozes (projSpeed) | "velocidade dos projéteis" | Parcial: missile/fireball/knives/cross/tracer/scythe/poison/axe; morta em holy/meteor/familiar/books e não-projéteis |
| Efeito Prolongado (duration +15%×5) | "duração dos efeitos" | Parcial: axe/cross/scythe/tracer (life/home), holy (poça); morta em missile/knives/fireball/poison (life fixo), frost (freeze fixo), garlic/books/whip/lightning/meteor/familiar/pentagram |
| Projétil Extra (amount +1×2, +meta, +pacto = até +4) | "+1 projétil a **todas** as armas" | ✗ garlic/frost/pentagram: zero; whip: binário (teto 2 golpes); books +1 livro, familiar +1 morcego, resto +1 projétil/strike |
| Relógio Quebrado (cooldown −8%×5, piso 0,35) | "recarga das armas" | Parcial: todas com timer + mordida do familiar; **morta em garlic e books** |
| Trevo da Sorte (luck) | "itens e críticos" | ✓ crit 8%×luck, drops, baú, pentagrama; não afeta a cruz apesar da receita |

## Coop (guest dispara, host autoritativo)

- Guest roda `fireWeapons`/`updateFamiliars`/`updateProjectiles` locais; `damageEnemy`
  enfileira batch por frame (merge por id: soma dmg, ps=max, crit=OR, knock/ang do 1º),
  host aplica com clamps (dmg ≤99999, knock ≤600, ps ≤9999, distância ≤1800 do guest)
  e crit pré-rolado (game.js:508-517, 1720+, 1844+). Batch >200 ids/frame: excedente
  **descartado em silêncio**.
- Quebrado no guest: **pentagrama vs elite/boss** (25 de dano, ver tabela) e **freeze/slow
  do frost e slow da poça** (só locais, host não recebe). Cura de whip/garlic evo é local ✓.
- Visuais remotos truncados: projéteis 64, poças 16, fx 16 por mensagem (15Hz guest /
  12Hz host); projétil remoto sem `r` usa default (axe/cross/scythe remotos não refletem
  passiva area do dono). Garlic/books/familiares remotos via `state` ✓.
- Morto não ataca (fireWeapons/updateFamiliars retornam; projs/pools limpos ao cair) ✓.

## Performance no máximo

- Tracer evo + amount+4 + cooldown piso: 8 projéteis/0,25s × life 7,34s ≈ **238 vivos só
  dele** > cap global 220 → apaga projéteis antigos de outras armas.
- Holy evo + amount+4 + duration máx: ~210 poças teóricas vs cap 48 → poças somem antes
  de expirar (DPS real bem menor que o teórico, e o jogador não sabe).
- `forEachNear` com raio grande (frost evo + area máx ≈ 902px) varre ~270 células de
  110px por cast; lightning varre todos os inimigos por cast. Aceitável, mas é o hot path.
- Números de dano cap 70×quality; partículas cap 520×quality; sfx com rate-limit ✓.

## Outliers de balanceamento (DPS nominal alvo único, evo)

Familiar ~1650 (teórico) ≫ Fireball 523 > Poison 473+veneno > Meteor 440 > Scythe 395 >
Lightning 369+splash > Missile 372 > Knives 357 > Cross/Axe/Tracer ~330 ≫ Whip 87/lado,
Garlic 62,5 (área), Frost 54,4 (CC), Books 149/inimigo, Holy 111/poça.
No lvl1 o espalhamento é menor (5,4 frost a 28,6 books/inimigo; poison 16,4 e familiar
23,6 já fortes). O salto lvl8→evo é ~2,6× (dmg×1,9 ÷ cd×0,72 × amount) em quase todas —
exceto garlic/books/frost/whip, onde amount/cd mortos reduzem o ganho pra ~1,9×.

## Top correções pra v20 (ordem)

1. Familiar evo: remover +2 hardcoded (6→4 morcegos).
2. Whip evo: teto de cura por golpe (2,5) + curar nos dois lados.
3. Guest: pentagrama %maxHp calculado no host; transmitir freeze/slow.
4. Cards/evos que mentem: tracer (ricochete), lightning evo (cadeia), cross evo
   (perseguição), knives evo (direções), axe/scythe evo (tamanho via r×1,35).
5. Passivas mortas: garlic tick = s.cd×cooldown; life = dur em missile/knives/fireball/
   poison; amount em frost (novas sequenciais) e whip (3º golpe ou +dmg); area em
   missile/knives/tracer/poison (r×stats.area).
6. Evo pra poison (e decidir pentagrama); corrigir comentário do pierce/amount em data.js.
7. Caps 220/48: subir, ou cap por arma, pra tracer/holy não apagarem o resto.
