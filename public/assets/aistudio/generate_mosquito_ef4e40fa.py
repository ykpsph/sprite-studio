"""Generate 8-directional pixel-art cyberpunk sprite sheets for MOSQUITO
(half-human, half-mosquito flying creature with fireball animations).

Matches the Jemma & Cyberpunk City 128x64 Isometric Asset Style Guide:
- 64x64 frame size, 1px dark outline (#11131C), crisp nearest-neighbor shading
- Ground anchor: (32, 57)
- 8 screen-space directions: S, SW, W, NW, N, NE, E, SE
- Base sheet (`mosquito_sheet.png`): 7 cols x 8 rows (Frame 0 = Hover Idle, Frames 1..6 = Flight)
- Attack sheet (`mosquito_attack_sheet.png`): 6 cols x 8 rows (Frames 0..5 = Fireball Cast)
- Projectile sheet (`fireball_sheet.png`): 8 cols x 8 rows of 32x32 frames (4 flight + 4 burst)
"""
import json
import math
import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.dirname(os.path.abspath(__file__))

FRAME_W = 64
FRAME_H = 64
ANCHOR_X = 32
ANCHOR_Y = 57
PROJ_SIZE = 32
DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"]
WALK_FRAMES = 7    # 0 = idle, 1..6 = flight
ATTACK_FRAMES = 6  # 0..5 = fireball cast
PROJ_FRAMES = 8    # 0..3 = fireball flight, 4..7 = fireball burst

# Official Palette (from ART_STYLE_GUIDE.md) + Fireball accents
OUTLINE = (17, 19, 28, 255)
SHADOW = (10, 12, 18, 100)

ARMOR_DARK = (28, 31, 44, 255)
ARMOR_MID = (45, 50, 70, 255)
ARMOR_LIGHT = (68, 76, 104, 255)
CHITIN_DARK = (24, 22, 34, 255)
CHITIN_LIGHT = (52, 48, 74, 255)
METAL_EDGE = (78, 86, 112, 255)

SKIN = (224, 168, 132, 255)
SKIN_SHADE = (176, 122, 92, 255)

# Wings (crisp pixel membrane + veins)
WING_MEMB = (105, 140, 170, 195)
WING_HIGH = (180, 255, 255, 220)
WING_VEIN = (68, 76, 104, 255)

# Emissive Neon & Fireball
MAGENTA = (255, 45, 138, 255)
MAGENTA_D = (170, 24, 92, 255)
CYAN = (32, 242, 255, 255)
AMBER = (255, 184, 56, 255)
FIRE_ORANGE = (255, 105, 32, 255)
FIRE_RED = (210, 38, 56, 255)
FIRE_CORE = (255, 244, 184, 255)


def px_ellipse(img, cx, cy, rx, ry, col):
    w, h = img.size
    for y in range(max(0, int(cy - ry - 1)), min(h, int(cy + ry + 2))):
        for x in range(max(0, int(cx - rx - 1)), min(w, int(cx + rx + 2))):
            dx = (x - cx) / max(0.5, rx)
            dy = (y - cy) / max(0.5, ry)
            if dx * dx + dy * dy <= 1.0:
                img.putpixel((x, y), col)


def px_rect(img, x0, y0, x1, y1, col):
    w, h = img.size
    for y in range(max(0, int(round(y0))), min(h, int(round(y1)) + 1)):
        for x in range(max(0, int(round(x0))), min(w, int(round(x1)) + 1)):
            img.putpixel((x, y), col)


def px_dot(img, x, y, col):
    ix, iy = int(round(x)), int(round(y))
    if 0 <= ix < img.width and 0 <= iy < img.height:
        img.putpixel((ix, iy), col)


def px_line(img, x0, y0, x1, y1, col, thickness=1.0):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1) * 2.5
    for i in range(int(steps) + 1):
        t = i / steps
        x = x0 + (x1 - x0) * t
        y = y0 + (y1 - y0) * t
        if thickness <= 1.0:
            px_dot(img, x, y, col)
        else:
            px_ellipse(img, x, y, thickness * 0.5, thickness * 0.5, col)


