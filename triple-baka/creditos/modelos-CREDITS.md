# Triple Baka — modelos MMD escolhidos (Frente A, 2026-12-30)

Resultado curto: **nenhum modelo público testado tinha `上半身1`** (Sour, YYB, TDA Append,
TDA Convergence, Kai, Neineru — parse completo em `candidates.txt`). O bone foi **adicionado
via edição cirúrgica do PMX** (`pmx_fix.py`, append no fim da lista de bones = nenhum índice
existente muda; weights/IK/morphs/rigid bodies intactos; reparse até EOF exato nos 3).
"Paired with 下半身" do README do motion = **mesma posição do 下半身** (confirmado em
distribuições do mesmo autor, Seto: "センター, グルーブ, 腰, and 上半身 is in the same spot
as 下半身"; cadeia `上半身 > 上半身1 > 上半身2`). `腰`/`上半身` foram movidos exatamente
para a posição do `下半身`. `センター`/`グルーブ` ficaram onde estavam: no motion o
`センター` só translada (rotação = 0 em 5197 frames, verificado) e `グルーブ`/`腰` não
têm frames — pivot deles não afeta a postura.

Cadeia final verificada nos 3 (prova em `final_proof.txt`):
`全ての親 > センター > グルーブ > 腰 > {下半身, 上半身 > 上半身1 > 上半身2}`,
com 腰 = 下半身 = 上半身 na mesma posição.

## Miku — Sour式初音ミク Ver.1.02 (White)
- Autor: Sour暄 (Sourxuan), com YYB e REMmaple nos agradecimentos
- Fonte: https://bowlroll.net/file/146103 (grátis, sem senha/login; baixado 2026-12-30)
- Licença (ReadMe.txt, copiado p/ `assets/models/miku/README-Sour.txt`): uso não-comercial,
  sem R18/política/religião; **edição e redistribuição permitidas** mantendo o estilo Sour,
  sem transplantar partes para outros estilos, anexando o readme original + readme do editor.
  Personagem sob Piapro Character License (Crypton). → É o mais limpo dos 3 para GitHub Pages.
- Bones: 319 → 320 (adicionado `上半身1[319]`, pai `上半身[5]`, `上半身2[6]` reparentado).
  Já tinha 全ての親/センター/グルーブ/腰/下半身/上半身/上半身2.
- Tamanho final: `model.pmx` 2,69 MB + texturas 1,73 MB = **4,41 MB** (50.446 faces, 131 morphs).
  Texturas 2048→1024 PNG; só as referenciadas (variante Black descartada).
- Morphs faciais: まばたき/笑い/ウィンク/ウィンク右/ウィンク２/びっくり/あいうえお/真面目/
  困る/にこり/怒り/なごみ/はぅ/はちゅ目/じと目/ω/□/▲/ワ etc. Cobertura do FACIAL_Miku:
  13/18 morphs core (≥5 frames), 2656/2794 frames (95%). Faltam 優しい, ハミーセ下, てへぺろ…

## Teto — Tda式重音テトAP (TDA Kasane Teto Append)
- Autores: Tda (modelo base Append) e Re:YaMa* (edição Teto); personagem de TwinDrill
- Fonte: https://bowlroll.net/file/11311 (grátis, sem senha/login; baixado 2026-12-30)
- Licença (readme_English.txt, copiado p/ `assets/models/teto/`): Teto Character License +
  Piapro Character License; uso não-comercial (comercial só com permissão da TwinDrill + Tda);
  sem R18; **redistribuir o original sem edição é proibido; modelo editado pode ser
  distribuído** anexando os termos JP+EN e creditando "Type Tda Kasane Teto Append",
  Tda e ReYaMa e o editor. Nosso PMX é editado (bones + texturas) e os termos vão junto —
  ainda assim é o elo mais fraco dos 3 para hospedar em Pages; crédito visível na página é obrigatório.
- Bones: 150 → 152 (não tinha `腰` nem `上半身1`: adicionados `腰[150]` pai グルーブ e
  `上半身1[151]`; 下半身/上半身 reparentados para 腰; pernas já eram filhas do 下半身).
- Tamanho final: `model.pmx` 2,08 MB + texturas 7,12 MB = **9,20 MB** (50.064 faces, 56 morphs).
  Texturas DDS 2048/1024 → PNG ≤1024 (DDS não carrega no TextureLoader do three.js);
  sphere .spa/.bmp mantidos (≤256). É a mais pesada; dá pra baixar p/ 768px se o celular sofrer.
- Morphs faciais: まばたき/笑い/ウィンク/ウィンク右/ウィンク２/びっくり/あいうえお/真面目/
  困る/にこり/怒り/なごみ/はぅ/てへぺろ/ω/□/▲/ワ etc. Cobertura do FACIAL_Teto:
  12/12 morphs core, 4449/4532 frames (98%).

## Neru — カイ式亞北ネル Ver.1.02 (Kai-style Akita Neru, roupa default + smartphone)
- Autor: カイ (Kai); personagem 亞北ネル de Smith Hioka, sob Piapro Character License
- Fonte: https://bowlroll.net/file/120380 (grátis; chave pública `1101` citada na
  distribuição, sem login; baixado 2026-12-30)
