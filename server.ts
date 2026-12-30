import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';

const styleGuidePath = path.join(__dirname, 'ART_STYLE_GUIDE_3.md');
const STYLE_GUIDE_3 = fs.existsSync(styleGuidePath)
  ? fs.readFileSync(styleGuidePath, 'utf-8')
  : 'High 3/4 top-down (~45-50 deg), 0.68 depth ratio, 64x64 cell anchor [32,54], 1px #11131C contour, upper-left key light.';

const STYLE_PRESETS = {
  guide_3_canonical: {
    label: 'Guide 3 Canonical (Default)',
    rules: `CANONICAL DEFAULT — ART_STYLE_GUIDE_3.md:\n- Projection: High 3/4 top-down (~45-50 deg elevation), DEPTH_Y = 0.68, HEIGHT_Z = 0.85.\n- Standard cell: 64x64 px, anchor [32, 54]. Large/winged/boss: 96x96 (anchor [48, 82]) or 112x112 (anchor [56, 98]). Document any size_exception.\n- Outer outline: 1px #11131C on body/weapon ONLY (never on ground shadow or translucent glow/mist).\n- Ground contact shadow: #0A0C12 at ~40% alpha (102/255).\n- Lighting: upper-left-front key light, stepped 4-stop ramps (light, mid, shade, dark). No AA/blur.\n- Directions (row order): S, SW, W, NW, N, NE, E, SE.\n- Default animation: col 0 = idle (or glide), cols 1-6 = 6-frame locomotion (9 FPS). Optional separate attack sheet (6 frames, 12 FPS).\n\nFull reference:\n${STYLE_GUIDE_3.slice(0, 4500)}`,
  },
  cyberpunk_iso: {
    label: 'Legacy Preset #1: Cyberpunk Iso',
    rules: `LEGACY PRESET #1 (cyberpunk_iso):\n- 2:1 isometric pixel-art aesthetic (compatible with Jemma/Soco).\n- Cell: 64x64 px, anchor [32, 57] (or 96x96 for large creatures).\n- DEPTH_Y = 0.50, HEIGHT_Z = 0.90.\n- Dark slate neutral armor (#1C1F2C, #2D3246, #444C68) with selective neon accents: Cyan #20F2FF, Magenta #FF2D8A, Amber #FFB838, Bio-Green #39FF88.\n- 1px #11131C outer outline, ground shadow #0A0C12 @ 40% alpha.\n- 8 directions: S, SW, W, NW, N, NE, E, SE.`,
  },
  twinstick_shooter: {
    label: 'Legacy Preset #2: Twin-Stick Shooter',
    rules: `LEGACY PRESET #2 (twinstick_shooter):\n- 45-50 deg twin-stick top-down view, DEPTH_Y = 0.68, HEIGHT_Z = 0.85.\n- Extended weapon-barrel / bow / aim silhouette readability along exact row angles.\n- Dark-slate armor base palette (#1C1F2C / #2D3246 / #444C68) plus task-requested focal accent.\n- 9-10 FPS crisp walk/strafe cycle, optional 6-frame attack/recoil sheet.\n- 1px #11131C outer outline, anchor [32, 54] for 64x64.`,
  },
};

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment. Check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getPresetRules(presetKey: string): string {
  if (presetKey === 'cyberpunk_iso') return STYLE_PRESETS.cyberpunk_iso.rules;
  if (presetKey === 'twinstick_shooter') return STYLE_PRESETS.twinstick_shooter.rules;
  return STYLE_PRESETS.guide_3_canonical.rules;
}

const ALL_CATEGORIES = [
  'character',
  'flying_creature',
  'quadruped',
  'tree',
  'rock',
  'water',
  'tile',
  'house',
  'gate',
  'building',
  'weapon',
  'item',
  'prop',
];

const ALL_LOCOMOTIONS = [
  'biped_walk',
  'wingbeat',
  'quadruped_trot',
  'hover_bob',
  'sway',
  'shimmer',
  'gate_open',
  'static',
];

const BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    asset_name: { type: 'string', description: 'lowercase_snake_case slug, e.g. purple_tree or goblin_archer' },
    display_name: { type: 'string', description: 'Human readable title, e.g. Purple Canopy Tree' },
    category: { type: 'string', enum: ALL_CATEGORIES },
    role_read: { type: 'string', description: 'Concise gameplay silhouette and read note' },
    silhouette_notes: { type: 'string', description: 'Key distinctive shapes visible at 1x zoom' },
    frame_size: {
      type: 'array',
      items: { type: 'integer' },
      minItems: 2,
      maxItems: 2,
    },
    anchor_pixels: {
      type: 'array',
      items: { type: 'integer' },
      minItems: 2,
      maxItems: 2,
    },
    size_exception: { type: 'string' },
    projection_note: { type: 'string' },
    palettes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          colors: {
            type: 'array',
            items: { type: 'string' },
            minItems: 4,
            maxItems: 4,
            description: '4 hex colors ordered [light, mid, shade, dark]',
          },
          emissive: { type: 'boolean' },
        },
        required: ['name', 'colors'],
      },
    },
    emissive_accents: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          hex: { type: 'string' },
        },
        required: ['name', 'hex'],
      },
    },
    parts: { type: 'array', items: { type: 'string' } },
    states: { type: 'array', items: { type: 'string' } },
    recommended_fps: { type: 'integer' },
    missing_critical_question: { type: 'string' },
  },
  required: [
    'asset_name',
    'display_name',
    'category',
    'role_read',
    'silhouette_notes',
    'frame_size',
    'anchor_pixels',
    'projection_note',
    'palettes',
    'emissive_accents',
    'parts',
    'states',
    'recommended_fps',
  ],
};

const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    python_filename: { type: 'string', description: 'e.g. generate_purple_tree.py' },
    python_code: {
      type: 'string',
      description: 'Complete self-contained runnable Python 3 script using numpy and Pillow (PIL) implementing the ZBuffer renderer, appropriate directions/states, contact sheets, turntable, manifest.json, and clipping audit.',
    },
    rig: {
      type: 'object',
      properties: {
        locomotion: { type: 'string', enum: ALL_LOCOMOTIONS },
        has_attack: { type: 'boolean' },
        hover_z: { type: 'number' },
        shadow_rx: { type: 'number' },
        shadow_ry: { type: 'number' },
        depth_y: { type: 'number' },
        height_z: { type: 'number' },
        outline_hex: { type: 'string' },
        palettes: BRIEF_SCHEMA.properties.palettes,
        primitives: {
          type: 'array',
          description: '14-36 crisp 3D primitives composing the character, creature, tree, rock, water tile, house, gate, weapon, or item in local coords (+Y forward, +X left, +Z up from ground z=0).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              kind: { type: 'string', enum: ['ellipsoid', 'capsule', 'box', 'cone', 'diamond_tile', 'membrane', 'glow'] },
              ramp: { type: 'string', description: 'Name of a palette ramp defined in rig.palettes' },
              emissive: { type: 'boolean' },
              group: { type: 'integer' },
              motion: {
                type: 'string',
                enum: ['fixed', 'bob', 'leg_l', 'leg_r', 'arm_l', 'arm_r', 'weapon_r', 'weapon_l', 'wing_l', 'wing_r', 'tail', 'head', 'hover_fx', 'sway', 'shimmer', 'gate_door_l', 'gate_door_r'],
              },
              center: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              radii: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              size: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              p0: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              p1: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              r0: { type: 'number' },
              r1: { type: 'number' },
              root: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              tipA: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              tipB: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              scallop: { type: 'number' },
              pitch: { type: 'number' },
              roll: { type: 'number' },
            },
            required: ['id', 'kind', 'ramp', 'group'],
          },
        },
        notes: { type: 'array', items: { type: 'string' } },
      },
      required: ['locomotion', 'has_attack', 'hover_z', 'shadow_rx', 'shadow_ry', 'depth_y', 'height_z', 'outline_hex', 'palettes', 'primitives'],
    },
  },
  required: ['python_filename', 'python_code', 'rig'],
};

