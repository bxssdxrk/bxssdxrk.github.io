# Modelos meme (easter egg Triple Baka)

4 modelos utilizáveis, todos GLB rigados (skin + joints), baixados sem login e
verificados localmente (parse GLB + teste de pose por skinning em Python para os
3 rigados aqui). Personagens pertencem aos respectivos donos (Nintendo/Game Freak,
Nickelodeon, Noxa/criador do Tung Tung Tung Sahur); uso é fan/easter egg.

## pikachu.glb — 262 KB (267.392 B)
- Fonte: https://github.com/himanshupapola/Three_js_Meta_World (`static/pikachu.glb`)
- Autor do repo: himanshupapola. Sem licença declarada no repo. Modelo parece
  rip/conversão de jogo Pokémon (`pm0025_00_pikachu`), © Nintendo/Game Freak.
- Formato: GLB, 1 mesh (4 primitivas, ~2,8k verts), 4 texturas embutidas,
  48 joints, 3 animações embutidas (Front Flip, Happy Idle, Walking).
- Bones (nomes ingleses, com rotação de repouso — retarget por delta do repouso):
  Origin, Waist, Hips, Spine1, Spine2, Head, L/R Shoulder, L/R Arm,
  L/R ForeArm, L/R Hand, L/R Thigh, L/R Leg, L/R Foot, L/R Toe,
  LEar1-3/REar1-3, Tail1-3 (+ End*).
- Raiz `Pikachu` tem escala 0.0254 e rotação própria; altura final ~1,3 un.

## tung-tung-tung-sahur.glb — 815 KB (833.880 B)
- Fonte da mesh: https://github.com/rotcivosk/Tung-Tung-Tung-Sahur
  (`Assets/Models/source/model.glb`, 4,7 MB, 71k verts, estática, textura 2048²).
  Sem licença declarada no repo.
- O que foi feito aqui (`research/memes/rig_glb.py`): decimação por clustering
  (71k → 8.452 verts / 17.838 tris), textura 2048 → 1024 JPEG, normalização
  (altura 1,7, pés em y=0, frente +Z) e rig novo com bones nomeados MMD.
- Bones (20, nomes MMD padrão — retarget direto por nome):
  センター, 下半身, 上半身, 上半身2, 首, 頭, 左肩/左腕/左ひじ/左手首,
  右肩/右腕/右ひじ/右手首, 左足/左ひざ/左足首, 右足/右ひざ/右足首.
  Pesos por região espacial (suaves) — torto aceitável, braços na cintura no repouso.

## spongebob.glb — 1,3 MB (1.288.772 B)
- Fonte da mesh: https://github.com/Mikewei-lei/spongebob-3d (`spongebob.glb`,
  714 KB, 77 peças caixa/cilindro/esfera com materiais coloridos, estática).
  Sem licença declarada no repo. Bob Esponja © Nickelodeon.
- Feito aqui: peças fundidas num mesh skinned (17.705 verts / 22.788 tris,
  9 materiais), girado para frente +Z, altura 1,5, mesmo rig MMD de 20 bones
  do Tung. Visual "bloco de montar" low-poly, reconhecível (olhos, gravata,
  calça quadrada, mãos amarelas).

## penguin.glb — 925 KB (946.904 B) — SUBSTITUTO do Pinguim do Club Penguin
- Fonte: https://mint.gg/free-3d-models/cartoon-penguin (download direto,
  sem conta). Licença CC0 1.0 declarada na página. É um pinguim cartoon
  genérico (não é o modelo do Club Penguin, que só achei em Sketchfab/DA
  com login), mas lê como "pinguim meme" dançando.
- Mesh original estática 11.413 verts / 18.728 tris, 3 texturas 2048 → 1024.
  Rig MMD de 20 bones igual aos acima (nadadeiras = braços, pés = 足首),
  altura 1,3, frente +Z.

## Mapeamento de bones → MMD
- tung / spongebob / penguin: nomes já são os bones MMD padrão (lista acima).
  Faltam de propósito: 全ての親, グルーブ, 腰, IK (左足ＩＫ etc.), dedos, olhos —
  na coreografia, ignorar tracks desses bones ou dobrar グルーブ/腰 no センター.
  Repouso = identidade (sem rotação), então aplicar a rotação do .vmd direto
  no bone de mesmo nome funciona (aproximado: proporções diferentes).
- pikachu: Origin→センター, Waist/Hips→下半身, Spine1→上半身, Spine2→上半身2,
  Head→頭 (sem 首 separado), LShoulder→左肩, LArm→左腕, LForeArm→左ひじ,
  LHand→左手首 (idem R→右), LThigh→左足, LLeg→左ひざ, LFoot→左足首,
  LToe→左つま先 (idem R). Orelhas/rabo sem track: deixar no repouso ou
  balançar procedural. Bones têm rotação de repouso: aplicar
  `q_final = q_repouso * q_vmd_convertido` (delta), não substituir direto.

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