- Licença (ReadMe(1) 利用規約, copiado p/ `assets/models/neru/README-Kai.txt`): seguir PCL/
  guideline da Crypton; comercial só consultando; **redistribuição secundária sem
  consentimento proibida; modelo editado pode ser distribuído** respeitando as condições
  (sem "pegar partes", manter PCL). Nosso PMX é editado e o readme vai junto; crédito na
  página obrigatório. Alternativa se quiserem zero risco: pedir consentimento ao Kai
  (contato no readme) ou trocar pela Neineru (abaixo), que tem os mesmos termos TDA/vk.
- Bones: 229 → 230 (adicionado `上半身1[229]`; já tinha 全ての親/センター/グルーブ/腰).
- Tamanho final: `model.pmx` 3,69 MB + texturas 2,20 MB = **5,89 MB** (86.115 faces — a mais
  pesada em geometria; 196 morphs incl. cores/roupa/smartphone). BMP/TGA → PNG ≤1024;
  apêndices do zip (amostras/UV, ~80 MB) descartados.
- Morphs faciais: まばたき/笑い/ウィンク/ウィンク右/ウィンク２/びっくり/あいうえお(+variantes)/
  真面目/困る/にこり/怒り/なごみ/はぅ/ワ/ω/▲ etc. Cobertura do FACIAL_Neru:
  6/6 morphs core, 227/302 frames (75% — o resto é morph de 1 frame tipo 感嘆/いいね).

## Cobertura do motion (verificado contra research/raw/*_Triple Baka.vmd)
Todos os bones com >6 frames existem nos 3 modelos (センター/下半身/上半身/上半身1/上半身2/
首/頭/ombros/braços/mãos/dedos/pernas/足ＩＫ/全ての親). Bones ausentes são lixo DIVA de
1–6 frames (j_*, tl_*, n_*, 左/腕D…, 全ての親2) — ignoráveis no loader.

## Candidatos baixados e rejeitados (research/models/, zips + extraídos)
- YYB式初音ミク v1.02 (bowlroll 52777, sem senha): sem 上半身1; 51k faces, 132 morphs.
  Boa reserva da Miku; Sour ganhou pela licença de redistribuição explícita + menos textura.
- TDA Convergence Neru Append (65133): rig com dezenas de bones "リズム"/grant — risco no
  MMDLoader; texturas TGA; zip 20 MB. Rejeitada.
- Tda式改変亞北ネル ねいねるVer (188239, chave pública neineru): sem 上半身1, 41k faces,
  roupa "off" (não é a default). Reserva leve da Neru.
- Tda式改変重音テト・デフォ服 1.02 (166919) e 亞北ネル・デフォ服 0.79 (84842), do vk:
  seriam o trio default ideal com a Sour, mas têm senha no BowlRoll que só consta no
  Nicoseiga (403 sem login) — fora do critério "download direto sem login". Não baixadas.
