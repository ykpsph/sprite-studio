"""Generate an 8-directional, 7-frame (idle + 6-frame walk) pixel-art cyberpunk character sprite sheet.
Matches the PtDesigns Cyberpunk City isometric pixel-art aesthetic:
- 48x64 frame size, 1px dark outline (#11131c), crisp nearest-neighbor shading
- 8 screen-space directions: S, SW, W, NW, N, NE, E, SE
- Frame 0: Idle, Frames 1-6: Smooth walk cycle
"""
import os
import math
from PIL import Image

FRAME_W = 48
FRAME_H = 64
DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"]
FRAMES = 7  # 0 = idle, 1..6 = walk

# Palette matching PtDesigns Cyberpunk City packs
OUTLINE = (17, 19, 28, 255)
COAT_DARK = (28, 31, 44, 255)
COAT_MID = (45, 50, 70, 255)
COAT_LIGHT = (68, 76, 104, 255)
TRIM_MAG = (255, 45, 138, 255)
TRIM_MAG_D = (170, 24, 92, 255)
VISOR_CYAN = (32, 242, 255, 255)
VISOR_GLOW = (180, 255, 255, 255)
HAIR_DARK = (24, 22, 34, 255)
HAIR_LIGHT = (52, 48, 74, 255)
SKIN = (224, 168, 132, 255)
SKIN_SHADE = (176, 122, 92, 255)
PANTS = (24, 27, 38, 255)
PANTS_HI = (42, 48, 66, 255)
BOOT = (18, 20, 28, 255)
BOOT_HI = (78, 86, 112, 255)
PACK_DARK = (32, 36, 48, 255)
PACK_LIGHT = (58, 66, 86, 255)
SHADOW = (10, 12, 18, 110)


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


def px_line(img, x0, y0, x1, y1, col, thickness=1):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1) * 2
    for i in range(int(steps) + 1):
        t = i / steps
        x = int(round(x0 + (x1 - x0) * t))
        y = int(round(y0 + (y1 - y0) * t))
        if thickness <= 1:
            if 0 <= x < img.width and 0 <= y < img.height:
                img.putpixel((x, y), col)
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
                # Check 4-neighbors
                has_neighbor = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 180:
                        has_neighbor = True
                        break
                if has_neighbor:
                    dst[x, y] = OUTLINE
    return out


