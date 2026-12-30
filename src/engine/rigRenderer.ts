import { PixelBuffer } from './pixelBuffer';
import { buildContactSheetCanvas, buildTurntableCanvas, runQAAudit } from './packager';
import {
  DIRECTIONS,
  type Direction,
  type ManifestAsset,
  type RGB,
  type RGBA,
  type SpriteManifest,
  type SpritePack,
  type SpriteSheetMeta,
} from './types';
import type { DesignBrief, ProceduralRig, ProjectileSpec, RigPrimitive } from './studioTypes';

const S = Math.SQRT1_2;
const DIR_VECTORS: Record<Direction, readonly [number, number]> = {
  S: [0.0, 1.0],
  SW: [-S, S],
  W: [-1.0, 0.0],
  NW: [-S, -S],
  N: [0.0, -1.0],
  NE: [S, -S],
  E: [1.0, 0.0],
  SE: [S, S],
};

const _lx = -0.6;
const _ly = 0.28;
const _lz = 0.75;
const _ll = Math.sqrt(_lx * _lx + _ly * _ly + _lz * _lz);
const LIGHT_DIR: readonly [number, number, number] = [_lx / _ll, _ly / _ll, _lz / _ll];
const CREASE_COL: RGB = [14, 16, 24];
const SHADOW_COL: RGBA = [10, 12, 18, 102];

function hexToRgb(hex: string, fallback: RGB = [120, 130, 150]): RGB {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return fallback;
}

