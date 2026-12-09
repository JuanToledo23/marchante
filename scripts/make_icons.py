#!/usr/bin/env python3
"""Generate the PWA PNG icons from the same "M" shape as frontend/public/favicon.svg.

    uv run --with pillow python scripts/make_icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "icons"
GREEN = (15, 107, 58, 255)
WHITE = (255, 255, 255, 255)
# The "M" path of favicon.svg on a 64x64 grid.
M_SHAPE = [(14, 46), (14, 18), (20, 18), (32, 34), (44, 18), (50, 18), (50, 46), (43, 46), (43, 30), (32, 43), (21, 30), (21, 46)]


def icon(size: int, *, maskable: bool) -> Image.Image:
    scale = 4  # supersample for smooth edges
    big = size * scale
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if maskable:
        draw.rectangle((0, 0, big, big), fill=GREEN)
        inner = 0.6  # keep the glyph inside the maskable safe zone
    else:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 14 / 64), fill=GREEN)
        inner = 1.0
    unit = big * inner / 64
    offset = big * (1 - inner) / 2
    draw.polygon([(offset + x * unit, offset + y * unit) for x, y in M_SHAPE], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    icon(192, maskable=False).save(OUT / "icon-192.png")
    icon(512, maskable=False).save(OUT / "icon-512.png")
    icon(512, maskable=True).save(OUT / "icon-maskable-512.png")
    icon(180, maskable=True).convert("RGB").save(OUT / "apple-touch-icon.png")
    print(f"Icons written to {OUT}")


if __name__ == "__main__":
    main()
