import { PixelBuffer, rgbToHex } from './pixelBuffer';
import { buildContactSheetCanvas, buildTurntableCanvas, runQAAudit } from './packager';
import { DIRECTIONS, type Direction, type ManifestAsset, type RGB, type RGBA, type SpriteManifest, type SpritePack } from './types';

const ASSET_NAME = 'skeletal_horse';
const FRAME_W = 96;
const FRAME_H = 96;
const ANCHOR_X = 48;
const ANCHOR_Y = 82;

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

const FLY_FRAMES = 7; // 0 = idle glide, 1..6 = 6-frame wingbeat
const FLY_FPS = 9;

// ART_STYLE_GUIDE_3.md projection (~45-50 deg elevation)
const DEPTH_Y = 0.68;
const HEIGHT_Z = 0.85;

// Upper-left-front key light
const _lx = -0.60;
const _ly = 0.28;
const _lz = 0.75;
const _ll = Math.sqrt(_lx * _lx + _ly * _ly + _lz * _lz);
const LIGHT_DIR: readonly [number, number, number] = [_lx / _ll, _ly / _ll, _lz / _ll];

// Guide 3 canonical contour & shadow
const OUTLINE: RGBA = [17, 19, 28, 255];
const SHADOW_COL: RGBA = [10, 12, 18, 102];
const CREASE_COL: RGB = [14, 16, 24];

const RAMP_HIDE: readonly [RGB, RGB, RGB, RGB] = [
  [84, 94, 116],
  [52, 58, 74],
  [32, 36, 48],
  [21, 24, 34],
];
const RAMP_MEMBRANE: readonly [RGB, RGB, RGB, RGB] = [
  [70, 80, 102],
  [43, 49, 64],
  [29, 33, 45],
  [20, 23, 32],
];
const RAMP_BONE: readonly [RGB, RGB, RGB, RGB] = [
  [242, 238, 224],
  [208, 202, 184],
  [150, 143, 128],
  [98, 92, 84],
];
const RAMP_GREEN_BLOOD: readonly [RGB, RGB, RGB, RGB] = [
  [166, 255, 190],
  [57, 255, 136],
  [28, 184, 94],
  [16, 102, 54],
];
const RAMP_HAIR: readonly [RGB, RGB, RGB, RGB] = [
  [72, 80, 98],
  [42, 46, 60],
  [26, 29, 40],
  [18, 20, 28],
];

const GREEN_EYE_CORE: RGB = [196, 255, 214];
const GREEN_EYE_RIM: RGB = [57, 255, 136];
const SOCKET_DARK: RGB = [12, 26, 18];
const HOOF_LIGHT: RGB = [92, 98, 114];
const HOOF_DARK: RGB = [32, 36, 46];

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

function cross(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): [number, number, number] {
  return [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx,
  ];
}

type ShaderResult = RGB | [RGB, boolean] | null;
type EllipsoidShader = (
  px: number, py: number, pz: number,
  ux: number, uy: number, uz: number,
  lx: number, ly: number, lz: number,
  ndotl: number,
) => ShaderResult;

type CapsuleShader = (
  t: number, ang: number,
  dx: number, dy: number, dz: number,
  lx: number, ly: number, lz: number,
  ndotl: number,
) => ShaderResult;

type Vec3 = readonly [number, number, number];

