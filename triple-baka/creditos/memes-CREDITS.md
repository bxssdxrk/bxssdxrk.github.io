# Modelos meme (easter egg Triple Baka)

4 modelos utilizáveis, todos GLB rigados (skin + joints), baixados sem login e
verificados localmente (parse GLB + teste de pose por skinning em Python para os
3 rigados aqui). Personagens pertencem aos respectivos donos (Nintendo/Game Freak,
Nickelodeon, Noxa/criador do Tung Tung Tung Sahur); uso é fan/easter egg.

## pikachu.glb — 208 KB (212.640 B)
- Fonte: https://github.com/himanshupapola/Three_js_Meta_World (`static/pikachu.glb`)
- Autor do repo: himanshupapola. Sem licença declarada no repo. Modelo parece
  rip/conversão de jogo Pokémon (`pm0025_00_pikachu`), © Nintendo/Game Freak.
- Formato: GLB Draco, 1 mesh (4 primitivas, ~2,8k verts), 4 texturas embutidas,
  48 joints. Animações embutidas originais removidas no bake (abaixo).
- Bones (nomes ingleses): Origin, Waist, Hips, Spine1, Spine2, Head,
  L/R Shoulder, L/R Arm, L/R ForeArm, L/R Hand, L/R Thigh, L/R Leg,
  L/R Foot, L/R Toe, LEar1-3/REar1-3, Tail1-3 (+ End*).
- Bake rodada 2 (`research/memes/pikachu-bake.py`): esqueleto assado p/ repouso
  identidade (era rotação de repouso enorme + raiz escala 0,0254; retarget por
  delta girava nos eixos locais tortos). Geometria/pesos/texturas intactos,
  repouso skinned idêntico (verificado, desvio 0). Frente continua −Z (Draco
  não decodifica offline): retarget usa giroY=π + espelho de quaternion, sem
  delta. Correções de pose/fatores/balanço orelhas-rabo e altura/chao/perna
  novos em `research/memes/pikachu-params.md`.

## tung-tung-tung-sahur.glb — 1,1 MB (1.129.028 B)
- Fonte da mesh: https://github.com/rotcivosk/Tung-Tung-Tung-Sahur
  (`Assets/Models/source/model.glb`, 4,7 MB, 71k verts, estática, textura 2048²).
  Sem licença declarada no repo.
- Refeito na rodada 2 (`research/memes/tung_rig.py`, prova em
  `research/memes/tung-before-poses.png` → `tung-after-poses.png`): decimação
  por clustering com bucket de UV (71k → 13.623 verts / 20.024 tris; a antiga
  misturava UVs e deixava a textura em mosaico), textura 2048 → 1024 JPEG,
  altura 1,7, pés em y=0, frente +Z, eixo do corpo em x/z=0.
- Bones (20, nomes MMD padrão — retarget direto por nome):
  センター, 下半身, 上半身, 上半身2, 首, 頭, 左肩/左腕/左ひじ/左手首,
  右肩/右腕/右ひじ/右手首, 左足/左ひざ/左足首, 右足/右ひざ/右足首.
  Pivôs no eixo do tronco (antes z=0 era a frente do rosto), pesos por
  distância aos segmentos dos ossos, membrana fundida braço/tronco e taco/perna
  removida, taco rígido na mão direita (encurtado a 55% p/ não espetar o chão)
  e repouso assado em T-pose MMD — aplicar rotação do .vmd direto, sem
  correção de braço/cotovelo (app: `braco:0, cotovelo:0, zOff:0, perna:5.3,
  chao:0.04`).

## spongebob.glb — 1,7 MB (1.723.124 B)
- Fonte da mesh: https://github.com/Mikewei-lei/spongebob-3d (`spongebob.glb`,
  714 KB, 77 peças caixa/cilindro/esfera com materiais coloridos, estática).
  Sem licença declarada no repo. Bob Esponja © Nickelodeon.
- Re-rig rodada 2 (`research/memes/spongebob-rig.py`, dono M1): o rig anterior
  (pesos espaciais gaussianos, braços p/ baixo no repouso) deformava torto —
  calça/camisa viravam pirâmide, braço com ~15-19% de peso de torso, sapato
  ~22-30% fora do tornozelo, topo 100% cabeça. Agora: peças separadas com
  peso por peça (membro sem peso de torso e vice-versa), braços girados p/
  T-pose horizontal do MMD (junta do ombro fora da caixa, cotovelo no meio
  do braço, joelho na meia, tornozelo no topo do sapato, juntas em z=-0,04 =
  centro real do corpo), corpo com gradiente longo em y (mesma função p/
  caixa/camisa/calça/cara — cara não descola, esponja dobra suave sem vinco),
  caixas/braço/perna subdivididos. 27.139 verts / 37.260 tris, 9 materiais,
  frente +Z, altura 1,5, pés y=0, mesmos 20 bones MMD (nomes/ordem iguais).
- IMPORTANTE integração: tirar `braco: 8, cotovelo: 33` do spongebob no
  retarget (correção era p/ repouso antigo; com T-pose ela entorta de novo).
  Provado em three.js 0.171 headless + skinning offline com frames reais do
  miku.vmd (`research/memes/spongebob-prova-three.png`, `spongebob-pose.py`):
  stretch de aresta p99 máx 11,5x -> 1,7x; junta de braço dentro da caixa
  0,1% dos frames amostrados.