- Tda式初音ミク・アペンド 1.10 (4576): 17,3 MB o zip; Append combinaria com a Teto, mas
  Sour é mais leve e com licença melhor. Não baixada (só conferido tamanho/ausência de senha).

## Ferramentas (research/models/)
- `bowlroll_dl.py` — download BowlRoll sem login (chave opcional)
- `pmx_parse.py` — parser PMX mínimo (header/texturas/materiais/bones/morphs + offsets)
- `pmx_fix.py` — adiciona 上半身1 (e 腰 se faltar), reparenta, alinha pivots, renomeia
  texturas; self-check por reparse
- `build_assets.py` — monta `assets/models/{miku,teto,neru}/model.pmx` + texturas
- `candidates.txt` / `final_proof.txt` — provas de bones antes/depois

## Avisos para a página
- Motion é A-pose DIVA; os 3 modelos são T-pose — rotação de braço pode precisar de offset.
- Física: rigid bodies/joints preservados (Miku 177/231, Teto 74/55, Neru 78/103);
  no celular, considerar physics desligada ou só cabelo/saia.
- Crédito visível na página: Sour暄 / Tda + Re:YaMa* / カイ + motion (Nabix/Durles/…)
  + Piapro/TwinDrill. Nada foi publicado.

## CORREÇÃO 2026-12-30 (feedback do bx: Miku/Teto erradas, Neru certa, Pikachu de costas)
- **Miku nova: YYB式初音ミク v1.02** (a reserva acima) — roupa clássica/default:
  twintails turquesa, camisa cinza sem manga, gravata turquesa, saia preta plissada,
  mangas pretas destacadas. Autor YYB; fonte bowlroll 52777 (sem senha/login).
  Licença (readme EN/JP copiados p/ assets/models/miku/README-YYB*.txt): não-comercial,
  sem R18/política/religião; edição/distribuição exigem anexar readme original + do editor;
  partes (twintails/maquinário da cintura) não transplantáveis. Personagem Piapro/Crypton.
  Bones 270→271 (上半身1[270] adicionado, 上半身2 reparentado, 腰/上半身 alinhados ao 下半身).
  Final: model.pmx 2,79 MB + texturas 3,87 MB = 6,66 MB (51.366 faces, 132 morphs, tex ≤1024).
- **Teto nova: Tda式重音テト TypeS** — uniforme clássico/default: drills rosas/vermelhos,
  top preto/cinza sem manga com detalhes vermelhos, saia preta plissada, mangas destacadas.
  (A vk デフォ服 166919 continua fora: senha só no Nicoseiga com login. A TypeS é a Teto
  "uniforme" do conjunto Tda, usada ao lado das デフォ服 de Miku/Neru/Haku.)
  Autores Tda + Yamamoto (やまもと, edição Teto); fonte https://bowlroll.net/file/11308
  (sem senha/login, baixado 2026-12-30). Licença igual à Append (readme JP+EN copiados p/
  assets/models/teto/): Teto Character License + Piapro; não-comercial; redistribuir o
  original sem edição é proibido, editado pode com termos anexados e crédito. Faltava
  sph/body01_s.bmp no zip — reaproveitado do pacote Append do mesmo autor.
  Bones 140→142 (腰[140] + 上半身1[141] adicionados). Final: 2,03 + 5,12 = 7,14 MB
  (52.710 faces, 60 morphs, DDS→PNG ≤1024).
- **Neru: NÃO tocada** (Kai default estava certa, confirmado pelo bx).
- **Pikachu de costas**: giroY=π no retarget (js/app.js), premultiplicado só no osso raiz
  センター/Origin — girar o grupo espelharia o slot. Bob Esponja/Tung já de frente;
  pinguim conferido de frente (shots/05). Pikachu de frente em shots/13.
- Prova 上半身1 dos 3 modelos finais: final_proof.txt regenerado (reparse).
- Screenshots: shots/10-palco-classicas.png, 11-close-miku-yyb.png,
  12-close-teto-types.png, 13-memes-pikachu-frente.png (Chromium headless local,
  three local p/ teste; página publicada segue via CDN).
