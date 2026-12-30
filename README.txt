JEMMA — Cyberpunk Isometric Character Pack (v1.0)
====================================================

Custom pixel-art protagonist designed to match the PtDesigns Cyberpunk City
128x64 isometric asset packs.

CONTENTS
- jemma_sheet.png          : 336x512 sprite sheet (7 cols x 8 rows of 48x64 frames)
- frames/                  : 56 individual RGBA PNG frames (jemma_<DIR>_<ANIM>.png)
- manifest.json            : Frame coordinates, anchor_pixels [24, 57], and walk FPS
- previews/                : Dark-background contact sheets (1x and 2x)
- generate_jemma.py        : Source Python/Pillow pixel-art generator script

SPRITE SHEET LAYOUT
- Frame size   : 48x64 px
- Ground anchor: (24, 57) px from top-left of each frame
- Rows (0..7)  : S, SW, W, NW, N, NE, E, SE (screen-space facing direction)
- Columns (0..6):
    0   = Idle
    1-6 = 6-frame smooth walk cycle (recommended 9 FPS)
