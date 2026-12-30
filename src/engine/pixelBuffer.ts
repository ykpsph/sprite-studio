import type { RGBA } from './types';

export class PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  putPixel(x: number, y: number, col: RGBA): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    this.data[i] = col[0];
    this.data[i + 1] = col[1];
    this.data[i + 2] = col[2];
    this.data[i + 3] = col[3];
  }

  getAlpha(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.data[(y * this.width + x) * 4 + 3];
  }

  copy(): PixelBuffer {
    const out = new PixelBuffer(this.width, this.height);
    out.data.set(this.data);
    return out;
  }

  /** Equivalent to PIL Image.alpha_composite (Porter-Duff source-over). */
  alphaComposite(src: PixelBuffer, offsetX = 0, offsetY = 0): void {
    const sw = src.width;
    const sh = src.height;
    const sdata = src.data;
    const ddata = this.data;

    for (let sy = 0; sy < sh; sy++) {
      const dy = sy + offsetY;
      if (dy < 0 || dy >= this.height) continue;
      for (let sx = 0; sx < sw; sx++) {
        const dx = sx + offsetX;
        if (dx < 0 || dx >= this.width) continue;
        const si = (sy * sw + sx) * 4;
        const sa = sdata[si + 3] / 255;
        if (sa === 0) continue;

        const di = (dy * this.width + dx) * 4;
        const da = ddata[di + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) {
          ddata[di] = 0;
          ddata[di + 1] = 0;
          ddata[di + 2] = 0;
          ddata[di + 3] = 0;
        } else {
          ddata[di] = Math.round((sdata[si] * sa + ddata[di] * da * (1 - sa)) / outA);
          ddata[di + 1] = Math.round((sdata[si + 1] * sa + ddata[di + 1] * da * (1 - sa)) / outA);
          ddata[di + 2] = Math.round((sdata[si + 2] * sa + ddata[di + 2] * da * (1 - sa)) / outA);
          ddata[di + 3] = Math.round(outA * 255);
        }
      }
    }
  }

  pxDot(x: number, y: number, col: RGBA): void {
    this.putPixel(Math.round(x), Math.round(y), col);
  }

  pxEllipse(cx: number, cy: number, rx: number, ry: number, col: RGBA): void {
    const rxi = Math.max(0.5, rx);
    const ryi = Math.max(0.5, ry);
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const y1 = Math.min(this.height, Math.floor(cy + ry + 2));
    const x0 = Math.max(0, Math.floor(cx - rx - 1));
    const x1 = Math.min(this.width, Math.floor(cx + rx + 2));
    for (let y = y0; y < y1; y++) {
      const dy = (y - cy) / ryi;
      const dy2 = dy * dy;
      for (let x = x0; x < x1; x++) {
        const dx = (x - cx) / rxi;
        if (dx * dx + dy2 <= 1.0) {
          this.putPixel(x, y, col);
        }
      }
    }
  }

  pxRect(x0: number, y0: number, x1: number, y1: number, col: RGBA): void {
    const sy = Math.max(0, Math.round(y0));
    const ey = Math.min(this.height, Math.round(y1) + 1);
    const sx = Math.max(0, Math.round(x0));
    const ex = Math.min(this.width, Math.round(x1) + 1);
    for (let y = sy; y < ey; y++) {
      for (let x = sx; x < ex; x++) {
        this.putPixel(x, y, col);
      }
    }
  }

  pxLine(x0: number, y0: number, x1: number, y1: number, col: RGBA, thickness = 1.0, factor = 2.0): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * factor;
    const total = Math.floor(steps);
    for (let i = 0; i <= total; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      if (thickness <= 1.0) {
        this.pxDot(x, y, col);
      } else {
        this.pxEllipse(x, y, thickness * 0.5, thickness * 0.5, col);
      }
    }
  }

  addOutline(outlineColor: RGBA, alphaThreshold = 180): PixelBuffer {
    const out = this.copy();
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.getAlpha(x, y) === 0) {
          if (
            this.getAlpha(x - 1, y) > alphaThreshold ||
            this.getAlpha(x + 1, y) > alphaThreshold ||
            this.getAlpha(x, y - 1) > alphaThreshold ||
            this.getAlpha(x, y + 1) > alphaThreshold
          ) {
            out.putPixel(x, y, outlineColor);
          }
        }
      }
    }
    return out;
  }

  toCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d')!;
    const imgData = new ImageData(new Uint8ClampedArray(this.data), this.width, this.height);
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }
}

export function computeBBox(buf: PixelBuffer, alphaThreshold = 180): [number, number, number, number] | null {
  let minX = buf.width;
  let minY = buf.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      if (buf.data[(y * buf.width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return [minX, minY, maxX, maxY];
}

export function rgbToHex(c: readonly [number, number, number, ...number[]]): string {
  const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}
