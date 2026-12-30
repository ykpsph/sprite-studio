"""Generate 8-directional pixel-art cyberpunk character sprite sheets for SOCO.

Matches the Jemma & Cyberpunk City 128x64 Isometric Asset Style Guide:
- 64x64 frame size, 1px dark outline (#11131C), crisp nearest-neighbor shading
- Ground anchor: (32, 57)
- 8 screen-space directions: S, SW, W, NW, N, NE, E, SE
- Base sheet (`soco_sheet.png`): 7 cols x 8 rows (Frame 0 = Idle, Frames 1..6 = Walk)
- Attack sheet (`soco_attack_sheet.png`): 6 cols x 8 rows (Frames 0..5 = Katana Slash)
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
DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"]
WALK_FRAMES = 7    # 0 = idle, 1..6 = walk
ATTACK_FRAMES = 6  # 0..5 = attack

# Official Palette (from ART_STYLE_GUIDE.md)
OUTLINE = (17, 19, 28, 255)
SHADOW = (10, 12, 18, 110)

COAT_DARK = (28, 31, 44, 255)
COAT_MID = (45, 50, 70, 255)
COAT_LIGHT = (68, 76, 104, 255)
PANTS = (24, 27, 38, 255)
PANTS_HI = (42, 48, 66, 255)
BOOT = (18, 20, 28, 255)
BOOT_HI = (78, 86, 112, 255)

# Skin & Snakes
SKIN = (224, 168, 132, 255)
SKIN_SHADE = (176, 122, 92, 255)
SNAKE_DARK = (24, 22, 34, 255)
SNAKE_MID = (40, 56, 54, 255)
SNAKE_LIGHT = (64, 92, 82, 255)

# Emissive Neon Accents
CYAN = (32, 242, 255, 255)
CYAN_GLOW = (180, 255, 255, 255)
MAGENTA = (255, 45, 138, 255)
MAGENTA_D = (170, 24, 92, 255)
BIO_GREEN = (57, 255, 136, 255)
BIO_GREEN_D = (24, 150, 78, 255)

BLADE_DARK = (32, 38, 52, 255)
BLADE_MID = (92, 108, 132, 255)
BLADE_EDGE = CYAN
BLADE_GLINT = CYAN_GLOW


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
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 180:
                        dst[x, y] = OUTLINE
                        break
    return out


def draw_medusa_head(body, head_x, head_y, fx, fy, facing_back, snake_phase, attack_flare=0.0):
    """Draw Soco's Medusa snake-head with writhing cyber-serpents."""
    # Base cranium
    px_ellipse(body, head_x, head_y, 4.8, 4.8, SNAKE_DARK)

    # Back-layer snakes (curled, thick serpents framing the head)
    snake_specs_back = [
        (-4.2, -2.5, -7.2, -5.2, 0.0),
        (4.2, -2.5, 7.2, -5.2, 1.4),
        (-2.4, -4.0, -4.4, -7.8, 2.5),
        (2.4, -4.0, 4.4, -7.8, 3.7),
        (0.0, -4.4, 0.3, -8.2, 4.9),
    ]
    if facing_back:
        # Extra cascading snakes on the back of the head
        snake_specs_back.extend([
            (-3.4, -0.8, -6.2, 1.4, 0.8),
            (3.4, -0.8, 6.2, 1.4, 2.1),
            (-1.8, -1.6, -3.2, 2.6, 3.2),
            (1.8, -1.6, 3.2, 2.6, 4.4),
        ])

    for ox, oy, tx, ty, ph_off in snake_specs_back:
        sway_x = math.sin(snake_phase + ph_off) * (0.9 + attack_flare * 1.1)
        sway_y = math.cos(snake_phase + ph_off) * (0.6 + attack_flare * 0.7)
        sx0 = head_x + ox * (1.0 + attack_flare * 0.2)
        sy0 = head_y + oy
        sx1 = head_x + tx * (1.0 + attack_flare * 0.28) + sway_x - fx * 0.8
        sy1 = head_y + ty * (1.0 + attack_flare * 0.2) + sway_y
        mid_x = (sx0 + sx1) * 0.5 + sway_x * 0.8
        mid_y = (sy0 + sy1) * 0.5 - 1.4
        px_line(body, sx0, sy0, mid_x, mid_y, SNAKE_DARK, 2.8)
        px_line(body, mid_x, mid_y, sx1, sy1, SNAKE_MID, 2.2)
        px_line(body, mid_x, mid_y - 0.5, sx1, sy1 - 0.5, SNAKE_LIGHT, 1.2)
        # Snake head & glowing bio-acid eye
        px_ellipse(body, sx1, sy1, 1.7, 1.4, SNAKE_MID)
        px_dot(body, sx1 + fx * 0.6, sy1, BIO_GREEN)

    if not facing_back:
        # Face plate
        face_x = head_x + fx * 1.5
        face_y = head_y + 1.0
        px_ellipse(body, face_x, face_y, 3.4, 3.3, SKIN)
        px_rect(body, face_x - 2, face_y + 2, face_x + 2, face_y + 3, SKIN_SHADE)
        # Cyber-gorgon brow / tiara
        px_rect(body, face_x - 2.6, face_y - 2.4, face_x + 2.6, face_y - 1.6, COAT_DARK)
        px_dot(body, face_x, face_y - 2.0, MAGENTA)
        # Glowing Bio-Acid Green eyes
        eye_y = face_y - 0.5
        if abs(fx) < 0.6:
            px_dot(body, face_x - 1.3, eye_y, BIO_GREEN)
            px_dot(body, face_x + 1.3, eye_y, BIO_GREEN)
        else:
            px_dot(body, face_x + fx * 1.2, eye_y, BIO_GREEN)
            px_dot(body, face_x + fx * 0.2, eye_y, BIO_GREEN_D)

        # Front-framing side snakes
        for side in (-1, 1):
            if side * fx < -0.7:
                continue  # occluded behind head
            sway = math.sin(snake_phase + side * 1.5) * (0.9 + attack_flare * 1.1)
            sx0 = head_x + side * 3.5
            sy0 = head_y - 2.0
            sx1 = head_x + side * (6.8 + attack_flare * 2.0) + sway
            sy1 = head_y - 3.5 + sway * 0.5
            px_line(body, sx0, sy0, sx1, sy1, SNAKE_MID, 1.8)
            px_ellipse(body, sx1, sy1, 1.3, 1.1, SNAKE_LIGHT)
            px_dot(body, sx1 + fx * 0.5, sy1, BIO_GREEN)
    else:
        # Back of neck cyber-port
        px_rect(body, head_x - 1, head_y + 2.5, head_x + 1, head_y + 3.5, BIO_GREEN)