function makeAutoRamp(baseHex: string): readonly [RGB, RGB, RGB, RGB] {
  const [r, g, b] = hexToRgb(baseHex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return [
    [clamp(r * 1.28 + 20), clamp(g * 1.28 + 20), clamp(b * 1.28 + 20)],
    [r, g, b],
    [clamp(r * 0.68), clamp(g * 0.68), clamp(b * 0.68)],
    [clamp(r * 0.42), clamp(g * 0.42), clamp(b * 0.42)],
  ];
}

function quantizeRamp(ramp: readonly [RGB, RGB, RGB, RGB], ndotl: number): RGB {
  if (ndotl >= 0.56) return ramp[0];
  if (ndotl >= 0.14) return ramp[1];
  if (ndotl >= -0.28) return ramp[2];
  return ramp[3];
}

function normalize(vx: number, vy: number, vz: number): [number, number, number] {
  const m = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (m < 1e-6) return [0, 0, 1];
  return [vx / m, vy / m, vz / m];
}

function cross(ax: number, ay: number, az: number, bx: number, by: number, bz: number): [number, number, number] {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

type Vec3 = [number, number, number];

class RigZBuffer {
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
  readonly depthY: number;
  readonly heightZ: number;
  readonly outline: RGBA;
  readonly depth: Float32Array;
  readonly rgb: Uint8Array;
  readonly alpha: Uint8Array;
  readonly group: Int16Array;
  readonly isEmissive: Uint8Array;
  fx = 0;
  fy = 1;
  hoverZ = 0;
  bodyPitch = 0;
  lungeY = 0;

  constructor(w: number, h: number, ax: number, ay: number, depthY: number, heightZ: number, outlineHex: string) {
    this.w = w;
    this.h = h;
    this.ax = ax;
    this.ay = ay;
    this.depthY = depthY;
    this.heightZ = heightZ;
    const oRgb = hexToRgb(outlineHex, [17, 19, 28]);
    this.outline = [oRgb[0], oRgb[1], oRgb[2], 255];
    const size = w * h;
    this.depth = new Float32Array(size);
    this.depth.fill(-1e9);
    this.rgb = new Uint8Array(size * 3);
    this.alpha = new Uint8Array(size);
    this.group = new Int16Array(size);
    this.isEmissive = new Uint8Array(size);
  }

  localToWorld(lx: number, ly: number, lz: number): Vec3 {
    let py = ly + this.lungeY;
    let pz = lz;
    if (this.bodyPitch !== 0) {
      const cp = Math.cos(this.bodyPitch);
      const sp = Math.sin(this.bodyPitch);
      const ny = py * cp - pz * sp;
      const nz = py * sp + pz * cp;
      py = ny;
      pz = nz;
    }
    pz += this.hoverZ;
    return [lx * this.fy + py * this.fx, lx * -this.fx + py * this.fy, pz];
  }

  normalToWorld(nlx: number, nly: number, nlz: number): Vec3 {
    let py = nly;
    let pz = nlz;
    if (this.bodyPitch !== 0) {
      const cp = Math.cos(this.bodyPitch);
      const sp = Math.sin(this.bodyPitch);
      const ny = py * cp - pz * sp;
      const nz = py * sp + pz * cp;
      py = ny;
      pz = nz;
    }
    return normalize(nlx * this.fy + py * this.fx, nlx * -this.fx + py * this.fy, pz);
  }

  project(wx: number, wy: number, wz: number): [number, number, number] {
    return [this.ax + wx, this.ay + wy * this.depthY - wz * this.heightZ, wy * this.heightZ + wz * this.depthY];
  }

  plotWorld(wx: number, wy: number, wz: number, col: RGB, group: number, emissive: boolean, bias = 0): void {
    const [sx, sy, d0] = this.project(wx, wy, wz);
    const ix = Math.round(sx);
    const iy = Math.round(sy);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const d = d0 + bias;
    const idx = iy * this.w + ix;
    if (d > this.depth[idx]) {
      this.depth[idx] = d;
      const ri = idx * 3;
      this.rgb[ri] = col[0];
      this.rgb[ri + 1] = col[1];
      this.rgb[ri + 2] = col[2];
      this.alpha[idx] = 255;
      this.group[idx] = group;
      this.isEmissive[idx] = emissive ? 1 : 0;
    }
  }

  drawEllipsoid(
    cx: number, cy: number, cz: number,
    rx: number, ry: number, rz: number,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
    pitch = 0,
    roll = 0,
  ): void {
    const rxi = Math.max(0.4, rx);
    const ryi = Math.max(0.4, ry);
    const rzi = Math.max(0.4, rz);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const maxR = Math.max(rxi, ryi, rzi);
    const nLat = Math.max(10, Math.min(36, Math.floor(maxR * 4.0)));

    for (let i = 0; i <= nLat; i++) {
      const phi = -Math.PI * 0.5 + Math.PI * (i / nLat);
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const nLon = Math.max(10, Math.min(48, Math.floor(Math.max(1, maxR * cphi) * 8.0)));
      for (let j = 0; j < nLon; j++) {
        const theta = (2 * Math.PI * j) / nLon;
        const ux = cphi * Math.cos(theta);
        const uy = cphi * Math.sin(theta);
        const uz = sphi;
        let px = ux * rxi;
        let py = uy * ryi;
        let pz = uz * rzi;
        let nx = ux / rxi;
        let ny = uy / ryi;
        let nz = uz / rzi;
        if (pitch !== 0) {
          const tpy = py * cp - pz * sp;
          const tpz = py * sp + pz * cp;
          py = tpy;
          pz = tpz;
          const tny = ny * cp - nz * sp;
          const tnz = ny * sp + nz * cp;
          ny = tny;
          nz = tnz;
        }
        if (roll !== 0) {
          const tpx = px * cr - pz * sr;
          const tpz = px * sr + pz * cr;
          px = tpx;
          pz = tpz;
          const tnx = nx * cr - nz * sr;
          const tnz = nx * sr + nz * cr;
          nx = tnx;
          nz = tnz;
        }
        const [wx, wy, wz] = this.localToWorld(cx + px, cy + py, cz + pz);
        const [nwx, nwy, nwz] = this.normalToWorld(nx, ny, nz);
        const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
        const col = emissive ? (ndotl > 0.25 ? ramp[0] : ramp[1]) : quantizeRamp(ramp, ndotl);
        this.plotWorld(wx, wy, wz, col, group, emissive, emissive ? 0.15 : 0);
      }
    }
  }

  drawCapsule(
    p0: Vec3, p1: Vec3, r0: number, r1: number,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
  ): void {
    const [x0, y0, z0] = p0;
    const [x1, y1, z1] = p1;
    const vx = x1 - x0;
    const vy = y1 - y0;
    const vz = z1 - z0;
    const segLen = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (segLen < 1e-3) {
      this.drawEllipsoid(x0, y0, z0, Math.max(0.4, r0), Math.max(0.4, r0), Math.max(0.4, r0), ramp, emissive, group);
      return;
    }
    const ax = vx / segLen;
    const ay = vy / segLen;
    const az = vz / segLen;
    const [ux, uy, uz] = Math.abs(az) < 0.9 ? normalize(-ay, ax, 0) : normalize(0, -az, ay);
    const [bx, by, bz] = cross(ax, ay, az, ux, uy, uz);

    const nS = Math.max(6, Math.min(48, Math.floor(segLen * 3.2)));
    for (let si = 0; si <= nS; si++) {
      const t = si / nS;
      const cx = x0 + vx * t;
      const cy = y0 + vy * t;
      const cz = z0 + vz * t;
      const r = Math.max(0.35, r0 + (r1 - r0) * t);
      const nAng = Math.max(8, Math.min(36, Math.floor(r * 9.0)));
      for (let ai = 0; ai < nAng; ai++) {
        const ang = (2 * Math.PI * ai) / nAng;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const dx = (ux * ca + bx * sa) * r;
        const dy = (uy * ca + by * sa) * r;
        const dz = (uz * ca + bz * sa) * r;
        const [nx, ny, nz] = normalize(dx, dy, dz);
        const [wx, wy, wz] = this.localToWorld(cx + dx, cy + dy, cz + dz);
        const [nwx, nwy, nwz] = this.normalToWorld(nx, ny, nz);
        const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
        const col = emissive ? (ndotl > 0.2 ? ramp[0] : ramp[1]) : quantizeRamp(ramp, ndotl);
        this.plotWorld(wx, wy, wz, col, group, emissive, emissive ? 0.15 : 0);
      }
    }
    this.drawEllipsoid(x0, y0, z0, r0, r0, r0, ramp, emissive, group);
    this.drawEllipsoid(x1, y1, z1, r1, r1, r1, ramp, emissive, group);
  }

  drawBox(
    center: Vec3, size: Vec3,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
  ): void {
    const [cx, cy, cz] = center;
    const hx = Math.max(0.5, size[0] * 0.5);
    const hy = Math.max(0.5, size[1] * 0.5);
    const hz = Math.max(0.5, size[2] * 0.5);
    const faces: [Vec3, number, number, (u: number, v: number) => Vec3][] = [
      [[0, 0, 1], Math.max(3, Math.ceil(hx * 3)), Math.max(3, Math.ceil(hy * 3)), (u, v) => [cx + u * hx, cy + v * hy, cz + hz]],
      [[0, 0, -1], Math.max(3, Math.ceil(hx * 3)), Math.max(3, Math.ceil(hy * 3)), (u, v) => [cx + u * hx, cy + v * hy, cz - hz]],
      [[1, 0, 0], Math.max(3, Math.ceil(hy * 3)), Math.max(3, Math.ceil(hz * 3)), (u, v) => [cx + hx, cy + u * hy, cz + v * hz]],
      [[-1, 0, 0], Math.max(3, Math.ceil(hy * 3)), Math.max(3, Math.ceil(hz * 3)), (u, v) => [cx - hx, cy + u * hy, cz + v * hz]],
      [[0, 1, 0], Math.max(3, Math.ceil(hx * 3)), Math.max(3, Math.ceil(hz * 3)), (u, v) => [cx + u * hx, cy + hy, cz + v * hz]],
      [[0, -1, 0], Math.max(3, Math.ceil(hx * 3)), Math.max(3, Math.ceil(hz * 3)), (u, v) => [cx + u * hx, cy - hy, cz + v * hz]],
    ];
    for (const [nrm, nu, nv, fn] of faces) {
      const [nwx, nwy, nwz] = this.normalToWorld(nrm[0], nrm[1], nrm[2]);
      const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
      const col = emissive ? (ndotl > 0.2 ? ramp[0] : ramp[1]) : quantizeRamp(ramp, ndotl);
      for (let i = 0; i <= nu; i++) {
        const u = (i / nu) * 2 - 1;
        for (let j = 0; j <= nv; j++) {
          const v = (j / nv) * 2 - 1;
          const pt = fn(u, v);
          const [wx, wy, wz] = this.localToWorld(pt[0], pt[1], pt[2]);
          this.plotWorld(wx, wy, wz, col, group, emissive, 0);
        }
      }
    }
  }

  drawCone(
    center: Vec3, radii: Vec3,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
  ): void {
    const [cx, cy, cz] = center;
    const rx = Math.max(0.8, radii[0]);
    const ry = Math.max(0.8, radii[1]);
    const h = Math.max(1.5, radii[2]);
    const z0 = cz - h * 0.5;
    const nH = Math.max(10, Math.min(44, Math.floor(h * 3.0)));
    for (let ih = 0; ih <= nH; ih++) {
      const t = ih / nH;
      const rrX = rx * (1 - t * 0.96);
      const rrY = ry * (1 - t * 0.96);
      const z = z0 + t * h;
      const nAng = Math.max(12, Math.floor(Math.max(rrX, rrY) * 8.5));
      for (let ia = 0; ia < nAng; ia++) {
        const ang = (2 * Math.PI * ia) / nAng;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const lx = cx + ca * rrX;
        const ly = cy + sa * rrY;
        const [nwx, nwy, nwz] = this.normalToWorld(ca * 0.85, sa * 0.85, 0.52);
        const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
        const col = emissive ? (ndotl > 0.2 ? ramp[0] : ramp[1]) : quantizeRamp(ramp, ndotl);
        const [wx, wy, wz] = this.localToWorld(lx, ly, z);
        this.plotWorld(wx, wy, wz, col, group, emissive, 0);
      }
    }
  }

  drawDiamondTile(
    center: Vec3, size: Vec3,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
    ripplePhase = 0,
  ): void {
    const [cx, cy, cz] = center;
    const hw = Math.max(6, size[0] * 0.5);
    const hh = Math.max(4, size[1] * 0.5);
    const thick = Math.max(1, Math.min(8, size[2] || 2));
    for (let py = -Math.ceil(hh); py <= Math.ceil(hh); py++) {
      const maxX = Math.floor(hw * (1 - Math.abs(py) / hh));
      for (let px = -maxX; px <= maxX; px++) {
        const wave = ripplePhase !== 0 ? Math.sin(px * 0.35 + py * 0.45 + ripplePhase) : 0;
        const edge = Math.abs(px) >= maxX - 1 || Math.abs(py) >= Math.ceil(hh) - 1;
        const col = emissive
          ? (wave > 0.45 ? ramp[0] : ramp[1])
          : edge
            ? ramp[2]
            : wave > 0.6
              ? ramp[0]
              : wave < -0.55
                ? ramp[2]
                : ramp[1];
        const sx = Math.round(this.ax + cx + px);
        const sy = Math.round(this.ay + cy + py - cz * this.heightZ);
        if (sx >= 0 && sx < this.w && sy >= 0 && sy < this.h) {
          const idx = sy * this.w + sx;
          const d = py * this.heightZ + cz * this.depthY;
          if (d > this.depth[idx]) {
            this.depth[idx] = d;
            const ri = idx * 3;
            this.rgb[ri] = col[0];
            this.rgb[ri + 1] = col[1];
            this.rgb[ri + 2] = col[2];
            this.alpha[idx] = 255;
            this.group[idx] = group;
            this.isEmissive[idx] = emissive ? 1 : 0;
          }
        }
        // Subtle extruded front rim on S edges
        if (py >= 0 && (Math.abs(px) >= maxX - 1 || py === Math.floor(hh))) {
          for (let ez = 1; ez <= thick; ez++) {
            const ry = sy + ez;
            if (sx >= 0 && sx < this.w && ry >= 0 && ry < this.h) {
              const ridx = ry * this.w + sx;
              if (this.alpha[ridx] === 0) {
                const rri = ridx * 3;
                this.rgb[rri] = ramp[3][0];
                this.rgb[rri + 1] = ramp[3][1];
                this.rgb[rri + 2] = ramp[3][2];
                this.alpha[ridx] = 255;
                this.group[ridx] = group;
              }
            }
          }
        }
      }
    }
  }

  drawMembrane(
    root: Vec3, tipA: Vec3, tipB: Vec3,
    ramp: readonly [RGB, RGB, RGB, RGB],
    emissive: boolean,
    group: number,
    scallop = 0.22,
  ): void {
    const e1x = tipA[0] - root[0];
    const e1y = tipA[1] - root[1];
    const e1z = tipA[2] - root[2];
    const e2x = tipB[0] - root[0];
    const e2y = tipB[1] - root[1];
    const e2z = tipB[2] - root[2];
    const [nx, ny, nz] = cross(e1x, e1y, e1z, e2x, e2y, e2z);
    const nrm = normalize(nx, ny, nz);
    const [nwx, nwy, nwz] = this.normalToWorld(nrm[0], nrm[1], nrm[2]);
    const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
    const ndotlUsed = Math.abs(ndotl) * 0.72 + (nwz >= 0 ? 0.18 : -0.22);

    const nU = Math.max(12, Math.min(40, Math.floor(Math.max(Math.hypot(e1x, e1y, e1z), Math.hypot(e2x, e2y, e2z)) * 2.0)));
    const nV = Math.max(10, Math.min(40, Math.floor(Math.hypot(tipB[0] - tipA[0], tipB[1] - tipA[1], tipB[2] - tipA[2]) * 2.0)));
    for (let iv = 0; iv <= nV; iv++) {
      const v = iv / nV;
      const edgeUMax = 1.0 - scallop * Math.sin(v * Math.PI);
      const omv = 1 - v;
      for (let iu = 0; iu <= nU; iu++) {
        const u = (iu / nU) * edgeUMax;
        const arch = 1.0 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
        const lx = root[0] + omv * e1x * u + v * e2x * u;
        const ly = root[1] + omv * e1y * u + v * e2y * u;
        const lz = root[2] + omv * e1z * u + v * e2z * u + arch;
        const shadeMod = v < 0.08 || v > 0.92 || u > edgeUMax - 0.1 ? -0.18 : 0;
        const col = emissive ? ramp[0] : quantizeRamp(ramp, ndotlUsed + shadeMod);
        const [wx, wy, wz] = this.localToWorld(lx, ly, lz);
        this.plotWorld(wx, wy, wz, col, group, emissive, -0.05);
      }
    }
  }

  toOutlinedBuffer(): PixelBuffer {
    const out = new PixelBuffer(this.w, this.h);
    for (let i = 0; i < this.w * this.h; i++) {
      if (this.alpha[i] > 0) {
        const di = i * 4;
        const ri = i * 3;
        out.data[di] = this.rgb[ri];
        out.data[di + 1] = this.rgb[ri + 1];
        out.data[di + 2] = this.rgb[ri + 2];
        out.data[di + 3] = this.alpha[i];
      }
    }
    for (let y = 1; y < this.h - 1; y++) {
      for (let x = 1; x < this.w - 1; x++) {
        const idx = y * this.w + x;
        if (this.alpha[idx] === 0 || this.isEmissive[idx]) continue;
        const myD = this.depth[idx];
        const myG = this.group[idx];
        for (const nidx of [idx + 1, idx + this.w]) {
          if (this.alpha[nidx] > 0 && this.group[nidx] !== myG && myD - this.depth[nidx] > 4.6) {
            const di = idx * 4;
            out.data[di] = Math.floor(out.data[di] * 0.45 + CREASE_COL[0] * 0.55);
            out.data[di + 1] = Math.floor(out.data[di + 1] * 0.45 + CREASE_COL[1] * 0.55);
            out.data[di + 2] = Math.floor(out.data[di + 2] * 0.45 + CREASE_COL[2] * 0.55);
            break;
          }
        }
      }
    }
    const finalBuf = out.copy();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const idx = y * this.w + x;
        if (this.alpha[idx] === 0) {
          const hit =
            (x > 0 && this.alpha[idx - 1] > 0) ||
            (x + 1 < this.w && this.alpha[idx + 1] > 0) ||
            (y > 0 && this.alpha[idx - this.w] > 0) ||
            (y + 1 < this.h && this.alpha[idx + this.w] > 0);
          if (hit) finalBuf.putPixel(x, y, this.outline);
        }
      }
    }
    return finalBuf;
  }
}

