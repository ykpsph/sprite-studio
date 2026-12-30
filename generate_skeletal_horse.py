"""Generate 8-directional pixel-art flight sprite sheet for SKELETAL HORSE
("A majestic flying skeletal horse with wide, sweeping winged limbs, revealing vivid
green bloodied ribs beneath its taut black hide, soaring through misty skies with
haunting grace.")

Follows ART_STYLE_GUIDE_3.md (Canonical shared art direction):
- Fixed high 3/4 top-down gameplay view (~45-50 deg elevation, 0.68 ground depth ratio)
- Nonstandard large-creature cell size: 96x96 px (documented in manifest.json)
- Ground shadow anchor: (48, 82) with airborne horse hovering above its projected shadow
- 1 px dark outer contour (#11131C) on body/wings layer ONLY (not shadow or mist wisps)
- Upper-left screen key lighting, stepped grouped palette values (no AA/blur on body)
- 8 screen-space directions in row order: S, SW, W, NW, N, NE, E, SE
- Flight sheet (`skeletal_horse_sheet.png`): 7 cols x 8 rows (672x768 px)
  col 0 = idle majestic glide, cols 1-6 = 6-frame sweeping wingbeat flight cycle (9 FPS)
"""
import json
import math
import os
import numpy as np
from PIL import Image, ImageDraw

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSET_NAME = "skeletal_horse"

FRAME_W = 96
FRAME_H = 96
ANCHOR_X = 48
ANCHOR_Y = 82

DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"]
DIR_VECTORS = {
    "S":  (0.0, 1.0),
    "SW": (-math.sqrt(0.5), math.sqrt(0.5)),
    "W":  (-1.0, 0.0),
    "NW": (-math.sqrt(0.5), -math.sqrt(0.5)),
    "N":  (0.0, -1.0),
    "NE": (math.sqrt(0.5), -math.sqrt(0.5)),
    "E":  (1.0, 0.0),
    "SE": (math.sqrt(0.5), math.sqrt(0.5)),
}

FLY_FRAMES = 7  # 0 = idle glide, 1..6 = 6-frame wingbeat cycle
FLY_FPS = 9

# Projection settings (Guide 3: ~45-50 deg elevation, 0.65-0.70 ground foreshortening)
DEPTH_Y = 0.68
HEIGHT_Z = 0.85

# Upper-left-front key light
_lx, _ly, _lz = -0.60, 0.28, 0.75
_ll = math.sqrt(_lx * _lx + _ly * _ly + _lz * _lz)
LIGHT_DIR = (_lx / _ll, _ly / _ll, _lz / _ll)

# Guide 3 canonical contour & ground shadow
OUTLINE = (17, 19, 28, 255)      # #11131C
SHADOW_COL = (10, 12, 18, 102)   # #0A0C12 at ~40% opacity
CREASE_COL = (14, 16, 24)

# Stepped material ramps (light, mid, shade, dark)
# Taut black hide (slate-obsidian so highlights stay crisp against #11131C contour)
RAMP_HIDE = (
    (84, 94, 116),    # cool charcoal highlight #545E74
    (52, 58, 74),     # mid taut black hide   #343A4A
    (32, 36, 48),     # shade                 #202430
    (21, 24, 34),     # deep                  #151822
)
# Wing membrane (tattered smoky slate leather)
RAMP_MEMBRANE = (
    (70, 80, 102),    # light #465066
    (43, 49, 64),     # mid   #2B3140
    (29, 33, 45),     # shade #1D212D
    (20, 23, 32),     # dark  #141720
)
# Pale skeletal bone (skull, ribs, wing spars, slender leg bones)
RAMP_BONE = (
    (242, 238, 224),  # ivory highlight #F2EEE0
    (208, 202, 184),  # mid bone        #D0CAB8
    (150, 143, 128),  # shade           #968F80
    (98, 92, 84),     # dark            #625C54
)
# Vivid emerald-green blood / ichor staining the exposed ribs!
RAMP_GREEN_BLOOD = (
    (166, 255, 190),  # luminous core #A6FFBE
    (57, 255, 136),   # vivid green   #39FF88
    (28, 184, 94),    # mid emerald   #1CB85E
    (16, 102, 54),    # deep blood    #106636
)
# Smoky obsidian mane & tattered tail hair
RAMP_HAIR = (
    (72, 80, 98),
    (42, 46, 60),
    (26, 29, 40),
    (18, 20, 28),
)

GREEN_EYE_CORE = (196, 255, 214)
GREEN_EYE_RIM = (57, 255, 136)
SOCKET_DARK = (12, 26, 18)
HOOF_LIGHT = (92, 98, 114)
HOOF_DARK = (32, 36, 46)


def quantize_ramp(ramp, ndotl):
    if ndotl >= 0.56:
        return ramp[0]
    elif ndotl >= 0.14:
        return ramp[1]
    elif ndotl >= -0.28:
        return ramp[2]
    else:
        return ramp[3]


def normalize(v):
    m = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if m < 1e-6:
        return (0.0, 0.0, 1.0)
    return (v[0] / m, v[1] / m, v[2] / m)


def cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