def draw_katana_arm(body, sh_x, sh_y, hand_x, hand_y, blade_tip_x, blade_tip_y, slash_arc=None):
    """Draw Soco's cybernetic katana-arm prosthesis and optional slash trail."""
    # Upper arm & cyber-mount
    px_line(body, sh_x, sh_y, hand_x, hand_y, COAT_DARK, 2.8)
    px_line(body, sh_x, sh_y - 0.5, hand_x, hand_y - 0.5, COAT_LIGHT, 1.3)
    # Cybernetic wrist-socket
    px_ellipse(body, hand_x, hand_y, 1.8, 1.8, BOOT)
    px_dot(body, hand_x, hand_y, MAGENTA)

    # Katana blade extending from wrist-socket to tip
    mid_bx = hand_x + (blade_tip_x - hand_x) * 0.55
    mid_by = hand_y + (blade_tip_y - hand_y) * 0.55
    # Slight curve offset
    dx = blade_tip_x - hand_x
    dy = blade_tip_y - hand_y
    length = max(1.0, math.hypot(dx, dy))
    nx, ny = -dy / length, dx / length
    curve_x = mid_bx + nx * 1.4
    curve_y = mid_by + ny * 1.4

    # Spine (dark metal) + glowing plasma edge
    px_line(body, hand_x, hand_y, curve_x, curve_y, BLADE_MID, 2.0)
    px_line(body, curve_x, curve_y, blade_tip_x, blade_tip_y, BLADE_MID, 1.5)
    px_line(body, hand_x + nx * 0.7, hand_y + ny * 0.7, curve_x + nx * 0.7, curve_y + ny * 0.7, BLADE_EDGE, 1.1)
    px_line(body, curve_x + nx * 0.7, curve_y + ny * 0.7, blade_tip_x, blade_tip_y, BLADE_GLINT, 1.0)

    if slash_arc is not None:
        arc_pts, bright = slash_arc
        col_outer = CYAN if bright else BIO_GREEN_D
        col_inner = CYAN_GLOW if bright else CYAN
        for i in range(len(arc_pts) - 1):
            p0, p1 = arc_pts[i], arc_pts[i + 1]
            px_line(body, p0[0], p0[1], p1[0], p1[1], col_outer, 2.4 if bright else 1.5)
            px_line(body, p0[0], p0[1], p1[0], p1[1], col_inner, 1.0)