class ZBuffer {
  readonly w: number;
  readonly h: number;
  readonly depth: Float32Array;
  readonly rgb: Uint8Array;
  readonly alpha: Uint8Array;
  readonly group: Int16Array;
  readonly isEmissive: Uint8Array;
  fx = 0;
  fy = 1;
  hoverZ = 26.0;
  bodyPitch = 0.0;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    const size = w * h;
    this.depth = new Float32Array(size);
    this.depth.fill(-1e9);
    this.rgb = new Uint8Array(size * 3);
    this.alpha = new Uint8Array(size);
    this.group = new Int16Array(size);
    this.isEmissive = new Uint8Array(size);
  }

  setFacing(fx: number, fy: number): void {
    this.fx = fx;
    this.fy = fy;
  }

  localToWorld(lx: number, ly: number, lz: number): [number, number, number] {
    let py = ly;
    let pz = lz;
    if (this.bodyPitch !== 0.0) {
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

  normalToWorld(nlx: number, nly: number, nlz: number): [number, number, number] {
    let py = nly;
    let pz = nlz;
    if (this.bodyPitch !== 0.0) {
      const cp = Math.cos(this.bodyPitch);
      const sp = Math.sin(this.bodyPitch);
      const ny = py * cp - pz * sp;
      const nz = py * sp + pz * cp;
      py = ny;
      pz = nz;
    }
    return normalize(nlx * this.fy + py * this.fx, nlx * -this.fx + py * this.fy, pz);
  }

  plotWorld(wx: number, wy: number, wz: number, col: RGB, group = 1, emissive = false, bias = 0.0): void {
    const sx = ANCHOR_X + wx;
    const sy = ANCHOR_Y + wy * DEPTH_Y - wz * HEIGHT_Z;
    const d = wy * HEIGHT_Z + wz * DEPTH_Y + bias;
    const ix = Math.round(sx);
    const iy = Math.round(sy);
    if (ix >= 0 && ix < this.w && iy >= 0 && iy < this.h) {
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
  }

  drawEllipsoid(
    cx: number, cy: number, cz: number,
    rx: number, ry: number, rz: number,
    shader: EllipsoidShader,
    group = 1,
    bias = 0.0,
    pitch = 0.0,
    roll = 0.0,
  ): void {
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const maxR = Math.max(rx, ry, rz);
    const nLat = Math.max(12, Math.floor(maxR * 4.2));
    const invRx = 1 / Math.max(0.05, rx);
    const invRy = 1 / Math.max(0.05, ry);
    const invRz = 1 / Math.max(0.05, rz);

    for (let i = 0; i <= nLat; i++) {
      const phi = -Math.PI * 0.5 + Math.PI * (i / nLat);
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const nLon = Math.max(10, Math.floor(Math.max(1.0, maxR * cphi) * 8.5));
      for (let j = 0; j < nLon; j++) {
        const theta = (2.0 * Math.PI * j) / nLon;
        const ux = cphi * Math.cos(theta);
        const uy = cphi * Math.sin(theta);
        const uz = sphi;
        let px = ux * rx;
        let py = uy * ry;
        let pz = uz * rz;
        let nx = ux * invRx;
        let ny = uy * invRy;
        let nz = uz * invRz;

        if (pitch !== 0.0) {
          const tpy = py * cp - pz * sp;
          const tpz = py * sp + pz * cp;
          py = tpy;
          pz = tpz;
          const tny = ny * cp - nz * sp;
          const tnz = ny * sp + nz * cp;
          ny = tny;
          nz = tnz;
        }
        if (roll !== 0.0) {
          const tpx = px * cr - pz * sr;
          const tpz = px * sr + pz * cr;
          px = tpx;
          pz = tpz;
          const tnx = nx * cr - nz * sr;
          const tnz = nx * sr + nz * cr;
          nx = tnx;
          nz = tnz;
        }

        const lx = cx + px;
        const ly = cy + py;
        const lz = cz + pz;
        const [wx, wy, wz] = this.localToWorld(lx, ly, lz);
        const [nwx, nwy, nwz] = this.normalToWorld(nx, ny, nz);
        const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
        const res = shader(px, py, pz, ux, uy, uz, lx, ly, lz, ndotl);
        if (res === null) continue;
        if (Array.isArray(res) && res.length === 2 && typeof res[1] === 'boolean') {
          this.plotWorld(wx, wy, wz, res[0] as RGB, group, res[1], bias);
        } else {
          this.plotWorld(wx, wy, wz, res as RGB, group, false, bias);
        }
      }
    }
  }

  drawCapsule(
    p0: Vec3, p1: Vec3,
    r0: number, r1: number,
    shader: CapsuleShader,
    group = 1,
    bias = 0.0,
    caps = true,
  ): void {
    const [x0, y0, z0] = p0;
    const [x1, y1, z1] = p1;
    const vx = x1 - x0;
    const vy = y1 - y0;
    const vz = z1 - z0;
    const segLen = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (segLen < 1e-4) {
      this.drawEllipsoid(
        x0, y0, z0, r0, r0, r0,
        (px, py, pz, _ux, _uy, _uz, lx, ly, lz, nd) => shader(0, 0, px, py, pz, lx, ly, lz, nd),
        group, bias,
      );
      return;
    }
    const ax = vx / segLen;
    const ay = vy / segLen;
    const az = vz / segLen;
    const [ux, uy, uz] = Math.abs(az) < 0.9 ? normalize(-ay, ax, 0) : normalize(0, -az, ay);
    const [bx, by, bz] = cross(ax, ay, az, ux, uy, uz);

    const nS = Math.max(6, Math.floor(segLen * 3.4));
    for (let si = 0; si <= nS; si++) {
      const t = si / nS;
      const cx = x0 + vx * t;
      const cy = y0 + vy * t;
      const cz = z0 + vz * t;
      const r = r0 + (r1 - r0) * t;
      const nAng = Math.max(10, Math.floor(r * 9.5));
      for (let ai = 0; ai < nAng; ai++) {
        const ang = (2.0 * Math.PI * ai) / nAng;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const dx = (ux * ca + bx * sa) * r;
        const dy = (uy * ca + by * sa) * r;
        const dz = (uz * ca + bz * sa) * r;
        const lx = cx + dx;
        const ly = cy + dy;
        const lz = cz + dz;
        const [nx, ny, nz] = normalize(dx, dy, dz);
        const [wx, wy, wz] = this.localToWorld(lx, ly, lz);
        const [nwx, nwy, nwz] = this.normalToWorld(nx, ny, nz);
        const ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2];
        const res = shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl);
        if (res === null) continue;
        if (Array.isArray(res) && res.length === 2 && typeof res[1] === 'boolean') {
          this.plotWorld(wx, wy, wz, res[0] as RGB, group, res[1], bias);
        } else {
          this.plotWorld(wx, wy, wz, res as RGB, group, false, bias);
        }
      }
    }

    if (caps) {
      const endpoints: [Vec3, number, number][] = [
        [p0, r0, 0.0],
        [p1, r1, 1.0],
      ];
      for (const [pt, rr, tv] of endpoints) {
        this.drawEllipsoid(
          pt[0], pt[1], pt[2], rr, rr, rr,
          (px, py, pz, _ux, _uy, _uz, lx, ly, lz, nd) => shader(tv, 0, px, py, pz, lx, ly, lz, nd),
          group, bias - 0.05,
        );
      }
    }
  }

  drawMembraneFan(
    root: Vec3, tipA: Vec3, tipB: Vec3,
    group = 60, scallop = 0.22, veinGreen = false,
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

    const lenA = Math.hypot(e1x, e1y, e1z);
    const lenB = Math.hypot(e2x, e2y, e2z);
    const spanAB = Math.hypot(tipB[0] - tipA[0], tipB[1] - tipA[1], tipB[2] - tipA[2]);
    const nU = Math.max(14, Math.floor(Math.max(lenA, lenB) * 2.2));
    const nV = Math.max(12, Math.floor(spanAB * 2.2));

    for (let iv = 0; iv <= nV; iv++) {
      const v = iv / nV;
      const edgeUMax = 1.0 - scallop * Math.sin(v * Math.PI);
      const oneMinusV = 1.0 - v;
      for (let iu = 0; iu <= nU; iu++) {
        const u = (iu / nU) * edgeUMax;
        const arch = 1.15 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
        const lx = root[0] + oneMinusV * e1x * u + v * e2x * u;
        const ly = root[1] + oneMinusV * e1y * u + v * e2y * u;
        const lz = root[2] + oneMinusV * e1z * u + v * e2z * u + arch;

        const shadeMod = v < 0.08 || v > 0.92 || u > edgeUMax - 0.1 ? -0.18 : 0.0;
        let col: RGB;
        if (veinGreen && u < 0.32 && Math.sin(v * 9.0 + u * 5.0) > 0.72) {
          col = u > 0.16 ? RAMP_GREEN_BLOOD[3] : RAMP_GREEN_BLOOD[2];
        } else {
          col = quantizeRamp(RAMP_MEMBRANE, ndotlUsed + shadeMod);
        }
        const [wx, wy, wz] = this.localToWorld(lx, ly, lz);
        this.plotWorld(wx, wy, wz, col, group, false, -0.05);
      }
    }
  }

  toOutlinedBuffer(): PixelBuffer {
    const out = new PixelBuffer(this.w, this.h);
    for (let i = 0; i < this.w * this.h; i++) {
      const a = this.alpha[i];
      if (a > 0) {
        const di = i * 4;
        const ri = i * 3;
        out.data[di] = this.rgb[ri];
        out.data[di + 1] = this.rgb[ri + 1];
        out.data[di + 2] = this.rgb[ri + 2];
        out.data[di + 3] = a;
      }
    }

    // Internal depth separation crease pass (skip emissive pixels)
    for (let y = 1; y < this.h - 1; y++) {
      for (let x = 1; x < this.w - 1; x++) {
        const idx = y * this.w + x;
        if (this.alpha[idx] === 0 || this.isEmissive[idx]) continue;
        const myD = this.depth[idx];
        const myG = this.group[idx];
        const neighbors = [idx + 1, idx + this.w];
        for (const nidx of neighbors) {
          if (this.alpha[nidx] > 0 && this.group[nidx] !== myG) {
            if (myD - this.depth[nidx] > 4.6) {
              const di = idx * 4;
              out.data[di] = Math.floor(out.data[di] * 0.45 + CREASE_COL[0] * 0.55);
              out.data[di + 1] = Math.floor(out.data[di + 1] * 0.45 + CREASE_COL[1] * 0.55);
              out.data[di + 2] = Math.floor(out.data[di + 2] * 0.45 + CREASE_COL[2] * 0.55);
              break;
            }
          }
        }
      }
    }

    // Crisp 1px #11131C outer contour around body/wings ONLY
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
          if (hit) {
            finalBuf.putPixel(x, y, OUTLINE);
          }
        }
      }
    }
    return finalBuf;
  }
}