def draw_character_frame(dir_idx: int, frame_idx: int) -> Image.Image:
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    cx = FRAME_W // 2
    ground_y = FRAME_H - 7  # y = 57

    # Direction vectors in screen space:
    # 0:S, 1:SW, 2:W, 3:NW, 4:N, 5:NE, 6:E, 7:SE
    angle_deg = [90, 135, 180, 225, 270, 315, 0, 45][dir_idx]
    rad = math.radians(angle_deg)
    fx = math.cos(rad)  # +1 = right, -1 = left
    fy = math.sin(rad)  # +1 = down(toward camera), -1 = up(away)

    facing_front = fy > -0.2
    facing_back = fy < -0.2
    side_x = fx  # -1 left, +1 right

    # Walk cycle phase
    if frame_idx == 0:
        phase = 0.0
        stride = 0.0
        bob = 0
        arm_swing = 0.0
    else:
        phase = ((frame_idx - 1) / 6.0) * math.tau
        stride = math.sin(phase)
        bob = -1 if abs(math.cos(phase)) > 0.55 else 0
        arm_swing = math.sin(phase)

    # Draw shadow first on final image, not outlined
    shadow_img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    px_ellipse(shadow_img, cx, ground_y + 1, 9, 4.2, SHADOW)

    # Body sprite (will get 1px outline)
    body = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))

    # Leg positions (left/right hip offset)
    perp_x = -fy
    perp_y = fx * 0.45
    hip_sep = 2.6

    l_hip_x = cx - perp_x * hip_sep
    l_hip_y = ground_y - 16 + bob - perp_y * hip_sep
    r_hip_x = cx + perp_x * hip_sep
    r_hip_y = ground_y - 16 + bob + perp_y * hip_sep

    # Foot stride along facing direction
    stride_len_x = fx * 4.5
    stride_len_y = fy * 2.4

    l_lift = max(0.0, -math.cos(phase)) * 2.5 if frame_idx > 0 else 0.0
    r_lift = max(0.0, math.cos(phase)) * 2.5 if frame_idx > 0 else 0.0

    l_foot_x = l_hip_x + stride * stride_len_x
    l_foot_y = ground_y - l_lift + stride * stride_len_y
    r_foot_x = r_hip_x - stride * stride_len_x
    r_foot_y = ground_y - r_lift - stride * stride_len_y

    # Sort legs by y so back leg draws first
    legs = [
        (l_foot_y, l_hip_x, l_hip_y, l_foot_x, l_foot_y),
        (r_foot_y, r_hip_x, r_hip_y, r_foot_x, r_foot_y),
    ]
    legs.sort(key=lambda t: t[0])
    for _, hx, hy, fox, foy in legs:
        px_line(body, hx, hy, fox, foy - 2, PANTS, thickness=3.2)
        px_line(body, hx - 0.5, hy, fox - 0.5, foy - 3, PANTS_HI, thickness=1.2)
        # Boot
        px_ellipse(body, fox + fx * 0.8, foy - 1, 2.5, 1.8, BOOT)
        px_rect(body, fox + fx * 0.5 - 1, foy - 2, fox + fx * 0.5 + 1, foy - 2, BOOT_HI)

    torso_y = ground_y - 25 + bob

    # Backpack if facing away or side
    if fy <= 0.4:
        pack_x = cx - fx * 3.8
        pack_y = torso_y + 1
        px_rect(body, pack_x - 3, pack_y - 4, pack_x + 3, pack_y + 4, PACK_DARK)
        px_rect(body, pack_x - 2, pack_y - 3, pack_x + 2, pack_y + 2, PACK_LIGHT)
        # Tiny cyan LED on pack
        px_rect(body, pack_x, pack_y - 2, pack_x + 1, pack_y - 1, VISOR_CYAN)

    # Trenchcoat lower flare (sways slightly with walk)
    coat_sway = int(round(arm_swing * 1.0)) if frame_idx > 0 else 0
    for dy in range(0, 11):
        w_half = 4.2 + dy * 0.22
        y = torso_y + 3 + dy
        x_shift = (dy / 10.0) * (-fx * 1.2 + coat_sway * 0.5)
        px_rect(body, cx - w_half + x_shift, y, cx + w_half + x_shift, y, COAT_DARK)
        if dy < 9:
            px_rect(body, cx - w_half + 1 + x_shift, y, cx + w_half - 1.5 + x_shift, y, COAT_MID)
        # Magenta hem accent
        if dy == 9:
            px_rect(body, cx - w_half + 1 + x_shift, y, cx + w_half - 1 + x_shift, y, TRIM_MAG_D)

    # Torso / Jacket
    px_ellipse(body, cx, torso_y, 5.8, 5.5, COAT_MID)
    px_ellipse(body, cx - 1, torso_y - 1, 3.8, 3.5, COAT_LIGHT)

    # Jacket collar & neon magenta lapel
    px_rect(body, cx - 3, torso_y - 6, cx + 3, torso_y - 3, COAT_DARK)
    if facing_front:
        px_line(body, cx - 2, torso_y - 5, cx, torso_y + 1, TRIM_MAG, 1)
        px_line(body, cx + 2, torso_y - 5, cx, torso_y + 1, TRIM_MAG, 1)
    else:
        px_rect(body, cx - 2, torso_y - 6, cx + 2, torso_y - 5, TRIM_MAG)

    # Arms
    l_sh_x = cx - perp_x * 5.2
    l_sh_y = torso_y - 3 - perp_y * 1.5
    r_sh_x = cx + perp_x * 5.2
    r_sh_y = torso_y - 3 + perp_y * 1.5

    l_hand_x = l_sh_x - arm_swing * fx * 3.5 - perp_x * 1.0
    l_hand_y = l_sh_y + 9 - arm_swing * fy * 1.5
    r_hand_x = r_sh_x + arm_swing * fx * 3.5 + perp_x * 1.0
    r_hand_y = r_sh_y + 9 + arm_swing * fy * 1.5

    arms = [
        (l_sh_y + l_hand_y, l_sh_x, l_sh_y, l_hand_x, l_hand_y),
        (r_sh_y + r_hand_y, r_sh_x, r_sh_y, r_hand_x, r_hand_y),
    ]
    arms.sort(key=lambda t: t[0])
    for _, sx, sy, hx, hy in arms:
        px_line(body, sx, sy, hx, hy - 1, COAT_DARK, thickness=2.8)
        px_line(body, sx, sy, hx, hy - 2, COAT_LIGHT, thickness=1.4)
        px_ellipse(body, hx, hy, 1.3, 1.3, SKIN_SHADE)

    # Head
    head_x = cx + fx * 0.6
    head_y = torso_y - 11
    px_ellipse(body, head_x, head_y, 5.2, 5.4, HAIR_DARK)

    if not facing_back:
        # Face
        face_x = head_x + fx * 1.6
        face_y = head_y + 1.2
        px_ellipse(body, face_x, face_y, 3.6, 3.4, SKIN)
        px_rect(body, face_x - 2, face_y + 2, face_x + 2, face_y + 3, SKIN_SHADE)
        # Hair top & sides
        px_ellipse(body, head_x - fx * 0.6, head_y - 2.3, 4.8, 3.0, HAIR_DARK)
        px_rect(body, head_x - 3, head_y - 4, head_x + 2, head_y - 3, HAIR_LIGHT)
        # Cyber-visor across eyes
        vx0 = face_x - 2.8 + fx * 0.6
        vx1 = face_x + 2.8 + fx * 0.6
        vy = face_y - 1.0
        px_rect(body, vx0, vy, vx1, vy + 1, VISOR_CYAN)
        px_rect(body, vx0 + 1, vy, vx0 + 2, vy, VISOR_GLOW)
    else:
        # Back of head hair + cybernetic neck port
        px_ellipse(body, head_x, head_y - 1.5, 4.9, 4.0, HAIR_DARK)
        px_rect(body, head_x - 2, head_y - 4, head_x + 2, head_y - 2, HAIR_LIGHT)
        px_rect(body, head_x - 1, head_y + 3, head_x + 1, head_y + 4, VISOR_CYAN)

    # Backpack again if facing front-ish? No, already behind torso.
    outlined = add_outline(body)
    shadow_img.alpha_composite(outlined)
    return shadow_img


def main():
    os.makedirs("game/assets", exist_ok=True)
    sheet = Image.new("RGBA", (FRAME_W * FRAMES, FRAME_H * len(DIRECTIONS)), (0, 0, 0, 0))
    for r in range(len(DIRECTIONS)):
        for c in range(FRAMES):
            frame = draw_character_frame(r, c)
            sheet.paste(frame, (c * FRAME_W, r * FRAME_H))
    out_path = "game/assets/player_sheet.png"
    sheet.save(out_path)
    print(f"Saved {out_path} ({sheet.size[0]}x{sheet.size[1]})")


if __name__ == "__main__":
    main()