class ZBuffer:
    def __init__(self, w, h):
        self.w = w
        self.h = h
        self.depth = np.full((h, w), -1e9, dtype=np.float32)
        self.rgb = np.zeros((h, w, 3), dtype=np.uint8)
        self.alpha = np.zeros((h, w), dtype=np.uint8)
        self.group = np.zeros((h, w), dtype=np.int16)
        self.is_emissive = np.zeros((h, w), dtype=bool)
        self.fx = 0.0
        self.fy = 1.0
        self.hover_z = 26.0
        self.body_pitch = 0.0

    def set_facing(self, fx, fy):
        self.fx = fx
        self.fy = fy

    def local_to_world(self, lx, ly, lz):
        # Optional subtle soaring body pitch around chest-center (0, 0, 0)
        if self.body_pitch != 0.0:
            cp, sp = math.cos(self.body_pitch), math.sin(self.body_pitch)
            ly, lz = ly * cp - lz * sp, ly * sp + lz * cp
        lz += self.hover_z
        # L = (fy, -fx), F = (fx, fy)
        wx = lx * self.fy + ly * self.fx
        wy = lx * (-self.fx) + ly * self.fy
        return wx, wy, lz

    def normal_to_world(self, nlx, nly, nlz):
        if self.body_pitch != 0.0:
            cp, sp = math.cos(self.body_pitch), math.sin(self.body_pitch)
            nly, nlz = nly * cp - nlz * sp, nly * sp + nlz * cp
        nwx = nlx * self.fy + nly * self.fx
        nwy = nlx * (-self.fx) + nly * self.fy
        nwz = nlz
        return normalize((nwx, nwy, nwz))

    def project(self, wx, wy, wz):
        sx = ANCHOR_X + wx
        sy = ANCHOR_Y + wy * DEPTH_Y - wz * HEIGHT_Z
        d = wy * HEIGHT_Z + wz * DEPTH_Y
        return sx, sy, d

    def plot_world(self, wx, wy, wz, col, group=1, emissive=False, bias=0.0):
        if col is None:
            return
        sx, sy, d = self.project(wx, wy, wz)
        d += bias
        ix = int(round(sx))
        iy = int(round(sy))
        if 0 <= ix < self.w and 0 <= iy < self.h:
            if d > self.depth[iy, ix]:
                self.depth[iy, ix] = d
                self.rgb[iy, ix] = col
                self.alpha[iy, ix] = 255
                self.group[iy, ix] = group
                self.is_emissive[iy, ix] = emissive

    def draw_ellipsoid(self, cx, cy, cz, rx, ry, rz, shader, group=1, bias=0.0, pitch=0.0, roll=0.0):
        cp, sp = math.cos(pitch), math.sin(pitch)
        cr, sr = math.cos(roll), math.sin(roll)
        max_r = max(rx, ry, rz)
        n_lat = max(12, int(max_r * 4.2))
        for i in range(n_lat + 1):
            phi = -math.pi * 0.5 + math.pi * (i / n_lat)
            cphi, sphi = math.cos(phi), math.sin(phi)
            n_lon = max(10, int(max(1.0, max_r * cphi) * 8.5))
            for j in range(n_lon):
                theta = 2.0 * math.pi * (j / n_lon)
                ux, uy, uz = cphi * math.cos(theta), cphi * math.sin(theta), sphi
                px, py, pz = ux * rx, uy * ry, uz * rz
                nx, ny, nz = ux / max(0.05, rx), uy / max(0.05, ry), uz / max(0.05, rz)
                if pitch != 0.0:
                    py, pz = py * cp - pz * sp, py * sp + pz * cp
                    ny, nz = ny * cp - nz * sp, ny * sp + nz * cp
                if roll != 0.0:
                    px, pz = px * cr - pz * sr, px * sr + pz * cr
                    nx, nz = nx * cr - nz * sr, nx * sr + nz * cr
                lx, ly, lz = cx + px, cy + py, cz + pz
                wx, wy, wz = self.local_to_world(lx, ly, lz)
                nwx, nwy, nwz = self.normal_to_world(nx, ny, nz)
                ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
                res = shader(px, py, pz, ux, uy, uz, lx, ly, lz, ndotl)
                if res is None:
                    continue
                if isinstance(res, tuple) and len(res) == 2 and isinstance(res[1], bool):
                    col, em = res
                else:
                    col, em = res, False
                self.plot_world(wx, wy, wz, col, group=group, emissive=em, bias=bias)

    def draw_capsule(self, p0, p1, r0, r1, shader, group=1, bias=0.0, caps=True):
        x0, y0, z0 = p0
        x1, y1, z1 = p1
        vx, vy, vz = x1 - x0, y1 - y0, z1 - z0
        seg_len = math.sqrt(vx * vx + vy * vy + vz * vz)
        if seg_len < 1e-4:
            self.draw_ellipsoid(x0, y0, z0, r0, r0, r0, shader, group=group, bias=bias)
            return
        ax, ay, az = vx / seg_len, vy / seg_len, vz / seg_len
        if abs(az) < 0.9:
            ux, uy, uz = -ay, ax, 0.0
        else:
            ux, uy, uz = 0.0, -az, ay
        ux, uy, uz = normalize((ux, uy, uz))
        bx, by, bz = cross((ax, ay, az), (ux, uy, uz))

        n_s = max(6, int(seg_len * 3.4))
        for si in range(n_s + 1):
            t = si / n_s
            cx, cy, cz = x0 + vx * t, y0 + vy * t, z0 + vz * t
            r = r0 + (r1 - r0) * t
            n_ang = max(10, int(r * 9.5))
            for ai in range(n_ang):
                ang = 2.0 * math.pi * (ai / n_ang)
                ca, sa = math.cos(ang), math.sin(ang)
                dx = (ux * ca + bx * sa) * r
                dy = (uy * ca + by * sa) * r
                dz = (uz * ca + bz * sa) * r
                lx, ly, lz = cx + dx, cy + dy, cz + dz
                nx, ny, nz = normalize((dx, dy, dz))
                wx, wy, wz = self.local_to_world(lx, ly, lz)
                nwx, nwy, nwz = self.normal_to_world(nx, ny, nz)
                ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
                res = shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl)
                if res is None:
                    continue
                if isinstance(res, tuple) and len(res) == 2 and isinstance(res[1], bool):
                    col, em = res
                else:
                    col, em = res, False
                self.plot_world(wx, wy, wz, col, group=group, emissive=em, bias=bias)

        if caps:
            for pt, rr, t_val in ((p0, r0, 0.0), (p1, r1, 1.0)):
                cap_sh = lambda px, py, pz, ux_, uy_, uz_, lx_, ly_, lz_, nd_, tv=t_val: shader(
                    tv, 0.0, px, py, pz, lx_, ly_, lz_, nd_
                )
                self.draw_ellipsoid(pt[0], pt[1], pt[2], rr, rr, rr, cap_sh, group=group, bias=bias - 0.05)

    def draw_membrane_fan(self, root, tip_a, tip_b, group=60, scallop=0.22, vein_green=False):
        """Render a taut scalloped skeletal wing membrane triangle between root and two wing digits."""
        e1 = (tip_a[0] - root[0], tip_a[1] - root[1], tip_a[2] - root[2])
        e2 = (tip_b[0] - root[0], tip_b[1] - root[1], tip_b[2] - root[2])
        nrm = normalize(cross(e1, e2))
        nwx, nwy, nwz = self.normal_to_world(nrm[0], nrm[1], nrm[2])
        # Two-sided shading: orient normal toward camera-side upper lighting
        ndotl = nwx * LIGHT_DIR[0] + nwy * LIGHT_DIR[1] + nwz * LIGHT_DIR[2]
        ndotl_used = abs(ndotl) * 0.72 + (0.18 if nwz >= 0 else -0.22)

        len_a = math.sqrt(sum(c * c for c in e1))
        len_b = math.sqrt(sum(c * c for c in e2))
        span_ab = math.sqrt(sum((tip_b[k] - tip_a[k]) ** 2 for k in range(3)))
        n_u = max(14, int(max(len_a, len_b) * 2.2))
        n_v = max(12, int(span_ab * 2.2))

        for iv in range(n_v + 1):
            v = iv / n_v
            # Scalloped concave bat-wing trailing edge between tip_a and tip_b
            edge_u_max = 1.0 - scallop * math.sin(v * math.pi)
            for iu in range(n_u + 1):
                u = (iu / n_u) * edge_u_max
                # Slight billow/arch along membrane
                arch = 1.15 * math.sin(u * math.pi) * math.sin(v * math.pi)
                lx = root[0] + (1.0 - v) * e1[0] * u + v * e2[0] * u
                ly = root[1] + (1.0 - v) * e1[1] * u + v * e2[1] * u
                lz = root[2] + (1.0 - v) * e1[2] * u + v * e2[2] * u + arch

                # Subtle dark rib tension crease near outer edge + green ichor veins near root
                shade_mod = -0.18 if (v < 0.08 or v > 0.92 or u > edge_u_max - 0.1) else 0.0
                if vein_green and u < 0.32 and math.sin(v * 9.0 + u * 5.0) > 0.72:
                    col = RAMP_GREEN_BLOOD[3] if u > 0.16 else RAMP_GREEN_BLOOD[2]
                else:
                    col = quantize_ramp(RAMP_MEMBRANE, ndotl_used + shade_mod)

                wx, wy, wz = self.local_to_world(lx, ly, lz)
                self.plot_world(wx, wy, wz, col, group=group, emissive=False, bias=-0.05)

    def to_outlined_image(self):
        h, w = self.h, self.w
        out = np.zeros((h, w, 4), dtype=np.uint8)
        out[:, :, :3] = self.rgb
        out[:, :, 3] = self.alpha

        # Subtle internal dark separation crease between overlapping body groups
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                if self.alpha[y, x] == 0 or self.is_emissive[y, x]:
                    continue
                my_d = self.depth[y, x]
                my_g = self.group[y, x]
                for nx, ny in ((x + 1, y), (x, y + 1)):
                    if self.alpha[ny, nx] > 0 and self.group[ny, nx] != my_g:
                        if my_d - self.depth[ny, nx] > 4.6:
                            r, g, b = int(out[y, x, 0]), int(out[y, x, 1]), int(out[y, x, 2])
                            out[y, x, 0] = int(r * 0.45 + CREASE_COL[0] * 0.55)
                            out[y, x, 1] = int(g * 0.45 + CREASE_COL[1] * 0.55)
                            out[y, x, 2] = int(b * 0.45 + CREASE_COL[2] * 0.55)
                            break

        # Crisp 1 px #11131C outer contour around body/wings ONLY
        final = out.copy()
        for y in range(h):
            for x in range(w):
                if self.alpha[y, x] == 0:
                    for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                        if 0 <= nx < w and 0 <= ny < h and self.alpha[ny, nx] > 0:
                            final[y, x] = OUTLINE
                            break
        return Image.fromarray(final, "RGBA")


