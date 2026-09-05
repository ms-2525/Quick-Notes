#!/usr/bin/env python3
"""
Build a full-bleed Quick Notes app icon and multi-size Windows .ico.

Revamp goals:
- Zero outer margin / border ring — graphic is the entire square
- High contrast at 16–256 px
- Grimoire palette: soft blue face, charcoal ink lines, light pin accent
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

# tokens.css palette
ACCENT = (107, 155, 207, 255)        # #6b9bcf
ACCENT_MID = (90, 138, 184, 255)     # mid
ACCENT_DEEP = (74, 120, 168, 255)    # #4a78a8
ACCENT_BRIGHT = (133, 176, 219, 255) # #85b0db
INK = (45, 45, 47, 255)              # charcoal lines
INK_SOFT = (45, 45, 47, 180)
TITLE_BAR = (38, 38, 40, 255)        # charcoal panel strip
PIN = (236, 236, 236, 255)
FOLD = (149, 186, 224, 255)

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
MASTER_SIZE = 1024
ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def paint_diag_gradient(
    img: Image.Image,
    top_left: tuple[int, int, int, int],
    bottom_right: tuple[int, int, int, int],
) -> None:
    """Fill entire image with a soft diagonal gradient (full-bleed)."""
    w, h = img.size
    px = img.load()
    denom = float(max(1, w + h - 2))
    for y in range(h):
        for x in range(w):
            t = (x + y) / denom
            px[x, y] = tuple(int(lerp(top_left[i], bottom_right[i], t)) for i in range(4))


def draw_icon(size: int = MASTER_SIZE) -> Image.Image:
    """
    Full-bleed sticky note:
    - Blue face fills every pixel (no charcoal frame)
    - Dark title band at top
    - Bold ink lines
    - Folded corner bottom-right
    - Small pin on the title band
    """
    s = size / 1024.0

    def px(v: float) -> int:
        return max(1, int(round(v * s)))

    img = Image.new("RGBA", (size, size), ACCENT)
    paint_diag_gradient(img, ACCENT_BRIGHT, ACCENT_DEEP)
    draw = ImageDraw.Draw(img)

    # --- Title band (top ~18% of the square, edge-to-edge) ---
    title_h = px(180)
    draw.rectangle((0, 0, size, title_h), fill=TITLE_BAR)
    # Soft separator under title (accent edge, not a frame)
    draw.rectangle((0, title_h, size, title_h + px(10)), fill=ACCENT_DEEP)

    # --- Pin on the title band (centered) ---
    pin_cx = size // 2
    pin_cy = title_h // 2
    pin_r = px(36)
    draw.ellipse(
        (pin_cx - pin_r, pin_cy - pin_r, pin_cx + pin_r, pin_cy + pin_r),
        fill=PIN,
    )
    # Tiny center dimple
    dim = px(12)
    draw.ellipse(
        (pin_cx - dim, pin_cy - dim, pin_cx + dim, pin_cy + dim),
        fill=ACCENT_DEEP,
    )

    # --- Body lines (full-bleed composition, generous weight for small sizes) ---
    line_left = px(120)
    line_right = size - px(120)
    line_h = px(48)
    gap_start = title_h + px(100)
    gaps = [0, px(120), px(240), px(360)]
    widths = [1.0, 1.0, 1.0, 0.62]  # last line shorter

    for i, (dy, frac) in enumerate(zip(gaps, widths)):
        y = gap_start + dy
        right = int(line_left + (line_right - line_left) * frac)
        # Shadow under each line for depth
        draw.rounded_rectangle(
            (line_left, y + px(6), right, y + line_h + px(6)),
            radius=line_h // 2,
            fill=(0, 0, 0, 35),
        )
        draw.rounded_rectangle(
            (line_left, y, right, y + line_h),
            radius=line_h // 2,
            fill=INK if i < 3 else INK_SOFT,
        )

    # --- Folded page corner (bottom-right), sits ON the edge — no margin ---
    fold_size = px(280)
    # Triangle cut from corner
    fold_pts = [
        (size - fold_size, size),
        (size, size),
        (size, size - fold_size),
    ]
    # Under-fold shadow (darker blue under the lift)
    under = [
        (size - fold_size, size),
        (size, size),
        (size, size - fold_size),
        (size - fold_size + px(20), size - fold_size + px(20)),
    ]
    draw.polygon(under, fill=ACCENT_DEEP)
    draw.polygon(fold_pts, fill=FOLD)
    # Crease
    draw.line(
        [(size - fold_size, size), (size, size - fold_size)],
        fill=ACCENT_DEEP,
        width=max(2, px(8)),
    )

    # Force fully opaque (Windows icons hate soft alpha fringes)
    r, g, b, _a = img.split()
    return Image.merge("RGBA", (r, g, b, Image.new("L", (size, size), 255)))


def save_ico(master: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    master.convert("RGBA").save(path, format="ICO", sizes=list(ICO_SIZES))


def main() -> None:
    master = draw_icon(MASTER_SIZE)
    ASSETS.mkdir(parents=True, exist_ok=True)

    master.save(ASSETS / "app-icon.png", format="PNG", optimize=True)
    icon_256 = master.resize((256, 256), Image.Resampling.LANCZOS)
    icon_256.save(ASSETS / "app-icon-256.png", format="PNG", optimize=True)

    # Renderer copy for the peek-mode collapsed "App icon" square: the
    # packaged app only ships src/**/* (package.json build.files), so the
    # image src/index.html loads must live under src/. Both copies come from
    # this script — one source of truth, they cannot drift.
    src_assets = ROOT / "src" / "assets"
    src_assets.mkdir(parents=True, exist_ok=True)
    icon_256.save(src_assets / "app-icon-256.png", format="PNG", optimize=True)

    save_ico(master, ASSETS / "sticky-notes.ico")
    save_ico(master, ASSETS / "icon.ico")

    print(f"Wrote full-bleed master {MASTER_SIZE}px + multi-size ICO")
    print(f"  {ASSETS / 'app-icon.png'}")
    print(f"  {ASSETS / 'app-icon-256.png'} (+ renderer copy under src/assets/)")
    print(f"  {ASSETS / 'sticky-notes.ico'} sizes={ICO_SIZES}")
    print(f"  {ASSETS / 'icon.ico'}")


if __name__ == "__main__":
    main()
