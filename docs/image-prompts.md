# Ironmoat image generation prompts

One prompt for every place an illustration could appear in Ironmoat, written so
that the whole set looks like it came from one artist. Nothing here is wired
into the game yet. Each entry names the screen it is for, where that screen
lives in the code, the size to generate, and where on the image text or UI will
sit so the art can leave room for it.

## How to use this file

1. Pick an entry below and copy its **Prompt**.
2. Paste the **Style block** from the next section after it, unchanged.
3. If the entry is marked **Transparent: yes**, also paste the
   **Transparency block**. Otherwise the image is a full opaque scene.
4. Paste the **Avoid** line last. These prompts are written for Nano Banana
   3, which has no separate negative-prompt box, so the things to leave out
   go at the end of the prompt in plain words.
5. Set the listed aspect ratio, then scale or crop to the listed pixel size.
6. For every entry in a group (the six era cards, the four phase emblems and
   so on), attach the first good result as a reference image and say "match
   the style, lighting and framing of the reference image" so the group
   matches.

All images are generated **without any lettering**. The game draws its own
titles in Cinzel on top, so text inside the image would clash and could not be
translated or changed.

## Shared style guide

### Style block (paste after every prompt)

> Stylized realism, painterly digital illustration with crisp readable shapes,
> like a hand-painted museum diorama seen under dramatic light. Rich but
> restrained palette: deep slate-blue and teal sea, weathered grey-ochre
> stone, warm candle-gold highlights (#e9c46a) and pale parchment
> highlights (#f1ead9), with soft shadows falling into near-black blue
> (#0c0f14). Low golden-hour or storm light from one side, atmospheric haze
> over the water, fine film grain, gentle dark vignette at the edges. Slightly
> elevated three-quarter view unless stated. Grounded, believable materials:
> chiselled stone, tarred timber, wet rope, iron, brass and later steel.
> Heroic but not cartoonish, no gore. Clean composition with one clear focal
> point and generous calm negative space where noted. No text.

### Transparency block (for entries marked Transparent: yes)

> Output as a PNG with a fully transparent background (alpha channel). The
> subject is a clean cut-out with soft, natural anti-aliased edges and no
> background colour, no floor, no drop shadow box and no frame. Keep a margin
> of empty transparent space around the subject on every side. Smoke, spray,
> glow and fire may fade softly into transparency.
> Skip the dark vignette. Anywhere this prompt asks for a dark, calm or
> hazy band, make that area transparent instead.

Transparent images sit straight on top of the live 3D game or on the UI's
dark glass panels, so they must look right over both dark sea and bright
sand. Give gold metal a thin dark outline so it never vanishes on light
ground.

### Avoid line (paste last)

> Avoid: text, letters, words, captions, numbers, logo, watermark, signature, UI,
> frame, border, modern buildings, people's faces in close-up, blood, gore,
> anime, chibi, cartoon outlines, cel shading, neon colours, oversaturated,
> fisheye, blurry, low detail, duplicated objects, extra cannons on ships.

### Palette and lighting rules

| Use | Colour | Notes |
| --- | --- | --- |
| Gold accent / highlight | `#e9c46a` (hi `#f8e3a3`, lo `#a9842f`) | Matches the UI's gilded trim. Light sources, rims, brass. |
| Parchment light | `#f1ead9` | Skies near the sun, sail cloth, foam. |
| Shadow / background | `#0c0f14` to `#1e212c` | Edges and corners, so the dark glass panels sit on it cleanly. |
| Player side | cool blue `#6f9bff` | Banners, pennants, the claimed land glow. Use sparingly. |
| Enemy side | ember red `#ff6a55` | Enemy pennants, fire, warning moments. Use sparingly. |

- **One light source, one focal point.** Victory images are warm and lit
  from low sun; danger images are cool with red-orange fire as the only warm
  light.
- **Edges go dark.** Every full-screen image should fall off to near black at
  the borders, because the game's panels and text sit on top.
- **Era accuracy.** The weapon and ship styles change by era (table below).
  Never mix eras in one picture except the campaign-won image.
- **No real places, flags, insignia or named ships.** Banners use simple
  blue (player) or red (enemy) cloth with no emblems, or a plain tower
  silhouette.

### Era look reference

Use these details so ships and weapons match the 3D models in the game.

| Era | Age | Player weapon | Enemy ships |
| --- | --- | --- | --- |
| I | Ancient | Timber torsion catapult with a rope-sprung arm | Oared longboats, single square sail, red stripe |
| II | Medieval | Counterweight trebuchet, tall timber frame | Round-hulled cogs with castle decks, square sail with a cross seam |
| III | Gunpowder | Bronze muzzle-loading cannon on a wooden carriage | Galleons, dark timber hulls, gold bands, one row of gun ports |
| IV | Early modern | Squat iron mortar on a timber bed, steep barrel | Dark two-deck warships, copper bottoms, red foot band, two rows of ports |
| V | Industrial | Breech-loading field gun with spoked wheels and shield | Grey ironclads with low freeboard, funnels and smoke |
| VI | Modern | Truck-sized box launcher firing guided missiles | Light grey steel frigates with angular superstructure |

The four enemy roles keep the same jobs in every era: the **skiff** is small
and fast, the **troop barge** is broad and lands sappers, the **fire galley**
carries fire that scorches the land, and the **flagship** is the large boss.

### Sizes used in this file

| Format | Ratio | Generate at | Used for |
| --- | --- | --- | --- |
| Wide key art | 16:9 | 2560 x 1440 | Title, loading, end screens, era cards |
| Tall key art | 9:16 | 1440 x 2560 | Phone portrait versions of the same |
| Banner strip | 4:1 | 2400 x 600 | Behind mid-screen banners |
| Tip card | 4:3 | 1200 x 900 | Tutorial and how-to panels (transparent diorama) |
| Emblem / icon | 1:1 | 1024 x 1024 (shown at 64 to 256 px) | Phase emblems, toast icons, era buttons (transparent) |
| Pop-up cut-out | 16:9 or 1:1 | 2048 x 1152 or 1536 x 1536 | Transparent figures that pop over the 3D view |
| Social share | 1.91:1 | 1200 x 630 | Link preview image |

**Safe zones.** Where an entry says "text zone", keep that area low-detail
and dark-to-mid tone so Cinzel titles in gold and parchment remain readable.
For tall phone versions, keep the focal point in the middle third, because
the browser bars cover the top and bottom.

---

## 1. Title and front-end

### 1.1 Title screen key art

- **Where:** `#title-screen` overlay (`index.html`), shown by `UI.showTitle`
  in `src/ui.js`. Today the live 3D map sits behind it; this would replace or
  sit under the dark radial overlay.
- **Size:** 2560 x 1440 (16:9), plus a 1440 x 2560 (9:16) phone version.
- **Text zone:** centre column, where the title card panel sits. Keep the
  focal action to the left and right thirds.
- **Prompt:** A rugged headland coastline at golden hour, a ring of
  grey-ochre stone walls enclosing a squat stone keep with a blue pennant on
  the right third of the frame, a small timber catapult on the wall walk. On
  the left third, a line of enemy ships approaches across a slate-blue sea,
  their silhouettes changing from oared longboats in the far distance to a
  steel frigate nearest the shore, hinting at a war fought across the ages.
  A single arcing projectile trail in gold light crosses the sky between
  them. The centre of the frame is open sea and soft haze, calm and dark
  enough for a title panel.
- **Phone version:** same scene stacked vertically: fleet in the top third,
  calm sea in the middle, the walled keep in the bottom third.

### 1.2 Loading / splash screen (new spot)

- **Where:** not in the game yet. It would show while Vite's bundle and the
  generated textures load, before `toTitle()` in `src/main.js`.
- **Size:** 2560 x 1440 (16:9) and 1440 x 2560 (9:16).
- **Text zone:** lower centre, for a progress bar and "Ironmoat".
- **Prompt:** A quiet pre-dawn view of a lone stone keep on a cliff above a
  misty moat-like inlet, a single brazier burning gold on the battlements,
  stars fading in a deep blue sky, the sea flat and dark below. Minimal,
  atmospheric, very calm, most of the frame in soft shadow.

### 1.3 Social share image (new spot)

- **Where:** an `og:image` / `twitter:image` meta tag in `index.html` for
  links to the GitHub Pages site.
- **Size:** 1200 x 630 (1.91:1).
- **Text zone:** left half, for the game name added afterwards.
- **Prompt:** Close three-quarter view of a weathered stone wall corner
  with a bronze cannon firing out to sea, a burst of gold muzzle flash and
  white smoke, an enemy galleon taking a hit in the middle distance on the
  right, spray rising. Left half falls into dark sea haze.

### 1.4 App icon (new spot)

- **Where:** replaces the SVG favicon in `index.html`; also usable as a PWA
  or home-screen icon.
- **Size:** 1024 x 1024 (1:1), must still read at 32 px.
- **Transparent:** yes.
- **Prompt:** Iconic emblem of a single squat stone keep with two
  crenellated towers, surrounded by a ring of dark blue water, seen from a
  slight high angle, lit gold from the upper left. Bold simple shapes,
  centred, very little detail.

### 1.5 Pause screen backdrop

- **Where:** `#pause-screen` overlay in `index.html` (P key, or the pause
  button on touch).
- **Size:** 2560 x 1440 (16:9) and 1440 x 2560 (9:16).
- **Text zone:** the whole centre, a narrow card with "Paused" and sound
  sliders sits there. This image should be the quietest in the set.
- **Prompt:** A frozen moment of calm: a stone wall walk at dusk with a
  lantern hanging on a hook, a folded blue banner draped over the parapet,
  the sea beyond completely still and misty. Heavy dark vignette, very soft
  focus, almost monochrome blue with one small gold lantern glow off-centre.

---

## 2. Era cards (six images, one per era)

- **Where:** three places use the same era card. The era detail line under
  the era picker on the title screen (`#era-detail`, `UI.showTitle`); the
  stage-start banner `ui.banner(eraTitle(game.era), ...)` in
  `startStage` (`src/main.js`); and the "Era N held!" stage-won card, which
  names the next era (`stageOver` in `src/main.js`).
- **Size:** 2560 x 1440 (16:9) and 1440 x 2560 (9:16). A 4:1 crop of the
  middle band (2400 x 600) works for the banner.
- **Text zone:** upper centre, where the gold "Era I · Ancient · Catapults"
  title appears. Keep the weapon on the left half and the ships on the
  right half in every card so the six line up as a set.
- **Shared framing for all six:** same coastline, same camera height and
  angle, same keep on the left; only the weapon, the ships, the walls' age
  and the weather change.

### 2.1 Era I · Ancient · Catapults

**Prompt:** On the left, a timber torsion catapult on a rough dry-stone wall,
its arm drawn back and loaded with a round stone, a coil of rope beside it. On
the right, three oared longboats with single square sails and red stripes
row toward the beach through a turquoise sea. Bright late-afternoon sun,
warm and hopeful, a few gulls.

### 2.2 Era II · Medieval · Trebuchets

**Prompt:** On the left, a tall counterweight trebuchet with a heavy timber
frame and a sling, rising above mortared castle walls with arrow slits. On
the right, round-hulled cogs with raised castle decks and pale square sails
marked by a cross seam approach in a choppy grey-green sea. Overcast sky with
a break of gold light on the trebuchet.

### 2.3 Era III · Gunpowder · Cannons

**Prompt:** On the left, a bronze muzzle-loading cannon on a wooden
carriage in a stone embrasure, a stack of iron shot and a powder keg beside
it. On the right, two dark timber galleons with gold bands and a row of open
gun ports sail in line, white sails full. Low gold sun, drifting white
powder smoke along the water.

### 2.4 Era IV · Early modern · Mortars

**Prompt:** On the left, a squat iron mortar on a heavy timber bed, barrel
angled steeply at the sky, inside a star-shaped earth-and-stone bastion. On
the right, dark two-decked warships with copper-sheathed bottoms and two
rows of gun ports. A shell's high arc of gold light curves across a stormy
dusk sky.

### 2.5 Era V · Industrial · Field guns

**Prompt:** On the left, a breech-loading field gun with spoked wheels and a
steel shield behind sandbags and a concrete-faced wall. On the right, low
grey ironclads with tall funnels trailing black coal smoke cut through a
grey sea. Hazy, smoky light with the sun as a pale gold disc.

### 2.6 Era VI · Modern · Missile launchers

**Prompt:** On the left, a box missile launcher on a tracked carrier behind
a reinforced concrete-and-stone wall, one missile leaving its tube on a gold
flame and white trail. On the right, angular light-grey steel frigates
with radar masts on a dark blue sea. Twilight, cool blue sky with the last
gold light on the horizon.

### 2.7 Era picker button icons (six small images)

- **Where:** the six buttons in `#era-select` (`UI.showTitle`), which today
  show the numeral and weapon name. An icon could sit above the numeral;
  locked eras are greyed out by CSS.
- **Size:** 1024 x 1024 (1:1) each, shown at about 48 to 64 px.
- **Transparent:** yes.
- **Prompt (repeat for each weapon):** A single [catapult / counterweight
  trebuchet / bronze cannon on a carriage / squat iron mortar / spoked-wheel
  field gun / box missile launcher] in side three-quarter view, centred,
  painted as a small game icon, lit gold from the upper left, strong
  silhouette, no ground, no scenery.

---

## 3. Phase emblems and banners

- **Where:** the phase banner `#banner` shows "Arm in 3", "Siege!", "Mend"
  and so on (`phaseBanner` and `handleEvents` in `src/ui.js`). The HUD
  `#phase-name` box shows the current phase all the time. The title screen
  "how to play" list (`ol.how`) names all four.
- **Two formats per phase:**
  - **Emblem**, 1024 x 1024 (1:1), shown at 48 to 96 px beside the phase
    name or above the banner title. **Transparent: yes.**
  - **Banner strip**, 2400 x 600 (4:1), a faint backdrop behind the banner
    title. **Transparent: yes**, with the scene fading to transparency at
    the top, bottom and centre so it floats over the 3D view. Text zone: the whole centre, so put detail at the ends and keep
    the middle dark.
- Keep all four emblems the same shape: a round gilded medallion with one
  object in relief.

### 3.1 Muster (choose your home keep)

- **Emblem prompt:** A round gilded bronze medallion with a stone keep in
  raised relief and a blue pennant on top.
- **Strip prompt:** A wide panoramic coastline at dawn with several small
  stone keeps scattered along the headland, one in the centre-left catching
  the first gold light, the rest in shadow. Centre band dark and misty.

### 3.2 Arm (place weapons)

- **Emblem prompt:** A round gilded bronze medallion with a crossed hammer
  and a cannon ball in raised relief.
- **Strip prompt:** A wide view along a wall walk with workers hauling a
  weapon into place with ropes and pulleys at the far left, and stacked
  ammunition at the far right. Centre band in shadow.

### 3.3 Siege (fire on the fleet)

- **Emblem prompt:** A round gilded bronze medallion with a flaming round
  shot in mid-flight in raised relief, embers trailing.
- **Strip prompt:** A wide stormy seascape, a burning enemy ship at the far
  right, gold projectile trails arcing from the far left, red-orange fire
  light reflecting on dark water. Centre band dark sea and smoke.

### 3.4 Mend (close the breaches)

- **Emblem prompt:** A round gilded bronze medallion with a mason's trowel
  laid across a dressed stone block in raised relief.
- **Strip prompt:** A wide view of a broken stone wall at the far left
  being rebuilt block by block, scaffold and a hoist lowering a stone at
  the far right, smoke clearing over a calm sea. Centre band in soft haze.

---

## 4. Battle moments (mid-game banners and toasts)

These appear during play over the live 3D view, so they must be quick to
read and should not cover the board for long. They suit a banner strip
(2400 x 600, 4:1) shown behind the banner text, or an emblem icon (1:1)
beside a toast. All of them are **Transparent: yes**: the strips fade out at
every edge and through the centre, so only the ships and smoke at the ends
show over the game.

### 4.1 Flagship sighted (boss arrival)

- **Where:** `case 'flagship'` in `UI.handleEvents` (`src/ui.js`): banner
  "Flagship sighted · It takes 12 hits and fires in volleys".
- **Size:** 2400 x 600 (4:1). Optionally one per era, using the era table.
- **Text zone:** centre.
- **Prompt:** A wide, ominous seascape: an enormous enemy flagship emerges
  from fog at the far right, bow toward the viewer, red pennants, lantern
  light and gun ports glowing, dwarfing smaller ships around it. Cold
  blue-grey storm light, the rest of the strip dark sea and fog.
- **Era variants:** replace "enemy flagship" with "great war galley with
  two banks of oars" (I), "towering high-castled cog" (II), "three-masted
  galleon" (III), "three-decked ship of the line" (IV), "armoured ironclad
  with twin funnels" (V), "large steel destroyer with a radar tower" (VI).

### 4.2 Flagship sunk

- **Where:** `case 'sink'` with `e.ship === 'flagship'`: banner "Flagship
  sunk! · The enemy fleet is leaderless".
- **Size:** 2400 x 600 (4:1).
- **Prompt:** A wide seascape at the far right, the enemy flagship broken
  in two and sinking stern-first in a great column of smoke and gold fire,
  lifeboats and debris on the water; the far left shows the distant walled
  keep with a blue pennant in warm light. Centre band smoke and dark sea.

### 4.3 Fleet broken (quota reached)

- **Where:** `case 'quota'`: banner "Fleet broken! · Make your last
  repairs".
- **Size:** 2400 x 600 (4:1).
- **Prompt:** A wide sea at sunset with the surviving enemy ships turning
  away toward the horizon at the far right, sails or smoke trailing,
  wreckage drifting in the foreground at the far left. Warm, relieved
  light. Centre band calm water.

### 4.4 Toast icon set

- **Where:** `#toasts` (`UI.toast` in `src/ui.js`). Today each toast has a
  small gold dot; an icon could replace it. Toast kinds are `good`, `bad`
  and `muted`.
- **Size:** 1024 x 1024 (1:1) each, shown at 20 to 28 px. Must read as a
  silhouette at tiny size.
- **Transparent:** yes.
- **Shared prompt:** A single [subject] as a small game icon, bold simple
  silhouette, painted gold metal with a soft highlight from the upper left,
  centred, no scenery.
- **Subjects:**
  - Skiff sunk: small open boat tipping under the water
  - Troop barge sunk: wide flat barge sinking
  - Fire galley sunk: galley with a flame on its deck sinking
  - Flagship sunk: large ship's bow going under with a small crown of spray
  - Sappers landed: three small figures with shovels stepping onto sand
  - Sapper down / walled in: a shovel stuck in the ground with a stone block
    beside it
  - Keep wrecked: a cracked stone tower with rubble
  - Weapon lost: a broken wagon wheel and snapped beam
  - Home keep chosen: stone keep with a blue pennant
  - Wave sighted: a spyglass
  - Ships turn for home: a ship with an arrow-like wake curving away
  - Mend result (keeps held): a stone wall ring closed around a tower

---

## 5. End-of-stage screens

- **Where:** `#over-screen` overlay, filled by `UI.showOver` (`src/ui.js`)
  and called from `stageOver` in `src/main.js`.
- **Size:** 2560 x 1440 (16:9) and 1440 x 2560 (9:16).
- **Text zone:** centre column, where the card shows the title, score,
  stats and high scores. Keep the subject in the outer thirds.

### 5.1 Stage held ("Era N held!")

- **When:** a stage is won and more eras remain.
- **Prompt:** The walled keep at sunset after the battle, its blue pennant
  flying, smoke from sunk ships drifting out to sea on the right, a
  weapon of the current era (see era table) silhouetted on the wall at the
  left. Warm gold light, a sense of a hard day won.
- **Note:** generate one per era if possible, so the weapon and wrecks match
  the stage that was just won. A single generic version with a timber
  catapult also works.

### 5.2 Campaign won ("The coast holds through every era!")

- **When:** stage 6 is won.
- **Prompt:** A grand, celebratory panorama of the same coastline seen
  through the ages as one image: from left to right the wall changes from
  dry stone to castle masonry to star fort to concrete, with a catapult,
  trebuchet, cannon, mortar, field gun and missile launcher standing in a
  row along it, each lit by a shaft of gold sunlight. Calm sea under a
  clear evening sky, blue pennants all along the wall.

### 5.3 Keeps fallen, retry available

- **When:** no keep is enclosed at the end of Mend and retries remain.
- **Prompt:** Dusk over a breached stone wall, the keep behind it
  scorched but still standing, small red-orange fires on the ground, enemy
  ships anchored offshore on the right. Cool blue light, smoke, a mood of
  a setback that can still be turned around, not total defeat.

### 5.4 Campaign ended / final defeat

- **When:** the player chooses "End campaign", or the last retry is lost.
- **Prompt:** Night after the fall: the keep in ruins on the left, its blue
  banner torn and fallen across the rubble, the enemy fleet's red lanterns
  on the dark sea at the right, rain and drifting smoke. Very dark, cold
  blue with small embers as the only warm light. Sombre but not gory.

---

## 6. Tutorial and tip cards

- **Where:** the title screen's "how to play" list (`ol.how` in
  `index.html`) and the HUD hint line `#phase-hint` (`phaseInfo` and
  `touchPhaseInfo` in `src/ui.js`). Cards could appear the first time each
  phase starts, or in a "How to play" panel on the title screen.
- **Size:** 1200 x 900 (4:3). Shown at about 300 to 400 px wide inside a
  glass card.
- **Transparent:** yes. Each card is a small floating diorama, a cut-out
  chunk of land and water with rough earth edges, sitting on the glass card.
- **Text zone:** none in the image; the caption goes below it in the card.
- **Style note:** these explain the rules, so use a higher, clearer
  three-quarter view looking down on a small part of the map, like a
  diorama, with simple bold shapes and a soft blue glow on claimed land.

### 6.1 Choose a home keep

**Prompt:** High three-quarter view of a small section of coastal land with
three stone keeps; one is lit with gold light and a fresh ring of stone
walls rising around it, the others grey and unwalled.

### 6.2 Place weapons on claimed land

**Prompt:** High three-quarter view of a walled enclosure whose ground glows
a soft blue, two catapults set inside it, and a ghosted translucent catapult
being placed on a blue tile. Outside the wall, the ground is ordinary grass.

### 6.3 Lead moving ships

**Prompt:** High three-quarter view from behind a cannon on a wall, a dotted
gold arc curving out over the water and landing ahead of a moving ship,
the ship's wake showing its direction of travel.

### 6.4 Close the breaches

**Prompt:** High three-quarter view of a stone wall ring with one gap,
an L-shaped group of stone blocks hovering above the gap, ready to drop
into it, a faint gold outline showing where it will land.

### 6.5 Only fully walled keeps count

**Prompt:** High three-quarter view of two keeps side by side: the left one
inside a complete wall ring with a soft blue glow on its ground; the right
one inside a broken ring with no glow and grey ground.

### 6.6 Sappers

**Prompt:** High three-quarter view of a broad troop barge grounded on a
beach, small soldiers with shovels and picks climbing out and heading toward
a stone wall, one being trapped by a newly placed stone block.

### 6.7 Scorched land from fire galleys

**Prompt:** High three-quarter view of a fire galley offshore lobbing a
burning pot onto the shore, leaving a black scorched patch with small
flames where stone cannot be laid.

### 6.8 Guided missiles (Era VI)

**Prompt:** High three-quarter view of a missile launcher behind a wall,
a red targeting ring painted on the water around an enemy frigate, and a
missile curving toward it on a white trail.

---

## 7. Pop-up cut-outs (transparent)

Large transparent figures that pop up over the live 3D view during key
moments, alongside or instead of the banner strips in section 4. They
animate in (scale and fade) and leave the board visible around them.

- **Where:** the `#banner` element (`UI.banner` in `src/ui.js`) and the
  stage-start banner in `startStage` (`src/main.js`). The cut-out would sit
  just above the banner title.
- **Transparent:** yes for every entry here.
- **Text zone:** below the subject; keep the lower fifth of the image empty.

### 7.1 Flagship arrival cut-out (one per era)

- **Size:** 2048 x 1152 (16:9).
- **Prompt:** The enemy flagship of era [I to VI, see the era table and
  4.1's variants], bow-on three-quarter view, riding a curl of sea spray
  and foam, red pennants, lantern and gun-port glow, menacing and heavy.
  Only the ship and its spray; the sea fades to nothing around it.

### 7.2 Era weapon hero cut-out (six, one per era)

- **Size:** 1536 x 1536 (1:1).
- **Prompt:** The player weapon of era [I to VI, see the era table] in a
  dramatic low three-quarter view on a small broken chunk of stone wall,
  firing, with a burst of gold flash and smoke curling upward. Only the
  weapon, its wall chunk and the smoke.
- **Use:** pops up with the era title at stage start and on the "Era N
  held!" card for the newly unlocked weapon.

### 7.3 Victory crest

- **Size:** 1536 x 1536 (1:1).
- **Prompt:** A gilded laurel wreath around a small stone keep with a blue
  pennant, gold light rays fanning out behind it, a few sparks drifting.
- **Use:** above the title on the stage-held and campaign-won cards (5.1,
  5.2).

### 7.4 Fallen crest

- **Size:** 1536 x 1536 (1:1).
- **Prompt:** A cracked stone tower crest with a torn blue banner hanging
  from it, dark smoke rising and a few red embers.
- **Use:** above the title on the keeps-fallen and campaign-ended cards
  (5.3, 5.4).

### 7.5 Sapper landing cut-out

- **Size:** 1536 x 1536 (1:1).
- **Prompt:** A small group of sappers with shovels, picks and a powder
  barrel leaping from the ramp of a troop barge, splashing into shallow
  surf, seen from the shore. Only the figures, ramp edge and splash.
- **Use:** with the "Sappers landed!" toast (`case 'landing'` in
  `UI.handleEvents`).

---

## Checklist of spots

| # | Spot | Exists in game today | Format |
| --- | --- | --- | --- |
| 1.1 | Title screen | Yes | 16:9 + 9:16 |
| 1.2 | Loading / splash | No (new) | 16:9 + 9:16 |
| 1.3 | Social share | No (new) | 1.91:1 |
| 1.4 | App icon | Yes (SVG favicon) | 1:1, transparent |
| 1.5 | Pause | Yes | 16:9 + 9:16 |
| 2.1 to 2.6 | Era cards | Yes (stage banner, era picker, stage-won card) | 16:9 + 9:16, 4:1 crop |
| 2.7 | Era picker icons | Yes (buttons) | 1:1 x 6, transparent |
| 3.1 to 3.4 | Phase emblems and strips | Yes (banner, HUD) | 1:1 + 4:1, transparent |
| 4.1 to 4.3 | Battle moment strips | Yes (banners) | 4:1, transparent |
| 4.4 | Toast icons | Yes (toasts) | 1:1 x 12, transparent |
| 5.1 to 5.4 | End-of-stage screens | Yes | 16:9 + 9:16 |
| 6.1 to 6.8 | Tutorial and tip cards | Partly (how-to list, hints) | 4:3, transparent |
| 7.1 to 7.5 | Pop-up cut-outs | Yes (banners, end cards, toasts) | 16:9 or 1:1, transparent |
