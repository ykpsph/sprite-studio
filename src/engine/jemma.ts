import { PixelBuffer, rgbToHex } from './pixelBuffer';
import { buildContactSheetCanvas, buildTurntableCanvas, runQAAudit } from './packager';
import { DIRECTIONS, type ManifestAsset, type RGBA, type SpriteManifest, type SpritePack } from './types';

const FRAME_W = 48;
const FRAME_H = 64;
const ANCHOR_X = 24;
const ANCHOR_Y = 57;
const FRAMES = 7;

// Palette matching generate_jemma.py (PtDesigns Cyberpunk City packs)
const OUTLINE: RGBA = [17, 19, 28, 255];
const COAT_DARK: RGBA = [28, 31, 44, 255];
const COAT_MID: RGBA = [45, 50, 70, 255];
const COAT_LIGHT: RGBA = [68, 76, 104, 255];
const TRIM_MAG: RGBA = [255, 45, 138, 255];
const TRIM_MAG_D: RGBA = [170, 24, 92, 255];
const VISOR_CYAN: RGBA = [32, 242, 255, 255];
const VISOR_GLOW: RGBA = [180, 255, 255, 255];
const HAIR_DARK: RGBA = [24, 22, 34, 255];
const HAIR_LIGHT: RGBA = [52, 48, 74, 255];
const SKIN: RGBA = [224, 168, 132, 255];
const SKIN_SHADE: RGBA = [176, 122, 92, 255];
const PANTS: RGBA = [24, 27, 38, 255];
const PANTS_HI: RGBA = [42, 48, 66, 255];
const BOOT: RGBA = [18, 20, 28, 255];
const BOOT_HI: RGBA = [78, 86, 112, 255];
const PACK_DARK: RGBA = [32, 36, 48, 255];
const PACK_LIGHT: RGBA = [58, 66, 86, 255];
const SHADOW: RGBA = [10, 12, 18, 110];

