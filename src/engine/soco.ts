import { PixelBuffer, rgbToHex } from './pixelBuffer';
import { buildContactSheetCanvas, buildTurntableCanvas, runQAAudit } from './packager';
import { DIRECTIONS, type ManifestAsset, type RGBA, type SpriteManifest, type SpritePack } from './types';

const FRAME_W = 64;
const FRAME_H = 64;
const ANCHOR_X = 32;
const ANCHOR_Y = 57;
const WALK_FRAMES = 7;
const ATTACK_FRAMES = 6;

// Official Palette from generate_soco.py
const OUTLINE: RGBA = [17, 19, 28, 255];
const SHADOW: RGBA = [10, 12, 18, 110];

const COAT_DARK: RGBA = [28, 31, 44, 255];
const COAT_MID: RGBA = [45, 50, 70, 255];
const COAT_LIGHT: RGBA = [68, 76, 104, 255];
const PANTS: RGBA = [24, 27, 38, 255];
const PANTS_HI: RGBA = [42, 48, 66, 255];
const BOOT: RGBA = [18, 20, 28, 255];
const BOOT_HI: RGBA = [78, 86, 112, 255];

const SKIN: RGBA = [224, 168, 132, 255];
const SKIN_SHADE: RGBA = [176, 122, 92, 255];
const SNAKE_DARK: RGBA = [24, 22, 34, 255];
const SNAKE_MID: RGBA = [40, 56, 54, 255];
const SNAKE_LIGHT: RGBA = [64, 92, 82, 255];

const CYAN: RGBA = [32, 242, 255, 255];
const CYAN_GLOW: RGBA = [180, 255, 255, 255];
const MAGENTA: RGBA = [255, 45, 138, 255];
const BIO_GREEN: RGBA = [57, 255, 136, 255];
const BIO_GREEN_D: RGBA = [24, 150, 78, 255];

const BLADE_MID: RGBA = [92, 108, 132, 255];
const BLADE_EDGE: RGBA = CYAN;
const BLADE_GLINT: RGBA = CYAN_GLOW;

function drawMedusaHead(
  body: PixelBuffer,
  headX: number,
  headY: number,
  fx: number,
  _fy: number,
  facingBack: boolean,
  snakePhase: number,
  attackFlare = 0.0,
): void {
  body.pxEllipse(headX, headY, 4.8, 4.8, SNAKE_DARK);

  const snakeSpecsBack: [number, number, number, number, number][] = [
    [-4.2, -2.5, -7.2, -5.2, 0.0],
    [4.2, -2.5, 7.2, -5.2, 1.4],
    [-2.4, -4.0, -4.4, -7.8, 2.5],
    [2.4, -4.0, 4.4, -7.8, 3.7],
    [0.0, -4.4, 0.3, -8.2, 4.9],
  ];
  if (facingBack) {
    snakeSpecsBack.push(
      [-3.4, -0.8, -6.2, 1.4, 0.8],
      [3.4, -0.8, 6.2, 1.4, 2.1],
      [-1.8, -1.6, -3.2, 2.6, 3.2],
      [1.8, -1.6, 3.2, 2.6, 4.4],
    );
  }

  for (const [ox, oy, tx, ty, phOff] of snakeSpecsBack) {
    const swayX = Math.sin(snakePhase + phOff) * (0.9 + attackFlare * 1.1);
    const swayY = Math.cos(snakePhase + phOff) * (0.6 + attackFlare * 0.7);
    const sx0 = headX + ox * (1.0 + attackFlare * 0.2);
    const sy0 = headY + oy;
    const sx1 = headX + tx * (1.0 + attackFlare * 0.28) + swayX - fx * 0.8;
    const sy1 = headY + ty * (1.0 + attackFlare * 0.2) + swayY;
    const midX = (sx0 + sx1) * 0.5 + swayX * 0.8;
    const midY = (sy0 + sy1) * 0.5 - 1.4;
    body.pxLine(sx0, sy0, midX, midY, SNAKE_DARK, 2.8, 2.5);
    body.pxLine(midX, midY, sx1, sy1, SNAKE_MID, 2.2, 2.5);
    body.pxLine(midX, midY - 0.5, sx1, sy1 - 0.5, SNAKE_LIGHT, 1.2, 2.5);
    body.pxEllipse(sx1, sy1, 1.7, 1.4, SNAKE_MID);
    body.pxDot(sx1 + fx * 0.6, sy1, BIO_GREEN);
  }

  if (!facingBack) {
    const faceX = headX + fx * 1.5;
    const faceY = headY + 1.0;
    body.pxEllipse(faceX, faceY, 3.4, 3.3, SKIN);
    body.pxRect(faceX - 2, faceY + 2, faceX + 2, faceY + 3, SKIN_SHADE);
    body.pxRect(faceX - 2.6, faceY - 2.4, faceX + 2.6, faceY - 1.6, COAT_DARK);
    body.pxDot(faceX, faceY - 2.0, MAGENTA);
    const eyeY = faceY - 0.5;
    if (Math.abs(fx) < 0.6) {
      body.pxDot(faceX - 1.3, eyeY, BIO_GREEN);
      body.pxDot(faceX + 1.3, eyeY, BIO_GREEN);
    } else {
      body.pxDot(faceX + fx * 1.2, eyeY, BIO_GREEN);
      body.pxDot(faceX + fx * 0.2, eyeY, BIO_GREEN_D);
    }

    for (const side of [-1, 1]) {
      if (side * fx < -0.7) continue;
      const sway = Math.sin(snakePhase + side * 1.5) * (0.9 + attackFlare * 1.1);
      const sx0 = headX + side * 3.5;
      const sy0 = headY - 2.0;
      const sx1 = headX + side * (6.8 + attackFlare * 2.0) + sway;
      const sy1 = headY - 3.5 + sway * 0.5;
      body.pxLine(sx0, sy0, sx1, sy1, SNAKE_MID, 1.8, 2.5);
      body.pxEllipse(sx1, sy1, 1.3, 1.1, SNAKE_LIGHT);
      body.pxDot(sx1 + fx * 0.5, sy1, BIO_GREEN);
    }
  } else {
    body.pxRect(headX - 1, headY + 2.5, headX + 1, headY + 3.5, BIO_GREEN);
  }
}