def draw_soco_frame(dir_idx: int, anim: str, frame_idx: int) -> Image.Image:
    cx = ANCHOR_X
    ground_y = ANCHOR_Y

    angle_deg = [90, 135, 180, 225, 270, 315, 0, 45][dir_idx]
    rad = math.radians(angle_deg)
    fx = math.cos(rad)
    fy = math.sin(rad)
    facing_front = fy > -0.2
    facing_back = fy < -0.2

    # Perpendicular vector (character's right side = +perp)
    perp_x = -fy
    perp_y = fx * 0.45

    # Animation parameters
    lunge_x = 0.0
    lunge_y = 0.0
    bob = 0
    stride = 0.0
    l_lift = 0.0
    r_lift = 0.0
    off_arm_swing = 0.0
    snake_phase = frame_idx * 0.9
    attack_flare = 0.0
    slash_arc = None

    if anim == "idle":
        pass
    elif anim == "walk":
        phase = ((frame_idx - 1) / 6.0) * math.tau
        stride = math.sin(phase)
        bob = -1 if abs(math.cos(phase)) > 0.55 else 0
        l_lift = max(0.0, -math.cos(phase)) * 2.5
        r_lift = max(0.0, math.cos(phase)) * 2.5
        off_arm_swing = math.sin(phase)
        snake_phase = phase
    elif anim == "attack":
        # 6-frame katana slash: 0=windup, 1=raise, 2=lunge, 3=peak_slash, 4=follow, 5=recover
        attack_flare = [0.4, 0.7, 1.0, 1.0, 0.6, 0.2][frame_idx]
        lunge_dist = [-1.5, -1.0, 3.5, 4.2, 2.5, 0.5][frame_idx]
        lunge_x = fx * lunge_dist
        lunge_y = fy * lunge_dist * 0.55
        bob = [1, -1, 1, 1, 0, 0][frame_idx]
        stride = [-0.6, -0.4, 0.9, 1.0, 0.6, 0.2][frame_idx]

    shadow_img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    px_ellipse(shadow_img, cx + lunge_x * 0.6, ground_y + 1 + lunge_y * 0.5, 9.5, 4.4, SHADOW)

    body = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))

    # Hips & legs
    hip_sep = 2.7
    l_hip_x = cx + lunge_x - perp_x * hip_sep
    l_hip_y = ground_y - 16 + bob + lunge_y - perp_y * hip_sep
    r_hip_x = cx + lunge_x + perp_x * hip_sep
    r_hip_y = ground_y - 16 + bob + lunge_y + perp_y * hip_sep

    stride_len_x = fx * 4.5
    stride_len_y = fy * 2.4

    l_foot_x = l_hip_x + stride * stride_len_x
    l_foot_y = ground_y - l_lift + stride * stride_len_y + lunge_y * 0.5
    r_foot_x = r_hip_x - stride * stride_len_x
    r_foot_y = ground_y - r_lift - stride * stride_len_y + lunge_y * 0.5

    legs = [
        (l_foot_y, l_hip_x, l_hip_y, l_foot_x, l_foot_y),
        (r_foot_y, r_hip_x, r_hip_y, r_foot_x, r_foot_y),
    ]
    legs.sort(key=lambda t: t[0])
    for _, hx, hy, fox, foy in legs:
        px_line(body, hx, hy, fox, foy - 2, PANTS, thickness=3.2)
        px_line(body, hx - 0.5, hy, fox - 0.5, foy - 3, PANTS_HI, thickness=1.2)
        px_ellipse(body, fox + fx * 0.8, foy - 1, 2.5, 1.8, BOOT)
        px_rect(body, fox + fx * 0.5 - 1, foy - 2, fox + fx * 0.5 + 1, foy - 2, BOOT_HI)

    torso_x = cx + lunge_x
    torso_y = ground_y - 25 + bob + lunge_y

    # Armored coat lower skirt/tassets
    coat_sway = int(round(off_arm_swing * 1.0)) if anim == "walk" else 0
    for dy in range(0, 10):
        w_half = 4.2 + dy * 0.22
        y = torso_y + 3 + dy
        x_shift = (dy / 9.0) * (-fx * 1.2 + coat_sway * 0.5)
        px_rect(body, torso_x - w_half + x_shift, y, torso_x + w_half + x_shift, y, COAT_DARK)
        if dy < 8:
            px_rect(body, torso_x - w_half + 1 + x_shift, y, torso_x + w_half - 1.5 + x_shift, y, COAT_MID)
        if dy == 8:
            px_rect(body, torso_x - w_half + 1 + x_shift, y, torso_x + w_half - 1 + x_shift, y, BIO_GREEN_D)

    # Torso / Cyber-Armor
    px_ellipse(body, torso_x, torso_y, 5.8, 5.5, COAT_MID)
    px_ellipse(body, torso_x - 1, torso_y - 1, 3.8, 3.5, COAT_LIGHT)

    # Chest core & collar
    px_rect(body, torso_x - 3, torso_y - 6, torso_x + 3, torso_y - 3, COAT_DARK)
    if facing_front:
        px_line(body, torso_x - 2, torso_y - 5, torso_x, torso_y + 1, MAGENTA, 1)
        px_line(body, torso_x + 2, torso_y - 5, torso_x, torso_y + 1, MAGENTA, 1)
        px_dot(body, torso_x, torso_y - 1, BIO_GREEN)
    else:
        px_rect(body, torso_x - 2, torso_y - 6, torso_x + 2, torso_y - 5, MAGENTA)
        px_rect(body, torso_x - 1, torso_y - 2, torso_x + 1, torso_y + 1, BIO_GREEN_D)

    # Shoulders
    l_sh_x = torso_x - perp_x * 5.2
    l_sh_y = torso_y - 3 - perp_y * 1.5
    r_sh_x = torso_x + perp_x * 5.2
    r_sh_y = torso_y - 3 + perp_y * 1.5

    # Off-arm (left arm)
    if anim == "attack":
        off_pull = [-1.5, -2.0, -3.5, -4.0, -2.5, -1.0][frame_idx]
        l_hand_x = l_sh_x + fx * off_pull - perp_x * 2.0
        l_hand_y = l_sh_y + 7 + fy * off_pull * 0.5
    else:
        l_hand_x = l_sh_x - off_arm_swing * fx * 3.5 - perp_x * 1.0
        l_hand_y = l_sh_y + 9 - off_arm_swing * fy * 1.5

    # Katana arm (right arm) hand & blade tip calculation
    blade_len = 13.5
    if anim in ("idle", "walk"):
        swing = off_arm_swing if anim == "walk" else 0.0
        r_hand_x = r_sh_x + swing * fx * 3.0 + perp_x * 2.2
        r_hand_y = r_sh_y + 7.5 + swing * fy * 1.2
        # Katana held angled outward/forward at ready (clear of torso in all 8 dirs)
        b_ang = rad - 0.35 + swing * 0.18
        blade_tip_x = r_hand_x + math.cos(b_ang) * blade_len
        blade_tip_y = r_hand_y + math.sin(b_ang) * blade_len * 0.52 - 3.5
    else:
        # 6-frame attack sweep around facing angle `rad`
        # Sweeps from right-back (+1.9 rad) across front (0) to left-front (-1.5 rad)
        sweep_offsets = [1.85, 2.25, 0.35, -1.25, -1.65, -0.55]
        hand_reach = [4.0, 3.5, 8.5, 9.0, 6.5, 5.0][frame_idx]
        hand_lift = [-1.0, -5.5, -1.5, 1.0, 2.5, 4.0][frame_idx]
        ang = rad + sweep_offsets[frame_idx]
        r_hand_x = r_sh_x + math.cos(ang) * hand_reach * 0.65 + fx * 2.0
        r_hand_y = r_sh_y + hand_lift + math.sin(ang) * hand_reach * 0.35 + 3.0
        blade_tip_x = r_hand_x + math.cos(ang) * blade_len
        blade_tip_y = r_hand_y + math.sin(ang) * blade_len * 0.6 - (3.0 if frame_idx == 1 else 0.0)

        if frame_idx in (2, 3, 4):
            # Build slash arc points centered at torso/hand height
            arc_start = rad + (1.4 if frame_idx == 2 else 0.9 if frame_idx == 3 else -0.4)
            arc_end = rad + sweep_offsets[frame_idx]
            pts = []
            steps = 8
            arc_r = 16.5
            for i in range(steps + 1):
                t = i / steps
                a = arc_start + (arc_end - arc_start) * t
                px_a = torso_x + fx * 3.5 + math.cos(a) * arc_r
                py_a = torso_y + 1.5 + fy * 3.0 + math.sin(a) * arc_r * 0.55
                pts.append((px_a, py_a))
            slash_arc = (pts, frame_idx in (2, 3))

    # Depth-sort arms + head relative to torso
    head_x = torso_x + fx * 0.6
    head_y = torso_y - 11

    drawables = []
    drawables.append((l_sh_y + l_hand_y, "off_arm"))
    drawables.append((r_sh_y + r_hand_y + (20 if anim == "attack" and frame_idx in (2, 3) and fy >= -0.3 else 0), "katana_arm"))
    drawables.append((torso_y + 1, "head"))
    drawables.sort(key=lambda t: t[0])

    for _, kind in drawables:
        if kind == "off_arm":
            px_line(body, l_sh_x, l_sh_y, l_hand_x, l_hand_y - 1, COAT_DARK, 2.8)
            px_line(body, l_sh_x, l_sh_y, l_hand_x, l_hand_y - 2, COAT_LIGHT, 1.3)
            px_ellipse(body, l_hand_x, l_hand_y, 1.3, 1.3, SKIN_SHADE)
        elif kind == "katana_arm":
            draw_katana_arm(body, r_sh_x, r_sh_y, r_hand_x, r_hand_y, blade_tip_x, blade_tip_y, slash_arc)
        elif kind == "head":
            draw_medusa_head(body, head_x, head_y, fx, fy, facing_back, snake_phase, attack_flare)

    outlined = add_outline(body)
    shadow_img.alpha_composite(outlined)
    return shadow_img