function drawCharacterFrame(dirIdx: number, frameIdx: number): PixelBuffer {
  const cx = Math.floor(FRAME_W / 2);
  const groundY = FRAME_H - 7; // 57

  const angleDeg = [90, 135, 180, 225, 270, 315, 0, 45][dirIdx];
  const rad = (angleDeg * Math.PI) / 180;
  const fx = Math.cos(rad);
  const fy = Math.sin(rad);

  const facingFront = fy > -0.2;
  const facingBack = fy < -0.2;

  let phase = 0;
  let stride = 0;
  let bob = 0;
  let armSwing = 0;
  if (frameIdx > 0) {
    phase = ((frameIdx - 1) / 6.0) * Math.PI * 2;
    stride = Math.sin(phase);
    bob = Math.abs(Math.cos(phase)) > 0.55 ? -1 : 0;
    armSwing = Math.sin(phase);
  }

  const shadowImg = new PixelBuffer(FRAME_W, FRAME_H);
  shadowImg.pxEllipse(cx, groundY + 1, 9, 4.2, SHADOW);

  const body = new PixelBuffer(FRAME_W, FRAME_H);

  const perpX = -fy;
  const perpY = fx * 0.45;
  const hipSep = 2.6;

  const lHipX = cx - perpX * hipSep;
  const lHipY = groundY - 16 + bob - perpY * hipSep;
  const rHipX = cx + perpX * hipSep;
  const rHipY = groundY - 16 + bob + perpY * hipSep;

  const strideLenX = fx * 4.5;
  const strideLenY = fy * 2.4;

  const lLift = frameIdx > 0 ? Math.max(0.0, -Math.cos(phase)) * 2.5 : 0.0;
  const rLift = frameIdx > 0 ? Math.max(0.0, Math.cos(phase)) * 2.5 : 0.0;

  const lFootX = lHipX + stride * strideLenX;
  const lFootY = groundY - lLift + stride * strideLenY;
  const rFootX = rHipX - stride * strideLenX;
  const rFootY = groundY - rLift - stride * strideLenY;

  const legs: [number, number, number, number, number][] = [
    [lFootY, lHipX, lHipY, lFootX, lFootY],
    [rFootY, rHipX, rHipY, rFootX, rFootY],
  ];
  legs.sort((a, b) => a[0] - b[0]);
  for (const [, hx, hy, fox, foy] of legs) {
    body.pxLine(hx, hy, fox, foy - 2, PANTS, 3.2);
    body.pxLine(hx - 0.5, hy, fox - 0.5, foy - 3, PANTS_HI, 1.2);
    body.pxEllipse(fox + fx * 0.8, foy - 1, 2.5, 1.8, BOOT);
    body.pxRect(fox + fx * 0.5 - 1, foy - 2, fox + fx * 0.5 + 1, foy - 2, BOOT_HI);
  }

  const torsoY = groundY - 25 + bob;

  if (fy <= 0.4) {
    const packX = cx - fx * 3.8;
    const packY = torsoY + 1;
    body.pxRect(packX - 3, packY - 4, packX + 3, packY + 4, PACK_DARK);
    body.pxRect(packX - 2, packY - 3, packX + 2, packY + 2, PACK_LIGHT);
    body.pxRect(packX, packY - 2, packX + 1, packY - 1, VISOR_CYAN);
  }

  const coatSway = frameIdx > 0 ? Math.round(armSwing * 1.0) : 0;
  for (let dy = 0; dy < 11; dy++) {
    const wHalf = 4.2 + dy * 0.22;
    const y = torsoY + 3 + dy;
    const xShift = (dy / 10.0) * (-fx * 1.2 + coatSway * 0.5);
    body.pxRect(cx - wHalf + xShift, y, cx + wHalf + xShift, y, COAT_DARK);
    if (dy < 9) {
      body.pxRect(cx - wHalf + 1 + xShift, y, cx + wHalf - 1.5 + xShift, y, COAT_MID);
    }
    if (dy === 9) {
      body.pxRect(cx - wHalf + 1 + xShift, y, cx + wHalf - 1 + xShift, y, TRIM_MAG_D);
    }
  }

  body.pxEllipse(cx, torsoY, 5.8, 5.5, COAT_MID);
  body.pxEllipse(cx - 1, torsoY - 1, 3.8, 3.5, COAT_LIGHT);

  body.pxRect(cx - 3, torsoY - 6, cx + 3, torsoY - 3, COAT_DARK);
  if (facingFront) {
    body.pxLine(cx - 2, torsoY - 5, cx, torsoY + 1, TRIM_MAG, 1);
    body.pxLine(cx + 2, torsoY - 5, cx, torsoY + 1, TRIM_MAG, 1);
  } else {
    body.pxRect(cx - 2, torsoY - 6, cx + 2, torsoY - 5, TRIM_MAG);
  }

  const lShX = cx - perpX * 5.2;
  const lShY = torsoY - 3 - perpY * 1.5;
  const rShX = cx + perpX * 5.2;
  const rShY = torsoY - 3 + perpY * 1.5;

  const lHandX = lShX - armSwing * fx * 3.5 - perpX * 1.0;
  const lHandY = lShY + 9 - armSwing * fy * 1.5;
  const rHandX = rShX + armSwing * fx * 3.5 + perpX * 1.0;
  const rHandY = rShY + 9 + armSwing * fy * 1.5;

  const arms: [number, number, number, number, number][] = [
    [lShY + lHandY, lShX, lShY, lHandX, lHandY],
    [rShY + rHandY, rShX, rShY, rHandX, rHandY],
  ];
  arms.sort((a, b) => a[0] - b[0]);
  for (const [, sx, sy, hx, hy] of arms) {
    body.pxLine(sx, sy, hx, hy - 1, COAT_DARK, 2.8);
    body.pxLine(sx, sy, hx, hy - 2, COAT_LIGHT, 1.4);
    body.pxEllipse(hx, hy, 1.3, 1.3, SKIN_SHADE);
  }

  const headX = cx + fx * 0.6;
  const headY = torsoY - 11;
  body.pxEllipse(headX, headY, 5.2, 5.4, HAIR_DARK);

  if (!facingBack) {
    const faceX = headX + fx * 1.6;
    const faceY = headY + 1.2;
    body.pxEllipse(faceX, faceY, 3.6, 3.4, SKIN);
    body.pxRect(faceX - 2, faceY + 2, faceX + 2, faceY + 3, SKIN_SHADE);
    body.pxEllipse(headX - fx * 0.6, headY - 2.3, 4.8, 3.0, HAIR_DARK);
    body.pxRect(headX - 3, headY - 4, headX + 2, headY - 3, HAIR_LIGHT);
    const vx0 = faceX - 2.8 + fx * 0.6;
    const vx1 = faceX + 2.8 + fx * 0.6;
    const vy = faceY - 1.0;
    body.pxRect(vx0, vy, vx1, vy + 1, VISOR_CYAN);
    body.pxRect(vx0 + 1, vy, vx0 + 2, vy, VISOR_GLOW);
  } else {
    body.pxEllipse(headX, headY - 1.5, 4.9, 4.0, HAIR_DARK);
    body.pxRect(headX - 2, headY - 4, headX + 2, headY - 2, HAIR_LIGHT);
    body.pxRect(headX - 1, headY + 3, headX + 1, headY + 4, VISOR_CYAN);
  }

  const outlined = body.addOutline(OUTLINE);
  shadowImg.alphaComposite(outlined);
  return shadowImg;
}

