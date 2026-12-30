# Ironmoat

A 3D castle-defense game for the browser, built with Three.js. You hold a
coastline: lay stone to enclose keeps, arm the land you hold, then fight off a
fleet coming in from the sea. Each campaign stage moves your arsenal forward
through history, from catapults to guided missiles.

Every model in the game (keeps, walls, catapults, ships, sappers) is built in
code from primitives. There are no model files. Surface textures are images
(`public/textures`), with versions painted in code as a fallback.

## Status

Step 2: a six-stage campaign. Each stage is one era with its own weapon, and
the enemy fleet modernizes and toughens as the eras advance. Polish, extra maps,
audio, hosting and versus mode come in later steps.

## Play online

https://six81-dev.github.io/Ironmoat/ (rebuilt and deployed by GitHub Actions on every push to `main`).

## Play locally

```sh
npm install
npm run dev      # open the printed URL
npm test         # rules tests (enclosure, map, pieces, phase loop)
npm run build    # static build in dist/, works from any folder
```

Add `?seed=123` to the URL to replay the first map. Add `?era=6` (or `#era6`) to unlock
eras up to that number on the title screen without clearing the stages before it.
Add `?debug` to expose the game as `window.ironmoat` in the console.

## Graphics

The look is stylized realism with physically based (PBR) materials:

- **Surface textures.** Each surface has seamless color, normal and
  occlusion/roughness images in `public/textures` (`src/render/surfaces.js`),
  smaller on Low. `src/render/texgen.js` paints a stand-in in code while they
  load, or for good if they can't. Models sample them by triplanar
  projection, so any primitive gets evenly scaled detail without UVs.
- **Lighting.** A gradient sky with a sun glow is baked into an environment map
  for reflections and fill light, with soft sun shadows and ACES tone mapping.
  Each era has its own sun angle, sky, fog and color grade.
- **Terrain and water.** One continuous height field with flat buildable land,
  sloping beaches, outcrops, a deepening seabed and woods beyond the play area.
  The sea has moving waves, depth-based color, shoreline foam, ship wakes and
  ripples where shots land. Claimed land is tinted blue with a bright border,
  and buildable land shows a faint grid. Paths wear between the keeps, and the
  later eras churn the grass to mud and leave craters.
- **Scenery.** Pines, broadleaf trees and bushes, mossy rock outcrops, grass
  tufts and wildflowers that sway, driftwood, shells and tide rocks, all
  instanced. Plants tuck away where something is built.
- **Effects.** Billboard smoke, fire, sparks, dust and spray, physical debris
  that bounces and settles, flash lights, shock rings, projectile trails,
  muzzle blasts, burning ships, scorched ground and crumbling walls.
- **Post-processing.** Bloom on fire and flashes, a vignette and color grade,
  and multisampled anti-aliasing.

Castle stone is built from chamfered blocks with crease shading baked into
vertex colors (`src/render/blocks.js`). Wall tiles join into runs, corners and
turrets (`src/render/walls.js`).

The scene is drawn at the screen's own sharpness (up to 2x) and drops to a lower
resolution by itself when frames run slow (`src/render/resolution.js`).

The title screen has a **Graphics** setting (Low, Medium, High). It is picked
automatically on first load from the device and remembered. Low turns off
post-processing and soft shadows and caps particles.

## The campaign

Six stages, one per era, each on a fresh map.
From stage 2 on you pick the map from cards that show it. The coast's
shape sets the difficulty and multiplies the points earned there: open shore
(Calm, x1), inlet (Hard, x1.25) or, from stage 3, peninsula (Brutal, x1.5),
where ships also come round the flanks. The last stage is always an island
attacked from the top and bottom: broad (Hard, x1.25) or narrow (Brutal, x1.5).
See `coasts` in `src/config.js`.
Sink the stage's quota of ships and see off its boss to clear it, unlock the next era and carry your
score forward. Unlocked eras are remembered in the browser, and the title screen
lets you start a new campaign from any unlocked era. A lost stage can be retried
(3 retries per campaign) with 4 weapons on the first Arm and scorch that fades
faster.