function offsetPoint(pt: readonly [number, number, number], dx: number, dy: number, dz: number): Vec3 {
  return [pt[0] + dx, pt[1] + dy, pt[2] + dz];
}

function getMotionOffset(
  motion: RigPrimitive['motion'],
  locomotion: ProceduralRig['locomotion'],
  anim: 'idle' | 'move' | 'attack',
  frameIdx: number,
): [number, number, number] {
  if (!motion || motion === 'fixed') return [0, 0, 0];

  if (anim === 'idle') {
    const phase = ((frameIdx % 6) / 6.0) * Math.PI * 2;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    if (locomotion === 'wingbeat') {
      switch (motion) {
        case 'wing_l':
        case 'wing_r': return [0, -s * 0.8, s * 6.0];
        case 'tail': return [s * 1.4, 0, c * 0.6];
        case 'leg_l':
        case 'leg_r': return [0, 0, c * 0.8];
        case 'bob':
        case 'head': return [0, 0, s * 0.5];
        default: return [0, 0, 0];
      }
    }
    if (locomotion === 'hover_bob') {
      if (motion === 'tail') return [s * 1.1, 0, c * 0.5];
      return [0, 0, s * 1.6];
    }
    if (locomotion === 'sway' || motion === 'sway') {
      return [s * 0.8, c * 0.35, Math.abs(s) * 0.25];
    }
    if (locomotion === 'shimmer' || motion === 'shimmer') {
      return [0, 0, s * 0.3];
    }
    if (locomotion === 'gate_open') {
      return [0, 0, 0];
    }
    // Gentle breathing idle for bipeds, quadrupeds, and props
    switch (motion) {
      case 'bob':
      case 'head': return [0, 0, s * 0.9];
      case 'arm_l':
      case 'weapon_l': return [0, c * 0.35, Math.sin(phase - 0.35) * 0.65];
      case 'arm_r':
      case 'weapon_r': return [0, -c * 0.35, Math.sin(phase - 0.35) * 0.65];
      case 'wing_l':
      case 'wing_r': return [0, 0, s * 2.4];
      case 'tail': return [s * 1.2, 0, c * 0.3];
      case 'hover_fx': return [0, 0, s * 0.9];
      default: return [0, 0, 0];
    }
  }

  if (anim === 'attack') {
    const t = [0, 0.2, 0.55, 1.0, 0.65, 0.15][frameIdx] ?? 0;
    const windup = frameIdx <= 1 ? -1.8 : 0;
    if (motion === 'weapon_r' || motion === 'arm_r') return [-t * 1.4, windup + t * 5.2, (frameIdx === 1 ? 2.5 : t * 0.8)];
    if (motion === 'weapon_l' || motion === 'arm_l') return [t * 0.8, t * 2.2, frameIdx === 1 ? 1.5 : 0];
    if (motion === 'bob' || motion === 'head') return [0, t * 1.5, frameIdx === 2 ? -0.8 : 0.4];
    if (motion === 'leg_l') return [0, t * 2.2, 0];
    if (motion === 'leg_r') return [0, -t * 1.6, 0];
    return [0, 0, 0];
  }

  const phase = ((frameIdx % 6) / 6.0) * Math.PI * 2;
  const s = Math.sin(phase);
  const c = Math.cos(phase);

  if (locomotion === 'biped_walk') {
    const bob = Math.abs(c) > 0.55 ? 1.2 : 0;
    switch (motion) {
      case 'leg_l': return [0, s * 3.8, Math.max(0, -c) * 2.4];
      case 'leg_r': return [0, -s * 3.8, Math.max(0, c) * 2.4];
      case 'arm_l':
      case 'weapon_l': return [0, -s * 2.6, bob * 0.7];
      case 'arm_r':
      case 'weapon_r': return [0, s * 2.6, bob * 0.7];
      case 'bob':
      case 'head': return [0, 0, bob];
      case 'tail': return [s * 1.8, 0, bob * 0.6];
      default: return [0, 0, 0];
    }
  }
  if (locomotion === 'wingbeat') {
    switch (motion) {
      case 'wing_l': return [0, -s * 1.2, s * 8.5];
      case 'wing_r': return [0, -s * 1.2, s * 8.5];
      case 'tail': return [s * 2.2, 0, c * 1.0];
      case 'leg_l':
      case 'leg_r': return [0, s * 1.2, c * 0.8];
      default: return [0, 0, 0];
    }
  }
  if (locomotion === 'quadruped_trot') {
    const bob = Math.abs(c) > 0.55 ? 1.0 : 0;
    switch (motion) {
      case 'leg_l': return [0, s * 4.0, Math.max(0, -c) * 2.2];
      case 'leg_r': return [0, -s * 4.0, Math.max(0, c) * 2.2];
      case 'tail': return [s * 2.0, 0, bob];
      case 'bob':
      case 'head': return [0, 0, bob];
      default: return [0, 0, 0];
    }
  }
  if (locomotion === 'hover_bob') {
    return [0, 0, s * 2.0];
  }
  if (locomotion === 'sway' || motion === 'sway') {
    return [s * 1.4, c * 0.6, Math.abs(s) * 0.4];
  }
  if (locomotion === 'shimmer' || motion === 'shimmer') {
    return [0, 0, s * 0.45];
  }
  if (locomotion === 'gate_open') {
    const openT = [0.25, 0.55, 0.85, 1.0, 0.65, 0.2][frameIdx % 6] ?? 0;
    if (motion === 'gate_door_l') return [openT * 5.2, openT * 4.5, 0];
    if (motion === 'gate_door_r') return [-openT * 5.2, openT * 4.5, 0];
  }
  return [0, 0, 0];
}