const QA_SCHEMA = {
  type: 'object',
  properties: {
    overall: { type: 'string', enum: ['pass', 'warn', 'fail'] },
    summary: { type: 'string' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string' },
          status: { type: 'string', enum: ['pass', 'warn', 'fail'] },
          note: { type: 'string' },
        },
        required: ['criterion', 'status', 'note'],
      },
    },
    repair_hint: { type: 'string' },
  },
  required: ['overall', 'summary', 'checks'],
};

const VARIANTS_SCHEMA = {
  type: 'object',
  properties: {
    variants: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Short evocative color theme name, e.g. Sakura Rose, Emerald Grove, Autumn Amber' },
          slug: { type: 'string', description: 'lowercase_snake_case slug, e.g. sakura_rose' },
          palettes: BRIEF_SCHEMA.properties.palettes,
        },
        required: ['name', 'slug', 'palettes'],
      },
    },
  },
  required: ['variants'],
};

function sanitizeSlug(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned || fallback;
}

function escapePythonTripleSingle(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/'''/g, "\\'\\'\\'");
}

function buildVariantsPythonScript(
  assetName: string,
  displayName: string,
  brief: Record<string, unknown>,
  rig: Record<string, unknown>,
  variants: { id: string; name: string; slug: string; palettes: { name: string; colors: string[]; emissive?: boolean }[] }[],
): string {
  const frameSize = Array.isArray(brief.frame_size) ? brief.frame_size : [64, 64];
  const anchorPixels = Array.isArray(brief.anchor_pixels) ? brief.anchor_pixels : [32, 54];
  const frameW = Math.max(32, Math.min(160, Math.round(Number(frameSize[0]) || 64)));
  const frameH = Math.max(32, Math.min(160, Math.round(Number(frameSize[1]) || 64)));
  const anchorX = Math.max(0, Math.min(frameW - 1, Math.round(Number(anchorPixels[0]) || Math.floor(frameW / 2))));
  const anchorY = Math.max(0, Math.min(frameH - 1, Math.round(Number(anchorPixels[1]) || frameH - 10)));
  const fps = Math.max(1, Math.min(24, Math.round(Number(brief.recommended_fps) || 9)));

  const rigJson = escapePythonTripleSingle(JSON.stringify(rig, null, 2));
  const variantsJson = escapePythonTripleSingle(JSON.stringify(variants, null, 2));
  const displaySafe = String(displayName || assetName).replace(/"/g, '\\"');
  const projectionNote = String(brief.projection_note || 'High 3/4 top-down, DEPTH_Y=0.68, HEIGHT_Z=0.85').replace(/"/g, '\\"');

  return `#!/usr/bin/env python3
"""
Sprite Studio — Multi-Color Variants Generator
Asset: ${displaySafe} (${assetName})
Variants: ${variants.length} (${variants.map((v) => v.name).join(', ')})

Generates the EXACT same 3D Z-buffer geometry for all ${variants.length} color variants:
  - variants/<slug>/${assetName}_<slug>_sheet.png   (8 directions x 7 frames)
  - variants/<slug>/${assetName}_<slug>_attack_sheet.png (if has_attack is true)
  - variants/<slug>/frames/*.png
  - variants/<slug>/manifest.json
  - ${assetName}_all_variants_preview.png           (side-by-side comparison)

Usage:
  pip install numpy pillow
  python3 generate_${assetName}_${variants.length}_variants.py
"""

import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ASSET_NAME = "${assetName}"
DISPLAY_NAME = "${displaySafe}"
PROJECTION_NOTE = "${projectionNote}"
FRAME_W = ${frameW}
FRAME_H = ${frameH}
ANCHOR_X = ${anchorX}
ANCHOR_Y = ${anchorY}
FPS = ${fps}

DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"]
S = math.sqrt(0.5)
DIR_VECTORS = {
    "S": (0.0, 1.0),
    "SW": (-S, S),
    "W": (-1.0, 0.0),
    "NW": (-S, -S),
    "N": (0.0, -1.0),
    "NE": (S, -S),
    "E": (1.0, 0.0),
    "SE": (S, S),
}

def _normalize(vx, vy, vz):
    m = math.sqrt(vx * vx + vy * vy + vz * vz)
    if m < 1e-6:
        return (0.0, 0.0, 1.0)
    return (vx / m, vy / m, vz / m)

def _cross(ax, ay, az, bx, by, bz):
    return (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)

LIGHT_DIR = _normalize(-0.60, 0.28, 0.75)
CREASE_COL = (14, 16, 24)
SHADOW_COL = (10, 12, 18, 102)

RIG = json.loads('''${rigJson}''')
VARIANTS = json.loads('''${variantsJson}''')


def hex_to_rgb(hex_str, fallback=(120, 130, 150)):
    clean = str(hex_str or "").strip().lstrip("#")
    if len(clean) == 6:
        try:
            return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16))
        except ValueError:
            return fallback
    if len(clean) == 3:
        try:
            return (int(clean[0] * 2, 16), int(clean[1] * 2, 16), int(clean[2] * 2, 16))
        except ValueError:
            return fallback
    return fallback


def make_auto_ramp(base_hex):
    r, g, b = hex_to_rgb(base_hex)
    clamp = lambda n: max(0, min(255, round(n)))
    return [
        (clamp(r * 1.28 + 20), clamp(g * 1.28 + 20), clamp(b * 1.28 + 20)),
        (r, g, b),
        (clamp(r * 0.68), clamp(g * 0.68), clamp(b * 0.68)),
        (clamp(r * 0.42), clamp(g * 0.42), clamp(b * 0.42)),
    ]


def quantize_ramp(ramp, ndotl):
    if ndotl >= 0.56:
        return ramp[0]
    if ndotl >= 0.14:
        return ramp[1]
    if ndotl >= -0.28:
        return ramp[2]
    return ramp[3]


def build_ramps(base_palettes, override_palettes):
    table = {}
    for p in base_palettes or []:
        cols = p.get("colors") or []
        if len(cols) >= 4:
            table[p["name"].lower()] = [hex_to_rgb(c) for c in cols[:4]]
    for p in override_palettes or []:
        cols = p.get("colors") or []
        if len(cols) >= 4:
            table[p["name"].lower()] = [hex_to_rgb(c) for c in cols[:4]]
    return table


def resolve_ramp(table, name_or_hex):
    key = str(name_or_hex or "").lower()
    if key in table:
        return table[key]
    if str(name_or_hex or "").startswith("#"):
        return make_auto_ramp(name_or_hex)
    if table:
        return next(iter(table.values()))
    return make_auto_ramp("#444C68")


class ZBuffer:
    def __init__(self, w, h, ax, ay, depth_y, height_z, outline_hex):
        self.w = w
        self.h = h
        self.ax = ax
        self.ay = ay
        self.depth_y = depth_y
        self.height_z = height_z
        o_rgb = hex_to_rgb(outline_hex, (17, 19, 28))
        self.outline = (o_rgb[0], o_rgb[1], o_rgb[2], 255)
        self.depth = np.full((h, w), -1e9, dtype=np.float32)
        self.rgb = np.zeros((h, w, 3), dtype=np.uint8)
        self.alpha = np.zeros((h, w), dtype=np.uint8)
        self.group = np.zeros((h, w), dtype=np.int16)
        self.is_emissive = np.zeros((h, w), dtype=np.uint8)
        self.fx = 0.0
        self.fy = 1.0
        self.hover_z = 0.0
        self.body_pitch = 0.0
        self.lunge_y = 0.0

    def local_to_world(self, lx, ly, lz):
        py = ly + self.lunge_y
        pz = lz
        if self.body_pitch != 0.0:
            cp = math.cos(self.body_pitch)
            sp = math.sin(self.body_pitch)
            py, pz = py * cp - pz * sp, py * sp + pz * cp
        pz += self.hover_z
        return (lx * self.fy + py * self.fx, lx * -self.fx + py * self.fy, pz)

    def normal_to_world(self, nlx, nly, nlz):
        py = nly
        pz = nlz
        if self.body_pitch != 0.0:
            cp = math.cos(self.body_pitch)
            sp = math.sin(self.body_pitch)
            py, pz = py * cp - pz * sp, py * sp + pz * cp
        return _normalize(nlx * self.fy + py * self.fx, nlx * -self.fx + py * self.fy, pz)

    def project(self, wx, wy, wz):
        return (
            self.ax + wx,
            self.ay + wy * self.depth_y - wz * self.height_z,
            wy * self.height_z + wz * self.depth_y,
        )

    def plot_world(self, wx, wy, wz, col, group, emissive=False, bias=0.0):
        sx, sy, d0 = self.project(wx, wy, wz)
        ix = int(round(sx))
        iy = int(round(sy))
        if ix < 0 or ix >= self.w or iy < 0 or iy >= self.h:
            return
        d = d0 + bias
        if d > self.depth[iy, ix]:
            self.depth[iy, ix] = d
            self.rgb[iy, ix] = col
            self.alpha[iy, ix] = 255
            self.group[iy, ix] = group
            self.is_emissive[iy, ix] = 1 if emissive else 0

    def draw_ellipsoid(self, cx, cy, cz, rx, ry, rz, ramp, emissive, group, pitch=0.0, roll=0.0):
        rxi, ryi, rzi = max(0.4, rx), max(0.4, ry), max(0.4, rz)
        cp, sp = math.cos(pitch), math.sin(pitch)
        cr, sr = math.cos(roll), math.sin(roll)
        max_r = max(rxi, ryi, rzi)
        n_lat = max(10, min(36, int(max_r * 4.0)))
        for i in range(n_lat + 1):
            phi = -math.pi * 0.5 + math.pi * (i / n_lat)
            cphi, sphi = math.cos(phi), math.sin(phi)
            n_lon = max(10, min(48, int(max(1.0, max_r * cphi) * 8.0)))
            for j in range(n_lon):
                theta = (2.0 * math.pi * j) / n_lon
                ux, uy, uz = cphi * math.cos(theta), cphi * math.sin(theta), sphi
                px, py, pz = ux * rxi, uy * ryi, uz * rzi
                nx, ny, nz = ux / rxi, uy / ryi, uz / rzi
                if pitch != 0.0:
                    py, pz = py * cp - pz * sp, py * sp + pz * cp
                    ny, nz = ny * cp - nz * sp, ny * sp + nz * cp
                if roll != 0.0:
                    px, pz = px * cr - pz * sr, px * sr + pz * cr
                    nx, nz = nx * cr - nz * sr, nx * sr + nz * cr
                wx, wy, wz = self.local_to_world(cx + px, cy + py, cz + pz)
                nwx, nwy, nwz = self.normal_to_world(nx, ny, nz)
                ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
                col = (ramp[0] if ndotl > 0.25 else ramp[1]) if emissive else quantize_ramp(ramp, ndotl)
                self.plot_world(wx, wy, wz, col, group, emissive, 0.15 if emissive else 0.0)

    def draw_capsule(self, p0, p1, r0, r1, ramp, emissive, group):
        x0, y0, z0 = p0
        x1, y1, z1 = p1
        vx, vy, vz = x1 - x0, y1 - y0, z1 - z0
        seg_len = math.sqrt(vx * vx + vy * vy + vz * vz)
        if seg_len < 1e-3:
            rr = max(0.4, r0)
            self.draw_ellipsoid(x0, y0, z0, rr, rr, rr, ramp, emissive, group)
            return
        ax, ay, az = vx / seg_len, vy / seg_len, vz / seg_len
        ux, uy, uz = _normalize(-ay, ax, 0.0) if abs(az) < 0.9 else _normalize(0.0, -az, ay)
        bx, by, bz = _cross(ax, ay, az, ux, uy, uz)
        n_s = max(6, min(48, int(seg_len * 3.2)))
        for si in range(n_s + 1):
            t = si / n_s
            cx, cy, cz = x0 + vx * t, y0 + vy * t, z0 + vz * t
            r = max(0.35, r0 + (r1 - r0) * t)
            n_ang = max(8, min(36, int(r * 9.0)))
            for ai in range(n_ang):
                ang = (2.0 * math.pi * ai) / n_ang
                ca, sa = math.cos(ang), math.sin(ang)
                dx = (ux * ca + bx * sa) * r
                dy = (uy * ca + by * sa) * r
                dz = (uz * ca + bz * sa) * r
                nx, ny, nz = _normalize(dx, dy, dz)
                wx, wy, wz = self.local_to_world(cx + dx, cy + dy, cz + dz)
                nwx, nwy, nwz = self.normal_to_world(nx, ny, nz)
                ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
                col = (ramp[0] if ndotl > 0.2 else ramp[1]) if emissive else quantize_ramp(ramp, ndotl)
                self.plot_world(wx, wy, wz, col, group, emissive, 0.15 if emissive else 0.0)
        self.draw_ellipsoid(x0, y0, z0, r0, r0, r0, ramp, emissive, group)
        self.draw_ellipsoid(x1, y1, z1, r1, r1, r1, ramp, emissive, group)

    def draw_box(self, center, size, ramp, emissive, group):
        cx, cy, cz = center
        hx, hy, hz = max(0.5, size[0] * 0.5), max(0.5, size[1] * 0.5), max(0.5, size[2] * 0.5)
        faces = [
            ((0, 0, 1), max(3, math.ceil(hx * 3)), max(3, math.ceil(hy * 3)), lambda u, v: (cx + u * hx, cy + v * hy, cz + hz)),
            ((0, 0, -1), max(3, math.ceil(hx * 3)), max(3, math.ceil(hy * 3)), lambda u, v: (cx + u * hx, cy + v * hy, cz - hz)),
            ((1, 0, 0), max(3, math.ceil(hy * 3)), max(3, math.ceil(hz * 3)), lambda u, v: (cx + hx, cy + u * hy, cz + v * hz)),
            ((-1, 0, 0), max(3, math.ceil(hy * 3)), max(3, math.ceil(hz * 3)), lambda u, v: (cx - hx, cy + u * hy, cz + v * hz)),
            ((0, 1, 0), max(3, math.ceil(hx * 3)), max(3, math.ceil(hz * 3)), lambda u, v: (cx + u * hx, cy + hy, cz + v * hz)),
            ((0, -1, 0), max(3, math.ceil(hx * 3)), max(3, math.ceil(hz * 3)), lambda u, v: (cx + u * hx, cy - hy, cz + v * hz)),
        ]
        for nrm, nu, nv, fn in faces:
            nwx, nwy, nwz = self.normal_to_world(*nrm)
            ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
            col = (ramp[0] if ndotl > 0.2 else ramp[1]) if emissive else quantize_ramp(ramp, ndotl)
            for i in range(nu + 1):
                u = (i / nu) * 2.0 - 1.0
                for j in range(nv + 1):
                    v = (j / nv) * 2.0 - 1.0
                    wx, wy, wz = self.local_to_world(*fn(u, v))
                    self.plot_world(wx, wy, wz, col, group, emissive, 0.0)

    def draw_cone(self, center, radii, ramp, emissive, group):
        cx, cy, cz = center
        rx, ry, h = max(0.8, radii[0]), max(0.8, radii[1]), max(1.5, radii[2])
        z0 = cz - h * 0.5
        n_h = max(10, min(44, int(h * 3.0)))
        for ih in range(n_h + 1):
            t = ih / n_h
            rr_x, rr_y = rx * (1.0 - t * 0.96), ry * (1.0 - t * 0.96)
            z = z0 + t * h
            n_ang = max(12, int(max(rr_x, rr_y) * 8.5))
            for ia in range(n_ang):
                ang = (2.0 * math.pi * ia) / n_ang
                ca, sa = math.cos(ang), math.sin(ang)
                nwx, nwy, nwz = self.normal_to_world(ca * 0.85, sa * 0.85, 0.52)
                ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
                col = (ramp[0] if ndotl > 0.2 else ramp[1]) if emissive else quantize_ramp(ramp, ndotl)
                wx, wy, wz = self.local_to_world(cx + ca * rr_x, cy + sa * rr_y, z)
                self.plot_world(wx, wy, wz, col, group, emissive, 0.0)

    def draw_diamond_tile(self, center, size, ramp, emissive, group, ripple_phase=0.0):
        cx, cy, cz = center
        hw, hh = max(6.0, size[0] * 0.5), max(4.0, size[1] * 0.5)
        thick = max(1, min(8, int(size[2] or 2)))
        hh_ceil = math.ceil(hh)
        for py in range(-hh_ceil, hh_ceil + 1):
            max_x = math.floor(hw * (1.0 - abs(py) / hh))
            for px in range(-max_x, max_x + 1):
                wave = math.sin(px * 0.35 + py * 0.45 + ripple_phase) if ripple_phase != 0.0 else 0.0
                edge = abs(px) >= max_x - 1 or abs(py) >= hh_ceil - 1
                if emissive:
                    col = ramp[0] if wave > 0.45 else ramp[1]
                elif edge:
                    col = ramp[2]
                elif wave > 0.6:
                    col = ramp[0]
                elif wave < -0.55:
                    col = ramp[2]
                else:
                    col = ramp[1]
                sx = int(round(self.ax + cx + px))
                sy = int(round(self.ay + cy + py - cz * self.height_z))
                if 0 <= sx < self.w and 0 <= sy < self.h:
                    d = py * self.height_z + cz * self.depth_y
                    if d > self.depth[sy, sx]:
                        self.depth[sy, sx] = d
                        self.rgb[sy, sx] = col
                        self.alpha[sy, sx] = 255
                        self.group[sy, sx] = group
                        self.is_emissive[sy, sx] = 1 if emissive else 0
                if py >= 0 and (abs(px) >= max_x - 1 or py == int(math.floor(hh))):
                    for ez in range(1, thick + 1):
                        ry = sy + ez
                        if 0 <= sx < self.w and 0 <= ry < self.h and self.alpha[ry, sx] == 0:
                            self.rgb[ry, sx] = ramp[3]
                            self.alpha[ry, sx] = 255
                            self.group[ry, sx] = group

    def draw_membrane(self, root, tip_a, tip_b, ramp, emissive, group, scallop=0.22):
        e1 = (tip_a[0] - root[0], tip_a[1] - root[1], tip_a[2] - root[2])
        e2 = (tip_b[0] - root[0], tip_b[1] - root[1], tip_b[2] - root[2])
        nrm = _normalize(*_cross(e1[0], e1[1], e1[2], e2[0], e2[1], e2[2]))
        nwx, nwy, nwz = self.normal_to_world(*nrm)
        ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
        ndotl_used = abs(ndotl) * 0.72 + (0.18 if nwz >= 0 else -0.22)
        n_u = max(12, min(40, int(max(math.hypot(*e1), math.hypot(*e2)) * 2.0)))
        n_v = max(10, min(40, int(math.hypot(tip_b[0] - tip_a[0], tip_b[1] - tip_a[1], tip_b[2] - tip_a[2]) * 2.0)))
        for iv in range(n_v + 1):
            v = iv / n_v
            edge_u_max = 1.0 - scallop * math.sin(v * math.pi)
            omv = 1.0 - v
            for iu in range(n_u + 1):
                u = (iu / n_u) * edge_u_max
                arch = math.sin(u * math.pi) * math.sin(v * math.pi)
                lx = root[0] + omv * e1[0] * u + v * e2[0] * u
                ly = root[1] + omv * e1[1] * u + v * e2[1] * u
                lz = root[2] + omv * e1[2] * u + v * e2[2] * u + arch
                shade_mod = -0.18 if (v < 0.08 or v > 0.92 or u > edge_u_max - 0.1) else 0.0
                col = ramp[0] if emissive else quantize_ramp(ramp, ndotl_used + shade_mod)
                wx, wy, wz = self.local_to_world(lx, ly, lz)
                self.plot_world(wx, wy, wz, col, group, emissive, -0.05)

    def to_outlined_image(self):
        rgba = np.zeros((self.h, self.w, 4), dtype=np.uint8)
        rgba[..., :3] = self.rgb
        rgba[..., 3] = self.alpha
        for y in range(1, self.h - 1):
            for x in range(1, self.w - 1):
                if self.alpha[y, x] == 0 or self.is_emissive[y, x]:
                    continue
                my_d = self.depth[y, x]
                my_g = self.group[y, x]
                for ny, nx in ((y, x + 1), (y + 1, x)):
                    if self.alpha[ny, nx] > 0 and self.group[ny, nx] != my_g and my_d - self.depth[ny, nx] > 4.6:
                        rgba[y, x, 0] = int(rgba[y, x, 0] * 0.45 + CREASE_COL[0] * 0.55)
                        rgba[y, x, 1] = int(rgba[y, x, 1] * 0.45 + CREASE_COL[1] * 0.55)
                        rgba[y, x, 2] = int(rgba[y, x, 2] * 0.45 + CREASE_COL[2] * 0.55)
                        break
        final_rgba = rgba.copy()
        for y in range(self.h):
            for x in range(self.w):
                if self.alpha[y, x] == 0:
                    hit = (
                        (x > 0 and self.alpha[y, x - 1] > 0)
                        or (x + 1 < self.w and self.alpha[y, x + 1] > 0)
                        or (y > 0 and self.alpha[y - 1, x] > 0)
                        or (y + 1 < self.h and self.alpha[y + 1, x] > 0)
                    )
                    if hit:
                        final_rgba[y, x] = self.outline
        return Image.fromarray(final_rgba, mode="RGBA")


def get_motion_offset(motion, locomotion, anim, frame_idx):
    if not motion or motion == "fixed" or anim == "idle":
        return (0.0, 0.0, 0.0)
    if anim == "attack":
        t = [0, 0.2, 0.55, 1.0, 0.65, 0.15][frame_idx] if frame_idx < 6 else 0.0
        windup = -1.8 if frame_idx <= 1 else 0.0
        if motion in ("weapon_r", "arm_r"):
            return (-t * 1.4, windup + t * 5.2, 2.5 if frame_idx == 1 else t * 0.8)
        if motion in ("weapon_l", "arm_l"):
            return (t * 0.8, t * 2.2, 1.5 if frame_idx == 1 else 0.0)
        if motion in ("bob", "head"):
            return (0.0, t * 1.5, -0.8 if frame_idx == 2 else 0.4)
        if motion == "leg_l":
            return (0.0, t * 2.2, 0.0)
        if motion == "leg_r":
            return (0.0, -t * 1.6, 0.0)
        return (0.0, 0.0, 0.0)
    phase = ((frame_idx - 1) / 6.0) * math.pi * 2.0
    s, c = math.sin(phase), math.cos(phase)
    if locomotion == "biped_walk":
        bob = 1.2 if abs(c) > 0.55 else 0.0
        if motion == "leg_l":
            return (0.0, s * 3.8, max(0.0, -c) * 2.4)
        if motion == "leg_r":
            return (0.0, -s * 3.8, max(0.0, c) * 2.4)
        if motion in ("arm_l", "weapon_l"):
            return (0.0, -s * 2.6, bob * 0.7)
        if motion in ("arm_r", "weapon_r"):
            return (0.0, s * 2.6, bob * 0.7)
        if motion in ("bob", "head"):
            return (0.0, 0.0, bob)
        if motion == "tail":
            return (s * 1.8, 0.0, bob * 0.6)
    elif locomotion == "wingbeat":
        if motion in ("wing_l", "wing_r"):
            return (0.0, -s * 1.2, s * 8.5)
        if motion == "tail":
            return (s * 2.2, 0.0, c * 1.0)
        if motion in ("leg_l", "leg_r"):
            return (0.0, s * 1.2, c * 0.8)
    elif locomotion == "quadruped_trot":
        bob = 1.0 if abs(c) > 0.55 else 0.0
        if motion == "leg_l":
            return (0.0, s * 4.0, max(0.0, -c) * 2.2)
        if motion == "leg_r":
            return (0.0, -s * 4.0, max(0.0, c) * 2.2)
        if motion == "tail":
            return (s * 2.0, 0.0, bob)
        if motion in ("bob", "head"):
            return (0.0, 0.0, bob)
    elif locomotion == "hover_bob":
        return (0.0, 0.0, s * 2.0)
    elif locomotion == "sway" or motion == "sway":
        return (s * 1.4, c * 0.6, abs(s) * 0.4)
    elif locomotion == "shimmer" or motion == "shimmer":
        return (0.0, 0.0, s * 0.45)
    elif locomotion == "gate_open":
        open_t = [0, 0.25, 0.55, 0.85, 1.0, 0.65, 0.2][frame_idx] if frame_idx < 7 else 0.0
        if motion == "gate_door_l":
            return (open_t * 5.2, open_t * 4.5, 0.0)
        if motion == "gate_door_r":
            return (-open_t * 5.2, open_t * 4.5, 0.0)
    return (0.0, 0.0, 0.0)


def render_frame(ramps, direction, anim, frame_idx):
    fx, fy = DIR_VECTORS[direction]
    zb = ZBuffer(
        FRAME_W, FRAME_H, ANCHOR_X, ANCHOR_Y,
        RIG.get("depth_y", 0.68), RIG.get("height_z", 0.85),
        RIG.get("outline_hex", "#11131C"),
    )
    zb.fx, zb.fy = fx, fy
    locomotion = RIG.get("locomotion", "static")
    hover_z = float(RIG.get("hover_z", 0.0))
    shadow_scale = 1.0
    lunge_y = 0.0
    if anim == "move":
        phase = ((frame_idx - 1) / 6.0) * math.pi * 2.0
        if locomotion == "wingbeat":
            hover_z += -2.2 * math.sin(phase - 0.55)
            zb.body_pitch = 0.08 + 0.06 * math.cos(phase)
            shadow_scale = 1.0 - 0.1 * math.sin(phase - 0.55)
        elif locomotion == "hover_bob":
            hover_z += math.sin(phase) * 2.2
            shadow_scale = 1.0 - 0.08 * math.sin(phase)
    elif anim == "attack":
        lunge_y = [-1.2, -0.8, 2.4, 3.0, 1.8, 0.4][frame_idx] if frame_idx < 6 else 0.0
    zb.hover_z = hover_z
    zb.lunge_y = lunge_y

    prims = RIG.get("primitives") or []
    has_tile = any(p.get("kind") == "diamond_tile" for p in prims)
    base_img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    if not has_tile:
        draw = ImageDraw.Draw(base_img)
        srx = max(4.0, float(RIG.get("shadow_rx", 10.0)) * shadow_scale)
        sry = max(2.0, float(RIG.get("shadow_ry", 4.8)) * shadow_scale)
        cx = ANCHOR_X + fx * lunge_y * 0.4
        cy = ANCHOR_Y + fy * lunge_y * 0.3
        draw.ellipse((cx - srx, cy - sry, cx + srx, cy + sry), fill=SHADOW_COL)

    glow_img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow_img)
    ripple_phase = ((frame_idx - 1) / 6.0) * math.pi * 2.0 if anim == "move" else 0.0

    for prim in prims:
        ramp = resolve_ramp(ramps, prim.get("ramp"))
        dx, dy, dz = get_motion_offset(prim.get("motion"), locomotion, anim, frame_idx)
        em = bool(prim.get("emissive"))
        grp = int(prim.get("group", 1))
        kind = prim.get("kind")
        if kind == "glow" and prim.get("center"):
            c = prim["center"]
            wx, wy, wz = zb.local_to_world(c[0] + dx, c[1] + dy, c[2] + dz)
            sx, sy, _ = zb.project(wx, wy, wz)
            r = float((prim.get("radii") or [4])[0])
            col = ramp[0]
            glow_draw.ellipse((sx - r, sy - r * 0.85, sx + r, sy + r * 0.85), fill=(col[0], col[1], col[2], 64))
            r2 = max(1.0, r * 0.5)
            glow_draw.ellipse((sx - r2, sy - r2 * 0.9, sx + r2, sy + r2 * 0.9), fill=(col[0], col[1], col[2], 128))
        elif kind == "ellipsoid" and prim.get("center") and prim.get("radii"):
            c, r = prim["center"], prim["radii"]
            zb.draw_ellipsoid(c[0] + dx, c[1] + dy, c[2] + dz, r[0], r[1], r[2], ramp, em, grp, float(prim.get("pitch", 0)), float(prim.get("roll", 0)))
        elif kind == "capsule" and prim.get("p0") and prim.get("p1"):
            p0, p1 = prim["p0"], prim["p1"]
            zb.draw_capsule(
                (p0[0] + dx * 0.45, p0[1] + dy * 0.45, p0[2] + dz * 0.45),
                (p1[0] + dx, p1[1] + dy, p1[2] + dz),
                float(prim.get("r0", 1.5)), float(prim.get("r1", 1.2)), ramp, em, grp,
            )
        elif kind == "box" and prim.get("center") and prim.get("size"):
            c = prim["center"]
            zb.draw_box((c[0] + dx, c[1] + dy, c[2] + dz), prim["size"], ramp, em, grp)
        elif kind == "cone" and prim.get("center") and prim.get("radii"):
            c = prim["center"]
            zb.draw_cone((c[0] + dx, c[1] + dy, c[2] + dz), prim["radii"], ramp, em, grp)
        elif kind == "diamond_tile" and prim.get("center") and prim.get("size"):
            use_rip = ripple_phase if (locomotion == "shimmer" or prim.get("motion") == "shimmer") else 0.0
            zb.draw_diamond_tile(prim["center"], prim["size"], ramp, em, grp, use_rip)
        elif kind == "membrane" and prim.get("root") and prim.get("tipA") and prim.get("tipB"):
            ta, tb = prim["tipA"], prim["tipB"]
            zb.draw_membrane(
                prim["root"],
                (ta[0] + dx, ta[1] + dy, ta[2] + dz),
                (tb[0] + dx, tb[1] + dy, tb[2] + dz),
                ramp, em, grp, float(prim.get("scallop", 0.22)),
            )

    body_img = zb.to_outlined_image()
    base_img.alpha_composite(glow_img)
    base_img.alpha_composite(body_img)
    return base_img


def check_clipped(img):
    arr = np.array(img)
    a = arr[..., 3]
    if not np.any(a > 0):
        return False, None
    ys, xs = np.where(a > 0)
    bbox = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))
    clipped = bbox[0] == 0 or bbox[1] == 0 or bbox[2] == FRAME_W - 1 or bbox[3] == FRAME_H - 1
    return clipped, bbox


def export_variant(variant, out_root):
    slug = variant["slug"]
    vdir = out_root / "variants" / slug
    frames_dir = vdir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    ramps = build_ramps(RIG.get("palettes"), variant.get("palettes"))
    locomotion = RIG.get("locomotion", "static")
    is_flying = locomotion == "wingbeat"

    base_cols = 7
    sheet = Image.new("RGBA", (FRAME_W * base_cols, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    assets = []
    clipped_count = 0
    s_idle = None
    sw_idle = None

    for ri, d in enumerate(DIRECTIONS):
        for ci in range(base_cols):
            img = render_frame(ramps, d, "idle" if ci == 0 else "move", ci)
            if d == "S" and ci == 0:
                s_idle = img
            if d == "SW" and ci == 0:
                sw_idle = img
            clipped, _ = check_clipped(img)
            if clipped:
                clipped_count += 1
            anim_name = "idle" if ci == 0 else ("fly" if is_flying else "walk")
            stem = f"{ASSET_NAME}_{slug}_{d}_idle" if ci == 0 else f"{ASSET_NAME}_{slug}_{d}_{anim_name}_{ci:02d}"
            img.save(frames_dir / f"{stem}.png")
            sheet.paste(img, (ci * FRAME_W, ri * FRAME_H))
            assets.append({
                "name": stem,
                "direction": d,
                "animation": anim_name,
                "frame_index": ci,
                "file": f"frames/{stem}.png",
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet": f"{ASSET_NAME}_{slug}_sheet.png",
                "sheet_rect": [ci * FRAME_W, ri * FRAME_H, FRAME_W, FRAME_H],
            })

    sheet.save(vdir / f"{ASSET_NAME}_{slug}_sheet.png")

    if RIG.get("has_attack"):
        atk_cols = 6
        atk_sheet = Image.new("RGBA", (FRAME_W * atk_cols, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
        for ri, d in enumerate(DIRECTIONS):
            for ci in range(atk_cols):
                img = render_frame(ramps, d, "attack", ci)
                clipped, _ = check_clipped(img)
                if clipped:
                    clipped_count += 1
                stem = f"{ASSET_NAME}_{slug}_{d}_attack_{ci + 1:02d}"
                img.save(frames_dir / f"{stem}.png")
                atk_sheet.paste(img, (ci * FRAME_W, ri * FRAME_H))
                assets.append({
                    "name": stem,
                    "direction": d,
                    "animation": "attack",
                    "frame_index": ci,
                    "file": f"frames/{stem}.png",
                    "size": [FRAME_W, FRAME_H],
                    "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                    "sheet": f"{ASSET_NAME}_{slug}_attack_sheet.png",
                    "sheet_rect": [ci * FRAME_W, ri * FRAME_H, FRAME_W, FRAME_H],
                })
        atk_sheet.save(vdir / f"{ASSET_NAME}_{slug}_attack_sheet.png")

    manifest = {
        "character": f"{DISPLAY_NAME} ({variant['name']})",
        "asset": f"{ASSET_NAME}_{slug}",
        "variant": variant["name"],
        "version": "1.0",
        "projection": PROJECTION_NOTE,
        "frame_size": [FRAME_W, FRAME_H],
        "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
        "directions": DIRECTIONS,
        "frames_per_direction": base_cols,
        "fps": FPS,
        "assets": assets,
    }
    (vdir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[OK] {variant['name']} ({slug}) -> {vdir} | clipped frames: {clipped_count}")
    return s_idle, sw_idle


def main():
    out_root = Path.cwd()
    scale = 2 if FRAME_W >= 96 else 3
    cell_w = FRAME_W * scale
    cell_h = FRAME_H * scale
    pad = 16
    preview_w = pad + len(VARIANTS) * (cell_w + pad)
    preview_h = pad + 26 + cell_h * 2 + pad * 2
    preview = Image.new("RGBA", (preview_w, preview_h), (18, 24, 34, 255))
    draw = ImageDraw.Draw(preview)

    for i, variant in enumerate(VARIANTS):
        s_img, sw_img = export_variant(variant, out_root)
        x = pad + i * (cell_w + pad)
        draw.text((x + 4, pad), variant["name"], fill=(220, 232, 245, 255))
        if s_img is not None:
            preview.alpha_composite(s_img.resize((cell_w, cell_h), Image.NEAREST), (x, pad + 22))
        if sw_img is not None:
            preview.alpha_composite(sw_img.resize((cell_w, cell_h), Image.NEAREST), (x, pad + 22 + cell_h + pad))

    preview_path = out_root / f"{ASSET_NAME}_all_variants_preview.png"
    preview.save(preview_path)
    print(f"Saved combined comparison preview -> {preview_path}")


if __name__ == "__main__":
    main()
`;
}

function sanitizeJsonError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return { status: 403, message: 'Gemini API key rejected or missing permission. Check Settings > Secrets.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'Gemini API quota exceeded. Try again shortly or verify billing in Settings > Secrets.' };
  }
  return { status: 500, message: raw };
}

const app = express();
app.use(express.json({ limit: '12mb' }));

// Call 1: Design Brief Extractor (Guide 3 Section 7)
app.post('/api/sprite/brief', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const stylePreset = String(req.body?.stylePreset ?? 'guide_3_canonical');
    const sizeTier = String(req.body?.sizeTier ?? 'auto');
    const states = Array.isArray(req.body?.states) ? req.body.states.map(String) : ['idle', 'walk'];
    const clarification = String(req.body?.clarification ?? '').trim();

    if (!prompt) {
      return res.status(400).json({ error: 'Please enter a sprite description prompt.' });
    }

    const ai = getAiClient();
    const rules = getPresetRules(stylePreset);

    const sizeInstruction =
      sizeTier === '64x64'
        ? 'Force frame_size to [64, 64] and anchor_pixels to [32, 54].'
        : sizeTier === '96x96'
          ? 'Force frame_size to [96, 96] and anchor_pixels to [48, 82]. Include size_exception note.'
          : sizeTier === '112x112'
            ? 'Force frame_size to [112, 112] and anchor_pixels to [56, 98]. Include size_exception note.'
            : sizeTier === '64x44'
              ? 'Force frame_size to [64, 44] and anchor_pixels to [32, 22] (projected ground diamond tile).'
              : 'Pick the ideal Guide 3 size: [64, 64] (anchor [32, 54]) for humanoids/items/weapons/rocks/small props; [64, 44] (anchor [32, 22]) for flat ground/water tiles; [96, 96] (anchor [48, 82]) for trees, winged creatures, gates, or houses; [112, 112] (anchor [56, 98]) for large bosses/buildings. Record size_exception whenever not 64x64.';

    const userMessage = [
      `User Asset Description: ${prompt}`,
      clarification ? `User Clarification (ANSWERED — do NOT ask another question): ${clarification}` : '',
      `Optional Animation Hints: ${states.join(', ')}`,
      sizeInstruction,
      `IMPORTANT: This tool creates ALL kinds of game world assets: characters, creatures, items, weapons, ground tiles, trees, rocks, water, gates, houses, buildings, and props.
- If User Clarification is EMPTY and the prompt leaves a genuinely important artistic or gameplay choice open (examples: "a purple tree" -> static prop or living creature / breeze sway?; "a stone gate" -> closed only or open/close animation?; "water" -> center tile or shoreline edge, calm or shimmering ripples?; "a sword" -> ground pickup or held weapon, glowing or plain?), put ONE short, friendly, focused question in missing_critical_question!
- If User Clarification is provided OR the prompt already specifies the role/behavior clearly, leave missing_critical_question as "" (empty string).
- Define 4-6 named 4-stop material ramps (light, mid, shade, dark hex colors) strictly matching the user prompt, plus 1-2 emissive accents if glowing/magic/water highlights fit.`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: `You are the Sprite Studio Design Brief Extractor following these rules strictly:\n\n${rules}`,
      input: userMessage,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: BRIEF_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response while generating the Design Brief.' });
    }
    const brief = JSON.parse(text);
    return res.json({ brief });
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

// Call 2: Python Script + Declarative 3D Rig Generator
app.post('/api/sprite/generate', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const stylePreset = String(req.body?.stylePreset ?? 'guide_3_canonical');
    const brief = req.body?.brief;
    const repairFeedback = String(req.body?.repairFeedback ?? '').trim();

    if (!brief || typeof brief !== 'object') {
      return res.status(400).json({ error: 'Missing approved Design Brief JSON.' });
    }

    const ai = getAiClient();
    const rules = getPresetRules(stylePreset);

    const frameW = Array.isArray(brief.frame_size) ? Number(brief.frame_size[0]) || 64 : 64;
    const frameH = Array.isArray(brief.frame_size) ? Number(brief.frame_size[1]) || 64 : 64;
    const anchorX = Array.isArray(brief.anchor_pixels) ? Number(brief.anchor_pixels[0]) || Math.round(frameW / 2) : Math.round(frameW / 2);
    const anchorY = Array.isArray(brief.anchor_pixels) ? Number(brief.anchor_pixels[1]) || frameH - 10 : frameH - 10;
    const assetName = String(brief.asset_name || 'custom_sprite')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || 'custom_sprite';

    const cat = String(brief.category || 'character');
    const states = Array.isArray(brief.states) ? brief.states.map(String) : ['idle'];
    const wantsAttack = states.includes('attack') && (cat === 'character' || cat === 'flying_creature' || cat === 'quadruped');
    const isFlying = cat === 'flying_creature' || states.includes('fly') || states.includes('glide');
    const isTileOrWater = cat === 'tile' || cat === 'water';
    const isTree = cat === 'tree';
    const isGate = cat === 'gate';
    const isHouse = cat === 'house' || cat === 'building';
    const isStaticProp = cat === 'rock' || cat === 'prop' || cat === 'item' || cat === 'weapon';

    const locomotionHint = isFlying
      ? 'Set locomotion to "wingbeat" and hover_z around 20-24.'
      : isTileOrWater
        ? cat === 'water'
          ? 'Set locomotion to "shimmer" (gentle animated water ripples).'
          : 'Set locomotion to "static".'
        : isTree
          ? 'Set locomotion to "sway" (gentle canopy breeze) unless the brief describes a living walking tree creature ("biped_walk").'
          : isGate
            ? 'Set locomotion to "gate_open" (closed -> opening -> open states).'
            : isHouse
              ? 'Set locomotion to "static" (or "shimmer" if lanterns/windows flicker).'
              : isStaticProp
                ? 'Set locomotion to "static" (or "hover_bob" if a floating pickup item).'
                : cat === 'quadruped'
                  ? 'Set locomotion to "quadruped_trot".'
                  : 'Set locomotion to "biped_walk" (or appropriate mode).';

    const categoryGuidance = isTileOrWater
      ? `TILE / WATER ASSET: Use a \`diamond_tile\` primitive centered at [0, 0, 0] with size [frameW*0.95, frameH*0.95, 2], plus layered rocks, shore lips, foam highlights, or shimmer ripples using motion "shimmer" and emissive: true for bright sparkles.`
      : isTree
        ? `TREE ASSET: Build twisted roots + sturdy tapering trunk capsules anchored cleanly at z=0, branching limbs, and 6-12 overlapping ellipsoid or cone foliage clusters (motion "sway") with crisp upper-left highlights. For a purple tree, use deep plum shade, violet mid, lilac highlight, and optional glowing spores/blossoms!`
        : isHouse
          ? `HOUSE / BUILDING ASSET: Build foundation box seated at z=0, masonry/timber walls, recessed doorway box, glowing window boxes, pitched roof built from stacked cones/boxes, chimney capsule, and subtle trim.`
          : isGate
            ? `GATE ASSET: Build two sturdy stone/iron pillar boxes flanking the entrance at x=±14, arched lintel/crest across the top, and two door leaves (motion "gate_door_l" and "gate_door_r") so open/closed animation swings cleanly!`
            : isStaticProp
              ? `PROP / ROCK / WEAPON / ITEM ASSET: Ground rocks/props cleanly at z=0 with crisp faceted boxes/ellipsoids/cones. For weapons/items, orient clearly so silhouette reads unmistakably at 1x zoom with crisp bevel highlights and optional emissive core.`
              : `CHARACTER / CREATURE ASSET: Compose 16-34 primitives with proper motion tags (leg_l, leg_r, arm_l, arm_r, weapon_r, weapon_l, wing_l, wing_r, head, tail, bob, hover_fx, fixed) for readable walk/fly/attack animation.`;

    const systemInstruction = `You are the Sprite Studio Asset Compiler. You convert an approved Design Brief JSON into BOTH:
1. A COMPLETE, SELF-CONTAINED, RUNNABLE Python 3 script named \`generate_${assetName}.py\` using ONLY standard library + numpy + Pillow (PIL).
   It MUST implement the repository's exact Z-buffer procedural pixel-art renderer architecture:
   - Constants: ASSET_NAME = "${assetName}", FRAME_W = ${frameW}, FRAME_H = ${frameH}, ANCHOR_X = ${anchorX}, ANCHOR_Y = ${anchorY}
   - DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"] with DIR_VECTORS
   - Projection: DEPTH_Y = ${stylePreset === 'cyberpunk_iso' ? '0.50' : '0.68'}, HEIGHT_Z = ${stylePreset === 'cyberpunk_iso' ? '0.90' : '0.85'}
   - Key light: LIGHT_DIR = normalize((-0.60, 0.28, 0.75))
   - OUTLINE = (17, 19, 28, 255) (#11131C), SHADOW_COL = (10, 12, 18, 102)
   - Stepped 4-stop ramps (quantize_ramp thresholds: >=0.56 light, >=0.14 mid, >=-0.28 shade, else dark)
   - ZBuffer class with local_to_world (L=(fy,-fx), F=(fx,fy)), normal_to_world, project, plot_world, draw_ellipsoid, draw_capsule, draw_box, draw_cone, draw_diamond_tile, draw_membrane_fan, to_outlined_image (depth crease pass skipping emissive pixels + 1px #11131C outer contour on body ONLY)
   - draw_ground_shadow(...) on a separate translucent layer without outline
   - Rich custom shaders matching the prompt (bark, foliage leaves, stone masonry, shingles, rippling water, metal armor, glowing runes/eyes/weapons)
   - Exports frames/*.png, ${assetName}_sheet.png, manifest.json, previews/contact_sheet_dark_2x.png, previews/contact_sheet_dark_1x.png, previews/direction_turntable_3x.png
   - Runs a bounding-box clipping audit across all frames printing bbox and clipped count!
   - IMPORTANT: Write clean, syntactically valid Python with NO placeholders, NO "# TODO", NO ellipses. Make sure the script runs directly via \`python3 generate_${assetName}.py\`.

2. A matching declarative 3D \`rig\` JSON object so the web app can immediately render the exact 3D procedural sprite in the browser across all 8 directions and animation frames using the SAME ZBuffer math!
   CRITICAL COORDINATE SYSTEM & SCALE FOR \`rig.primitives\`:
   - Ground contact plane is z = 0. Anchor (0, 0, 0) projects to (${anchorX}, ${anchorY}).
   - Local axes: +Y = forward, +X = left, +Z = UP.
   - Camera: sy = ANCHOR_Y + wy * DEPTH_Y - wz * HEIGHT_Z.
   - Cell budget: ${frameW}x${frameH} px (anchor [${anchorX}, ${anchorY}]). Vertical budget z = 0 to ${isTileOrWater ? 12 : Math.round(((anchorY - 6) / 0.85) * 0.90)}; horizontal spread within ±${Math.floor(frameW * 0.43)} px so nothing clips!
   - Available primitive kinds: \`ellipsoid\`, \`capsule\`, \`box\`, \`cone\` (uses center, radii [rx, ry, height], base at center.z - height/2 pointing +Z), \`diamond_tile\` (uses center, size [tileW, tileH, thickness]), \`membrane\`, \`glow\`.
   - ${categoryGuidance}
   - Remember: \`rig.palettes\` names MUST match every primitive's \`ramp\` string. Each ramp has 4 hex strings [light, mid, shade, dark]. Set \`emissive: true\` on glowing runes, eyes, fire, water sparkles, or magic effects.
   - ${locomotionHint}
   - Set has_attack to ${wantsAttack ? 'true' : 'false'}.

Style Rules:\n${rules}`;

    const userMessage = [
      `Original Prompt: ${prompt}`,
      `Approved Design Brief:\n${JSON.stringify(brief, null, 2)}`,
      repairFeedback ? `QA REPAIR FEEDBACK (fix these issues in both python_code and rig):\n${repairFeedback}` : '',
      'Output valid JSON matching the schema with both complete runnable python_code and detailed 3D rig primitives.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: systemInstruction,
      input: userMessage,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GENERATE_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response while compiling the sprite script.' });
    }
    const result = JSON.parse(text);
    // Ensure python_filename always ends in .py
    const pyName = String(result.python_filename || `generate_${assetName}.py`).replace(/[^a-zA-Z0-9_.-]/g, '_');
    result.python_filename = pyName.endsWith('.py') ? pyName : `${pyName}.py`;
    return res.json(result);
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

// Optional Step 5: Multimodal Vision QA Audit against ART_STYLE_GUIDE_3.md 8-point checklist
app.post('/api/sprite/qa', async (req, res) => {
  try {
    const imageBase64 = String(req.body?.imageBase64 ?? '').trim();
    const prompt = String(req.body?.prompt ?? '').trim();
    const brief = req.body?.brief;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Missing rendered preview image for QA audit.' });
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: `You are a strict pixel-art QA reviewer auditing a generated 8-direction sprite sheet preview against ART_STYLE_GUIDE_3.md's 8-point checklist:
1. Shared steep 3/4 view & consistent pixel grid
2. Ground anchors, footprints, and shadows sit on the same contact plane
3. Main silhouette and key equipment/features read clearly at gameplay size
4. Palette swatches and upper-left lighting agree across all parts
5. Directional rows (S, SW, W, NW, N, NE, E, SE) show distinct front vs back silhouettes
6. Consistent scale, 1px #11131C contour, and material values across frames
7. Transparent margins clean; no clipped limbs/weapons/wings at cell edges
8. Requested prompt identity clearly recognizable
Give honest, specific pass/warn/fail assessments and a concise repair_hint if anything needs adjusting.`,
      input: [
        {
          type: 'image',
          mime_type: 'image/png',
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Audit this rendered 8-direction sprite preview for prompt: "${prompt}"\nDesign Brief: ${JSON.stringify(brief ?? {})}`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: QA_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty Vision QA response.' });
    }
    return res.json({ qa: JSON.parse(text) });
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

// Multi-Color Variants Generator: produces N cohesive palettes + 1 single runnable Python file
app.post('/api/sprite/variants', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const brief = req.body?.brief;
    const rig = req.body?.rig;
    const requestedCount = Math.round(Number(req.body?.count));

    if (!brief || typeof brief !== 'object' || !rig || typeof rig !== 'object') {
      return res.status(400).json({ error: 'Missing sprite brief or rig data.' });
    }
    if (!Number.isFinite(requestedCount) || requestedCount < 2 || requestedCount > 8) {
      return res.status(400).json({ error: 'Variant count must be a number between 2 and 8.' });
    }

    const basePalettes: { name: string; colors: string[]; emissive?: boolean }[] = Array.isArray(rig.palettes)
      ? rig.palettes
      : [];
    if (basePalettes.length === 0) {
      return res.status(400).json({ error: 'This sprite has no color palettes defined to create variants from.' });
    }

    const assetName = sanitizeSlug(String(brief.asset_name || 'custom_sprite'), 'custom_sprite');
    const displayName = String(brief.display_name || assetName);
    const newCount = requestedCount - 1; // Variant 1 keeps the original palette so total == requestedCount

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: `You are a pixel-art palette director following ART_STYLE_GUIDE_3.md.
Your job is to design EXACTLY ${newCount} DISTINCT, cohesive, game-ready recolor variant palettes for an existing 3D procedural sprite so the exact same geometry can be rendered in ${requestedCount} total color variants (the original + your ${newCount} new variants).
Rules:
1. EVERY variant MUST include ALL of the exact same ramp \`name\` keys from the base palette (case-sensitive match, do not rename, omit, or add extra ramp names).
2. Every ramp MUST have exactly 4 valid #RRGGBB hex colors ordered [light, mid, shade, dark] with clear stepped value contrast for upper-left key lighting.
3. Preserve \`emissive: true\` on glowing ramps and keep emissive colors luminous and harmonious with that variant's theme.
4. Make every variant unmistakably distinct from the original AND from every other variant (e.g. for a purple tree: Emerald Canopy, Autumn Amber, Frost Cyan, Sakura Rose, Scorched Obsidian).
5. Keep natural material readability (e.g. bark/wood/metal should stay slightly desaturated compared to foliage/magic/glow highlights).
6. Output valid JSON matching the schema with short evocative names and lowercase_snake_case slugs.`,
      input: [
        `Asset: ${displayName} (${assetName})`,
        `Category: ${String(brief.category || 'prop')}`,
        prompt ? `Original Prompt: ${prompt}` : '',
        `Original Palette (Variant #1 — do NOT duplicate these hues):\n${JSON.stringify(basePalettes, null, 2)}`,
        `Generate EXACTLY ${newCount} new distinct color variants.`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: VARIANTS_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response while generating color variants.' });
    }
    const parsed = JSON.parse(text);
    const aiVariants: { name?: string; slug?: string; palettes?: { name: string; colors: string[]; emissive?: boolean }[] }[] =
      Array.isArray(parsed.variants) ? parsed.variants : [];

    const usedSlugs = new Set<string>(['original']);
    const normalizedVariants: {
      id: string;
      name: string;
      slug: string;
      palettes: { name: string; colors: string[]; emissive?: boolean }[];
    }[] = [
      {
        id: 'original',
        name: 'Original',
        slug: 'original',
        palettes: basePalettes.map((p) => ({
          name: p.name,
          colors: [...p.colors.slice(0, 4)],
          ...(p.emissive ? { emissive: true } : {}),
        })),
      },
    ];

    for (let i = 0; i < aiVariants.length && normalizedVariants.length < requestedCount; i++) {
      const v = aiVariants[i];
      const name = String(v.name || `Variant ${i + 2}`).trim().slice(0, 32);
      let slug = sanitizeSlug(v.slug || name, `variant_${i + 2}`);
      if (usedSlugs.has(slug)) {
        let suffix = 2;
        while (usedSlugs.has(`${slug}_${suffix}`)) suffix++;
        slug = `${slug}_${suffix}`;
      }
      usedSlugs.add(slug);

      const vMap = new Map<string, { name: string; colors: string[]; emissive?: boolean }>();
      for (const p of Array.isArray(v.palettes) ? v.palettes : []) {
        if (p?.name && Array.isArray(p.colors) && p.colors.length >= 4) {
          vMap.set(p.name.toLowerCase(), {
            name: p.name,
            colors: p.colors.slice(0, 4).map(String),
            ...(p.emissive ? { emissive: true } : {}),
          });
        }
      }

      // Ensure every ramp in basePalettes exists in this variant
      const mergedPalettes = basePalettes.map((bp) => {
        const hit = vMap.get(bp.name.toLowerCase());
        if (!hit) {
          return {
            name: bp.name,
            colors: [...bp.colors.slice(0, 4)],
            ...(bp.emissive ? { emissive: true } : {}),
          };
        }
        return {
          name: bp.name,
          colors: hit.colors,
          ...(bp.emissive || hit.emissive ? { emissive: true } : {}),
        };
      });

      normalizedVariants.push({
        id: slug,
        name,
        slug,
        palettes: mergedPalettes,
      });
    }

    if (normalizedVariants.length < 2) {
      return res.status(502).json({ error: 'Failed to generate valid color variants. Please try again.' });
    }

    const finalCount = normalizedVariants.length;
    const pythonFilename = `generate_${assetName}_${finalCount}_variants.py`;
    const pythonCode = buildVariantsPythonScript(assetName, displayName, brief, rig, normalizedVariants);

    return res.json({
      variantsPack: {
        count: finalCount,
        createdAt: new Date().toISOString(),
        pythonFilename,
        pythonCode,
        variants: normalizedVariants,
      },
    });
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sprite Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sprite Studio server:', err);
  process.exit(1);
});