def add_outline(sprite: Image.Image) -> Image.Image:
    w, h = sprite.size
    src = sprite.load()
    out = sprite.copy()
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] == 0:
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 140:
                        dst[x, y] = OUTLINE
                        break
    return out


def draw_wing(body, root_x, root_y, tip_x, tip_y, side_sign, flap_y):
    """Draw a single translucent-looking pixel-art mosquito wing with veins."""
    mid_x = (root_x + tip_x) * 0.5 + side_sign * 2.0
    mid_y = (root_y + tip_y) * 0.5 + flap_y - 2.5
    # Membrane body
    px_line(body, root_x, root_y, mid_x, mid_y, WING_MEMB, 4.2)
    px_line(body, mid_x, mid_y, tip_x, tip_y + flap_y, WING_MEMB, 3.2)
    # Leading edge highlight & vein
    px_line(body, root_x, root_y - 0.8, mid_x, mid_y - 1.2, WING_VEIN, 1.4)
    px_line(body, mid_x, mid_y - 1.2, tip_x, tip_y + flap_y - 0.8, WING_HIGH, 1.1)
    # Inner cross vein
    px_line(body, root_x, root_y + 0.6, (mid_x + tip_x) * 0.5, (mid_y + tip_y + flap_y) * 0.5, WING_VEIN, 1.0)


def draw_fireball(body, cx, cy, fx, fy, radius, tail_len, is_burst=False, burst_t=0.0):
    """Draw a crisp pixel-art fireball or burst."""
    if not is_burst:
        # Flame tail trailing behind (-fx, -fy)
        for i in range(int(tail_len), 0, -1):
            t = i / max(1.0, tail_len)
            tx = cx - fx * i * 1.4
            ty = cy - fy * i * 0.85
            col = FIRE_RED if t > 0.65 else FIRE_ORANGE
            px_ellipse(body, tx, ty, max(1.0, radius * (1.0 - t * 0.65)), max(1.0, radius * (1.0 - t * 0.65)), col)
        # Main fireball orb
        px_ellipse(body, cx, cy, radius, radius * 0.9, FIRE_ORANGE)
        px_ellipse(body, cx + fx * 0.4, cy + fy * 0.2, radius * 0.72, radius * 0.68, AMBER)
        px_ellipse(body, cx + fx * 0.6, cy + fy * 0.3, max(1.0, radius * 0.38), max(1.0, radius * 0.38), FIRE_CORE)
    else:
        # Expanding fiery burst ring + sparks
        r_ring = radius + burst_t * 6.0
        for a_deg in range(0, 360, 45):
            ar = math.radians(a_deg + burst_t * 25)
            sx = cx + math.cos(ar) * r_ring
            sy = cy + math.sin(ar) * r_ring * 0.7
            col = FIRE_RED if burst_t > 0.6 else (FIRE_ORANGE if a_deg % 90 == 0 else AMBER)
            px_ellipse(body, sx, sy, max(1.0, 2.2 - burst_t * 1.2), max(1.0, 2.0 - burst_t * 1.0), col)
        if burst_t < 0.6:
            px_ellipse(body, cx, cy, max(1.0, radius * (1.0 - burst_t)), max(1.0, radius * (1.0 - burst_t)), FIRE_CORE)