function buildRampLookup(
  rig: ProceduralRig,
  overridePalettes?: ProceduralRig['palettes'],
): Map<string, readonly [RGB, RGB, RGB, RGB]> {
  const map = new Map<string, readonly [RGB, RGB, RGB, RGB]>();
  for (const p of rig.palettes || []) {
    if (Array.isArray(p.colors) && p.colors.length >= 4) {
      map.set(p.name.toLowerCase(), [
        hexToRgb(p.colors[0]),
        hexToRgb(p.colors[1]),
        hexToRgb(p.colors[2]),
        hexToRgb(p.colors[3]),
      ]);
    }
  }
  if (overridePalettes) {
    for (const p of overridePalettes) {
      if (Array.isArray(p.colors) && p.colors.length >= 4) {
        map.set(p.name.toLowerCase(), [
          hexToRgb(p.colors[0]),
          hexToRgb(p.colors[1]),
          hexToRgb(p.colors[2]),
          hexToRgb(p.colors[3]),
        ]);
      }
    }
  }
  return map;
}

export function renderRigPreviewFrame(
  brief: DesignBrief,
  rig: ProceduralRig,
  overridePalettes: ProceduralRig['palettes'] | undefined,
  dir: Direction,
): HTMLCanvasElement {
  const frameW = Math.max(32, Math.min(160, Math.round(brief.frame_size?.[0] || 64)));
  const frameH = Math.max(32, Math.min(160, Math.round(brief.frame_size?.[1] || 64)));
  const anchorX = Math.max(0, Math.min(frameW - 1, Math.round(brief.anchor_pixels?.[0] ?? Math.floor(frameW / 2))));
  const anchorY = Math.max(0, Math.min(frameH - 1, Math.round(brief.anchor_pixels?.[1] ?? frameH - 10)));
  const ramps = buildRampLookup(rig, overridePalettes);
  const buf = renderRigFrame(rig, ramps, frameW, frameH, anchorX, anchorY, dir, 'idle', 0);
  return buf.toCanvas();
}

function resolveRamp(lookup: Map<string, readonly [RGB, RGB, RGB, RGB]>, nameOrHex: string): readonly [RGB, RGB, RGB, RGB] {
  const found = lookup.get(String(nameOrHex || '').toLowerCase());
  if (found) return found;
  if (String(nameOrHex || '').startsWith('#')) return makeAutoRamp(nameOrHex);
  const first = lookup.values().next().value;
  return first ?? makeAutoRamp('#444C68');
}