function drawGroundShadow(cx: number, cy: number, rx: number, ry: number): PixelBuffer {
  const img = new PixelBuffer(FRAME_W, FRAME_H);
  img.pxEllipse(cx, cy, rx, ry, SHADOW_COL);
  return img;
}

function drawMistWisps(
  fx: number, fy: number, hoverZ: number,
  tipR: Vec3, tipL: Vec3, tailTip: Vec3, phase: number,
): PixelBuffer {
  const img = new PixelBuffer(FRAME_W, FRAME_H);
  const lxVec = fy;
  const lyVec = -fx;

  const plotMist = (lx: number, ly: number, lz: number, alpha: number, tintGreen = false) => {
    const wx = lx * lxVec + ly * fx;
    const wy = lx * lyVec + ly * fy;
    const sx = Math.round(ANCHOR_X + wx);
    const sy = Math.round(ANCHOR_Y + wy * DEPTH_Y - (lz + hoverZ) * HEIGHT_Z);
    const col: RGBA = tintGreen ? [146, 232, 188, alpha] : [190, 218, 226, alpha];
    const offsets: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    for (const [ox, oy] of offsets) {
      const px = sx + ox;
      const py = sy + oy;
      if (px >= 0 && px < FRAME_W && py >= 0 && py < FRAME_H) {
        if (alpha > img.getAlpha(px, py)) {
          img.putPixel(px, py, col);
        }
      }
    }
  };

  const tips: [number, Vec3][] = [
    [-1.0, tipR],
    [1.0, tipL],
  ];
  for (const [sgn, tp] of tips) {
    for (let i = 0; i < 9; i++) {
      const u = i / 8.0;
      plotMist(
        tp[0] + sgn * u * 2.2 + Math.sin(phase + u * 3.5) * 0.8,
        tp[1] - u * 7.5,
        tp[2] - u * 1.2 + Math.cos(phase + u * 4.0) * 0.9,
        Math.floor(56 * (1.0 - u)),
        i < 2,
      );
    }
  }

  for (let i = 0; i < 8; i++) {
    const u = i / 7.0;
    plotMist(
      tailTip[0] + Math.sin(phase + u * 4.0) * 1.2,
      tailTip[1] - u * 7.0,
      tailTip[2] + u * 0.6,
      Math.floor(48 * (1.0 - u)),
    );
  }

  for (let i = 0; i < 11; i++) {
    const u = i / 10.0;
    const mx = -12.0 + u * 24.0;
    const my = -6.0 + Math.sin(phase + u * 4.5) * 2.0;
    plotMist(mx, my, -hoverZ + 3.5, Math.floor(34 * Math.sin(u * Math.PI)));
  }

  return img;
}

