# Créditos de assets — Noite Eterna

TODOS os sprites são **pixel art pública real baixada da internet**
(nada gerado por IA nem desenhado por código): pack **Ninja Adventure**
de pixel-boy & AAA (itch.io), **CC0 1.0** (texto em
`licenses/ninja-adventure-cc0.txt` e no `LICENSE.txt` do pack).
Só houve recorte de frame/tile, trim e tint de variantes.
Sem upscale no arquivo; renderização com smoothing desligado.
Montagem reproduzível: `tools/build-sprites-ninja.py`.

**Pack completo guardado no projeto:** `assets/packs/ninja-adventure/`
(2573 arquivos, 112M, estrutura original preservada) — o bx pediu
todos os arquivos no projeto, usando só o necessário agora; o restante
fica para possível expansão futura. Como a publicação no GitHub Pages é
só texto (snapshot push), publicamente só vão os sprites usados/embutidos
em `js/assets-data.js`; o pack completo fica local (e no backup do Drive).

Exceções honestas: o pack não tem zumbi, múmia nem lobo — zumbi/múmia são
o esqueleto do pack com tint verde/bege, lobo é a hiena do pack com tint
escuro. Cenário: sem lápide/estante no pack — lápide é pedra erguida do TilesetNature, estante é mesa com livro do TilesetHouse, tocha/vela são braseiro/lamparina do TilesetDungeon (recortes conferidos na grade 16px na v15). Carniçal é o cogumelo do pack com tint verde; elite é o demônio
vermelho com tint dourado; alho/ímã/rosário são itens do pack adaptados
(noz/anel). Sons: Kenney (CC0), como antes.

v17/v21: Crânio Bomba/Lanterna/Kappa/Ciclope são os monstros Skull/LanternRed/KappaGreen/Cyclope do pack; mercador é o personagem Noble; barril e vaso são tiles inteiros do TilesetHouse; altar é o santuário de pedra do TilesetTemple; círculo é o anel mágico laranja de FX/Magic/Circle (o pack não tem círculo com runas desenhadas). Recortes conferidos em folha de contato na grade 16px.

## Por sprite (fonte -> arquivo)