function renderRigFrame(
  rig: ProceduralRig,
  ramps: Map<string, readonly [RGB, RGB, RGB, RGB]>,
  frameW: number,
  frameH: number,
  anchorX: number,
  anchorY: number,
  dir: Direction,
  anim: 'idle' | 'move' | 'attack',
  frameIdx: number,
): PixelBuffer {
  const [fx, fy] = DIR_VECTORS[dir];
  const zb = new RigZBuffer(
    frameW,
    frameH,
    anchorX,
    anchorY,
    rig.depth_y || 0.68,
    rig.height_z || 0.85,
    rig.outline_hex || '#11131C',
  );
  zb.fx = fx;
  zb.fy = fy;

  let hoverZ = rig.hover_z || 0;
  let shadowScale = 1.0;
  let lungeY = 0;

  if (anim === 'idle') {
    const phase = ((frameIdx % 6) / 6.0) * Math.PI * 2;
    if (rig.locomotion === 'wingbeat') {
      hoverZ += Math.sin(phase) * 1.6;
      zb.bodyPitch = 0.04 + 0.03 * Math.cos(phase);
      shadowScale = 1.0 - 0.06 * Math.sin(phase);
    } else if (rig.locomotion === 'hover_bob') {
      hoverZ += Math.sin(phase) * 1.8;
      shadowScale = 1.0 - 0.07 * Math.sin(phase);
    }
  } else if (anim === 'move') {
    const phase = ((frameIdx % 6) / 6.0) * Math.PI * 2;
    if (rig.locomotion === 'wingbeat') {
      hoverZ += -2.2 * Math.sin(phase - 0.55);
      zb.bodyPitch = 0.08 + 0.06 * Math.cos(phase);
      shadowScale = 1.0 - 0.1 * Math.sin(phase - 0.55);
    } else if (rig.locomotion === 'hover_bob') {
      hoverZ += Math.sin(phase) * 2.2;
      shadowScale = 1.0 - 0.08 * Math.sin(phase);
    }
  } else if (anim === 'attack') {
    lungeY = [-1.2, -0.8, 2.4, 3.0, 1.8, 0.4][frameIdx] ?? 0;
  }

  zb.hoverZ = hoverZ;
  zb.lungeY = lungeY;

  const hasDiamondTile = (rig.primitives || []).some((p) => p.kind === 'diamond_tile');
  const shadow = new PixelBuffer(frameW, frameH);
  if (!hasDiamondTile) {
    const sRx = Math.max(4, (rig.shadow_rx || 10) * shadowScale);
    const sRy = Math.max(2, (rig.shadow_ry || 4.8) * shadowScale);
    shadow.pxEllipse(anchorX + fx * lungeY * 0.4, anchorY + fy * lungeY * 0.3, sRx, sRy, SHADOW_COL);
  }

  const glowLayer = new PixelBuffer(frameW, frameH);
  const ripplePhase =
    anim === 'move' || (anim === 'idle' && rig.locomotion === 'shimmer')
      ? ((frameIdx % 6) / 6.0) * Math.PI * 2
      : 0;

  for (const prim of rig.primitives || []) {
    const ramp = resolveRamp(ramps, prim.ramp);
    const [dx, dy, dz] = getMotionOffset(prim.motion, rig.locomotion, anim, frameIdx);
    const em = Boolean(prim.emissive);
    const grp = prim.group || 1;

    if (prim.kind === 'glow' && prim.center) {
      const [wx, wy, wz] = zb.localToWorld(prim.center[0] + dx, prim.center[1] + dy, prim.center[2] + dz);
      const [sx, sy] = zb.project(wx, wy, wz);
      const r = prim.radii?.[0] ?? 4;
      glowLayer.pxEllipse(sx, sy, r, r * 0.85, [ramp[0][0], ramp[0][1], ramp[0][2], 64]);
      glowLayer.pxEllipse(sx, sy, Math.max(1, r * 0.5), Math.max(1, r * 0.45), [ramp[0][0], ramp[0][1], ramp[0][2], 128]);
    } else if (prim.kind === 'ellipsoid' && prim.center && prim.radii) {
      zb.drawEllipsoid(
        prim.center[0] + dx,
        prim.center[1] + dy,
        prim.center[2] + dz,
        prim.radii[0],
        prim.radii[1],
        prim.radii[2],
        ramp,
        em,
        grp,
        prim.pitch || 0,
        prim.roll || 0,
      );
    } else if (prim.kind === 'capsule' && prim.p0 && prim.p1) {
      const p0 = offsetPoint(prim.p0, dx * 0.45, dy * 0.45, dz * 0.45);
      const p1 = offsetPoint(prim.p1, dx, dy, dz);
      zb.drawCapsule(p0, p1, prim.r0 ?? 1.5, prim.r1 ?? 1.2, ramp, em, grp);
    } else if (prim.kind === 'box' && prim.center && prim.size) {
      zb.drawBox([prim.center[0] + dx, prim.center[1] + dy, prim.center[2] + dz], prim.size, ramp, em, grp);
    } else if (prim.kind === 'cone' && prim.center && prim.radii) {
      zb.drawCone([prim.center[0] + dx, prim.center[1] + dy, prim.center[2] + dz], prim.radii, ramp, em, grp);
    } else if (prim.kind === 'diamond_tile' && prim.center && prim.size) {
      zb.drawDiamondTile(
        prim.center,
        prim.size,
        ramp,
        em,
        grp,
        rig.locomotion === 'shimmer' || prim.motion === 'shimmer' ? ripplePhase : 0,
      );
    } else if (prim.kind === 'membrane' && prim.root && prim.tipA && prim.tipB) {
      zb.drawMembrane(
        prim.root,
        offsetPoint(prim.tipA, dx, dy, dz),
        offsetPoint(prim.tipB, dx, dy, dz),
        ramp,
        em,
        grp,
        prim.scallop ?? 0.22,
      );
    }
  }

  const body = zb.toOutlinedBuffer();
  shadow.alphaComposite(glowLayer);
  shadow.alphaComposite(body);

  const proj = rig.projectile;
  if (anim === 'attack' && proj && frameIdx >= 0 && frameIdx <= 4) {
    const projLayer = new PixelBuffer(frameW, frameH);
    const baseDist = [7.5, 8.5, 14.5, 20.5, 22.0][frameIdx];
    const px = anchorX + fx * baseDist;
    const py = anchorY + fy * (baseDist * zb.depthY) - ((proj.launch_z || 22) + hoverZ) * zb.heightZ;
    if (frameIdx === 0) {
      drawProjectileGraphic(projLayer, proj, px, py, fx, fy, 2.2, 0, false, 0);
    } else if (frameIdx === 1) {
      drawProjectileGraphic(projLayer, proj, px, py, fx, fy, 3.4, 1.5, false, 0);
    } else if (frameIdx === 2) {
      drawProjectileGraphic(projLayer, proj, px, py, fx, fy, 3.6, 5.0, false, 0);
    } else if (frameIdx === 3) {
      drawProjectileGraphic(projLayer, proj, px, py, fx, fy, 3.4, 6.5, false, 0);
    } else {
      drawProjectileGraphic(projLayer, proj, px, py, fx, fy, 3.5, 0, true, 0.45);
    }
    const outlineRgb = hexToRgb(rig.outline_hex || '#11131C', [17, 19, 28]);
    const outlinedProj = outlinePixelBuffer(projLayer, [outlineRgb[0], outlineRgb[1], outlineRgb[2], 255]);
    shadow.alphaComposite(outlinedProj);
  }

  return shadow;
}

