import { computeBBox, type PixelBuffer } from './pixelBuffer';
import { DIRECTIONS, type Direction, type QAAudit, type RGBA } from './types';

function rgbaCss(c: RGBA): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(3)})`;
}

export function buildContactSheetCanvas(
  frames: Map<string, HTMLCanvasElement>,
  frameW: number,
  frameH: number,
  cols: number,
  colLabels: string[],
  title: string,
  scale: number,
  bg: RGBA,
  gridCol: RGBA,
  titleCol: RGBA,
  labelCol: RGBA,
): HTMLCanvasElement {
  const rows = DIRECTIONS.length;
  const cw = frameW * scale;
  const ch = frameH * scale;
  const padL = 56;
  const padT = 38;
  const padR = 16;
  const padB = 16;

  const canvas = document.createElement('canvas');
  canvas.width = padL + cols * cw + padR;
  canvas.height = padT + rows * ch + padB;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = rgbaCss(bg);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = rgbaCss(titleCol);
  ctx.fillText(title, 12, 18);

  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = rgbaCss(labelCol);
  for (let ci = 0; ci < cols; ci++) {
    ctx.fillText(colLabels[ci] ?? `f_${ci}`, padL + ci * cw + 6, padT - 6);
  }

  for (let ri = 0; ri < rows; ri++) {
    const d = DIRECTIONS[ri];
    const y0 = padT + ri * ch;
    ctx.fillStyle = rgbaCss(titleCol);
    ctx.fillText(d, 14, y0 + Math.floor(ch / 2) + 4);

    for (let ci = 0; ci < cols; ci++) {
      const x0 = padL + ci * cw;
      ctx.strokeStyle = rgbaCss(gridCol);
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, ch - 1);

      const frame = frames.get(`${d}_${ci}`);
      if (frame) {
        ctx.drawImage(frame, x0, y0, cw, ch);
      }
    }
  }
  return canvas;
}

export function buildTurntableCanvas(
  frames: Map<string, HTMLCanvasElement>,
  frameW: number,
  frameH: number,
  anchorX: number,
  anchorY: number,
  title: string,
  scale: number,
  accentCol: RGBA,
  scaleReference?: { frame: HTMLCanvasElement; width: number; height: number; anchorY: number; label: string },
): HTMLCanvasElement {
  const n = DIRECTIONS.length;
  const cw = frameW * scale;
  const ch = frameH * scale;
  const lh = frameH * 2;
  const lw = frameW * 2;
  const refExtraW = scaleReference ? Math.max(lw + scaleReference.width * 2 + 40, 260) : 0;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(24 + n * cw, 24 + n * lw + refExtraW);
  canvas.height = 48 + ch + 26 + lh + 24;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#121822';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = rgbaCss(accentCol);
  ctx.fillText(title, 12, 18);

  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let i = 0; i < n; i++) {
    const d = DIRECTIONS[i];
    const x0 = 12 + i * cw;
    ctx.fillStyle = '#c4cee0';
    ctx.fillText(d, x0 + Math.floor(cw / 2) - 6, 38);
    ctx.strokeStyle = '#323e4e';
    ctx.strokeRect(x0 + 0.5, 48.5, cw - 1, ch - 1);

    const fr = frames.get(`${d}_0`);
    if (fr) {
      ctx.drawImage(fr, x0, 48, cw, ch);
    }
    if (i === 0) {
      const ax = x0 + anchorX * scale;
      const ay = 48 + anchorY * scale;
      ctx.strokeStyle = 'rgba(57,255,136,0.75)';
      ctx.beginPath();
      ctx.moveTo(ax - 8, ay);
      ctx.lineTo(ax + 8, ay);
      ctx.moveTo(ax, ay - 8);
      ctx.lineTo(ax, ay + 8);
      ctx.stroke();
    }
  }

  // Misty sky light background row (2x)
  const ly0 = 48 + ch + 26;
  ctx.fillStyle = '#b0c2cc';
  ctx.fillRect(12, ly0, n * lw, lh);
  ctx.fillStyle = '#c4cee0';
  ctx.fillText('Light / Misty Sky Contrast (2x)', 12, ly0 - 7);
  for (let i = 0; i < n; i++) {
    const fr = frames.get(`${DIRECTIONS[i]}_0`);
    if (fr) {
      ctx.drawImage(fr, 12 + i * lw, ly0, lw, lh);
    }
  }

  // Optional scale comparison against standard humanoid
  if (scaleReference) {
    const sx0 = 12 + n * lw + 24;
    ctx.fillStyle = '#c4cee0';
    ctx.fillText(`Scale Check vs ${scaleReference.label} (2x)`, sx0, ly0 - 7);
    ctx.fillStyle = '#181e2a';
    ctx.fillRect(sx0, ly0, lw + scaleReference.width * 2 + 12, lh);
    ctx.strokeStyle = '#404e60';
    ctx.strokeRect(sx0 + 0.5, ly0 + 0.5, lw + scaleReference.width * 2 + 11, lh - 1);

    const groundY = ly0 + anchorY * 2;
    ctx.drawImage(
      scaleReference.frame,
      sx0 + 10,
      groundY - scaleReference.anchorY * 2,
      scaleReference.width * 2,
      scaleReference.height * 2,
    );
    const swFr = frames.get('SW_0');
    if (swFr) {
      ctx.drawImage(swFr, sx0 + scaleReference.width * 2 + 12, ly0, lw, lh);
    }
    ctx.strokeStyle = 'rgba(57,255,136,0.55)';
    ctx.beginPath();
    ctx.moveTo(sx0, groundY);
    ctx.lineTo(sx0 + lw + scaleReference.width * 2 + 12, groundY);
    ctx.stroke();
  }

  return canvas;
}

export function runQAAudit(
  sheets: { id: string; buffers: Map<string, PixelBuffer>; cols: number }[],
  frameW: number,
  frameH: number,
): QAAudit {
  let minX = frameW;
  let minY = frameH;
  let maxX = -1;
  let maxY = -1;
  const clippedFrames: QAAudit['clippedFrames'] = [];
  let totalFrames = 0;

  for (const sheet of sheets) {
    for (const d of DIRECTIONS) {
      for (let c = 0; c < sheet.cols; c++) {
        const buf = sheet.buffers.get(`${d}_${c}`);
        if (!buf) continue;
        totalFrames++;
        const bb = computeBBox(buf, 180);
        if (!bb) continue;
        const [bx0, by0, bx1, by1] = bb;
        if (bx0 < minX) minX = bx0;
        if (by0 < minY) minY = by0;
        if (bx1 > maxX) maxX = bx1;
        if (by1 > maxY) maxY = by1;
        if (bx0 === 0 || by0 === 0 || bx1 === frameW - 1 || by1 === frameH - 1) {
          clippedFrames.push({
            direction: d as Direction,
            frameIndex: c,
            sheet: sheet.id,
            bbox: bb,
          });
        }
      }
    }
  }

  return {
    bbox: { minX, minY, maxX, maxY },
    clippedFrames,
    totalFrames,
    hasStrayEdgePixels: clippedFrames.length > 0,
  };
}