def draw_ground_shadow(cx, cy, rx, ry):
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    for y in range(max(0, int(cy - ry - 1)), min(FRAME_H, int(cy + ry + 2))):
        for x in range(max(0, int(cx - rx - 1)), min(FRAME_W, int(cx + rx + 2))):
            dx = (x - cx) / max(0.5, rx)
            dy = (y - cy) / max(0.5, ry)
            if dx * dx + dy * dy <= 1.0:
                img.putpixel((x, y), SHADOW_COL)
    return img


def draw_mist_wisps(fx, fy, hover_z, tip_r, tip_l, tail_tip, phase):
    """Graceful translucent sky-mist wisps trailing directly from actual wingtips & tail (NO outline)."""
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    L_x, L_y = fy, -fx

    def plot_mist(lx, ly, lz, alpha, tint_green=False):
        wx = lx * L_x + ly * fx
        wy = lx * L_y + ly * fy
        sx = int(round(ANCHOR_X + wx))
        sy = int(round(ANCHOR_Y + wy * DEPTH_Y - (lz + hover_z) * HEIGHT_Z))
        col = (146, 232, 188, alpha) if tint_green else (190, 218, 226, alpha)
        for ox, oy in ((0, 0), (1, 0), (0, 1)):
            px, py = sx + ox, sy + oy
            if 0 <= px < FRAME_W and 0 <= py < FRAME_H:
                old = img.getpixel((px, py))
                if alpha > old[3]:
                    img.putpixel((px, py), col)

    # Trailing smoky mist streaks anchored cleanly to BOTH real wingtips
    for sgn, tp in ((-1.0, tip_r), (1.0, tip_l)):
        for i in range(9):
            u = i / 8.0
            lx = tp[0] + sgn * u * 2.2 + math.sin(phase + u * 3.5) * 0.8
            ly = tp[1] - u * 7.5
            lz = tp[2] - u * 1.2 + math.cos(phase + u * 4.0) * 0.9
            plot_mist(lx, ly, lz, int(56 * (1.0 - u)), tint_green=(i < 2))

    # Soft misty ribbon trailing directly behind tail tip
    for i in range(8):
        u = i / 7.0
        plot_mist(tail_tip[0] + math.sin(phase + u * 4.0) * 1.2, tail_tip[1] - u * 7.0,
                  tail_tip[2] + u * 0.6, int(48 * (1.0 - u)))

    # Delicate drifting sky mist wisp far below the horse for altitude depth
    for i in range(11):
        u = i / 10.0
        mx = -12.0 + u * 24.0
        my = -6.0 + math.sin(phase + u * 4.5) * 2.0
        plot_mist(mx, my, -hover_z + 3.5, int(34 * math.sin(u * math.pi)))

    return img