function outlinePixelBuffer(src: PixelBuffer, outline: RGBA): PixelBuffer {
  const out = src.copy();
  const w = src.width;
  const h = src.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src.data[(y * w + x) * 4 + 3] === 0) {
        const hit =
          (x > 0 && src.data[(y * w + x - 1) * 4 + 3] > 140) ||
          (x + 1 < w && src.data[(y * w + x + 1) * 4 + 3] > 140) ||
          (y > 0 && src.data[((y - 1) * w + x) * 4 + 3] > 140) ||
          (y + 1 < h && src.data[((y + 1) * w + x) * 4 + 3] > 140);
        if (hit) out.putPixel(x, y, outline);
      }
    }
  }
  return out;
}

function drawProjectileGraphic(
  buf: PixelBuffer,
  proj: ProjectileSpec,
  cx: number,
  cy: number,
  fx: number,
  fy: number,
  radius: number,
  tailLen: number,
  isBurst: boolean,
  burstT: number,
): void {
  const cols = proj.colors || ['#FFF4B8', '#FFB838', '#FF6920', '#D22638'];
  const cCore: RGBA = [...hexToRgb(cols[0], [255, 244, 184]), 255];
  const cHigh: RGBA = [...hexToRgb(cols[1], [255, 184, 56]), 255];
  const cMain: RGBA = [...hexToRgb(cols[2], [255, 105, 32]), 255];
  const cOuter: RGBA = [...hexToRgb(cols[3], [210, 38, 56]), 255];

  const pxLine = (x0: number, y0: number, x1: number, y1: number, col: RGBA, thick = 1) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2.5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      if (thick <= 1.0) {
        buf.putPixel(Math.round(x), Math.round(y), col);
      } else {
        buf.pxEllipse(x, y, thick * 0.5, thick * 0.5, col);
      }
    }
  };

  if (isBurst) {
    const rRing = radius + burstT * 6.0;
    const sparkCount = proj.style === 'bullet' ? 6 : 8;
    for (let i = 0; i < sparkCount; i++) {
      const ar = ((i * Math.PI * 2) / sparkCount) + burstT * 0.45;
      const sx = cx + Math.cos(ar) * rRing;
      const sy = cy + Math.sin(ar) * rRing * 0.72;
      const col = burstT > 0.6 ? cOuter : i % 2 === 0 ? cMain : cHigh;
      buf.pxEllipse(sx, sy, Math.max(1, 2.2 - burstT * 1.2), Math.max(1, 2.0 - burstT * 1.0), col);
    }
    if (burstT < 0.62) {
      const rc = Math.max(1, radius * (1 - burstT));
      buf.pxEllipse(cx, cy, rc, rc * 0.9, cCore);
    }
    return;
  }

  if (proj.style === 'bullet') {
    const len = Math.max(4, tailLen + 3.5);
    pxLine(cx - fx * len * 1.2, cy - fy * len * 0.78, cx, cy, cOuter, 1.4);
    pxLine(cx - fx * len * 0.75, cy - fy * len * 0.48, cx, cy, cMain, 2.0);
    pxLine(cx - fx * len * 0.35, cy - fy * len * 0.22, cx + fx * 1.4, cy + fy * 0.85, cHigh, 2.4);
    buf.pxEllipse(cx + fx * 1.4, cy + fy * 0.85, 1.5, 1.3, cCore);
    return;
  }

  if (proj.style === 'arrow') {
    const len = Math.max(6, tailLen + 5.0);
    pxLine(cx - fx * len, cy - fy * len * 0.7, cx + fx * 2.5, cy + fy * 1.6, cOuter, 1.4);
    pxLine(cx - fx * 2.0, cy - fy * 1.4, cx + fx * 2.0, cy + fy * 1.3, cMain, 1.6);
    buf.pxEllipse(cx + fx * 2.8, cy + fy * 1.8, 1.5, 1.3, cCore);
    const px = -fy;
    const py = fx * 0.65;
    pxLine(cx - fx * len, cy - fy * len * 0.7, cx - fx * (len + 2) + px * 2.2, cy - fy * (len + 2) * 0.7 + py * 2.2, cHigh, 1.1);
    pxLine(cx - fx * len, cy - fy * len * 0.7, cx - fx * (len + 2) - px * 2.2, cy - fy * (len + 2) * 0.7 - py * 2.2, cHigh, 1.1);
    return;
  }

  if (proj.style === 'energy_bolt' || proj.style === 'shard') {
    const len = Math.max(4, tailLen + 2.5);
    pxLine(cx - fx * len * 1.25, cy - fy * len * 0.82, cx, cy, cOuter, 2.2);
    pxLine(cx - fx * len * 0.75, cy - fy * len * 0.48, cx + fx * 1.2, cy + fy * 0.7, cMain, 2.8);
    buf.pxEllipse(cx + fx * 0.8, cy + fy * 0.5, Math.max(1.8, radius * 0.72), Math.max(1.5, radius * 0.56), cHigh);
    buf.pxEllipse(cx + fx * 1.2, cy + fy * 0.7, Math.max(1.0, radius * 0.4), Math.max(1.0, radius * 0.35), cCore);
    return;
  }

  // fireball / acid_orb (matching generate_mosquito_ef4e40fa.py)
  for (let i = Math.floor(tailLen); i >= 1; i--) {
    const t = i / Math.max(1, tailLen);
    const tx = cx - fx * i * 1.4;
    const ty = cy - fy * i * 0.85;
    const tr = Math.max(1.0, radius * (1.0 - t * 0.65));
    buf.pxEllipse(tx, ty, tr, tr, t > 0.65 ? cOuter : cMain);
  }
  buf.pxEllipse(cx, cy, radius, radius * 0.9, cMain);
  buf.pxEllipse(cx + fx * 0.4, cy + fy * 0.2, radius * 0.72, radius * 0.68, cHigh);
  buf.pxEllipse(cx + fx * 0.6, cy + fy * 0.3, Math.max(1.0, radius * 0.38), Math.max(1.0, radius * 0.38), cCore);
}

function renderProjectileFrame(proj: ProjectileSpec, dir: Direction, frameIdx: number, outlineHex: string): PixelBuffer {
  const [fx, fy] = DIR_VECTORS[dir];
  const size = Math.max(24, Math.min(48, Math.round(proj.size || 32)));
  const cx = Math.floor(size / 2);
  const cy = Math.floor(size / 2);
  const buf = new PixelBuffer(size, size);
  if (frameIdx < 4) {
    const pulse = [3.6, 4.1, 3.8, 4.3][frameIdx];
    const tail = [5.5, 6.5, 5.0, 6.0][frameIdx];
    drawProjectileGraphic(buf, proj, cx + fx * 2.0, cy + fy * 1.2, fx, fy, pulse, tail, false, 0);
  } else {
    const bt = (frameIdx - 4) / 3.0;
    drawProjectileGraphic(buf, proj, cx, cy, fx, fy, 4.0, 0, true, bt);
  }
  const outlineRgb = hexToRgb(outlineHex || '#11131C', [17, 19, 28]);
  return outlinePixelBuffer(buf, [outlineRgb[0], outlineRgb[1], outlineRgb[2], 255]);
}