| Era | Weapon | How it plays |
| --- | --- | --- |
| I Ancient | Catapult | Slow, high arc, short range, small splash |
| II Medieval | Trebuchet | Very slow, long range, each stone hits for 2 |
| III Gunpowder | Cannon | Flat, fast shots |
| IV Early modern | Mortar | Steep lob, 3 x 3 burst that clears sappers |
| V Industrial | Field artillery | Fast shells, long range, 2-shot bursts |
| VI Modern | Guided missile | Locks onto the ship nearest the aim point and homes in |

The fleet keeps its roles but changes its look each era, from oared sail boats
to cogs, gun-ported sailing ships, steam ironclads and steel warships. Later
stages bring more waves and ships, faster ships that fire more often, larger
stone pieces (5-tile shapes from Era III), a shorter Mend (20 s down to 15 s)
and fewer keeps (6 down to 4).

| Ship | Hits | Role | From |
| --- | --- | --- | --- |
| Skiff | 2 | Shoots walls | Era I |
| Troop barge | 3 | Lands sappers on diagonal shore | Era I |
| Fire galley | 5 | Shots leave scorch: no building for 3 rounds | Era III |
| Armoured variants | +1 | Same roles, tougher (iron plating) | Era IV |
| Boss | 10 to 24 | One per era, see below | Era I |

### Bosses

Each era's fleet is led by a boss (`src/bosses.js`, numbers in `boss` and
`eras[].boss` in `src/config.js`). It sails in once half the quota is sunk, or
in the last wave but one if that comes first. The ground it is about to hit is
marked for about two seconds, turning red as the blow lands. Gold rings show
where and when to hit it.

| Era | Boss | Attack | How to hurt it most |
| --- | --- | --- | --- |
| I | The Dragon | Rams the beach, shaking down walls nearby | Double damage while it is stuck there |
| II | The Floating Castle | Hurls stones that break 2 x 2 patches | Double damage on its stern tower |
| III | The Man-of-War | Fires a broadside along a stretch of wall | A hit while its gun ports are open calls off the attack and stuns it |
| IV | The Bomb Ship | Drops fire on the land and weapons inside the walls | Double damage just after it fires |
| V | The Ironclad | Walks a barrage across the land to your keep | Its two turrets; each one knocked out halves the barrage |
| VI | The Missile Warship | Launches missiles at walls and weapons | A hit while its hatches are open calls off the attack and stuns it |

A boss must be sunk or outlasted: after three Sieges it sails home.
Sinking it scores a bonus.

### Special powers