export function generateJemmaPack(): SpritePack {
  const t0 = performance.now();
  const sheetW = FRAME_W * FRAMES;
  const sheetH = FRAME_H * DIRECTIONS.length;
  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const sheetCtx = sheetCanvas.getContext('2d')!;

  const framesMap = new Map<string, HTMLCanvasElement>();
  const buffersMap = new Map<string, PixelBuffer>();
  const assets: ManifestAsset[] = [];

  for (let r = 0; r < DIRECTIONS.length; r++) {
    const d = DIRECTIONS[r];
    for (let c = 0; c < FRAMES; c++) {
      const buf = drawCharacterFrame(r, c);
      const canvas = buf.toCanvas();
      const key = `${d}_${c}`;
      framesMap.set(key, canvas);
      buffersMap.set(key, buf);
      sheetCtx.drawImage(canvas, c * FRAME_W, r * FRAME_H);

      const anim = c === 0 ? 'idle' : 'walk';
      const stem = c === 0 ? `jemma_${d}_idle` : `jemma_${d}_walk_${String(c).padStart(2, '0')}`;
      assets.push({
        name: stem,
        direction: d,
        animation: anim,
        frame_index: c,
        file: `frames/${stem}.png`,
        size: [FRAME_W, FRAME_H],
        anchor_pixels: [ANCHOR_X, ANCHOR_Y],
        sheet_rect: [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
      });
    }
  }

  const audit = runQAAudit(
    [{ id: 'base', buffers: buffersMap, cols: FRAMES }],
    FRAME_W,
    FRAME_H,
  );

  const manifest: SpriteManifest = {
    character: 'Jemma',
    asset: 'jemma',
    version: '1.0',
    style: 'Isometric 2:1 cyberpunk pixel-art (matches PtDesigns Cyberpunk City packs)',
    sheet: 'jemma_sheet.png',
    sheet_size: [sheetW, sheetH],
    frame_size: [FRAME_W, FRAME_H],
    anchor_pixels: [ANCHOR_X, ANCHOR_Y],
    directions: DIRECTIONS,
    frames_per_direction: FRAMES,
    walk_fps: 9,
    assets,
  };

  const colLabels = ['idle', 'walk_01', 'walk_02', 'walk_03', 'walk_04', 'walk_05', 'walk_06'];

  return {
    id: 'jemma',
    name: 'Jemma',
    subtitle: 'Cyberpunk isometric protagonist (idle + 6-frame walk)',
    styleTag: 'Legacy Preset: 2:1 Iso (48×64)',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    anchorX: ANCHOR_X,
    anchorY: ANCHOR_Y,
    sheets: [
      {
        id: 'base',
        label: 'Locomotion',
        file: 'jemma_sheet.png',
        cols: FRAMES,
        colLabels,
        defaultFps: 9,
        animations: [
          { id: 'walk', label: 'Walk (6f)', colIndices: [1, 2, 3, 4, 5, 6], defaultFps: 9 },
          { id: 'idle', label: 'Idle (1f)', colIndices: [0], defaultFps: 1 },
          { id: 'all', label: 'All (7f)', colIndices: [0, 1, 2, 3, 4, 5, 6], defaultFps: 9 },
        ],
        width: sheetW,
        height: sheetH,
        canvas: sheetCanvas,
        frames: framesMap,
      },
    ],
    manifest,
    audit,
    renderTimeMs: Math.round(performance.now() - t0),
    paletteSwatches: [
      { name: 'Outline', hex: rgbToHex(OUTLINE) },
      { name: 'Coat Dark', hex: rgbToHex(COAT_DARK) },
      { name: 'Coat Mid', hex: rgbToHex(COAT_MID) },
      { name: 'Coat Light', hex: rgbToHex(COAT_LIGHT) },
      { name: 'Trim Magenta', hex: rgbToHex(TRIM_MAG) },
      { name: 'Visor Cyan', hex: rgbToHex(VISOR_CYAN) },
    ],
    sourceNote: 'Ported directly from generate_jemma.py (v1.0)',
    buildContactSheet: (_sheetId, scale) =>
      buildContactSheetCanvas(
        framesMap,
        FRAME_W,
        FRAME_H,
        FRAMES,
        colLabels,
        `JEMMA - 8-Dir Cyberpunk Protagonist (${scale}x)`,
        scale,
        [18, 20, 30, 255],
        [36, 40, 56, 255],
        [32, 242, 255, 255],
        [210, 215, 230, 255],
      ),
    buildTurntable: (scale) =>
      buildTurntableCanvas(
        framesMap,
        FRAME_W,
        FRAME_H,
        ANCHOR_X,
        ANCHOR_Y,
        `JEMMA - 8-Dir Idle Turntable (${scale}x) + Light Bg Strip (2x)`,
        scale,
        [32, 242, 255, 255],
      ),
  };
}
