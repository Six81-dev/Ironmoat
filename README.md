# Ironmoat

A 3D castle-defense game for the browser, built with Three.js. You hold a
coastline: lay stone to enclose keeps, arm the land you hold, then fight off a
fleet coming in from the sea. Each campaign stage moves your arsenal forward
through history, from catapults to guided missiles.

Every model in the game (keeps, walls, catapults, ships, sappers) is built in
code from primitives. There are no model or texture files.

## Status

Step 1: a playable core loop for one stage in the catapult era (Era I, Ancient).
Later eras, fire galleys, the flagship, the campaign, retries, audio and versus
mode come in later steps.

## Play online

https://six81-dev.github.io/Ironmoat/ (rebuilt and deployed by GitHub Actions on every push to `main`).

## Play locally

```sh
npm install
npm run dev      # open the printed URL
npm test         # rules tests (enclosure, map, pieces, phase loop)
npm run build    # static build in dist/, works from any folder
```

Add `?seed=123` to the URL to replay a map. Add `?debug` to expose the game as
`window.ironmoat` in the console.

## How a stage plays

1. **Muster.** Click a keep to make it your home keep. A starter wall is raised around it.
2. **Arm** (10 s). Place 2x2 catapults on claimed (blue-tinted) land. The first Arm gives 3; later the home keep gives 2 and each other held keep gives 1. Enter ends Arm early.
3. **Siege** (25 s). Aim and click to fire. Each click fires the next loaded catapult in range. A catapult reloads when its stone lands, and stones arc, so lead moving ships. Skiffs knock holes in your walls. Troop barges land sappers on diagonal stretches of shore.
4. **Mend** (20 s). Lay stone pieces (1 to 4 tiles) to close breaches and enclose more keeps. A gold outline shows what a drop would enclose. The current and next piece are shown on the right.

At the end of Mend the game checks which land is enclosed (4-way flood fill
from the map edge and the sea, so a diagonal gap is a breach). Catapults outside
your walls are lost and sappers walled in are destroyed.

- **Win:** sink 10 ships. The stage ends after the following Mend.
- **Lose:** no keep enclosed at the end of a Mend.

Sappers walk toward the nearest keep. During Siege they dig through walls and
can wreck a keep they reach. Shoot them, or wall them in.

### Scoring

| Event | Points |
| --- | --- |
| Sink a ship | 100 x its hits to sink |
| Kill a sapper | 50 |
| Each keep held at end of Mend | 500 (home keep 1,000) |
| Each claimed tile at end of Mend | 5 |
| Bonus plot (gold gem) enclosed with no sapper on it | 2,000 |
| Stage clear | 5,000 |

High scores are kept in the browser's local storage.

### Controls

| Input | Action |
| --- | --- |
| Mouse | Move the cursor, reticle or stone piece |
| Left click | Choose keep, place catapult, fire, or drop stone |
| Right click or R | Rotate stone piece |
| Space | Drop stone piece |
| Enter | End Arm early |
| Middle drag / wheel | Orbit / zoom the camera |
| P or Esc | Pause |

## Code map

| File | What it does |
| --- | --- |
| `src/config.js` | Every tunable number (timers, ranges, fleet, scoring) |
| `src/map.js` | Seeded coastline map: sea, sand, rock, keeps, bonus plots, landing sites |
| `src/enclosure.js` | The enclosure rule (flood fill) |
| `src/pieces.js` | Stone piece shapes and rotation |
| `src/game.js` | The whole simulation and phase engine, with no rendering |
| `src/render/models.js` | Procedural models |
| `src/render/world.js` | Three.js scene that mirrors the game state |
| `src/render/effects.js` | Pooled particle bursts |
| `src/ui.js`, `src/input.js`, `src/main.js` | HUD, mouse and keyboard, main loop |