function renderWing(zb: ZBuffer, side: number, flapAngle: number, wristLag: number, groupBase: number): Vec3 {
  const sh: Vec3 = [side * 4.4, 3.2, 6.2];
  const cf = Math.cos(flapAngle);
  const sf = Math.sin(flapAngle);
  const elbow: Vec3 = [
    side * (13.4 + 2.0 * cf),
    1.2 - 1.0 * sf,
    8.6 + 8.5 * sf,
  ];
  const wf = flapAngle + wristLag;
  const cw = Math.cos(wf);
  const sw = Math.sin(wf);
  const wrist: Vec3 = [
    side * (24.2 + 2.8 * cw),
    3.4 + 1.2 * cw,
    11.2 + 12.8 * sw,
  ];

  const tf = flapAngle + wristLag * 1.5;
  const ct = Math.cos(tf);
  const st = Math.sin(tf);
  const tipPrimary: Vec3 = [side * (35.5 + 3.0 * ct), -2.2 - 1.2 * st, 11.6 + 17.5 * st];
  const tipMid1: Vec3 = [side * (31.0 + 2.0 * ct), -10.6, 9.4 + 14.2 * st];
  const tipMid2: Vec3 = [side * (23.6 + 1.2 * ct), -14.0, 7.4 + 10.2 * st];
  const tipInner: Vec3 = [side * 14.0, -12.6, 5.8 + 6.2 * st];
  const flankAttach: Vec3 = [side * 4.2, -5.8, 4.8];

  zb.drawMembraneFan(wrist, tipPrimary, tipMid1, groupBase + 1, 0.22, true);
  zb.drawMembraneFan(wrist, tipMid1, tipMid2, groupBase + 1, 0.25, true);
  zb.drawMembraneFan(elbow, wrist, tipMid2, groupBase + 1, 0.18, true);
  zb.drawMembraneFan(elbow, tipMid2, tipInner, groupBase + 1, 0.24, true);
  zb.drawMembraneFan(sh, elbow, tipInner, groupBase + 1, 0.16, false);
  zb.drawMembraneFan(sh, tipInner, flankAttach, groupBase + 1, 0.20, false);

  const armBoneShader: CapsuleShader = (t, ang, _dx, _dy, _dz, _lx, _ly, _lz, ndotl) => {
    if (t < 0.24 && Math.sin(ang * 3.0) > 0.15) {
      return quantizeRamp(RAMP_GREEN_BLOOD, ndotl + 0.1);
    }
    return quantizeRamp(RAMP_BONE, ndotl + 0.12);
  };
  const digitBoneShader: CapsuleShader = (_t, _ang, _dx, _dy, _dz, _lx, _ly, _lz, ndotl) =>
    quantizeRamp(RAMP_BONE, ndotl + 0.08);

  zb.drawCapsule(sh, elbow, 1.85, 1.45, armBoneShader, groupBase, 0.18);
  zb.drawCapsule(elbow, wrist, 1.45, 1.25, digitBoneShader, groupBase, 0.18);
  const spur: Vec3 = [wrist[0] + side * 1.4, wrist[1] + 3.2, wrist[2] + 2.2];
  zb.drawCapsule(wrist, spur, 0.85, 0.35, digitBoneShader, groupBase, 0.22);

  const tips: Vec3[] = [tipPrimary, tipMid1, tipMid2, tipInner];
  for (const tip of tips) {
    zb.drawCapsule(tip === tipInner ? elbow : wrist, tip, 0.95, 0.38, digitBoneShader, groupBase, 0.16);
  }
  return tipPrimary;
}