def render_wing(zb, side, flap_angle, wrist_lag, group_base):
    """Build one sweeping skeletal wing mounted HIGH on the withers so green bloodied ribs stay unobstructed."""
    sh = (side * 4.4, 3.2, 6.2)

    cf, sf = math.cos(flap_angle), math.sin(flap_angle)
    elbow = (
        side * (13.4 + 2.0 * cf),
        1.2 - 1.0 * sf,
        8.6 + 8.5 * sf,
    )
    wf = flap_angle + wrist_lag
    cw, sw = math.cos(wf), math.sin(wf)
    wrist = (
        side * (24.2 + 2.8 * cw),
        3.4 + 1.2 * cw,
        11.2 + 12.8 * sw,
    )

    tf = flap_angle + wrist_lag * 1.5
    ct, st = math.cos(tf), math.sin(tf)
    tip_primary = (
        side * (35.5 + 3.0 * ct),
        -2.2 - 1.2 * st,
        11.6 + 17.5 * st,
    )
    tip_mid1 = (
        side * (31.0 + 2.0 * ct),
        -10.6,
        9.4 + 14.2 * st,
    )
    tip_mid2 = (
        side * (23.6 + 1.2 * ct),
        -14.0,
        7.4 + 10.2 * st,
    )
    tip_inner = (
        side * 14.0,
        -12.6,
        5.8 + 6.2 * st,
    )
    flank_attach = (side * 4.2, -5.8, 4.8)

    # Taut scalloped dark membranes stretched cleanly between bone digits
    zb.draw_membrane_fan(wrist, tip_primary, tip_mid1, group=group_base + 1, scallop=0.22, vein_green=True)
    zb.draw_membrane_fan(wrist, tip_mid1, tip_mid2, group=group_base + 1, scallop=0.25, vein_green=True)
    zb.draw_membrane_fan(elbow, wrist, tip_mid2, group=group_base + 1, scallop=0.18, vein_green=True)
    zb.draw_membrane_fan(elbow, tip_mid2, tip_inner, group=group_base + 1, scallop=0.24, vein_green=True)
    zb.draw_membrane_fan(sh, elbow, tip_inner, group=group_base + 1, scallop=0.16, vein_green=False)
    zb.draw_membrane_fan(sh, tip_inner, flank_attach, group=group_base + 1, scallop=0.20, vein_green=False)

    def arm_bone_shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        if t < 0.24 and math.sin(ang * 3.0) > 0.15:
            return quantize_ramp(RAMP_GREEN_BLOOD, ndotl + 0.1)
        return quantize_ramp(RAMP_BONE, ndotl + 0.12)

    def digit_bone_shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        return quantize_ramp(RAMP_BONE, ndotl + 0.08)

    zb.draw_capsule(sh, elbow, 1.85, 1.45, arm_bone_shader, group=group_base, bias=0.18)
    zb.draw_capsule(elbow, wrist, 1.45, 1.25, digit_bone_shader, group=group_base, bias=0.18)
    spur = (wrist[0] + side * 1.4, wrist[1] + 3.2, wrist[2] + 2.2)
    zb.draw_capsule(wrist, spur, 0.85, 0.35, digit_bone_shader, group=group_base, bias=0.22)

    for tip in (tip_primary, tip_mid1, tip_mid2, tip_inner):
        zb.draw_capsule(wrist if tip != tip_inner else elbow, tip, 0.95, 0.38,
                        digit_bone_shader, group=group_base, bias=0.16)
    return tip_primary