| sprite | fonte | arquivo | origem |
|---|---|---|---|
| decor_altar | 32x48 | 32x46 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetTemple.png santuário de pedra inteiro (altar de risco) |
| decor_bush | 24x24 | 19x18 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/Bush.png |
| decor_candle | 16x16 | 10x12 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetDungeon.png lamparina vermelha (vela) |
| decor_circle | 32x32 | 26x26 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Magic/Circle/SpriteSheetOrange.png anel mágico laranja (círculo rúnico/defesa) |
| decor_grave | 16x32 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetNature.png pedra erguida (lápide — sem lápide no pack) |
| decor_rock | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/Rock.png |
| decor_shelf | 32x32 | 28x23 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetHouse.png mesa com livro (estante — sem estante no pack) |
| decor_torch | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetDungeon.png braseiro de orbe laranja (tocha) |
| decor_tree | 32x32 | 32x29 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetNature.png árvore inteira 2x2 tiles |
| decor_tree2 | 32x32 | 32x31 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetNature.png árvore morta inteira 2x2 tiles |
| enemy_bat | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/BlueBat/SpriteSheet.png frame(0,0) |
| enemy_bat_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/BlueBat/SpriteSheet.png frame(0,2) |
| enemy_bombskull | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Skull/SpriteSheet.png frame(0,0) (Crânio Bomba) |
| enemy_bombskull_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Skull/SpriteSheet.png frame(0,2) (Crânio Bomba) |
| enemy_boss | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Vampire/SpriteSheet.png frame(0,0) (Senhor da Noite) |
| enemy_boss_2 | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Vampire/SpriteSheet.png frame(0,2) (Senhor da Noite) |
| enemy_brute | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Beast/Beast.png frame(0,0) |
| enemy_brute_2 | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Beast/Beast.png frame(0,2) |
| enemy_cultist | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Shaman/SpriteSheet.png frame(0,0) tint roxo (cultista) |
| enemy_cultist_2 | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Shaman/SpriteSheet.png frame(0,2) tint roxo (cultista) |
| enemy_cyclops | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Cyclope/SpriteSheet.png frame(0,0) (Ciclope artilharia) |
| enemy_cyclops_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Cyclope/SpriteSheet.png frame(0,2) (Ciclope artilharia) |
| enemy_elite | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/DemonRed/SpriteSheet.png frame(0,0) tint dourado (elite) |
| enemy_elite_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/DemonRed/SpriteSheet.png frame(0,2) tint dourado (elite) |
| enemy_eye | 16x16 | 14x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Eye/Eye.png frame(0,0) (Olho Vigia) |
| enemy_eye_2 | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Eye/Eye.png frame(0,2) (Olho Vigia) |
| enemy_ghost | 16x16 | 12x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Spirit/SpriteSheet.png frame(0,0) |
| enemy_ghost_2 | 16x16 | 12x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Spirit/SpriteSheet.png frame(0,2) |
| enemy_ghoul | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Mushroom/mushroom.png frame(0,0) cogumelo tint verde (carniçal) |
| enemy_ghoul_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Mushroom/mushroom.png frame(0,2) cogumelo tint verde (carniçal) |
| enemy_kappa | 16x16 | 14x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/KappaGreen/SpriteSheet.png frame(0,0) (Kappa ladrão) |
| enemy_kappa_2 | 16x16 | 16x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/KappaGreen/SpriteSheet.png frame(0,2) (Kappa ladrão) |
| enemy_knight | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Knight/SpriteSheet.png frame(0,0) tint aço escuro (cavaleiro caído) |
| enemy_knight_2 | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Knight/SpriteSheet.png frame(0,2) tint aço escuro (cavaleiro caído) |
| enemy_lantern | 16x16 | 13x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/LanternRed/SpriteSheet.png frame(0,0) (Lanterna suporte) |
| enemy_lantern_2 | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/LanternRed/SpriteSheet.png frame(0,2) (Lanterna suporte) |
| enemy_mummy | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,0) tint bege (múmia — sem múmia no pack) |
| enemy_mummy_2 | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,2) tint bege (múmia — sem múmia no pack) |
| enemy_necromancer | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/SorcererBlack/SpriteSheet.png frame(0,0) |
| enemy_necromancer_2 | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/SorcererBlack/SpriteSheet.png frame(0,2) |
| enemy_samurai | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Samurai/SpriteSheet.png frame(0,0) tint aço (Samurai Caído) |
| enemy_samurai_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Samurai/SpriteSheet.png frame(0,2) tint aço (Samurai Caído) |
| enemy_skeleton | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,0) |
| enemy_skeleton_2 | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,2) |
| enemy_slime | 16x16 | 16x9 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Slime/Slime.png frame(0,0) |
| enemy_slime_2 | 16x16 | 14x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Slime/Slime.png frame(0,2) |
| enemy_snake | 16x16 | 15x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Snake/Snake.png frame(0,0) (Serpente do Brejo) |
| enemy_snake_2 | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/Snake/Snake.png frame(0,2) (Serpente do Brejo) |
| enemy_spider | 16x16 | 16x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/SpiderRed/SpriteSheet.png frame(0,0) |
| enemy_spider_2 | 16x16 | 16x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/SpiderRed/SpriteSheet.png frame(0,2) |
| enemy_tengu | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Tengu/SpriteSheet.png frame(0,0) tint violeta (Tengu) |
| enemy_tengu_2 | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Tengu/SpriteSheet.png frame(0,2) tint violeta (Tengu) |
| enemy_wolf | 14x14 | 12x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Animal/Hyena/SpriteSheet.png frame(0,0) hiena tint escuro (lobo — sem lobo no pack) |
| enemy_wolf_2 | 14x14 | 12x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Animal/Hyena/SpriteSheetBrown.png frame(0,0) hiena tint escuro (lobo) |
| enemy_zombie | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,0) tint verde (zumbi — sem zumbi no pack) |
| enemy_zombie_2 | 16x16 | 15x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Skeleton/SpriteSheet.png frame(0,2) tint verde (zumbi — sem zumbi no pack) |
| fx_lightning | 32x28 | 31x12 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Elemental/Thunder/SpriteSheet.png |
| fx_whip | 38x34 | 26x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Slash/SpriteSheetArc.png |
| gem_blue | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/GemPurple.png tint azul |
| gem_green | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/GemGreen.png |
| gem_red | 15x15 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/GemRed.png |
| ground_forest | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetField.png grama tint escuro |
| ground_library | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetFloor.png piso tint roxo |
| icon_aegis | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Guard.png guarda (égide) |
| icon_amount | 24x24 | 19x19 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Weapon/Sword2.png |
| icon_area | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Explosion.png |
| icon_armor | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Armor.png |
| icon_axe | 11x13 | 11x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/Axe/Sprite.png |
| icon_books | 24x24 | 18x20 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Book/BookDarkness.png |
| icon_bow | 15x7 | 15x7 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/Bow/Sprite.png arco |
| icon_caltrops | 16x16 | 13x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Caltrop.png estrepes |
| icon_cooldown | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Hourglass.png |
| icon_crit | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Cut.png corte (crítico) |
| icon_cross | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Heal.png tint dourado (cruz) |
| icon_curse | 24x24 | 23x21 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Skull.png |
| icon_dashcd | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Boot.png bota tint azul (investida) |
| icon_duration | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Hourglass.png tint azul |
| icon_familiar | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/BlueBat/SpriteSheet.png frame(0,0) morcego tint roxo |
| icon_fireball | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Fireball.png |
| icon_frost | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/ScrollIce.png |
| icon_garlic | 15x15 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Food/Nut.png tint creme (alho) |
| icon_greed | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Money.png |
| icon_growth | 24x24 | 20x20 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/Plant.png |
| icon_healing | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Heal.png cura tint verde (cura ampliada) |
| icon_heart | 14x12 | 14x12 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Receptacle/IconHeart.png |
| icon_holy | 9x11 | 9x11 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Potion/WaterPot.png tint dourado |
| icon_knives | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Kunai.png |
| icon_lightning | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/ScrollThunder.png |
| icon_luck | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/LuckUpgrade.png |
| icon_magnet | 24x24 | 16x20 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Ring/RingJewelPurple.png anel (ímã) |
| icon_meteor | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Meteo/Moon.png tint laranja (meteoro) |
| icon_might | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/AttackUpgrade.png |
| icon_missile | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Arrow.png |
| icon_omni | 24x24 | 17x17 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Symbol/Vision.png olho (onisciência) |
| icon_pentagram | 24x24 | 20x22 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Magic/AlchemyCircle.png círculo tint vermelho (pentagrama) |
| icon_poison | 9x11 | 9x11 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Potion/LifePot.png tint verde |
| icon_projSpeed | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Arrow.png tint azul |
| icon_regen | 24x24 | 21x19 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Symbol/Heal.png |
| icon_revival | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Heal.png |
| icon_scythe | 7x16 | 7x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/BigSword/Sprite.png tint aço (foice) |
| icon_speed | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Boot.png |
| icon_thorns | 24x24 | 19x18 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/Bush.png arbusto tint verde (espinhos) |
| icon_totem | 24x24 | 23x21 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Skull.png crânio tint osso (totem) |
| icon_tracer | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Items & Weapon/Shuriken.png |
| icon_whip | 9x13 | 9x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/Whip/Sprite.png |
| icon_xp | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Resource/GemGreen.png |
| npc_merchant | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Noble/SpriteSheet.png frame(0,0) (mercador errante) |
| npc_merchant_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Noble/SpriteSheet.png frame(0,2) (mercador errante) |
| pickup_bag | 14x15 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/MoneyBag.png |
| pickup_bomb | 12x13 | 12x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Bomb.png |
| pickup_chest | 16x14 | 16x12 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Treasure/BigTreasureChest.png |
| pickup_chest_small | 16x16 | 14x11 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Treasure/LittleTreasureChest.png baú pequeno (baú comum/barato) |
| pickup_chicken | 15x15 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Food/Meat.png carne (frango) |
| pickup_clock | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Hourglass.png ampulheta (relógio) |
| pickup_coin | 7x7 | 7x7 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Treasure/GoldCoin.png |
| pickup_magnet | 24x24 | 16x20 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Ring/RingJewelPurple.png anel (ímã) |
| pickup_rosary | 24x24 | 16x20 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Ring/RingJewelGold.png anel dourado (rosário) |
| pickup_vacuum | 24x24 | 20x22 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Magic/AlchemyCircle.png círculo (vácuo) |
| player_barbarian | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/GladiatorBlue/SpriteSheet.png frame(0,0) |
| player_barbarian_2 | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/GladiatorBlue/SpriteSheet.png frame(0,2) |
| player_hunter | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Hunter/SpriteSheet.png frame(0,0) |
| player_hunter_2 | 16x16 | 14x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Hunter/SpriteSheet.png frame(0,2) |
| player_mage | 16x16 | 14x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/NinjaMageBlack/SpriteSheet.png frame(0,0) |
| player_mage_2 | 16x16 | 14x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/NinjaMageBlack/SpriteSheet.png frame(0,2) |
| player_priest | 16x16 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Monk/SpriteSheet.png frame(0,0) |
| player_priest_2 | 16x16 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Monk/SpriteSheet.png frame(0,2) |
| player_rogue | 16x16 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/NinjaGreen/SpriteSheet.png frame(0,0) |
| player_rogue_2 | 16x16 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/NinjaGreen/SpriteSheet.png frame(0,2) |
| proj_aegis | 24x24 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Equipment/Weapon/Shield.png escudo (égide) |
| proj_arrow | 13x5 | 13x5 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/Bow/Arrow.png flecha do arco |
| proj_axe | 11x13 | 11x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/Axe/Sprite.png |
| proj_book | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Object/Book.png |
| proj_caltrop | 16x16 | 13x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Caltrop.png estrepe |
| proj_cross | 24x24 | 24x24 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Ui/Skill Icon/Spell/Heal.png tint dourado (cruz) |
| proj_eshot | 16x16 | 11x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Projectile/EnergyBall.png tint roxo |
| proj_familiar | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/BlueBat/SpriteSheet.png frame(0,0) morcego tint roxo (familiar) |
| proj_familiar_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Monster/BlueBat/SpriteSheet.png frame(0,2) morcego tint roxo (familiar) |
| proj_fireball | 16x16 | 13x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Projectile/Fireball.png |
| proj_holy | 9x11 | 9x11 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Potion/WaterPot.png tint dourado (água benta) |
| proj_knife | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Kunai.png |
| proj_meteor | 16x16 | 14x14 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack FX/Projectile/CanonBall.png tint laranja (meteoro) |
| proj_missile | 16x16 | 16x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Arrow.png |
| proj_poison | 9x11 | 9x11 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Potion/LifePot.png tint verde (veneno) |
| proj_scythe | 7x16 | 7x16 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/WeaponCharacter/BigSword/Sprite.png espada tint aço (foice) |
| proj_totem | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Statue/SpriteSheet.png frame(0,0) estátua tint pedra (totem) |
| proj_totem_2 | 16x16 | 16x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Actor/Character/Statue/SpriteSheet.png frame(0,2) estátua tint pedra (totem) |
| proj_tracer | 15x15 | 15x15 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Projectile/Shuriken.png |
| prop_barrel | 16x32 | 16x21 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetHouse.png barril de madeira inteiro (barril explosivo) |
| prop_vase | 16x16 | 16x13 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Backgrounds/Tilesets/TilesetHouse.png pote de cerâmica verde inteiro (vaso) |
| title_moon | 24x24 | 17x17 | Ninja Adventure (pixel-boy & AAA, CC0) pixel-boy.itch.io/ninja-adventure-asset-pack Items/Other/Moon.png |

## Ícones de UI — icons-d2
Ícones da interface: biblioteca icons-d2 — Solar por 480 Design, licenciado sob CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), e Pixelarticons por Gerrit Halfmann, MIT. Via Iconify API, embutidos em `js/icons.js`.