Every era also has a power (`src/powers.js`, shared numbers in `power` and each
era's own in `eras[].power` in `src/config.js`). Ships your weapons sink fill
its meter, bigger ones faster. When the button lights up during a Siege, press
it (or F) and pick where the power lands. It can be used once per Siege, and a
charge you don't use carries over.

| Era | Power | What it does |
| --- | --- | --- |
| I | Flaming volley | Rains fire pots on a wide circle; ships caught in it burn |
| II | Boulder storm | Huge stones whose waves throw ships back out to sea |
| III | Chain shot | Every cannon fires at once; ships hit stop dead for a while |
| IV | Creeping bombardment | A line of shells marches across the water |
| V | Railway gun | One colossal shell, deadliest at its centre |
| VI | Airstrike | Jets bomb a long strip of sea |

The two strips run along the front unless you press and drag to turn them. A
power never harms your own side, and does at most a quarter of a boss's health
(`power.bossShare`).

### Storms and night sieges

Some rounds bring their own weather (`src/weather.js`, numbers in `weather` in
`src/config.js`). The first round of a stage is always clear. Eras I and II get
one special round, later eras up to two. A forecast shows during the Mend and
Arm before it, so you can plan.

- **Storm.** Wind pushes shots sideways: an arrow shows which way and how hard,
  and a ring by your aim marks where the shot will come down. Ships sail slower
  and miss more, and lightning sometimes strikes one. Guided missiles steer
  themselves, so in era VI they must lock from closer instead.
- **Night siege.** Ships far out are only faint shapes. Muzzle flashes, fires
  and your own bursts light up the sea around them. Ships near the shore, and
  bosses, always show.

Lightning is a single soft swell of light, never a flicker. **Lightning
flashes** on the title and pause cards turns the glow off; it starts off on
devices set to reduce motion.

### Weapon upgrades

Once per stage, from the second Arm on, you can give up one weapon placement
for an upgrade (`src/upgrades.js`, numbers in `upgrades` in `src/config.js`).
Three cards are dealt from the map's seed, so waiting a round or retrying
doesn't change them. The Arm clock waits while you choose, and the upgrade
lasts until the stage ends.

| Upgrade | What it does |
| --- | --- |
| Quick crews | Weapons are ready to fire again 25% sooner |
| Heavy shot | Every fourth shot does 1 more damage |
| Wide blast | A bigger splash on every hit |
| Long reach | 4 tiles more range (not offered in eras V and VI, which reach far enough) |
| Braced mounts | Weapons take 2 more hits |
| Master masons | 3 more stones every Mend |

## Families

Every campaign and run starts by choosing a family (`src/families.js`). Its coat of arms
flies on the keeps you hold, with a gold border on the home keep; keeps you don't hold
fly plain cloth. The choice changes nothing else. To add a family, add it to
`FAMILIES` and put its two pictures in `public/art/family/`: `<id>.webp` (the banner on the
choosing screen, 3:4) and `<id>-arms.webp` (the arms alone on a clear ground).

## The Last Keep

An endless run on one castle (`src/lastkeep.js`, numbers in `lastKeep` in
`src/config.js`). It starts from its own panel on the title screen.

- **One castle, six eras.** Each chapter is an era. Your walls, weapons, scorched
  ground, score and power meter carry over from one chapter to the next.
- **The sea closes in.** The land shrinks between some chapters: open shore for eras
  I and II, a peninsula for III and IV, a broad island for V and a narrow one from VI
  on. Striped ground is what the next tide takes. Weapons lost to the sea are given
  back to place again.
- **Three keeps, no retries.** When no keep is enclosed at the end of a Mend, the home
  keep falls and the crown passes to one of the others. The run ends with the third.
- **Winning a keep back.** Sink every boss of a chapter and you may rebuild a fallen
  keep, at the price of the next chapter's upgrade. It returns bare, and each keep can
  come back only once in a run.
- **Upgrades last.** You can pick one per chapter, and it stays for the whole run. When
  too few new ones are left to fill the three cards, stronger second versions of those
  you own are dealt.
- **The time break.** Past era VI every chapter pairs fleets from two eras, and the sky
  and the sea split between them. Each era brings its boss, and from chapter 10 a third
  joins in. Every chapter adds ships that fire faster.

The run is saved in the browser at the start of each chapter, so you can leave and
continue later. It has its own table of best runs. Add `#keep3` (any
chapter number) to the URL to start a run there.

## How a stage plays

1. **Muster.** Click a keep to make it your home keep. A starter wall is raised around it.
2. **Arm** (10 s). Place 2x2 weapons on claimed (blue-tinted) land. The first Arm gives 3; later the home keep gives 2 and each other held keep gives 1. Enter ends Arm early.
3. **Siege** (25 s). Aim and click to fire. Each click fires the next loaded weapon in range. A weapon reloads when its shot lands, and shots arc, so lead moving ships (guided missiles are the exception). Skiffs knock holes in your walls. Troop barges land sappers on diagonal stretches of shore.
4. **Mend** (20 s). Lay stone pieces (1 to 5 tiles) to close breaches and enclose more keeps. A gold outline shows what a drop would enclose. The current and next piece are shown on the right.

Before Arm, Siege and Mend begin, the game freezes for a short heads-up
(3 s, `timers.warning` in `src/config.js`; 0 turns it off). A banner names the
coming phase and counts down, so no phase starts by surprise.

At the end of Mend the game checks which land is enclosed (4-way flood fill
from the map edge and the sea, so a diagonal gap is a breach). Weapons outside
your walls are lost and sappers walled in are destroyed.

- **Win:** sink the stage's quota, and sink or outlast its boss. If a keep is enclosed when that Siege
  ends, the stage is won on the spot; otherwise the following Mend decides it.
- **Lose:** no keep enclosed at the end of a Mend.

Sappers walk toward the nearest keep. During Siege they dig through walls and
can wreck a keep they reach. Shoot them, or wall them in.

### Scoring

| Event | Points |
| --- | --- |
| Sink a ship | 100 x its hits to sink |
| Sink a boss | 2,000 x stage number, on top |
| Kill a sapper | 50 |
| Each keep held at end of Mend | 500 (home keep 1,000) |
| Each claimed tile at end of Mend | 5 |
| Bonus plot (gold gem) enclosed with no sapper or scorch on it | 2,000 |
| Stage clear | 5,000 x stage number |

High scores are kept in the browser's local storage.

## The studio intro

The first screen is the GamEdge logo (inline SVG in `index.html`, one path a
letter, traced from the logo picture). The tap that begins the game plays a six
second intro (`src/intro/`): a fuse burns round the letters, they turn white hot,
strike the wall, cool through the colours of tempered steel and turn to gold.
Any tap or key skips to the opening film. It is left out wherever the film is.

- `letters.js` builds the 3D letters, their edges and a distance map from the
  SVG paths, so changing the logo means changing only those.
- `timeline.js` holds every time and the camera path; the picture and the sound
  (`src/audio/introsound.js`) both follow it.
- `intro.js` draws any moment from its time alone: with `?debug&opening`,
  `ironmoat.intro.draw(2.6)` shows one still.

## The opening film

Opening the game asks for a tap and then plays a 44 second film
(`src/opening/`): one keep on one coast through all six eras, each cut to the
next carried by a shot in the air, ending on the title over the menu. A tap or
key skips it, and "Watch opening" on the title screen plays it again.

- `scenes.js` is the script: ships, shots and cameras, timed in beats of
  `public/music/opening.mp3` (cut from the eras' Siege loops, 2.1817 s a bar).
- `stage.js` holds one era: a real `Game` whose ships and shots follow the
  script and not the rules.
- `opening.js` builds the six worlds beforehand and swaps them on the cuts.

It follows the **Cinematics** setting: Short plays the last 13 seconds, Off
goes to the menu. So do links with `?debug`, `?seed` or `?era`; add `?opening`
to see it anyway.

## Films between phases

Short films play in the gaps between phases (`src/cinema/`): the fleet sails in
before each Siege, the shot of the round is replayed before each Mend, and the
keeps raise their banners, with the round's score, before each later Arm. The shots are worked out from where ships, weapons, walls
and keeps really stand; candidates whose view is blocked are passed over. The
simulation is held still while a film plays, then the countdown runs as the
camera sweeps back. Any tap or key skips.
Bigger moments have their own (`moments.js`): a flight in from the sea when an era
begins, the walls rising round a new home keep, the first sappers ashore, the
flagship arriving (and sinking, seen twice), a victory lap, and the fallen keep.
The Last Keep adds the sea taking the land (`src/render/flood.js`), a new age on
the same ground, the crown passing to another keep, and time breaking.
**Cinematics** on the title and pause
cards picks Full (5 to 7 s), Short (2 s) or Off; devices set to reduce motion start on
Off. Medium and High quality add depth of field.

For the replay, `recorder.js` keeps the whole Siege as it is played (ships,
shots, walls and events, 20 frames a second) without touching the game. The best
hit is picked from it: sinkings first, bigger ships and double sinkings ahead of
the rest. If nothing was sunk, the enemy's best hit is shown instead. The view
then draws a stand-in game rebuilt from the recording, in slow motion around the
blow, and ends on the widest gap still open in the walls. A stage won in its
Siege ends on the winning round's best shot.

## Sound

Effects and ambience are recordings made with ElevenLabs. They ship as a few
packs in `public/sfx`, each one MP3 with many sounds end to end;
`src/audio/clips.js` says where each one sits and how loud it plays. An era's
packs load when it begins, and those of other eras are let go. Common sounds
have two or three versions, picked at random and never the same twice running.

- **Ambience.** Surf that rolls in wave by wave, gusting wind, gulls, and a low
  murmur of defenders during a siege. Storms add rain and thunder, nights
  crickets.
- **Weapons by era.** Catapults and trebuchets creak and thwack, cannons boom,
  mortars thump, field guns crack, and missiles roar off the rail. Impacts,
  splashes, explosions, splintering or ringing hulls and sinking ships follow
  the era, and enemy shells whistle in before they land.
- **Building and cues.** Stone thuds, rotate clicks, a chime for newly enclosed
  land, horn calls before each phase, countdown ticks, and wave, flagship, win
  and lose stings.
- **Music.** A generated score that follows the phase (calm in Muster and Arm,
  driving in Siege, tense in Mend) and the era, from drone and plucked strings
  through brass, fife and snare to synths.

Sounds are panned to where they happen on screen. The speaker button (or M)
mutes; the title and pause cards have Master, Effects, Music and Ambience
sliders, remembered between visits. Audio starts on the first tap or key press,
as mobile browsers require, and pauses while the tab is hidden.

When many sounds pile up, the one nearest its end fades out so that a new one is
always heard. Effects are levelled apart from the music, so a barrage doesn't
drag the music down. Phones get a larger audio buffer and fewer sounds at once.

### Controls

| Input | Action |
| --- | --- |
| Mouse | Move the cursor, reticle or stone piece |
| Left click | Choose keep, place weapon, fire, or drop stone |
| Right click or R | Rotate stone piece |
| Space | Drop stone piece |
| F | Aim the special power; F or Esc again puts it away |
| U | Bring up the upgrade cards during Arm; 1 to 3 picks one |
| Enter | End Arm early |
| Middle drag / wheel | Orbit / zoom the camera |
| P or Esc | Pause |
| M | Mute or unmute sound |

## Code map

| File | What it does |
| --- | --- |
| `src/config.js` | Every tunable number (timers, weapons, eras, fleet, scoring) |
| `src/eras.js` | Per-stage config scaling and era unlocks |
| `src/map.js` | Seeded coastline map: sea, sand, rock, keeps, bonus plots, landing sites |
| `src/enclosure.js` | The enclosure rule (flood fill) |
| `src/pieces.js` | Stone piece shapes and rotation |
| `src/game.js` | The whole simulation and phase engine, with no rendering |
| `src/bosses.js`, `src/powers.js` | Rules for the bosses and the special powers |
| `src/upgrades.js`, `src/upgradepick.js` | Rules for the weapon upgrades, and their cards |
| `src/lastkeep.js` | The Last Keep: the run, its chapters and coasts, saving and best runs |
| `src/weather.js` | Rules for storms and night sieges, and which rounds get them |
| `src/intro/` | The studio logo intro: letters, shaders, timeline |
| `src/opening/` | The opening film: its script, stages and playback |
| `src/cinema/` | Films between phases: sight lines, shots, playback, setting |
| `src/render/models.js` | Procedural models (keeps, banners, claim markers) |
| `src/render/surfaces.js` | Loads the surface images in `public/textures` |
| `src/render/texgen.js` | Procedural PBR texture painting (no DOM, testable) |
| `src/render/materials.js` | PBR material library and the triplanar shader patch |
| `src/render/quality.js` | Graphics quality tiers and auto-detection |
| `src/render/environment.js` | Sky, sun, image-based lighting and per-era light |
| `src/render/terrain.js` | Height-field terrain, splat shader, claim tint and grid |
| `src/render/flood.js` | The land sinking between two coasts |
| `src/render/ground.js` | Worn paths, craters and per-era ground |
| `src/render/scenery.js` | Woods, rocks, grass, flowers and beach finds |
| `src/render/water.js` | Sea shader: waves, depth color, foam, wakes, ripples |
| `src/render/particles.js` | Billboard particle pools and their atlas |
| `src/render/post.js` | Bloom, tone mapping, grade and vignette |
| `src/render/weapons.js` | Era weapon and projectile models |
| `src/render/powers.js` | Special power shots, jets and aim marks |
| `src/render/weather.js` | Rain, lightning, torches, ship lanterns and the wind marker |
| `src/render/fleet.js` | Era-styled enemy ships |
| `src/render/world.js` | Three.js scene that mirrors the game state |
| `src/render/effects.js` | Effects director: explosions, splashes, debris, trails |
| `src/audio/` | Sound: engine and mixer, recorded effects and their packs, ambience, adaptive music, director that maps game events to sounds, volume controls |
| `src/ui.js`, `src/input.js`, `src/main.js` | HUD, mouse and keyboard, main loop |