function drawKatanaArm(
  body: PixelBuffer,
  shX: number,
  shY: number,
  handX: number,
  handY: number,
  bladeTipX: number,
  bladeTipY: number,
  slashArc: [[number, number][], boolean] | null,
): void {
  body.pxLine(shX, shY, handX, handY, COAT_DARK, 2.8, 2.5);
  body.pxLine(shX, shY - 0.5, handX, handY - 0.5, COAT_LIGHT, 1.3, 2.5);
  body.pxEllipse(handX, handY, 1.8, 1.8, BOOT);
  body.pxDot(handX, handY, MAGENTA);

  const midBx = handX + (bladeTipX - handX) * 0.55;
  const midBy = handY + (bladeTipY - handY) * 0.55;
  const dx = bladeTipX - handX;
  const dy = bladeTipY - handY;
  const length = Math.max(1.0, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const curveX = midBx + nx * 1.4;
  const curveY = midBy + ny * 1.4;

  body.pxLine(handX, handY, curveX, curveY, BLADE_MID, 2.0, 2.5);
  body.pxLine(curveX, curveY, bladeTipX, bladeTipY, BLADE_MID, 1.5, 2.5);
  body.pxLine(handX + nx * 0.7, handY + ny * 0.7, curveX + nx * 0.7, curveY + ny * 0.7, BLADE_EDGE, 1.1, 2.5);
  body.pxLine(curveX + nx * 0.7, curveY + ny * 0.7, bladeTipX, bladeTipY, BLADE_GLINT, 1.0, 2.5);

  if (slashArc !== null) {
    const [arcPts, bright] = slashArc;
    const colOuter = bright ? CYAN : BIO_GREEN_D;
    const colInner = bright ? CYAN_GLOW : CYAN;
    for (let i = 0; i < arcPts.length - 1; i++) {
      const p0 = arcPts[i];
      const p1 = arcPts[i + 1];
      body.pxLine(p0[0], p0[1], p1[0], p1[1], colOuter, bright ? 2.4 : 1.5, 2.5);
      body.pxLine(p0[0], p0[1], p1[0], p1[1], colInner, 1.0, 2.5);
    }
  }
}

function drawSocoFrame(dirIdx: number, anim: 'idle' | 'walk' | 'attack', frameIdx: number): PixelBuffer {
  const cx = ANCHOR_X;
  const groundY = ANCHOR_Y;

  const angleDeg = [90, 135, 180, 225, 270, 315, 0, 45][dirIdx];
  const rad = (angleDeg * Math.PI) / 180;
  const fx = Math.cos(rad);
  const fy = Math.sin(rad);
  const facingFront = fy > -0.2;
  const facingBack = fy < -0.2;

  const perpX = -fy;
  const perpY = fx * 0.45;

  let lungeX = 0;
  let lungeY = 0;
  let bob = 0;
  let stride = 0;
  let lLift = 0;
  let rLift = 0;
  let offArmSwing = 0;
  let snakePhase = frameIdx * 0.9;
  let attackFlare = 0;
  let slashArc: [[number, number][], boolean] | null = null;

  if (anim === 'walk') {
    const phase = ((frameIdx - 1) / 6.0) * Math.PI * 2;
    stride = Math.sin(phase);
    bob = Math.abs(Math.cos(phase)) > 0.55 ? -1 : 0;
    lLift = Math.max(0.0, -Math.cos(phase)) * 2.5;
    rLift = Math.max(0.0, Math.cos(phase)) * 2.5;
    offArmSwing = Math.sin(phase);
    snakePhase = phase;
  } else if (anim === 'attack') {
    attackFlare = [0.4, 0.7, 1.0, 1.0, 0.6, 0.2][frameIdx];
    const lungeDist = [-1.5, -1.0, 3.5, 4.2, 2.5, 0.5][frameIdx];
    lungeX = fx * lungeDist;
    lungeY = fy * lungeDist * 0.55;
    bob = [1, -1, 1, 1, 0, 0][frameIdx];
    stride = [-0.6, -0.4, 0.9, 1.0, 0.6, 0.2][frameIdx];
  }

  const shadowImg = new PixelBuffer(FRAME_W, FRAME_H);
  shadowImg.pxEllipse(cx + lungeX * 0.6, groundY + 1 + lungeY * 0.5, 9.5, 4.4, SHADOW);

  const body = new PixelBuffer(FRAME_W, FRAME_H);

  const hipSep = 2.7;
  const lHipX = cx + lungeX - perpX * hipSep;
  const lHipY = groundY - 16 + bob + lungeY - perpY * hipSep;
  const rHipX = cx + lungeX + perpX * hipSep;
  const rHipY = groundY - 16 + bob + lungeY + perpY * hipSep;

  const strideLenX = fx * 4.5;
  const strideLenY = fy * 2.4;

  const lFootX = lHipX + stride * strideLenX;
  const lFootY = groundY - lLift + stride * strideLenY + lungeY * 0.5;
  const rFootX = rHipX - stride * strideLenX;
  const rFootY = groundY - rLift - stride * strideLenY + lungeY * 0.5;

  const legs: [number, number, number, number, number][] = [
    [lFootY, lHipX, lHipY, lFootX, lFootY],
    [rFootY, rHipX, rHipY, rFootX, rFootY],
  ];
  legs.sort((a, b) => a[0] - b[0]);
  for (const [, hx, hy, fox, foy] of legs) {
    body.pxLine(hx, hy, fox, foy - 2, PANTS, 3.2, 2.5);
    body.pxLine(hx - 0.5, hy, fox - 0.5, foy - 3, PANTS_HI, 1.2, 2.5);
    body.pxEllipse(fox + fx * 0.8, foy - 1, 2.5, 1.8, BOOT);
    body.pxRect(fox + fx * 0.5 - 1, foy - 2, fox + fx * 0.5 + 1, foy - 2, BOOT_HI);
  }

  const torsoX = cx + lungeX;
  const torsoY = groundY - 25 + bob + lungeY;

  const coatSway = anim === 'walk' ? Math.round(offArmSwing * 1.0) : 0;
  for (let dy = 0; dy < 10; dy++) {
    const wHalf = 4.2 + dy * 0.22;
    const y = torsoY + 3 + dy;
    const xShift = (dy / 9.0) * (-fx * 1.2 + coatSway * 0.5);
    body.pxRect(torsoX - wHalf + xShift, y, torsoX + wHalf + xShift, y, COAT_DARK);
    if (dy < 8) {
      body.pxRect(torsoX - wHalf + 1 + xShift, y, torsoX + wHalf - 1.5 + xShift, y, COAT_MID);
    }
    if (dy === 8) {
      body.pxRect(torsoX - wHalf + 1 + xShift, y, torsoX + wHalf - 1 + xShift, y, BIO_GREEN_D);
    }
  }

  body.pxEllipse(torsoX, torsoY, 5.8, 5.5, COAT_MID);
  body.pxEllipse(torsoX - 1, torsoY - 1, 3.8, 3.5, COAT_LIGHT);

  body.pxRect(torsoX - 3, torsoY - 6, torsoX + 3, torsoY - 3, COAT_DARK);
  if (facingFront) {
    body.pxLine(torsoX - 2, torsoY - 5, torsoX, torsoY + 1, MAGENTA, 1, 2.5);
    body.pxLine(torsoX + 2, torsoY - 5, torsoX, torsoY + 1, MAGENTA, 1, 2.5);
    body.pxDot(torsoX, torsoY - 1, BIO_GREEN);
  } else {
    body.pxRect(torsoX - 2, torsoY - 6, torsoX + 2, torsoY - 5, MAGENTA);
    body.pxRect(torsoX - 1, torsoY - 2, torsoX + 1, torsoY + 1, BIO_GREEN_D);
  }

  const lShX = torsoX - perpX * 5.2;
  const lShY = torsoY - 3 - perpY * 1.5;
  const rShX = torsoX + perpX * 5.2;
  const rShY = torsoY - 3 + perpY * 1.5;

  let lHandX: number;
  let lHandY: number;
  if (anim === 'attack') {
    const offPull = [-1.5, -2.0, -3.5, -4.0, -2.5, -1.0][frameIdx];
    lHandX = lShX + fx * offPull - perpX * 2.0;
    lHandY = lShY + 7 + fy * offPull * 0.5;
  } else {
    lHandX = lShX - offArmSwing * fx * 3.5 - perpX * 1.0;
    lHandY = lShY + 9 - offArmSwing * fy * 1.5;
  }

  const bladeLen = 13.5;
  let rHandX: number;
  let rHandY: number;
  let bladeTipX: number;
  let bladeTipY: number;

  if (anim === 'idle' || anim === 'walk') {
    const swing = anim === 'walk' ? offArmSwing : 0.0;
    rHandX = rShX + swing * fx * 3.0 + perpX * 2.2;
    rHandY = rShY + 7.5 + swing * fy * 1.2;
    const bAng = rad - 0.35 + swing * 0.18;
    bladeTipX = rHandX + Math.cos(bAng) * bladeLen;
    bladeTipY = rHandY + Math.sin(bAng) * bladeLen * 0.52 - 3.5;
  } else {
    const sweepOffsets = [1.85, 2.25, 0.35, -1.25, -1.65, -0.55];
    const handReach = [4.0, 3.5, 8.5, 9.0, 6.5, 5.0][frameIdx];
    const handLift = [-1.0, -5.5, -1.5, 1.0, 2.5, 4.0][frameIdx];
    const ang = rad + sweepOffsets[frameIdx];
    rHandX = rShX + Math.cos(ang) * handReach * 0.65 + fx * 2.0;
    rHandY = rShY + handLift + Math.sin(ang) * handReach * 0.35 + 3.0;
    bladeTipX = rHandX + Math.cos(ang) * bladeLen;
    bladeTipY = rHandY + Math.sin(ang) * bladeLen * 0.6 - (frameIdx === 1 ? 3.0 : 0.0);

    if (frameIdx === 2 || frameIdx === 3 || frameIdx === 4) {
      const arcStart = rad + (frameIdx === 2 ? 1.4 : frameIdx === 3 ? 0.9 : -0.4);
      const arcEnd = rad + sweepOffsets[frameIdx];
      const pts: [number, number][] = [];
      const steps = 8;
      const arcR = 16.5;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = arcStart + (arcEnd - arcStart) * t;
        pts.push([
          torsoX + fx * 3.5 + Math.cos(a) * arcR,
          torsoY + 1.5 + fy * 3.0 + Math.sin(a) * arcR * 0.55,
        ]);
      }
      slashArc = [pts, frameIdx === 2 || frameIdx === 3];
    }
  }

  const headX = torsoX + fx * 0.6;
  const headY = torsoY - 11;

  const drawables: [number, 'off_arm' | 'katana_arm' | 'head'][] = [
    [lShY + lHandY, 'off_arm'],
    [rShY + rHandY + (anim === 'attack' && (frameIdx === 2 || frameIdx === 3) && fy >= -0.3 ? 20 : 0), 'katana_arm'],
    [torsoY + 1, 'head'],
  ];
  drawables.sort((a, b) => a[0] - b[0]);

  for (const [, kind] of drawables) {
    if (kind === 'off_arm') {
      body.pxLine(lShX, lShY, lHandX, lHandY - 1, COAT_DARK, 2.8, 2.5);
      body.pxLine(lShX, lShY, lHandX, lHandY - 2, COAT_LIGHT, 1.3, 2.5);
      body.pxEllipse(lHandX, lHandY, 1.3, 1.3, SKIN_SHADE);
    } else if (kind === 'katana_arm') {
      drawKatanaArm(body, rShX, rShY, rHandX, rHandY, bladeTipX, bladeTipY, slashArc);
    } else {
      drawMedusaHead(body, headX, headY, fx, fy, facingBack, snakePhase, attackFlare);
    }
  }

  const outlined = body.addOutline(OUTLINE);
  shadowImg.alphaComposite(outlined);
  return shadowImg;
}