export function buildPackFromRig(
  id: string,
  brief: DesignBrief,
  rig: ProceduralRig,
  scaleRef?: { frame: HTMLCanvasElement; width: number; height: number; anchorY: number; label: string },
): SpritePack {
  const t0 = performance.now();
  const frameW = Math.max(32, Math.min(160, Math.round(brief.frame_size?.[0] || 64)));
  const frameH = Math.max(32, Math.min(160, Math.round(brief.frame_size?.[1] || 64)));
  const anchorX = Math.max(0, Math.min(frameW - 1, Math.round(brief.anchor_pixels?.[0] ?? Math.floor(frameW / 2))));
  const anchorY = Math.max(0, Math.min(frameH - 1, Math.round(brief.anchor_pixels?.[1] ?? frameH - 10)));
  const assetName = brief.asset_name || 'custom_sprite';
  const fps = Math.max(1, Math.min(24, brief.recommended_fps || 9));
  const ramps = buildRampLookup(rig);

  const isFlying = rig.locomotion === 'wingbeat';
  const isSway = rig.locomotion === 'sway';
  const isShimmer = rig.locomotion === 'shimmer';
  const isGate = rig.locomotion === 'gate_open';
  const idleCols = 6;
  const moveCols = 6;
  const baseCols = idleCols + moveCols;
  const idleLabels = isFlying
    ? ['hov_01', 'hov_02', 'hov_03', 'hov_04', 'hov_05', 'hov_06']
    : ['idle_01', 'idle_02', 'idle_03', 'idle_04', 'idle_05', 'idle_06'];
  const moveLabels = isFlying
    ? ['fly_01', 'fly_02', 'fly_03', 'fly_04', 'fly_05', 'fly_06']
    : isSway
      ? ['sway_01', 'sway_02', 'sway_03', 'sway_04', 'sway_05', 'sway_06']
      : isShimmer
        ? ['rip_01', 'rip_02', 'rip_03', 'rip_04', 'rip_05', 'rip_06']
        : isGate
          ? ['open_01', 'open_02', 'open_03', 'open', 'close_01', 'close_02']
          : ['walk_01', 'walk_02', 'walk_03', 'walk_04', 'walk_05', 'walk_06'];
  const baseColLabels = [...idleLabels, ...moveLabels];
  const idleFps = Math.max(4, Math.min(8, Math.round(fps * 0.7)));

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = frameW * baseCols;
  baseCanvas.height = frameH * DIRECTIONS.length;
  const baseCtx = baseCanvas.getContext('2d')!;
  const baseFrames = new Map<string, HTMLCanvasElement>();
  const baseBuffers = new Map<string, PixelBuffer>();
  const assets: ManifestAsset[] = [];

  for (let ri = 0; ri < DIRECTIONS.length; ri++) {
    const d = DIRECTIONS[ri];
    for (let ci = 0; ci < baseCols; ci++) {
      const isIdle = ci < idleCols;
      const localIdx = isIdle ? ci : ci - idleCols;
      const buf = renderRigFrame(rig, ramps, frameW, frameH, anchorX, anchorY, d, isIdle ? 'idle' : 'move', localIdx);
      const canvas = buf.toCanvas();
      baseFrames.set(`${d}_${ci}`, canvas);
      baseBuffers.set(`${d}_${ci}`, buf);
      baseCtx.drawImage(canvas, ci * frameW, ri * frameH);

      const anim = isIdle ? 'idle' : isFlying ? 'fly' : 'walk';
      const stem = `${assetName}_${d}_${anim}_${String(localIdx + 1).padStart(2, '0')}`;
      assets.push({
        name: stem,
        direction: d,
        animation: anim,
        frame_index: localIdx,
        file: `frames/${stem}.png`,
        size: [frameW, frameH],
        anchor_pixels: [anchorX, anchorY],
        sheet: `${assetName}_sheet.png`,
        sheet_rect: [ci * frameW, ri * frameH, frameW, frameH],
      });
    }
  }

  const sheets: SpriteSheetMeta[] = [
    {
      id: 'base',
      label: isFlying ? 'Flight Cycle' : 'Idle & Move',
      file: `${assetName}_sheet.png`,
      cols: baseCols,
      colLabels: baseColLabels,
      defaultFps: fps,
      animations: [
        { id: 'idle', label: isFlying ? 'Hover (6f)' : 'Idle (6f)', colIndices: [0, 1, 2, 3, 4, 5], defaultFps: idleFps },
        { id: isFlying ? 'fly' : 'walk', label: isFlying ? 'Fly (6f)' : 'Walk (6f)', colIndices: [6, 7, 8, 9, 10, 11], defaultFps: fps },
        { id: 'all', label: 'All (12f)', colIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], defaultFps: fps },
      ],
      width: baseCanvas.width,
      height: baseCanvas.height,
      canvas: baseCanvas,
      frames: baseFrames,
    },
  ];

  const auditInput: { id: string; buffers: Map<string, PixelBuffer>; cols: number }[] = [
    { id: 'base', buffers: baseBuffers, cols: baseCols },
  ];

  const atkCols = 6;
  const atkColLabels = ['atk_01', 'atk_02', 'atk_03', 'atk_04', 'atk_05', 'atk_06'];
  const atkFrames = new Map<string, HTMLCanvasElement>();
  const atkBuffers = new Map<string, PixelBuffer>();

  const proj = rig.projectile ?? brief.projectile ?? null;
  if (rig.has_attack) {
    const effectiveRig = proj && !rig.projectile ? { ...rig, projectile: proj } : rig;
    const atkCanvas = document.createElement('canvas');
    atkCanvas.width = frameW * atkCols;
    atkCanvas.height = frameH * DIRECTIONS.length;
    const atkCtx = atkCanvas.getContext('2d')!;
    for (let ri = 0; ri < DIRECTIONS.length; ri++) {
      const d = DIRECTIONS[ri];
      for (let ci = 0; ci < atkCols; ci++) {
        const buf = renderRigFrame(effectiveRig, ramps, frameW, frameH, anchorX, anchorY, d, 'attack', ci);
        const canvas = buf.toCanvas();
        atkFrames.set(`${d}_${ci}`, canvas);
        atkBuffers.set(`${d}_${ci}`, buf);
        atkCtx.drawImage(canvas, ci * frameW, ri * frameH);

        const stem = `${assetName}_${d}_attack_${String(ci + 1).padStart(2, '0')}`;
        assets.push({
          name: stem,
          direction: d,
          animation: 'attack',
          frame_index: ci,
          file: `frames/${stem}.png`,
          size: [frameW, frameH],
          anchor_pixels: [anchorX, anchorY],
          sheet: `${assetName}_attack_sheet.png`,
          sheet_rect: [ci * frameW, ri * frameH, frameW, frameH],
        });
      }
    }
    sheets.push({
      id: 'attack',
      label: proj ? `Attack (${proj.display_name})` : 'Attack',
      file: `${assetName}_attack_sheet.png`,
      cols: atkCols,
      colLabels: atkColLabels,
      defaultFps: 12,
      animations: [{ id: 'attack', label: 'Attack (6f)', colIndices: [0, 1, 2, 3, 4, 5], defaultFps: 12 }],
      width: atkCanvas.width,
      height: atkCanvas.height,
      frameWidth: frameW,
      frameHeight: frameH,
      canvas: atkCanvas,
      frames: atkFrames,
    });
    auditInput.push({ id: 'attack', buffers: atkBuffers, cols: atkCols });
  }

  const projCols = 8;
  const projColLabels = ['fly_1', 'fly_2', 'fly_3', 'fly_4', 'hit_1', 'hit_2', 'hit_3', 'hit_4'];
  const projFrames = new Map<string, HTMLCanvasElement>();
  const projSize = proj ? Math.max(24, Math.min(48, Math.round(proj.size || 32))) : 32;
  const projFps = proj ? Math.max(6, Math.min(24, Math.round(proj.fps || 14))) : 14;
  let projCanvas: HTMLCanvasElement | null = null;

  if (proj) {
    const pName = proj.name || 'projectile';
    projCanvas = document.createElement('canvas');
    projCanvas.width = projSize * projCols;
    projCanvas.height = projSize * DIRECTIONS.length;
    const pCtx = projCanvas.getContext('2d')!;
    for (let ri = 0; ri < DIRECTIONS.length; ri++) {
      const d = DIRECTIONS[ri];
      for (let ci = 0; ci < projCols; ci++) {
        const buf = renderProjectileFrame(proj, d, ci, rig.outline_hex || '#11131C');
        const canvas = buf.toCanvas();
        projFrames.set(`${d}_${ci}`, canvas);
        pCtx.drawImage(canvas, ci * projSize, ri * projSize);
        const stem = `${pName}_${d}_${String(ci + 1).padStart(2, '0')}`;
        assets.push({
          name: stem,
          direction: d,
          animation: ci < 4 ? `${pName}_projectile` : `${pName}_burst`,
          frame_index: ci,
          file: `frames/${stem}.png`,
          size: [projSize, projSize],
          anchor_pixels: [Math.floor(projSize / 2), Math.floor(projSize / 2)],
          sheet: `${pName}_sheet.png`,
          sheet_rect: [ci * projSize, ri * projSize, projSize, projSize],
        });
      }
    }
    sheets.push({
      id: 'projectile',
      label: `${proj.display_name} (${projSize}×${projSize})`,
      file: `${pName}_sheet.png`,
      cols: projCols,
      colLabels: projColLabels,
      defaultFps: projFps,
      animations: [
        { id: 'proj_fly', label: 'Flight (4f)', colIndices: [0, 1, 2, 3], defaultFps: projFps },
        { id: 'proj_burst', label: 'Burst (4f)', colIndices: [4, 5, 6, 7], defaultFps: Math.max(8, projFps - 2) },
        { id: 'proj_all', label: 'All (8f)', colIndices: [0, 1, 2, 3, 4, 5, 6, 7], defaultFps: projFps },
      ],
      width: projCanvas.width,
      height: projCanvas.height,
      frameWidth: projSize,
      frameHeight: projSize,
      canvas: projCanvas,
      frames: projFrames,
    });
  }

  const audit = runQAAudit(auditInput, frameW, frameH);

  const sheetsMeta: Record<string, { file: string; size: [number, number]; frames_per_direction: number }> = {
    base: { file: `${assetName}_sheet.png`, size: [baseCanvas.width, baseCanvas.height], frames_per_direction: baseCols },
  };
  if (rig.has_attack) {
    sheetsMeta.attack = { file: `${assetName}_attack_sheet.png`, size: [frameW * atkCols, frameH * DIRECTIONS.length], frames_per_direction: atkCols };
  }
  if (proj && projCanvas) {
    sheetsMeta[proj.name || 'projectile'] = {
      file: `${proj.name || 'projectile'}_sheet.png`,
      size: [projCanvas.width, projCanvas.height],
      frames_per_direction: projCols,
    };
  }

  const manifest: SpriteManifest = {
    character: brief.display_name,
    asset: assetName,
    version: '1.0',
    style_guide: 'ART_STYLE_GUIDE_3.md',
    projection: brief.projection_note,
    ...(brief.size_exception ? { size_exception: brief.size_exception } : {}),
    sheet: `${assetName}_sheet.png`,
    sheet_size: [baseCanvas.width, baseCanvas.height],
    sheets: sheetsMeta,
    frame_size: [frameW, frameH],
    anchor_pixels: [anchorX, anchorY],
    directions: DIRECTIONS,
    frames_per_direction: baseCols,
    walk_fps: fps,
    ...(rig.has_attack ? { attack_fps: 12 } : {}),
    notes: [brief.role_read, brief.silhouette_notes, ...(rig.notes || [])],
    assets,
  };

  const swatches: { name: string; hex: string }[] = [{ name: 'Outline', hex: rig.outline_hex || '#11131C' }];
  for (const p of (rig.palettes || []).slice(0, 5)) {
    swatches.push({ name: p.name, hex: p.colors[1] || p.colors[0] });
  }

  return {
    id,
    name: brief.display_name,
    subtitle: brief.role_read,
    styleTag: `Generated (${frameW}×${frameH})`,
    frameWidth: frameW,
    frameHeight: frameH,
    anchorX,
    anchorY,
    sheets,
    manifest,
    audit,
    renderTimeMs: Math.round(performance.now() - t0),
    paletteSwatches: swatches,
    sourceNote: `Generated via Sprite Studio compiler (generate_${assetName}.py)`,
    buildContactSheet: (sheetId, scale) => {
      if (sheetId === 'projectile' && proj && projFrames.size > 0) {
        return buildContactSheetCanvas(
          projFrames, projSize, projSize, projCols, projColLabels,
          `${proj.display_name.toUpperCase()} - 8-Dir Projectile Sheet (${scale}x)`,
          scale, [18, 24, 34, 255], [44, 54, 70, 255], [255, 184, 56, 255], [150, 170, 190, 255],
        );
      }
      if (sheetId === 'attack' && atkFrames.size > 0) {
        return buildContactSheetCanvas(
          atkFrames, frameW, frameH, atkCols, atkColLabels,
          `${brief.display_name.toUpperCase()} - Attack Sheet (${scale}x)`,
          scale, [18, 24, 34, 255], [44, 54, 70, 255], [255, 214, 140, 255], [150, 170, 190, 255],
        );
      }
      return buildContactSheetCanvas(
        baseFrames, frameW, frameH, baseCols, baseColLabels,
        `${brief.display_name.toUpperCase()} - 8-Dir Sheet (${scale}x)`,
        scale, [18, 24, 34, 255], [44, 54, 70, 255], [196, 255, 214, 255], [150, 170, 190, 255],
      );
    },
    buildTurntable: (scale) =>
      buildTurntableCanvas(
        baseFrames, frameW, frameH, anchorX, anchorY,
        `${brief.display_name.toUpperCase()} - 8-Dir Idle Turntable (${scale}x)`,
        scale, [196, 255, 214, 255], scaleRef,
      ),
  };
}