def render_pose(direction_name, frame_idx):
    fx, fy = DIR_VECTORS[direction_name]
    zb = ZBuffer(FRAME_W, FRAME_H)
    zb.set_facing(fx, fy)

    if frame_idx == 0:
        # Majestic gliding idle pose: sweeping wide wings arched proudly HIGH above ribs!
        phase = 0.0
        flap_angle = 0.38
        wrist_lag = 0.16
        hover_z = 24.5
        body_pitch = 0.12
        leg_tuck = 0.0
        tail_wave = 0.0
        shadow_scale = 1.0
    else:
        # 6-frame graceful sweeping wingbeat cycle
        phase = ((frame_idx - 1) / 6.0) * 2.0 * math.pi
        flap_angle = 0.22 + 0.48 * math.sin(phase)
        wrist_lag = -0.32 * math.cos(phase)
        hover_z = 24.5 - 2.4 * math.sin(phase - 0.55)
        body_pitch = 0.10 + 0.07 * math.cos(phase)
        leg_tuck = 0.85 * math.sin(phase - 0.4)
        tail_wave = math.sin(phase - 0.9) * 2.4
        shadow_scale = 1.0 - 0.10 * math.sin(phase - 0.55)

    zb.hover_z = hover_z
    zb.body_pitch = body_pitch

    # Separate ground contact shadow on anchor plane (48, 82)
    shadow = draw_ground_shadow(ANCHOR_X, ANCHOR_Y, 21.0 * shadow_scale, 9.2 * shadow_scale)

    # ---------- 1. BARREL TORSO: TAUT BLACK HIDE + VIVID GREEN BLOODIED RIBS ----------
    def torso_shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        # Prominent exposed vivid-green bloodied ribcage on BOTH flanks!
        in_flank_zone = (0.14 < t < 0.74) and abs(dx) > 2.6 and (-3.8 < dz < 2.8)
        if in_flank_zone:
            rib_wave = math.sin(ly * 1.95)
            if rib_wave > 0.30:
                if dz < -1.4 or (rib_wave < 0.52 and math.sin(ly * 1.2 + dz * 1.5) > 0.05):
                    return (quantize_ramp(RAMP_GREEN_BLOOD, ndotl + 0.2), True)
                return quantize_ramp(RAMP_BONE, ndotl + 0.18)
            # Rich glistening vivid emerald-green blood between the ribs!
            if math.sin(ly * 1.3 + dz * 1.7) > -0.15:
                return (quantize_ramp(RAMP_GREEN_BLOOD, ndotl + 0.15), True)
            return RAMP_GREEN_BLOOD[3]

        # Subtle pale vertebra bumps along top spine ridge
        if dz > 4.2 and abs(dx) < 1.3 and (int(round(ly * 0.7)) % 2 == 0) and 0.15 < t < 0.85:
            return quantize_ramp(RAMP_BONE, ndotl)

        # Haunting green blood rim pooling along lower edge of flank cavity
        if (0.14 < t < 0.76) and abs(dx) > 2.4 and (-4.6 < dz <= -3.5):
            return (RAMP_GREEN_BLOOD[1], True) if math.sin(ly * 2.1) > 0.2 else RAMP_GREEN_BLOOD[2]

        return quantize_ramp(RAMP_HIDE, ndotl)

    # Muscular chest/ribcage capsule + haunch/rump
    zb.draw_capsule((0.0, -10.5, 0.4), (0.0, 8.2, 1.4), 5.6, 6.2, torso_shader, group=20)
    # Taut black hide chest front & muscular rump
    zb.draw_ellipsoid(0.0, 8.0, 1.4, 5.8, 5.2, 5.8,
                      lambda px, py, pz, ux, uy, uz, lx, ly, lz, nd: quantize_ramp(RAMP_HIDE, nd),
                      group=20)
    zb.draw_ellipsoid(0.0, -10.8, 0.8, 5.6, 5.8, 5.6,
                      lambda px, py, pz, ux, uy, uz, lx, ly, lz, nd: quantize_ramp(RAMP_HIDE, nd),
                      group=20)

    # Subtle glistening green blood droplets hanging beneath the bloodied ribs!
    for sgn in (-1.0, 1.0):
        for di, (dy_off, dlen, sp) in enumerate([(-2.2, 3.2, 0.0), (1.0, 4.1, 0.35), (3.8, 2.5, 0.7)]):
            drop_t = (((frame_idx - 1) / 6.0 if frame_idx > 0 else 0.0) + sp) % 1.0
            wx, wy, wz = zb.local_to_world(sgn * 5.0, dy_off, -4.4 - dlen * drop_t)
            col = RAMP_GREEN_BLOOD[0] if di == 1 else RAMP_GREEN_BLOOD[1]
            zb.plot_world(wx, wy, wz, col, group=22, emissive=True, bias=0.45)

    # ---------- 2. GRACEFUL ARCHED NECK, FLOWING MANE & SKULL HEAD ----------
    def neck_shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        # Hint of dark-green blood sheen near chest base
        if t < 0.25 and dz < -1.0 and abs(dx) > 1.5:
            return RAMP_GREEN_BLOOD[3]
        return quantize_ramp(RAMP_HIDE, ndotl)

    neck_base = (0.0, 8.2, 3.6)
    neck_mid = (0.0, 12.6, 10.6)
    neck_top = (0.0, 15.6, 15.8)
    zb.draw_capsule(neck_base, neck_mid, 4.6, 3.6, neck_shader, group=30)
    zb.draw_capsule(neck_mid, neck_top, 3.6, 2.9, neck_shader, group=30)

    # Windswept tattered black mane ribbons flowing back off the proud arched neck
    for mi, (y0, z0, len_y, dz_off, rad) in enumerate([
        (7.2, 6.2, -6.5, 1.0, 1.45),
        (10.2, 10.6, -7.8, 1.2, 1.35),
        (12.8, 14.5, -8.5, 0.8, 1.25),
        (14.6, 17.6, -6.8, 1.5, 1.15),
    ]):
        w_off = tail_wave * (0.28 + mi * 0.12)
        zb.draw_capsule((0.0, y0, z0), (w_off, y0 + len_y, z0 + dz_off),
                        rad, 0.48,
                        lambda t, ang, dx, dy, dz, lx, ly, lz, nd: quantize_ramp(RAMP_HAIR, nd),
                        group=31, bias=-0.02)

    # Sculpted haunting equine SKULL head!
    def cranium_shader(px, py, pz, ux, uy, uz, lx, ly, lz, ndotl):
        # Haunting glowing vivid green eye sockets on BOTH sides of skull!
        if abs(px) > 1.5 and 0.1 < py < 2.2 and -0.4 < pz < 1.8:
            if abs(px) > 2.2 and 0.6 < py < 1.7 and 0.2 < pz < 1.2:
                return (GREEN_EYE_CORE, True)
            return (GREEN_EYE_RIM, True)
        if abs(px) > 1.9 and 0.0 < py < 2.4 and -0.8 < pz < 2.0:
            return SOCKET_DARK
        return quantize_ramp(RAMP_BONE, ndotl + 0.12)

    def snout_shader(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        # Dark nasal cavity near tip & tooth-grin ridge along underside
        if t > 0.72 and dz > 0.0 and abs(dx) > 0.4:
            return SOCKET_DARK
        if t > 0.35 and dz < -1.05 and int(round(ly * 1.4)) % 2 == 0:
            return SOCKET_DARK
        return quantize_ramp(RAMP_BONE, ndotl + 0.12)

    head_back = (0.0, 15.8, 16.4)
    snout_tip = (0.0, 23.8, 12.6)
    zb.draw_ellipsoid(head_back[0], head_back[1], head_back[2], 3.1, 3.6, 3.1, cranium_shader, group=40, bias=0.1)
    zb.draw_capsule(head_back, snout_tip, 2.55, 1.55, snout_shader, group=40, bias=0.1)

    # Pointed swept-back ears
    for sgn in (-1.0, 1.0):
        zb.draw_capsule((sgn * 1.7, 14.8, 18.4), (sgn * 2.4, 12.4, 21.8), 1.0, 0.35,
                        lambda t, ang, dx, dy, dz, lx, ly, lz, nd: quantize_ramp(RAMP_HIDE, nd),
                        group=41)

    # ---------- 3. FOUR GRACEFUL SKELETAL LEGS (tucked/soaring in flight!) ----------
    def leg_bone_sh(t, ang, dx, dy, dz, lx, ly, lz, ndotl):
        return quantize_ramp(RAMP_BONE, ndotl + 0.10)

    def hoof_sh(px, py, pz, ux, uy, uz, lx, ly, lz, ndotl):
        return HOOF_LIGHT if ndotl > 0.15 else HOOF_DARK

    for sgn in (-1.0, 1.0):
        # Front soaring skeletal legs (taut black upper shoulder -> pale slender bone cannon -> tucked hoof)
        f_sh = (sgn * 4.4, 7.6, -1.0)
        f_kn = (sgn * 4.6, 9.2 + leg_tuck * 0.5, -7.8)
        f_ho = (sgn * 4.5, 4.4 + leg_tuck * 0.9, -12.6)
        zb.draw_capsule(f_sh, f_kn, 2.2, 1.35,
                        lambda t, ang, dx, dy, dz, lx, ly, lz, nd: quantize_ramp(RAMP_HIDE, nd) if t < 0.45 else quantize_ramp(RAMP_BONE, nd + 0.1),
                        group=10 if sgn < 0 else 11)
        zb.draw_capsule(f_kn, f_ho, 1.15, 0.85, leg_bone_sh, group=10 if sgn < 0 else 11)
        zb.draw_ellipsoid(f_ho[0], f_ho[1], f_ho[2] - 0.5, 1.15, 1.35, 1.05, hoof_sh, group=10 if sgn < 0 else 11)

        # Hind trailing skeletal legs (strong black haunch -> angled hock -> trailing bone leg -> hoof)
        h_hip = (sgn * 4.3, -10.5, -0.5)
        h_hk = (sgn * 4.5, -15.2 - leg_tuck * 0.4, -6.8)
        h_ho = (sgn * 4.2, -21.5 - leg_tuck * 0.8, -10.6)
        zb.draw_capsule(h_hip, h_hk, 2.6, 1.45,
                        lambda t, ang, dx, dy, dz, lx, ly, lz, nd: quantize_ramp(RAMP_HIDE, nd) if t < 0.5 else quantize_ramp(RAMP_BONE, nd + 0.1),
                        group=12 if sgn < 0 else 13)
        zb.draw_capsule(h_hk, h_ho, 1.2, 0.85, leg_bone_sh, group=12 if sgn < 0 else 13)
        zb.draw_ellipsoid(h_ho[0], h_ho[1], h_ho[2] - 0.4, 1.15, 1.4, 1.0, hoof_sh, group=12 if sgn < 0 else 13)

    # ---------- 4. FLOWING TATTERED TAIL ----------
    tail_main_tip = (tail_wave, -29.5, -0.8 + tail_wave * 0.3)
    for ti, (dx_end, dy_end, dz_end, rad0) in enumerate([
        (0.0, -29.5, -0.8, 1.85),
        (-2.4, -26.5, -3.2, 1.3),
        (2.4, -26.5, -3.2, 1.3),
    ]):
        t_root = (0.0, -14.2, 3.4)
        t_mid = (tail_wave * 0.45, -21.2, 1.6 + ti * -0.5)
        t_tip = (dx_end + tail_wave, dy_end, dz_end + tail_wave * 0.3)
        sh_hair = lambda t, ang, dx, dy, dz, lx, ly, lz, nd: quantize_ramp(RAMP_HAIR, nd)
        zb.draw_capsule(t_root, t_mid, rad0, rad0 * 0.72, sh_hair, group=32)
        zb.draw_capsule(t_mid, t_tip, rad0 * 0.72, 0.42, sh_hair, group=32)

    # ---------- 5. WIDE SWEEPING SKELETAL WINGS ----------
    tip_r = render_wing(zb, -1.0, flap_angle, wrist_lag, group_base=60)
    tip_l = render_wing(zb, 1.0, flap_angle, wrist_lag, group_base=70)

    # Composite layers: ground shadow -> translucent trailing mist -> crisp outlined horse & wings
    body_img = zb.to_outlined_image()
    mist = draw_mist_wisps(fx, fy, hover_z, tip_r, tip_l, tail_main_tip, phase)
    combined = Image.alpha_composite(shadow, mist)
    combined = Image.alpha_composite(combined, body_img)
    return combined


def make_contact_sheet(sheets_frames, title, scale=2, bg=(18, 24, 34, 255), grid_col=(44, 54, 70, 255)):
    rows = len(DIRECTIONS)
    cw, ch = FRAME_W * scale, FRAME_H * scale
    pad_l, pad_t, pad_r, pad_b = 52, 36, 16, 16
    img = Image.new("RGBA", (pad_l + FLY_FRAMES * cw + pad_r, pad_t + rows * ch + pad_b), bg)
    draw = ImageDraw.Draw(img)
    draw.text((12, 10), title, fill=(196, 255, 214, 255))
    col_names = ["glide"] + [f"fly_{i:02d}" for i in range(1, FLY_FRAMES)]
    for ci, cname in enumerate(col_names):
        draw.text((pad_l + ci * cw + 8, 22), cname, fill=(150, 170, 190, 255))
    for ri, dname in enumerate(DIRECTIONS):
        y0 = pad_t + ri * ch
        draw.text((12, y0 + ch // 2 - 6), dname, fill=(57, 255, 136, 255))
        for ci in range(FLY_FRAMES):
            x0 = pad_l + ci * cw
            draw.rectangle([x0, y0, x0 + cw - 1, y0 + ch - 1], outline=grid_col)
            fr = sheets_frames[(dname, ci)]
            if scale != 1:
                fr = fr.resize((cw, ch), Image.NEAREST)
            img.alpha_composite(fr, (x0, y0))
    return img


def make_direction_turntable(all_frames, scale=3):
    n = len(DIRECTIONS)
    cw, ch = FRAME_W * scale, FRAME_H * scale
    w = 24 + n * cw
    lh = FRAME_H * 2
    h = 44 + ch + 22 + lh + 24
    img = Image.new("RGBA", (w, h), (18, 24, 34, 255))
    draw = ImageDraw.Draw(img)
    draw.text((12, 10), "SKELETAL HORSE - 8-Dir Soaring Idle (3x misty dark) + Light Bg & Scale vs Half-Zombie (2x)",
              fill=(196, 255, 214, 255))

    for i, dname in enumerate(DIRECTIONS):
        x0 = 12 + i * cw
        draw.text((x0 + cw // 2 - 6, 28), dname, fill=(196, 206, 224, 255))
        draw.rectangle([x0, 44, x0 + cw - 1, 44 + ch - 1], outline=(50, 62, 78, 255))
        fr = all_frames[(dname, 0)].resize((cw, ch), Image.NEAREST)
        img.alpha_composite(fr, (x0, 44))
        if i == 0:
            ax, ay = x0 + ANCHOR_X * scale, 44 + ANCHOR_Y * scale
            draw.line([(ax - 8, ay), (ax + 8, ay)], fill=(57, 255, 136, 170))
            draw.line([(ax, ay - 8), (ax, ay + 8)], fill=(57, 255, 136, 170))

    # Misty sky light background row (2x)
    ly0 = 44 + ch + 22
    lw = FRAME_W * 2
    draw.rectangle([12, ly0, 12 + n * lw, ly0 + lh], fill=(176, 194, 204, 255))
    for i, dname in enumerate(DIRECTIONS):
        fr2 = all_frames[(dname, 0)].resize((lw, lh), Image.NEAREST)
        img.alpha_composite(fr2, (12 + i * lw, ly0))

    # Scale check beside 64x64 humanoid Half-Zombie aligned on shared ground line
    hz_path = os.path.join(os.path.dirname(OUT_DIR), "MY_CHARACTER_HALF_HUMAN_HALF_ZOMBIE",
                           "frames", "half_human_half_zombie_S_idle.png")
    if os.path.exists(hz_path):
        sx0 = 12 + n * lw + 28
        draw.text((sx0, ly0 - 15), "Scale check (2x, shared ground shadow line):", fill=(196, 206, 224, 255))
        draw.rectangle([sx0, ly0, sx0 + lw * 2 + 16, ly0 + lh], fill=(24, 30, 42, 255), outline=(64, 78, 96, 255))
        hz = Image.open(hz_path).convert("RGBA").resize((64 * 2, 64 * 2), Image.NEAREST)
        gy = ly0 + ANCHOR_Y * 2
        img.alpha_composite(hz, (sx0 + 16, gy - 54 * 2))
        img.alpha_composite(all_frames[("SW", 0)].resize((lw, lh), Image.NEAREST), (sx0 + 130, ly0))
        draw.line([(sx0, gy), (sx0 + lw * 2 + 16, gy)], fill=(57, 255, 136, 120))

    return img


def main():
    frames_dir = os.path.join(OUT_DIR, "frames")
    previews_dir = os.path.join(OUT_DIR, "previews")
    os.makedirs(frames_dir, exist_ok=True)
    os.makedirs(previews_dir, exist_ok=True)

    sheet = Image.new("RGBA", (FRAME_W * FLY_FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    all_frames = {}
    assets_meta = []

    for ri, dname in enumerate(DIRECTIONS):
        for ci in range(FLY_FRAMES):
            im = render_pose(dname, ci)
            all_frames[(dname, ci)] = im
            anim_name = "idle" if ci == 0 else "fly"
            stem = f"{ASSET_NAME}_{dname}_idle" if ci == 0 else f"{ASSET_NAME}_{dname}_fly_{ci:02d}"
            rel = f"frames/{stem}.png"
            im.save(os.path.join(OUT_DIR, rel))
            sx, sy = ci * FRAME_W, ri * FRAME_H
            sheet.paste(im, (sx, sy))
            assets_meta.append({
                "name": stem,
                "direction": dname,
                "animation": anim_name,
                "frame_index": ci,
                "file": rel,
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet_rect": [sx, sy, FRAME_W, FRAME_H],
            })

    sheet_name = f"{ASSET_NAME}_sheet.png"
    sheet.save(os.path.join(OUT_DIR, sheet_name))

    manifest = {
        "character": "Flying Skeletal Horse",
        "asset": ASSET_NAME,
        "version": "1.0",
        "style_guide": "ART_STYLE_GUIDE_3.md",
        "projection": "High 3/4 top-down (~45-50 deg elevation, 0.68 ground depth foreshortening)",
        "size_exception": "Uses 96x96 px large-creature cells (anchor [48, 82]) per ART_STYLE_GUIDE_3.md Section 4 to accommodate sweeping wingspan without cropping.",
        "sheet": sheet_name,
        "sheet_size": [FRAME_W * FLY_FRAMES, FRAME_H * len(DIRECTIONS)],
        "frame_size": [FRAME_W, FRAME_H],
        "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
        "directions": DIRECTIONS,
        "frames_per_direction": FLY_FRAMES,
        "fly_fps": FLY_FPS,
        "palette": {
            "outline": "#11131C",
            "shadow": "#0A0C12 @ 40% alpha",
            "hide_mid": "#343A4A",
            "membrane_mid": "#2B3140",
            "bone_mid": "#D0CAB8",
            "green_blood_bright": "#39FF88",
            "green_blood_core": "#A6FFBE",
        },
        "notes": [
            "Flying creature: hovers above projected ground contact shadow at anchor (48, 82); shadow scales gently with wingbeat bob.",
            "Mist wisps and ground shadow are rendered on separate translucent layers without the 1px #11131C contour.",
        ],
        "assets": assets_meta,
    }
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    make_contact_sheet(all_frames, "SKELETAL HORSE - 8-Dir 3/4 Top-Down Soaring Flight (2x)", scale=2).save(
        os.path.join(previews_dir, "contact_sheet_dark_2x.png"))
    make_contact_sheet(all_frames, "SKELETAL HORSE - Native 1x Check", scale=1).save(
        os.path.join(previews_dir, "contact_sheet_dark_1x.png"))
    make_direction_turntable(all_frames, scale=3).save(
        os.path.join(previews_dir, "direction_turntable_3x.png"))

    # Margin / clipping audit on opaque body pixels (alpha > 180)
    min_x, min_y, max_x, max_y = FRAME_W, FRAME_H, -1, -1
    clipped = []
    for (dname, ci), im in all_frames.items():
        arr = np.array(im)
        ys, xs = np.where(arr[:, :, 3] > 180)
        if len(xs) == 0:
            continue
        bx0, bx1, by0, by1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
        min_x, min_y = min(min_x, bx0), min(min_y, by0)
        max_x, max_y = max(max_x, bx1), max(max_y, by1)
        if bx0 == 0 or by0 == 0 or bx1 == FRAME_W - 1 or by1 == FRAME_H - 1:
            clipped.append((dname, ci, (bx0, by0, bx1, by1)))
    print(f"Saved {len(assets_meta)} frames + {sheet_name} ({sheet.size[0]}x{sheet.size[1]})")
    print(f"Body bbox across all frames: x=[{min_x}..{max_x}], y=[{min_y}..{max_y}], clipped: {len(clipped)} {clipped[:6]}")


if __name__ == "__main__":
    main()