## penguin.glb — 462 KB (473.452 B) — Pinguim do Club Penguin (remodelado)
- Pedido do bx (rodada 2): https://sketchfab.com/3d-models/club-penguin-recreation-newer-version-de2465c3d71d4ef8a5b9abf87128cda7
  ("Club Penguin recreation (new[er] version)", LukeTheLPSWolf/LukeTheADKWolf).
  API pública confirma `isDownloadable: true`, licença CC BY 4.0, 16.124
  verts / 32.188 faces, 6 materiais, 0 texturas — MAS o endpoint de download
  (`api.sketchfab.com/v3/models/<uid>/download`) responde 401
  "Authentication credentials were not provided" sem login. Não criamos conta
  nem contornamos o login (nem extração do viewer). Se o bx logar um dia e
  baixar, é só rigar esse GLB no lugar deste.
- Alternativas fiéis sem login também barradas: Printables "Club Penguin
  Figure" (NebulaNoob) = Cloudflare 403 da VM; Cults3D/MakerWorld/CGTrader =
  conta; Poly Pizza/OpenGameArt = sem Club Penguin; Thingiverse = tinkercad
  cru. Sobrou remodelar fiel ao design (referência: thumbnail público do
  modelo do bx, cores amostradas dele: azul #2e47ab, laranja #e48100).
- Feito aqui (`research/memes/penguin-build.py`, reproduzível): corpo oval
  teardrop pontudo azul, barriga branca, olhos juntinhos c/ pupila, bico
  laranja em domo, nadadeiras longas, pés laranja grandes; materiais flat
  sem textura (igual ao original), 8.236 verts / 16.000 tris, 4 materiais.
  Rig MMD de 20 bones igual aos acima, skin por peça (rosto no 頭, nadadeira
  ao longo de 腕/ひじ/手首, pé no 足首), altura 1,3, pés y=0, frente +Z —
  mesma interface do app.js (altura/perna/cotovelo inalterados).
  Club Penguin © Disney; uso fan/easter egg.

## Mapeamento de bones → MMD
- tung / spongebob / penguin: nomes já são os bones MMD padrão (lista acima).
  Faltam de propósito: 全ての親, グルーブ, 腰, IK (左足ＩＫ etc.), dedos, olhos —
  na coreografia, ignorar tracks desses bones ou dobrar グルーブ/腰 no センター.
  Repouso = identidade (sem rotação), então aplicar a rotação do .vmd direto
  no bone de mesmo nome funciona (aproximado: proporções diferentes).
- pikachu: Origin→センター, Hips→下半身 (Waist sem track), Spine1→上半身,
  Spine2→上半身2, Head→頭+首 dobrado, LShoulder→左肩, LArm→左腕,
  LForeArm→左ひじ, LHand→左手首 (idem R→右), LThigh→左足, LLeg→左ひざ,
  LFoot→左足首, LToe→左つま先 (idem R). Repouso identidade (bake): aplicar a
  rotação do .vmd direto, com espelho `q→(−x,y,−z,w)` + giroY=π no Origin
  (frente −Z) e as correções/fatores/balanço de `pikachu-params.md`.
  Orelhas/rabo sem track: balanço procedural (params).

## Não encontrados utilizáveis sem login (verificado)
- Homer Simpson, Patrick Estrela, CJ (GTA SA): existem PMX MMD ótimos
  (SAB64: Homer/Patrick/Bob/Pikachu; NootNoot640: CJ) no DeviantArt, mas o
  download do DA hoje exige login (bundle do site confirma `mustLogIn`;
  gallery-dl com token público tomou 429). BowlRoll (Pikachu TDA) também é
  `download_control=login`. Sketchfab (CJ/Homer/Club Penguin rigados, CC)
  exige login para baixar. Steam Workshop DesktopMMD (Bob do SAB64) exige
  conta dona do app (anônimo: "not available from this account").
- Se o bx logar no DeviantArt um dia, os PMX do SAB64/NootNoot640 entram
  direto no MMDLoader sem retarget — melhor upgrade futuro.

## homer.glb — 1,1 MB — Homer Simpson (remodelado)
- Fontes públicas barradas: Models Resource (403 Cloudflare), Sketchfab
  (download 401 sem login), Poly Pizza/OpenGameArt (nada), GitHub (só cabeça),
  DeviantArt/BowlRoll (login). Remodelado fiel com primitivas aqui
  (`research/memes/homer/homer-build.py`, precedente penguin): pele amarela,
  camisa branca/barriga, calça azul, focinho bege, 2 fios no topo.
  20 bones MMD, T-pose identidade, frente +Z, altura 1,8. © Disney/20th Century Fox.

## cj.glb — 323 KB — CJ (GTA San Andreas)
- Fonte: github.com/skogaby/ddr-world-universal-modpack (Apache-2.0),
  `Carl Johnson/pl_cj00` — CJ clássico (regata branca, jeans, tênis preto),
  rip GTA SA conformado ao esqueleto DDR (T-pose, frente +Z, pesos suaves).
  Remapeado pros 20 bones MMD (`research/memes/cj/cj_rig.py`), altura 1,85.
  Personagem/mesh/texturas © Rockstar/Take-Two.

## patrick.glb — 81 KB — Patrick Estrela
- Fonte: github.com/smsheik1/wiggly (sem LICENSE), DAE rigado origem
  "GameCube - SpongeBob: Lights, Camera, Pants!" (rip de jogo, bones pat_*).
  Weights originais remapeados pros 20 bones MMD
  (`research/memes/patrick/patrick-build.py`), altura 1,4. © Nickelodeon.