export function generateSocoPack(): SpritePack {
  const t0 = performance.now();

  const baseW = FRAME_W * WALK_FRAMES;
  const baseH = FRAME_H * DIRECTIONS.length;
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = baseW;
  baseCanvas.height = baseH;
  const baseCtx = baseCanvas.getContext('2d')!;
  const baseFrames = new Map<string, HTMLCanvasElement>();
  const baseBuffers = new Map<string, PixelBuffer>();

  const atkW = FRAME_W * ATTACK_FRAMES;
  const atkH = FRAME_H * DIRECTIONS.length;
  const atkCanvas = document.createElement('canvas');
  atkCanvas.width = atkW;
  atkCanvas.height = atkH;
  const atkCtx = atkCanvas.getContext('2d')!;
  const atkFrames = new Map<string, HTMLCanvasElement>();
  const atkBuffers = new Map<string, PixelBuffer>();

  const assets: ManifestAsset[] = [];

  for (let r = 0; r < DIRECTIONS.length; r++) {
    const d = DIRECTIONS[r];
    for (let c = 0; c < WALK_FRAMES; c++) {
      const anim = c === 0 ? 'idle' : 'walk';
      const buf = drawSocoFrame(r, anim, c);
      const canvas = buf.toCanvas();
      baseFrames.set(`${d}_${c}`, canvas);
      baseBuffers.set(`${d}_${c}`, buf);
      baseCtx.drawImage(canvas, c * FRAME_W, r * FRAME_H);

      const fname = c === 0 ? `soco_${d}_idle.png` : `soco_${d}_walk_${String(c).padStart(2, '0')}.png`;
      assets.push({
        name: fname.replace(/\.png$/, ''),
        direction: d,
        animation: anim,
        frame_index: c,
        file: `frames/${fname}`,
        size: [FRAME_W, FRAME_H],
        anchor_pixels: [ANCHOR_X, ANCHOR_Y],
        sheet: 'soco_sheet.png',
        sheet_rect: [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
      });
    }

    for (let c = 0; c < ATTACK_FRAMES; c++) {
      const buf = drawSocoFrame(r, 'attack', c);
      const canvas = buf.toCanvas();
      atkFrames.set(`${d}_${c}`, canvas);
      atkBuffers.set(`${d}_${c}`, buf);
      atkCtx.drawImage(canvas, c * FRAME_W, r * FRAME_H);

      const fname = `soco_${d}_attack_${String(c + 1).padStart(2, '0')}.png`;
      assets.push({
        name: fname.replace(/\.png$/, ''),
        direction: d,
        animation: 'attack',
        frame_index: c,
        file: `frames/${fname}`,
        size: [FRAME_W, FRAME_H],
        anchor_pixels: [ANCHOR_X, ANCHOR_Y],
        sheet: 'soco_attack_sheet.png',
        sheet_rect: [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
      });
    }
  }

  const audit = runQAAudit(
    [
      { id: 'base', buffers: baseBuffers, cols: WALK_FRAMES },
      { id: 'attack', buffers: atkBuffers, cols: ATTACK_FRAMES },
    ],
    FRAME_W,
    FRAME_H,
  );

  const manifest: SpriteManifest = {
    character: 'Soco',
    asset: 'soco',
    version: '1.0',
    style: 'Isometric 2:1 cyberpunk pixel-art (matches Jemma & PtDesigns Cyberpunk City packs)',
    sheets: {
      base: { file: 'soco_sheet.png', size: [baseW, baseH], frames_per_direction: WALK_FRAMES },
      attack: { file: 'soco_attack_sheet.png', size: [atkW, atkH], frames_per_direction: ATTACK_FRAMES },
    },
    frame_size: [FRAME_W, FRAME_H],
    anchor_pixels: [ANCHOR_X, ANCHOR_Y],
    directions: DIRECTIONS,
    walk_fps: 9,
    attack_fps: 12,
    assets,
  };

  const baseColLabels = ['idle', 'walk_01', 'walk_02', 'walk_03', 'walk_04', 'walk_05', 'walk_06'];
  const atkColLabels = ['atk_01', 'atk_02', 'atk_03', 'atk_04', 'atk_05', 'atk_06'];

  return {
    id: 'soco',
    name: 'Soco',
    subtitle: 'Cyber-Medusa with katana-arm prosthesis (walk + slash attack)',
    styleTag: 'Legacy Preset: 2:1 Iso (64×64)',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    anchorX: ANCHOR_X,
    anchorY: ANCHOR_Y,
    sheets: [
      {
        id: 'base',
        label: 'Locomotion',
        file: 'soco_sheet.png',
        cols: WALK_FRAMES,
        colLabels: baseColLabels,
        defaultFps: 9,
        animations: [
          { id: 'walk', label: 'Walk (6f)', colIndices: [1, 2, 3, 4, 5, 6], defaultFps: 9 },
          { id: 'idle', label: 'Idle (1f)', colIndices: [0], defaultFps: 1 },
          { id: 'all', label: 'All (7f)', colIndices: [0, 1, 2, 3, 4, 5, 6], defaultFps: 9 },
        ],
        width: baseW,
        height: baseH,
        canvas: baseCanvas,
        frames: baseFrames,
      },
      {
        id: 'attack',
        label: 'Katana Attack',
        file: 'soco_attack_sheet.png',
        cols: ATTACK_FRAMES,
        colLabels: atkColLabels,
        defaultFps: 12,
        animations: [
          { id: 'attack', label: 'Slash (6f)', colIndices: [0, 1, 2, 3, 4, 5], defaultFps: 12 },
        ],
        width: atkW,
        height: atkH,
        canvas: atkCanvas,
        frames: atkFrames,
      },
    ],
    manifest,
    audit,
    renderTimeMs: Math.round(performance.now() - t0),
    paletteSwatches: [
      { name: 'Outline', hex: rgbToHex(OUTLINE) },
      { name: 'Coat Mid', hex: rgbToHex(COAT_MID) },
      { name: 'Snake Mid', hex: rgbToHex(SNAKE_MID) },
      { name: 'Bio Green', hex: rgbToHex(BIO_GREEN) },
      { name: 'Cyan Blade', hex: rgbToHex(CYAN) },
      { name: 'Magenta', hex: rgbToHex(MAGENTA) },
    ],
    sourceNote: 'Ported directly from generate_soco.py (v1.0)',
    buildContactSheet: (sheetId, scale) => {
      if (sheetId === 'attack') {
        return buildContactSheetCanvas(
          atkFrames,
          FRAME_W,
          FRAME_H,
          ATTACK_FRAMES,
          atkColLabels,
          `SOCO - 8-Dir Cyber-Medusa Katana Attack (${scale}x)`,
          scale,
          [18, 20, 30, 255],
          [36, 40, 56, 255],
          CYAN,
          [210, 215, 230, 255],
        );
      }
      return buildContactSheetCanvas(
        baseFrames,
        FRAME_W,
        FRAME_H,
        WALK_FRAMES,
        baseColLabels,
        `SOCO - 8-Dir Cyber-Medusa Idle + Walk (${scale}x)`,
        scale,
        [18, 20, 30, 255],
        [36, 40, 56, 255],
        CYAN,
        [210, 215, 230, 255],
      );
    },
    buildTurntable: (scale) =>
      buildTurntableCanvas(
        baseFrames,
        FRAME_W,
        FRAME_H,
        ANCHOR_X,
        ANCHOR_Y,
        `SOCO - 8-Dir Idle Turntable (${scale}x) + Light Bg Strip (2x)`,
        scale,
        BIO_GREEN,
      ),
  };
}
