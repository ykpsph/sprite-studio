# Pixel-Art World Asset Style Guide 3

## Canonical art direction for new game assets

This is the canonical shared guide for new characters, creatures, tiles, terrain, vegetation, buildings, weapons, items, effects, and other world assets made for this project. Read it before creating an asset. The task prompt decides **what** to create; this guide decides the shared camera, pixel treatment, scale logic, and production checks.

The game genre, setting, story, and final color theme are not fixed yet. Do not invent them. A future prompt may ask for a forest, industrial city, ruins, ice cave, weapon, or creature; each should keep this guide's view and rendering rules while using the materials and colors requested for that asset family.

If this guide conflicts with ART_STYLE_GUIDE.md or ART_STYLE_GUIDE_2.md, use this Guide 3 for new work. Older guides and their generator scripts are historical examples only. Do not copy their projection, frame, anchor, or palette settings when they conflict with this document.

---

## 1. Camera and projection

### Shared view

Use a fixed, high **three-quarter top-down** gameplay view. Show the top surfaces of ground, roofs, shoulders, heads, and props, plus enough near-facing sides to give buildings and solid objects height. Keep the view stable across every asset family. Do not switch between side view, flat overhead view, and isometric view from asset to asset.

**Camera reference:** Diablo IV is a reference for the *gameplay camera composition and how assets stay readable from that camera*. Blizzard describes the game's art as serving its isometric point of view and says the game camera is considered from the start of character development. This guide does not copy Diablo IV's characters, creatures, environments, color design, interface, or other distinctive artwork. [Blizzard's Diablo IV character-art and camera discussion](https://news.blizzard.com/en-gb/article/23665024/diablo-iv-quarterly-updatejune-2021)

Use **about 45°–50° camera elevation above the ground plane** as the project's initial visual target. This is our chosen approximation, not a published measurement of Diablo IV's camera. For hand-drawn pixel assets, judge the result by the projected shapes and gameplay-size previews below; do not distort an asset merely to satisfy a camera-degree number.

### Ground-plane rules

- Treat the view as a consistent 3/4 projection with depth visibly foreshortened. For hand-authored ground-plane forms, use a vertical-depth to horizontal-distance ratio around **0.65–0.70** as a starting guide. Keep it visually consistent within a scene.
- Use a projected diamond ground cell of **64 × 44 px** as the default logical tile footprint. Larger tile art should use exact multiples of that footprint, such as 128 × 88 px. A requested engine tile size can override this, but the whole asset set must then use the same grid.
- Ground directions and all eight character directions use screen-space names: `S, SW, W, NW, N, NE, E, SE`. `S` is toward the bottom of the screen; `N` is toward the top.
- Do not use the old 2:1 `128 × 64` tile diamond as the default for new work. Existing assets built for that grid may be reused only after checking that their projected ground plane fits this camera.
- Place walkable surfaces, footprints, shadows, water edges, building bases, and prop contact points on the same ground grid. A tree, character, dropped item, or building must not appear to float because its base uses a different projection.

---

## 2. Pixel rendering and outlines

- Draw crisp pixel art on an integer pixel grid. No antialiasing, blur, feathered edges, subpixel placement, or bilinear/bicubic enlargement. Enlarge previews with nearest-neighbor scaling only.
- Use a **1 px dark outer contour** on readable foreground sprites and objects. The default outline is `#11131C`. At larger asset sizes, keep the logical contour one native pixel wide; do not scale it into a thick graphic border.
- Use separate transparent layers for an object's body, ground shadow, glow, and optional foreground occlusion. The outline surrounds the object, not the soft ground shadow or light effect.
- Use stepped, grouped values: a dark base, a midtone, and a small number of crisp highlights. Avoid smooth gradients on pixel surfaces. A glow can have soft/translucent pixels around a crisp bright core, but the object itself stays pixel sharp.
- Check important assets at native 1× size as well as nearest-neighbor 2×. Details that vanish or merge at intended gameplay size must be simplified or enlarged.

---

## 3. Color and lighting consistency

This guide locks color **behavior**, not a final genre palette. A task can request a palette family such as forest greens, cold stone, warm desert, rusted machinery, or neon accents. Establish a small swatch set for each asset family and reuse it across its variants. Do not invent a new color system for every object.

Use these shared rendering roles:

| Role | Default | Use |
| --- | --- | --- |
| Outer outline | `#11131C` | Consistent silhouette contour |
| Deep contact shadow | `#0A0C12` at roughly 40% opacity | Grounding beneath objects |
| Dark material | `#1C1F2C` | Recesses, undersides, deep folds |
| Mid material | `#2D3246` | Main neutral body value |
| Highlight | `#444C68` | Small upper-left-facing planes and edges |
| Bright accent | Defined per project or asset family | Rare focal details, status lights, magic, or weak points |

For Jemma and the existing cyberpunk cast, keep the established dark slate, cyan, magenta, amber, and acid-green swatches from Guide 1 where they fit. They are a legacy character palette, not a mandatory color scheme for every future world. A forest should not acquire cyan LEDs without a reason in the prompt.

Keep the key light from the **upper left of screen** unless the task defines a scene-wide alternative. Top and left-facing planes get lighter values; lower and right-facing planes get darker values. Use one lighting direction for characters, buildings, trees, items, and props that share a scene. Effects may glow, but their light should not silently reverse the base shading.

---

## 4. Scale, contact points, and sorting

Use the shared pixel grid and compare assets at the same intended gameplay zoom. Size is based on the object's ground footprint and its role, not on filling a convenient canvas.

### Character and creature defaults

- Standard humanoid or medium creature cell: **64 × 64 px**, with the ground contact anchor at **(32, 54)**.
- Keep the body silhouette readable and leave a little clear space around the head, weapon, wings, horns, or attack effect. Do not crop important motion at the cell edge.
- Small creatures and drones can use a 64 × 64 cell with a smaller body. Large bosses can use 96 × 96 or 112 × 112 cells; center the ground anchor and leave approximately 8–10 px below it for feet or contact shadow as appropriate.
- Grounded characters, creatures, and enemies share the same contact-plane convention. A flying creature uses a projected shadow or tethered ground marker to show its ground position.

### Environment and props

- **Ground tiles and decals:** align to the common tile grid and specify whether the piece is a center, edge, corner, transition, overlay, or animated tile. Provide enough neighboring variants to tile without visible gaps or accidental seams.
- **Trees and plants:** place the trunk or stem exactly on its ground contact point. Keep the canopy footprint clear enough to show where the object stands. Separate canopy and trunk layers when the game needs characters to pass behind or beneath foliage.
- **Buildings and walls:** specify the ground footprint, entrance side, visible top surface, and which sides face the camera. Keep entrances and walkable gaps aligned to the ground grid. Roofs, walls, and foundations must agree on the same footprint.
- **Water and terrain boundaries:** identify the walkable shore edge, deep-water edge, and any transition tiles. Keep shoreline geometry on the grid. Water animation may shimmer or ripple, but should not move the shore or hide the tile boundary.
- **Items and weapons:** identify the ground pickup anchor or hand/grip pivot. A held weapon's muzzle direction must agree with the character's facing direction. Ground pickups should sit on, not below, the contact plane.

Sort grounded objects by their screen-space ground contact Y so nearer objects cover farther ones. Keep ground shadows behind their objects. Use an explicit foreground layer for roofs, tree canopies, bridges, or other pieces that should pass in front of a character. Never rely on arbitrary canvas-center sorting when the visible foot/base point is available.

---

## 5. Character animation and direction sheets

For characters and creatures that move or attack, use **eight directions** by default. This means eight authored facing poses, not 360 distinct sprite frames. If a future game uses free analog aiming, the prompt must say whether the body snaps to eight poses, a separate weapon rotates, or more directions are required.

Use this standard row order:

`S, SW, W, NW, N, NE, E, SE`

For a base locomotion sheet, use **7 columns × 8 rows** at 64 × 64 px per cell: column 0 is idle and columns 1–6 are the six-frame walk cycle. This produces a **448 × 512 px** sheet. Keep the planted feet at the same ground anchor in every frame. Diagonal stride depth uses the shared 0.65–0.70 ground foreshortening as an art guide.

Export attacks, hits, deaths, casts, or other state animations as separate sheets when needed. Preserve the same cell size, row order, and anchor as the base sheet. A projectile or effect can use its own cell size and origin, recorded in its manifest.

Do not make a character's idle, walk, and attack look like three different camera angles. Keep the head-top visibility, shoulder depth, weapon overlap, silhouette width, and ground contact consistent between states. For north-facing poses, show the back-facing design; for south-facing poses, show the front-facing design.

---

## 6. Asset-family packaging

Deliver only the formats relevant to the requested asset. Keep names and origins predictable:

- `frames/` for individual transparent PNG frames or tile variants.
- `<asset>_sheet.png` for a packed animation sheet when there are repeated frames.
- `manifest.json` for cell size, sheet dimensions, anchor or pivot, direction and frame order, frame rate, and per-frame filenames/rectangles.
- `previews/contact_sheet_dark_2x.png` for characters or other multi-frame sets. For tiles, show a small laid-out patch; for props or buildings, show scale beside the standard character or a measured grid.
- Keep generator source scripts only if the task asks for procedural generation or they help reproduce the actual files. A previous character generator is not a substitute for this guide and must not silently set a different camera or palette.

For a single static object, a transparent PNG and a short manifest or README may be enough. Do not create empty folders or unrelated assets just to satisfy a template.

---

## 7. Brief and agent workflow

The task prompt should provide the asset name/type, what it should look like, its gameplay or world role, required states/variants, and any requested palette or materials. If those details are absent, preserve the guide defaults and use only the descriptive details the user supplied. Do not invent a game genre, lore, biome, faction, mechanics, or palette.

Before production, record the applicable choices:

```text
Asset:
Role / gameplay read:
Distinctive silhouette or shape:
Materials and palette:
Required directions / states / variants:
Ground footprint, anchor, or grip pivot:
Output files:
```

Treat this guide as the style authority and the user's prompt as the content authority. If a required technical choice is missing and would change the asset substantially—such as a tile grid size, a character's attack direction, or an animation state—ask a focused question before generating the full set. Do not ask about details already implied by the request.

Make one representative frame or small tile group first when the prompt leaves a major visual choice open. Check it in a mock scene at the intended gameplay zoom before producing a large batch. Once approved, use that frame or group as the local reference for the rest of the family.

---

## 8. Final consistency check

Before delivery, verify the following:

1. The asset uses the shared steep 3/4 view and common pixel grid.
2. Ground anchors, footprints, and shadows sit on the same contact plane.
3. Main silhouettes and interaction cues read at gameplay size.
4. Palette swatches and upper-left lighting agree with the rest of the requested family.
5. Tile edges, animation frames, and directional rows connect or align without jumps.
6. Repeated variants keep the same scale, contour thickness, material values, and camera angle.
7. Transparent margins contain no stray pixels; important parts are not clipped.
8. The manifest or README states any nonstandard size, pivot, angle, or rendering exception.

When a new asset family intentionally breaks a default, document that exception in its prompt and manifest so later assets do not mistake it for the new global rule.