def draw_mosquito_frame(dir_idx: int, anim: str, frame_idx: int) -> Image.Image:
    cx = ANCHOR_X
    ground_y = ANCHOR_Y

    angle_deg = [90, 135, 180, 225, 270, 315, 0, 45][dir_idx]
    rad = math.radians(angle_deg)
    fx = math.cos(rad)
    fy = math.sin(rad)
    facing_front = fy > -0.2
    facing_back = fy < -0.2

    perp_x = -fy
    perp_y = fx * 0.45

    # Hover & animation parameters
    hover_y = -6.0
    lunge_x = 0.0
    lunge_y = 0.0
    wing_flap = 0.0
    leg_sway = 0.0
    arm_pose = "idle"
    fireball_spec = None

    if anim == "idle":
        wing_flap = -1.5
    elif anim == "walk":
        phase = ((frame_idx - 1) / 6.0) * math.tau
        hover_y = -6.5 + math.sin(phase) * 1.8
        # Fast wing beat (2 beats per 6-frame cycle)
        wing_flap = math.sin(phase * 2.0) * 5.0
        leg_sway = math.sin(phase) * 2.2
        lunge_x = fx * 1.5
        lunge_y = fy * 0.8
    elif anim == "attack":
        # 6-frame fireball cast: 0=charge1, 1=charge2, 2=launch, 3=streak, 4=burst, 5=recover
        hover_y = -6.0 + [-1.0, -2.0, 0.5, 0.5, -0.5, -1.0][frame_idx]
        wing_flap = [-3.0, 4.5, -4.0, 3.5, -2.0, 1.0][frame_idx]
        lunge_dist = [-2.0, -2.5, 3.5, 3.0, 1.5, 0.5][frame_idx]
        lunge_x = fx * lunge_dist
        lunge_y = fy * lunge_dist * 0.5
        arm_pose = ["charge", "charge", "thrust", "thrust", "recover", "idle"][frame_idx]

    shadow_img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    px_ellipse(shadow_img, cx + lunge_x * 0.5, ground_y + 1 + lunge_y * 0.4, 8.5, 3.8, SHADOW)

    body = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))

    torso_x = cx + lunge_x
    torso_y = ground_y - 24 + hover_y + lunge_y

    # Mosquito abdomen extending behind torso (-fx, -fy)
    abd_x0 = torso_x - fx * 2.5
    abd_y0 = torso_y + 3.0 - fy * 1.0
    abd_x1 = torso_x - fx * 9.5
    abd_y1 = torso_y + 7.0 - fy * 2.8 + leg_sway * 0.3
    abd_mid_x = (abd_x0 + abd_x1) * 0.5
    abd_mid_y = (abd_y0 + abd_y1) * 0.5 - 0.5
    px_line(body, abd_x0, abd_y0, abd_mid_x, abd_mid_y, CHITIN_DARK, 4.8)
    px_line(body, abd_mid_x, abd_mid_y, abd_x1, abd_y1, CHITIN_LIGHT, 3.2)
    # Amber/magenta bio-stripes on abdomen
    px_dot(body, abd_mid_x, abd_mid_y, AMBER)
    px_dot(body, (abd_mid_x + abd_x1) * 0.5, (abd_mid_y + abd_y1) * 0.5, MAGENTA)

    # 4 dangling insectoid/hybrid legs
    hip_y = torso_y + 4.0
    for side in (-1, 1):
        for pair_idx, back_off in enumerate((0.0, 2.2)):
            hx = torso_x + side * perp_x * 2.6 - fx * back_off
            hy = hip_y + side * perp_y * 1.5 - fy * back_off * 0.5
            knee_x = hx + side * perp_x * 2.2 - fx * 1.8
            knee_y = hy + 5.5 - fy * 0.5 + leg_sway * (0.6 if pair_idx == 0 else -0.6)
            foot_x = knee_x - fx * 2.5 + side * perp_x * 0.8
            foot_y = knee_y + 6.5 + leg_sway * (0.8 if pair_idx == 0 else -0.8)
            px_line(body, hx, hy, knee_x, knee_y, CHITIN_DARK, 2.0)
            px_line(body, knee_x, knee_y, foot_x, foot_y, CHITIN_LIGHT, 1.3)

    # Wings (drawn behind torso when facing front, in front of torso when facing back)
    def draw_both_wings():
        for side in (-1, 1):
            wx0 = torso_x - fx * 2.5 + side * perp_x * 2.2
            wy0 = torso_y - 3.5 - fy * 1.0
            # Wings spread outward and backward
            wx1 = wx0 + side * (11.5 * max(0.35, abs(perp_x) + 0.35)) - fx * 6.5
            wy1 = wy0 - 6.5 - fy * 2.0
            draw_wing(body, wx0, wy0, wx1, wy1, side, wing_flap)

    if not facing_back:
        draw_both_wings()

    # Torso / Cyber-Armor
    px_ellipse(body, torso_x, torso_y, 5.2, 5.4, ARMOR_MID)
    px_ellipse(body, torso_x - 0.8, torso_y - 0.8, 3.4, 3.4, ARMOR_LIGHT)
    px_rect(body, torso_x - 2.5, torso_y - 5.5, torso_x + 2.5, torso_y - 3.0, ARMOR_DARK)

    # Glowing fire-core on chest/back
    if facing_front:
        px_ellipse(body, torso_x + fx * 1.2, torso_y - 1.0, 1.6, 1.6, FIRE_ORANGE)
        px_dot(body, torso_x + fx * 1.2, torso_y - 1.0, AMBER)
    else:
        px_rect(body, torso_x - 1, torso_y - 2, torso_x + 1, torso_y + 1, AMBER)

    if facing_back:
        draw_both_wings()

    # Arms
    l_sh_x = torso_x - perp_x * 4.8
    l_sh_y = torso_y - 2.5 - perp_y * 1.5
    r_sh_x = torso_x + perp_x * 4.8
    r_sh_y = torso_y - 2.5 + perp_y * 1.5

    if arm_pose == "charge":
        l_hand_x = torso_x + fx * 4.5 - perp_x * 2.2
        l_hand_y = torso_y - 0.5 + fy * 2.0
        r_hand_x = torso_x + fx * 4.5 + perp_x * 2.2
        r_hand_y = torso_y - 0.5 + fy * 2.0
    elif arm_pose == "thrust":
        l_hand_x = l_sh_x + fx * 7.5 - perp_x * 1.0
        l_hand_y = l_sh_y + 2.5 + fy * 3.5
        r_hand_x = r_sh_x + fx * 7.5 + perp_x * 1.0
        r_hand_y = r_sh_y + 2.5 + fy * 3.5
    elif arm_pose == "recover":
        l_hand_x = l_sh_x + fx * 4.0 - perp_x * 1.5
        l_hand_y = l_sh_y + 5.0 + fy * 2.0
        r_hand_x = r_sh_x + fx * 4.0 + perp_x * 1.5
        r_hand_y = r_sh_y + 5.0 + fy * 2.0
    else:
        l_hand_x = l_sh_x + fx * 2.0 - perp_x * 1.5
        l_hand_y = l_sh_y + 6.5 + fy * 1.0 + leg_sway * 0.4
        r_hand_x = r_sh_x + fx * 2.0 + perp_x * 1.5
        r_hand_y = r_sh_y + 6.5 + fy * 1.0 - leg_sway * 0.4

    arms = [
        (l_sh_y + l_hand_y, l_sh_x, l_sh_y, l_hand_x, l_hand_y),
        (r_sh_y + r_hand_y, r_sh_x, r_sh_y, r_hand_x, r_hand_y),
    ]
    arms.sort(key=lambda t: t[0])
    for _, sx, sy, hx, hy in arms:
        px_line(body, sx, sy, hx, hy, CHITIN_DARK, 2.5)
        px_line(body, sx, sy - 0.5, hx, hy - 0.5, ARMOR_LIGHT, 1.2)
        px_ellipse(body, hx, hy, 1.4, 1.4, SKIN_SHADE)

    # Head (Half-human, half-mosquito with compound eyes, antennae & proboscis)
    head_x = torso_x + fx * 1.2
    head_y = torso_y - 10.0

    # Antennae
    for side in (-1, 1):
        ax0 = head_x + side * perp_x * 2.0
        ay0 = head_y - 3.5
        ax1 = ax0 + side * perp_x * 3.0 + fx * 2.0
        ay1 = ay0 - 4.0
        px_line(body, ax0, ay0, ax1, ay1, CHITIN_DARK, 1.2)
        px_dot(body, ax1, ay1, AMBER)

    px_ellipse(body, head_x, head_y, 4.4, 4.4, CHITIN_DARK)

    if not facing_back:
        face_x = head_x + fx * 1.5
        face_y = head_y + 0.8
        px_ellipse(body, face_x, face_y, 3.2, 3.0, SKIN)
        # Large compound mosquito eyes (Neon Magenta + Amber glint)
        eye_y = face_y - 0.8
        if abs(fx) < 0.6:
            px_ellipse(body, face_x - 1.7, eye_y, 1.4, 1.5, MAGENTA)
            px_ellipse(body, face_x + 1.7, eye_y, 1.4, 1.5, MAGENTA)
            px_dot(body, face_x - 1.5, eye_y - 0.5, AMBER)
            px_dot(body, face_x + 1.5, eye_y - 0.5, AMBER)
        else:
            px_ellipse(body, face_x + fx * 1.2, eye_y, 1.5, 1.5, MAGENTA)
            px_dot(body, face_x + fx * 1.4, eye_y - 0.4, AMBER)

        # Sharp mosquito proboscis extending forward
        px0 = face_x + fx * 2.0
        py0 = face_y + 1.5
        px1 = px0 + fx * 6.0
        py1 = py0 + fy * 3.0 + 1.5
        px_line(body, px0, py0, px1, py1, METAL_EDGE, 1.4)
        px_dot(body, px1, py1, AMBER if anim == "attack" and frame_idx in (0, 1) else CYAN)
    else:
        px_ellipse(body, head_x, head_y - 1.0, 4.2, 3.5, CHITIN_LIGHT)
        px_rect(body, head_x - 1, head_y + 2.0, head_x + 1, head_y + 3.0, MAGENTA)

    # Fireball animation overlay on attack frames
    if anim == "attack":
        if frame_idx == 0:
            # Small spark charging
            fb_x = torso_x + fx * 7.5
            fb_y = torso_y - 1.0 + fy * 3.5
            draw_fireball(body, fb_x, fb_y, fx, fy, 2.2, 0.0)
        elif frame_idx == 1:
            # Swelling fireball
            fb_x = torso_x + fx * 8.5
            fb_y = torso_y - 1.5 + fy * 4.0
            draw_fireball(body, fb_x, fb_y, fx, fy, 3.6, 1.5)
        elif frame_idx == 2:
            # Launched fireball
            fb_x = torso_x + fx * 14.5
            fb_y = torso_y - 1.0 + fy * 7.0
            draw_fireball(body, fb_x, fb_y, fx, fy, 3.8, 5.0)
        elif frame_idx == 3:
            # Streaking fireball
            fb_x = torso_x + fx * 20.5
            fb_y = torso_y - 0.5 + fy * 9.5
            draw_fireball(body, fb_x, fb_y, fx, fy, 3.5, 6.5)
        elif frame_idx == 4:
            # Fiery burst at target
            fb_x = torso_x + fx * 22.0
            fb_y = torso_y - 0.5 + fy * 10.5
            draw_fireball(body, fb_x, fb_y, fx, fy, 3.5, 0.0, is_burst=True, burst_t=0.45)

    outlined = add_outline(body)
    shadow_img.alpha_composite(outlined)
    return shadow_img


