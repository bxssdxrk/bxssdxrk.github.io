# Sky Marble Race

A 2D marble elimination race in the sky, designed by Liam. Static web app (plain ES modules, no build step), installable on iPad/iPhone with Add to Home Screen, works offline.

- **Play**: instant race. **Custom race**: solo or 2–8 teams, marble look (colors / emojis / countries / months / US states), where to play (Sky, Space, Candy, Classic), game speed.
- Last place and pit-fallers are eliminated each round until ONE marble wins. DOUBLE / TRIPLE / QUINTUPLE ELIMINATION callouts.
- **Countries Tournament**: 56 flag marbles, heats → semis → Grand Finale → one champion.
- Original Web Audio soundtrack and SFX, generated in code.

## Run locally
```sh
python3 -m http.server 5170   # then open http://localhost:5170
```
`?dev` exposes debug hooks; dev harnesses live in `dev/`. Architecture and module contracts: `CONTRACT.md`.

## Share image
`dev/OG-render.sh` redraws `icons/og-1.jpg` (the link preview) from `dev/OG-art.html`, using the game's own sky, track and marbles. Raise the number in the file name when the art changes.

## Deploy
`./deploy.sh` uploads to Cloudflare Pages (project `liam-marble-race`) on the **personal** wrangler profile.

Credits: Phosphor Icons (MIT), Lilita One and Nunito (SIL OFL).

Flags (accuracy checked against each flag's current Wikimedia Commons page):
- Country flags: the current official flags from Wikimedia Commons ("Flag of <country>.svg"; public domain / free licenses per file), svgo-optimized in `flags/world/`.
- US state flags: the same verified set as the liam-states game (current Wikimedia Commons files, hand-checked 2026-12-19; notes in liam-states `dev/flags-check/`), rendered by Wikimedia at 640 px tall, true proportions, WebP in `flags/us/`. Minnesota 2024, Utah 2024, Mississippi 2021.
- Audit sheets: `dev/F-flags.html?set=countries` and `?set=states`.

## Adaptation for bxssdxrk.github.io/marble-race

Fork/adaptation of Blankeos/liam-marble-race for GitHub Pages subpath `/marble-race/`. Original credits above are preserved. Binary assets were converted for text-only publishing: fonts embedded as data URIs in `css/fonts.css`, US state flag WebPs stored as base64 text (`flags/us/*.webp.b64.txt`) and decoded by `js/states.js`, PNG/OG icons replaced by `icons/icon.svg`. Dev harnesses, deploy scripts and Cloudflare config were not published.