function renderPose(directionName: Direction, frameIdx: number): PixelBuffer {
  const [fx, fy] = DIR_VECTORS[directionName];
  const zb = new ZBuffer(FRAME_W, FRAME_H);
  zb.setFacing(fx, fy);

  let phase = 0;
  let flapAngle = 0.38;
  let wristLag = 0.16;
  let hoverZ = 24.5;
  let bodyPitch = 0.12;
  let legTuck = 0.0;
  let tailWave = 0.0;
  let shadowScale = 1.0;

  if (frameIdx > 0) {
    phase = ((frameIdx - 1) / 6.0) * 2.0 * Math.PI;
    flapAngle = 0.22 + 0.48 * Math.sin(phase);
    wristLag = -0.32 * Math.cos(phase);
    hoverZ = 24.5 - 2.4 * Math.sin(phase - 0.55);
    bodyPitch = 0.10 + 0.07 * Math.cos(phase);
    legTuck = 0.85 * Math.sin(phase - 0.4);
    tailWave = Math.sin(phase - 0.9) * 2.4;
    shadowScale = 1.0 - 0.10 * Math.sin(phase - 0.55);
  }

  zb.hoverZ = hoverZ;
  zb.bodyPitch = bodyPitch;

  const shadow = drawGroundShadow(ANCHOR_X, ANCHOR_Y, 21.0 * shadowScale, 9.2 * shadowScale);

  // 1. Barrel torso: taut black hide + vivid green bloodied ribs
  const torsoShader: CapsuleShader = (t, _ang, dx, _dy, dz, _lx, ly, _lz, ndotl) => {
    const inFlankZone = t > 0.14 && t < 0.74 && Math.abs(dx) > 2.6 && dz > -3.8 && dz < 2.8;
    if (inFlankZone) {
      const ribWave = Math.sin(ly * 1.95);
      if (ribWave > 0.30) {
        if (dz < -1.4 || (ribWave < 0.52 && Math.sin(ly * 1.2 + dz * 1.5) > 0.05)) {
          return [quantizeRamp(RAMP_GREEN_BLOOD, ndotl + 0.2), true];
        }
        return quantizeRamp(RAMP_BONE, ndotl + 0.18);
      }
      if (Math.sin(ly * 1.3 + dz * 1.7) > -0.15) {
        return [quantizeRamp(RAMP_GREEN_BLOOD, ndotl + 0.15), true];
      }
      return RAMP_GREEN_BLOOD[3];
    }

    if (dz > 4.2 && Math.abs(dx) < 1.3 && Math.round(ly * 0.7) % 2 === 0 && t > 0.15 && t < 0.85) {
      return quantizeRamp(RAMP_BONE, ndotl);
    }

    if (t > 0.14 && t < 0.76 && Math.abs(dx) > 2.4 && dz > -4.6 && dz <= -3.5) {
      return Math.sin(ly * 2.1) > 0.2 ? [RAMP_GREEN_BLOOD[1], true] : RAMP_GREEN_BLOOD[2];
    }

    return quantizeRamp(RAMP_HIDE, ndotl);
  };

  const hideShader: EllipsoidShader = (_px, _py, _pz, _ux, _uy, _uz, _lx, _ly, _lz, nd) =>
    quantizeRamp(RAMP_HIDE, nd);

  zb.drawCapsule([0.0, -10.5, 0.4], [0.0, 8.2, 1.4], 5.6, 6.2, torsoShader, 20);
  zb.drawEllipsoid(0.0, 8.0, 1.4, 5.8, 5.2, 5.8, hideShader, 20);
  zb.drawEllipsoid(0.0, -10.8, 0.8, 5.6, 5.8, 5.6, hideShader, 20);

  // Glistening green blood droplets beneath ribs
  const drops: [number, number, number][] = [
    [-2.2, 3.2, 0.0],
    [1.0, 4.1, 0.35],
    [3.8, 2.5, 0.7],
  ];
  for (const sgn of [-1.0, 1.0]) {
    drops.forEach(([dyOff, dlen, sp], di) => {
      const dropT = ((frameIdx > 0 ? (frameIdx - 1) / 6.0 : 0.0) + sp) % 1.0;
      const [wx, wy, wz] = zb.localToWorld(sgn * 5.0, dyOff, -4.4 - dlen * dropT);
      const col = di === 1 ? RAMP_GREEN_BLOOD[0] : RAMP_GREEN_BLOOD[1];
      zb.plotWorld(wx, wy, wz, col, 22, true, 0.45);
    });
  }

  // 2. Arched neck, flowing mane & skull head
  const neckShader: CapsuleShader = (t, _ang, dx, _dy, dz, _lx, _ly, _lz, ndotl) => {
    if (t < 0.25 && dz < -1.0 && Math.abs(dx) > 1.5) return RAMP_GREEN_BLOOD[3];
    return quantizeRamp(RAMP_HIDE, ndotl);
  };
  zb.drawCapsule([0.0, 8.2, 3.6], [0.0, 12.6, 10.6], 4.6, 3.6, neckShader, 30);
  zb.drawCapsule([0.0, 12.6, 10.6], [0.0, 15.6, 15.8], 3.6, 2.9, neckShader, 30);

  const hairShader: CapsuleShader = (_t, _ang, _dx, _dy, _dz, _lx, _ly, _lz, nd) =>
    quantizeRamp(RAMP_HAIR, nd);

  const maneSpecs: [number, number, number, number, number][] = [
    [7.2, 6.2, -6.5, 1.0, 1.45],
    [10.2, 10.6, -7.8, 1.2, 1.35],
    [12.8, 14.5, -8.5, 0.8, 1.25],
    [14.6, 17.6, -6.8, 1.5, 1.15],
  ];
  maneSpecs.forEach(([y0, z0, lenY, dzOff, rad], mi) => {
    const wOff = tailWave * (0.28 + mi * 0.12);
    zb.drawCapsule([0.0, y0, z0], [wOff, y0 + lenY, z0 + dzOff], rad, 0.48, hairShader, 31, -0.02);
  });

  const craniumShader: EllipsoidShader = (px, py, pz, _ux, _uy, _uz, _lx, _ly, _lz, ndotl) => {
    if (Math.abs(px) > 1.5 && py > 0.1 && py < 2.2 && pz > -0.4 && pz < 1.8) {
      if (Math.abs(px) > 2.2 && py > 0.6 && py < 1.7 && pz > 0.2 && pz < 1.2) {
        return [GREEN_EYE_CORE, true];
      }
      return [GREEN_EYE_RIM, true];
    }
    if (Math.abs(px) > 1.9 && py > 0.0 && py < 2.4 && pz > -0.8 && pz < 2.0) {
      return SOCKET_DARK;
    }
    return quantizeRamp(RAMP_BONE, ndotl + 0.12);
  };

  const snoutShader: CapsuleShader = (t, _ang, dx, _dy, dz, _lx, ly, _lz, ndotl) => {
    if (t > 0.72 && dz > 0.0 && Math.abs(dx) > 0.4) return SOCKET_DARK;
    if (t > 0.35 && dz < -1.05 && Math.round(ly * 1.4) % 2 === 0) return SOCKET_DARK;
    return quantizeRamp(RAMP_BONE, ndotl + 0.12);
  };

  zb.drawEllipsoid(0.0, 15.8, 16.4, 3.1, 3.6, 3.1, craniumShader, 40, 0.1);
  zb.drawCapsule([0.0, 15.8, 16.4], [0.0, 23.8, 12.6], 2.55, 1.55, snoutShader, 40, 0.1);

  const earShader: CapsuleShader = (_t, _ang, _dx, _dy, _dz, _lx, _ly, _lz, nd) =>
    quantizeRamp(RAMP_HIDE, nd);
  for (const sgn of [-1.0, 1.0]) {
    zb.drawCapsule([sgn * 1.7, 14.8, 18.4], [sgn * 2.4, 12.4, 21.8], 1.0, 0.35, earShader, 41);
  }

  // 3. Four skeletal legs
  const legBoneSh: CapsuleShader = (_t, _ang, _dx, _dy, _dz, _lx, _ly, _lz, ndotl) =>
    quantizeRamp(RAMP_BONE, ndotl + 0.10);
  const hoofSh: EllipsoidShader = (_px, _py, _pz, _ux, _uy, _uz, _lx, _ly, _lz, ndotl) =>
    ndotl > 0.15 ? HOOF_LIGHT : HOOF_DARK;

  for (const sgn of [-1.0, 1.0]) {
    const fSh: Vec3 = [sgn * 4.4, 7.6, -1.0];
    const fKn: Vec3 = [sgn * 4.6, 9.2 + legTuck * 0.5, -7.8];
    const fHo: Vec3 = [sgn * 4.5, 4.4 + legTuck * 0.9, -12.6];
    const fg = sgn < 0 ? 10 : 11;
    zb.drawCapsule(
      fSh, fKn, 2.2, 1.35,
      (t, _a, _dx, _dy, _dz, _lx, _ly, _lz, nd) =>
        t < 0.45 ? quantizeRamp(RAMP_HIDE, nd) : quantizeRamp(RAMP_BONE, nd + 0.1),
      fg,
    );
    zb.drawCapsule(fKn, fHo, 1.15, 0.85, legBoneSh, fg);
    zb.drawEllipsoid(fHo[0], fHo[1], fHo[2] - 0.5, 1.15, 1.35, 1.05, hoofSh, fg);

    const hHip: Vec3 = [sgn * 4.3, -10.5, -0.5];
    const hHk: Vec3 = [sgn * 4.5, -15.2 - legTuck * 0.4, -6.8];
    const hHo: Vec3 = [sgn * 4.2, -21.5 - legTuck * 0.8, -10.6];
    const hg = sgn < 0 ? 12 : 13;
    zb.drawCapsule(
      hHip, hHk, 2.6, 1.45,
      (t, _a, _dx, _dy, _dz, _lx, _ly, _lz, nd) =>
        t < 0.5 ? quantizeRamp(RAMP_HIDE, nd) : quantizeRamp(RAMP_BONE, nd + 0.1),
      hg,
    );
    zb.drawCapsule(hHk, hHo, 1.2, 0.85, legBoneSh, hg);
    zb.drawEllipsoid(hHo[0], hHo[1], hHo[2] - 0.4, 1.15, 1.4, 1.0, hoofSh, hg);
  }

  // 4. Flowing tattered tail
  const tailMainTip: Vec3 = [tailWave, -29.5, -0.8 + tailWave * 0.3];
  const tailSpecs: [number, number, number, number][] = [
    [0.0, -29.5, -0.8, 1.85],
    [-2.4, -26.5, -3.2, 1.3],
    [2.4, -26.5, -3.2, 1.3],
  ];
  tailSpecs.forEach(([dxEnd, dyEnd, dzEnd, rad0], ti) => {
    const tRoot: Vec3 = [0.0, -14.2, 3.4];
    const tMid: Vec3 = [tailWave * 0.45, -21.2, 1.6 + ti * -0.5];
    const tTip: Vec3 = [dxEnd + tailWave, dyEnd, dzEnd + tailWave * 0.3];
    zb.drawCapsule(tRoot, tMid, rad0, rad0 * 0.72, hairShader, 32);
    zb.drawCapsule(tMid, tTip, rad0 * 0.72, 0.42, hairShader, 32);
  });

  // 5. Wide sweeping skeletal wings
  const tipR = renderWing(zb, -1.0, flapAngle, wristLag, 60);
  const tipL = renderWing(zb, 1.0, flapAngle, wristLag, 70);

  const bodyBuf = zb.toOutlinedBuffer();
  const mistBuf = drawMistWisps(fx, fy, hoverZ, tipR, tipL, tailMainTip, phase);
  shadow.alphaComposite(mistBuf);
  shadow.alphaComposite(bodyBuf);
  return shadow;
}