def make_contact_sheet(sheet_img: Image.Image, title: str, cols: int, col_labels: list[str], out_path: str):
    scale = 2
    pad = 12
    label_w = 56
    header_h = 36
    cell_w = FRAME_W * scale
    cell_h = FRAME_H * scale
    w = label_w + cols * cell_w + pad * 2
    h = header_h + len(DIRECTIONS) * cell_h + pad * 2

    bg = Image.new("RGBA", (w, h), (18, 20, 30, 255))
    draw = ImageDraw.Draw(bg)
    draw.text((pad, 10), title, fill=CYAN)

    for c, clab in enumerate(col_labels):
        draw.text((label_w + c * cell_w + 8, header_h - 14), clab, fill=(160, 170, 195, 255))

    for r, d in enumerate(DIRECTIONS):
        y0 = header_h + r * cell_h
        draw.text((pad, y0 + cell_h // 2 - 6), d, fill=(210, 215, 230, 255))
        for c in range(cols):
            x0 = label_w + c * cell_w
            draw.rectangle([x0, y0, x0 + cell_w - 1, y0 + cell_h - 1], outline=(36, 40, 56, 255))
            crop = sheet_img.crop((c * FRAME_W, r * FRAME_H, (c + 1) * FRAME_W, (r + 1) * FRAME_H))
            zoomed = crop.resize((cell_w, cell_h), Image.Resampling.NEAREST)
            bg.alpha_composite(zoomed, (x0, y0))

    bg.save(out_path)


def main():
    frames_dir = os.path.join(OUT_DIR, "frames")
    previews_dir = os.path.join(OUT_DIR, "previews")
    os.makedirs(frames_dir, exist_ok=True)
    os.makedirs(previews_dir, exist_ok=True)

    # 1. Base Sheet (Idle + 6-Frame Walk)
    base_sheet = Image.new("RGBA", (FRAME_W * WALK_FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    assets = []

    for r, d in enumerate(DIRECTIONS):
        for c in range(WALK_FRAMES):
            anim = "idle" if c == 0 else "walk"
            frame = draw_soco_frame(r, anim, c)
            base_sheet.paste(frame, (c * FRAME_W, r * FRAME_H))
            fname = f"soco_{d}_idle.png" if c == 0 else f"soco_{d}_walk_{c:02d}.png"
            frame.save(os.path.join(frames_dir, fname))
            assets.append({
                "name": os.path.splitext(fname)[0],
                "direction": d,
                "animation": anim,
                "frame_index": c,
                "file": f"frames/{fname}",
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet": "soco_sheet.png",
                "sheet_rect": [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
            })

    base_sheet.save(os.path.join(OUT_DIR, "soco_sheet.png"))
    make_contact_sheet(
        base_sheet,
        "SOCO - 8-Dir Isometric Cyber-Medusa (Idle + 6-Frame Walk)",
        WALK_FRAMES,
        ["idle", "walk_01", "walk_02", "walk_03", "walk_04", "walk_05", "walk_06"],
        os.path.join(previews_dir, "contact_sheet_dark_2x.png"),
    )

    # 2. Attack Sheet (6-Frame Katana Slash)
    atk_sheet = Image.new("RGBA", (FRAME_W * ATTACK_FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    for r, d in enumerate(DIRECTIONS):
        for c in range(ATTACK_FRAMES):
            frame = draw_soco_frame(r, "attack", c)
            atk_sheet.paste(frame, (c * FRAME_W, r * FRAME_H))
            fname = f"soco_{d}_attack_{c + 1:02d}.png"
            frame.save(os.path.join(frames_dir, fname))
            assets.append({
                "name": os.path.splitext(fname)[0],
                "direction": d,
                "animation": "attack",
                "frame_index": c,
                "file": f"frames/{fname}",
                "size": [FRAME_W, FRAME_H],
                "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
                "sheet": "soco_attack_sheet.png",
                "sheet_rect": [c * FRAME_W, r * FRAME_H, FRAME_W, FRAME_H],
            })

    atk_sheet.save(os.path.join(OUT_DIR, "soco_attack_sheet.png"))
    make_contact_sheet(
        atk_sheet,
        "SOCO - 8-Dir Isometric Cyber-Medusa (6-Frame Katana Attack)",
        ATTACK_FRAMES,
        ["atk_01", "atk_02", "atk_03", "atk_04", "atk_05", "atk_06"],
        os.path.join(previews_dir, "contact_sheet_attack_dark_2x.png"),
    )

    manifest = {
        "character": "Soco",
        "version": "1.0",
        "style": "Isometric 2:1 cyberpunk pixel-art (matches Jemma & PtDesigns Cyberpunk City packs)",
        "sheets": {
            "base": {"file": "soco_sheet.png", "size": list(base_sheet.size), "frames_per_direction": WALK_FRAMES},
            "attack": {"file": "soco_attack_sheet.png", "size": list(atk_sheet.size), "frames_per_direction": ATTACK_FRAMES},
        },
        "frame_size": [FRAME_W, FRAME_H],
        "anchor_pixels": [ANCHOR_X, ANCHOR_Y],
        "directions": DIRECTIONS,
        "walk_fps": 9,
        "attack_fps": 12,
        "assets": assets,
    }
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Generated Soco assets in {OUT_DIR}")


if __name__ == "__main__":
    main()