def draw_projectile_frame(dir_idx: int, frame_idx: int) -> Image.Image:
    """Draw a standalone 32x32 fireball projectile frame (0..3 flight, 4..7 burst)."""
    angle_deg = [90, 135, 180, 225, 270, 315, 0, 45][dir_idx]
    rad = math.radians(angle_deg)
    fx = math.cos(rad)
    fy = math.sin(rad)

    body = Image.new("RGBA", (PROJ_SIZE, PROJ_SIZE), (0, 0, 0, 0))
    cx = PROJ_SIZE // 2
    cy = PROJ_SIZE // 2

    if frame_idx < 4:
        pulse = [3.6, 4.1, 3.8, 4.3][frame_idx]
        tail = [5.5, 6.5, 5.0, 6.0][frame_idx]
        draw_fireball(body, cx + fx * 2.0, cy + fy * 1.2, fx, fy, pulse, tail)
    else:
        bt = (frame_idx - 4) / 3.0
        draw_fireball(body, cx, cy, fx, fy, 4.0, 0.0, is_burst=True, burst_t=bt)

    return add_outline(body)


def make_contact_sheet(sheet_img: Image.Image, title: str, cols: int, col_labels: list[str],
                       fw: int, fh: int, out_path: str):
    scale = 2
    pad = 12
    label_w = 56
    header_h = 36
    cell_w = fw * scale
    cell_h = fh * scale
    w = label_w + cols * cell_w + pad * 2
    h = header_h + len(DIRECTIONS) * cell_h + pad * 2

    bg = Image.new("RGBA", (w, h), (18, 20, 30, 255))
    draw = ImageDraw.Draw(bg)
    draw.text((pad, 10), title, fill=AMBER)

    for c, clab in enumerate(col_labels):
        draw.text((label_w + c * cell_w + 6, header_h - 14), clab, fill=(160, 170, 195, 255))

    for r, d in enumerate(DIRECTIONS):
        y0 = header_h + r * cell_h
        draw.text((pad, y0 + cell_h // 2 - 6), d, fill=(210, 215, 230, 255))
        for c in range(cols):
            x0 = label_w + c * cell_w
            draw.rectangle([x0, y0, x0 + cell_w - 1, y0 + cell_h - 1], outline=(36, 40, 56, 255))
            crop = sheet_img.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh))
            zoomed = crop.resize((cell_w, cell_h), Image.Resampling.NEAREST)
            bg.alpha_composite(zoomed, (x0, y0))

    bg.save(out_path)