export function generateSkeletalHorsePack(scaleRef?: {
  frame: HTMLCanvasElement;
  width: number;
  height: number;
  anchorY: number;
  label: string;
}): SpritePack {
  const t0 = performance.now();
  const sheetW = FRAME_W * FLY_FRAMES;
  const sheetH = FRAME_H * DIRECTIONS.length;
  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const sheetCtx = sheetCanvas.getContext('2d')!;

  const framesMap = new Map<string, HTMLCanvasElement>();
  const buffersMap = new Map<string, PixelBuffer>();
  const assets: ManifestAsset[] = [];

  for (let ri = 0; ri < DIRECTIONS.length; ri++) {
    const d = DIRECTIONS[ri];
    for (let ci = 0; ci < FLY_FRAMES; ci++) {
      const buf = renderPose(d, ci);
      const canvas = buf.toCanvas();
      framesMap.set(`${d}_${ci}`, canvas);
      buffersMap.set(`${d}_${ci}`, buf);
      sheetCtx.drawImage(canvas, ci * FRAME_W, ri * FRAME_H);

      const anim = ci === 0 ? 'idle' : 'fly';
      const stem = ci === 0 ? `${ASSET_NAME}_${d}_idle` : `${ASSET_NAME}_${d}_fly_${String(ci).padStart(2, '0')}`;
      assets.push({
        name: stem,
        direction: d,
        animation: anim,
        frame_index: ci,
        file: `frames/${stem}.png`,
        size: [FRAME_W, FRAME_H],
        anchor_pixels: [ANCHOR_X, ANCHOR_Y],
        sheet_rect: [ci * FRAME_W, ri * FRAME_H, FRAME_W, FRAME_H],
      });
    }
  }

  const audit = runQAAudit(
    [{ id: 'flight', buffers: buffersMap, cols: FLY_FRAMES }],
    FRAME_W,
    FRAME_H,
  );

  const manifest: SpriteManifest = {
    character: 'Flying Skeletal Horse',
    asset: ASSET_NAME,
    version: '1.0',
    style_guide: 'ART_STYLE_GUIDE_3.md',
    projection: 'High 3/4 top-down (~45-50 deg elevation, 0.68 ground depth foreshortening)',
    size_exception:
      'Uses 96x96 px large-creature cells (anchor [48, 82]) per ART_STYLE_GUIDE_3.md Section 4 to accommodate sweeping wingspan without cropping.',
    sheet: `${ASSET_NAME}_sheet.png`,
    sheet_size: [sheetW, sheetH],
    frame_size: [FRAME_W, FRAME_H],
    anchor_pixels: [ANCHOR_X, ANCHOR_Y],
    directions: DIRECTIONS,
    frames_per_direction: FLY_FRAMES,
    fly_fps: FLY_FPS,
    palette: {
      outline: '#11131C',
      shadow: '#0A0C12 @ 40% alpha',
      hide_mid: '#343A4A',
      membrane_mid: '#2B3140',
      bone_mid: '#D0CAB8',
      green_blood_bright: '#39FF88',
      green_blood_core: '#A6FFBE',
    },
    notes: [
      'Flying creature: hovers above projected ground contact shadow at anchor (48, 82); shadow scales gently with wingbeat bob.',
      'Mist wisps and ground shadow are rendered on separate translucent layers without the 1px #11131C contour.',
    ],
    assets,
  };

  const colLabels = ['glide', 'fly_01', 'fly_02', 'fly_03', 'fly_04', 'fly_05', 'fly_06'];

  return {
    id: 'skeletal_horse',
    name: 'Flying Skeletal Horse',
    subtitle: '3D Z-buffer rigged creature with sweeping wings & bloodied ribs',
    styleTag: 'Guide 3 Canonical (96×96)',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    anchorX: ANCHOR_X,
    anchorY: ANCHOR_Y,
    sheets: [
      {
        id: 'flight',
        label: 'Flight Cycle',
        file: `${ASSET_NAME}_sheet.png`,
        cols: FLY_FRAMES,
        colLabels,
        defaultFps: FLY_FPS,
        animations: [
          { id: 'fly', label: 'Wingbeat (6f)', colIndices: [1, 2, 3, 4, 5, 6], defaultFps: FLY_FPS },
          { id: 'glide', label: 'Idle Glide (1f)', colIndices: [0], defaultFps: 1 },
          { id: 'all', label: 'All (7f)', colIndices: [0, 1, 2, 3, 4, 5, 6], defaultFps: FLY_FPS },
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
      { name: 'Hide Mid', hex: rgbToHex(RAMP_HIDE[1]) },
      { name: 'Membrane', hex: rgbToHex(RAMP_MEMBRANE[1]) },
      { name: 'Bone Mid', hex: rgbToHex(RAMP_BONE[1]) },
      { name: 'Green Blood', hex: rgbToHex(RAMP_GREEN_BLOOD[1]) },
      { name: 'Ichor Core', hex: rgbToHex(RAMP_GREEN_BLOOD[0]) },
    ],
    sourceNote: 'Ported directly from generate_skeletal_horse.py (3D ZBuffer, v1.0)',
    buildContactSheet: (_sheetId, scale) =>
      buildContactSheetCanvas(
        framesMap,
        FRAME_W,
        FRAME_H,
        FLY_FRAMES,
        colLabels,
        scale === 1
          ? 'SKELETAL HORSE - Native 1x Check'
          : 'SKELETAL HORSE - 8-Dir 3/4 Top-Down Soaring Flight (2x)',
        scale,
        [18, 24, 34, 255],
        [44, 54, 70, 255],
        [196, 255, 214, 255],
        [150, 170, 190, 255],
      ),
    buildTurntable: (scale) =>
      buildTurntableCanvas(
        framesMap,
        FRAME_W,
        FRAME_H,
        ANCHOR_X,
        ANCHOR_Y,
        `SKELETAL HORSE - 8-Dir Soaring Idle (${scale}x) + Light Bg & Scale Check (2x)`,
        scale,
        [196, 255, 214, 255],
        scaleRef,
      ),
  };
}