def main():
    frames_dir = os.path.join(OUT_DIR, "frames")
    previews_dir = os.path.join(OUT_DIR, "previews")
    os.makedirs(frames_dir, exist_ok=True)
    os.makedirs(previews_dir, exist_ok=True)

    assets = []

    # 1. Base Sheet (Idle + 6-Frame Flight)
    base_sheet = Image.new("RGBA", (FRAME_W * WALK_FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    for r, d in enumerate(DIRECTIONS):
        for c in range(WALK_FRAMES):
            anim = "idle" if c == 0 else "walk"
            frame = draw_mosquito_frame(r, anim, c)
            base_sheet.paste(frame, (c * FRAME_W, r * FRAME_H))
            fname = f"mosquito_{d}_idle.png" if c == 0 else f"mosquito_{d}_fly_{c:02d}.png"
            frame.save(os.path.join(frames_dir, fname))
            assets.append({
                "name": os.path.splitext(fname)[0],
                "direction": d,
                "animation": "idle" if c == 0 else "fly",
                "frame_index": c,
                "file": f"frames/{fname}",
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet": "mosquito_sheet.png",
                "sheet_rect": [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
            })

    base_sheet.save(os.path.join(OUT_DIR, "mosquito_sheet.png"))
    make_contact_sheet(
        base_sheet,
        "MOSQUITO - 8-Dir Half-Human Half-Mosquito (Idle + 6-Frame Flight)",
        WALK_FRAMES,
        ["idle", "fly_01", "fly_02", "fly_03", "fly_04", "fly_05", "fly_06"],
        FRAME_W, FRAME_H,
        os.path.join(previews_dir, "contact_sheet_dark_2x.png"),
    )

    # 2. Attack Sheet (6-Frame Fireball Cast)
    atk_sheet = Image.new("RGBA", (FRAME_W * ATTACK_FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    for r, d in enumerate(DIRECTIONS):
        for c in range(ATTACK_FRAMES):
            frame = draw_mosquito_frame(r, "attack", c)
            atk_sheet.paste(frame, (c * FRAME_W, r * FRAME_H))
            fname = f"mosquito_{d}_fireball_cast_{c + 1:02d}.png"
            frame.save(os.path.join(frames_dir, fname))
            assets.append({
                "name": os.path.splitext(fname)[0],
                "direction": d,
                "animation": "fireball_cast",
                "frame_index": c,
                "file": f"frames/{fname}",
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet": "mosquito_attack_sheet.png",
                "sheet_rect": [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
            })

    atk_sheet.save(os.path.join(OUT_DIR, "mosquito_attack_sheet.png"))
    make_contact_sheet(
        atk_sheet,
        "MOSQUITO - 8-Dir Fireball Cast Animation (6 Frames)",
        ATTACK_FRAMES,
        ["cast_01", "cast_02", "cast_03", "cast_04", "cast_05", "cast_06"],
        FRAME_W, FRAME_H,
        os.path.join(previews_dir, "contact_sheet_attack_dark_2x.png"),
    )

    # 3. Standalone Fireball Projectile Sheet (32x32, 4 flight + 4 burst)
    proj_sheet = Image.new("RGBA", (PROJ_SIZE * PROJ_FRAMES, PROJ_SIZE * len(DIRECTIONS)), (0, 0, 0, 0))
    for r, d in enumerate(DIRECTIONS):
        for c in range(PROJ_FRAMES):
            frame = draw_projectile_frame(r, c)
            proj_sheet.paste(frame, (c * PROJ_SIZE, r * PROJ_SIZE))
            fname = f"fireball_{d}_{c + 1:02d}.png"
            frame.save(os.path.join(frames_dir, fname))
            assets.append({
                "name": os.path.splitext(fname)[0],
                "direction": d,
                "animation": "fireball_projectile" if c < 4 else "fireball_burst",
                "frame_index": c,
                "file": f"frames/{fname}",
                "size": [PROJ_SIZE, PROJ_SIZE],
                "anchor_pixels": [PROJ_SIZE // 2, PROJ_SIZE // 2],
                "sheet": "fireball_sheet.png",
                "sheet_rect": [c * PROJ_SIZE, r * PROJ_SIZE, PROJ_SIZE, PROJ_SIZE],
            })

    proj_sheet.save(os.path.join(OUT_DIR, "fireball_sheet.png"))
    make_contact_sheet(
        proj_sheet,
        "FIREBALL - 8-Dir Projectile (4 Flight + 4 Burst)",
        PROJ_FRAMES,
        ["fly_1", "fly_2", "fly_3", "fly_4", "hit_1", "hit_2", "hit_3", "hit_4"],
        PROJ_SIZE, PROJ_SIZE,
        os.path.join(previews_dir, "contact_sheet_fireball_dark_2x.png"),
    )

    manifest = {
        "character": "Mosquito",
        "version": "1.0",
        "style": "Isometric 2:1 cyberpunk pixel-art (matches Jemma & PtDesigns Cyberpunk City packs)",
        "sheets": {
            "base": {"file": "mosquito_sheet.png", "size": list(base_sheet.size), "frame_size": [FRAME_W, FRAME_H], "frames_per_direction": WALK_FRAMES},
            "attack": {"file": "mosquito_attack_sheet.png", "size": list(atk_sheet.size), "frame_size": [FRAME_W, FRAME_H], "frames_per_direction": ATTACK_FRAMES},
            "fireball": {"file": "fireball_sheet.png", "size": list(proj_sheet.size), "frame_size": [PROJ_SIZE, PROJ_SIZE], "frames_per_direction": PROJ_FRAMES},
        },
        "frame_size": [FRAME_W, FRAME_H],
        "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
        "directions": DIRECTIONS,
        "fly_fps": 10,
        "attack_fps": 12,
        "fireball_fps": 14,
        "assets": assets,
    }
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Generated Mosquito assets in {OUT_DIR}")


if __name__ == "__main__":
    main()
