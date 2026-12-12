#!/usr/bin/env python3
"""Build every brand asset from the one source image (SPEC 07 section 3).

    uv run --with pillow python scripts/build_brand_assets.py

Reads brand/source/identidad-original.jpeg (a 2688x1512 concept board) and
takes exactly two things from it: the "Marchante" wordmark and the green
square with the M. Everything else on the board is ignored. No network calls;
running it twice writes identical files. Pillow is a development tool only
(it is not in the production image).

Writes:
  brand/wordmark-color.png        the wordmark, transparent, native resolution
  brand/wordmark-black.png        one solid color, for one-color printing
  brand/app-icon-source.png       the green M square, native resolution, full bleed
  frontend/src/assets/brand/      the wordmarks for the pages, WebP (bundled, hashed)
  frontend/public/icons/          app icons, maskable icon, apple-touch-icon, favicons
  frontend/public/share.png       1200x630 share image for the public page
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "brand" / "source" / "identidad-original.jpeg"
BRAND_OUT = ROOT / "brand"
WEB_OUT = ROOT / "frontend" / "src" / "assets" / "brand"
ICONS_OUT = ROOT / "frontend" / "public" / "icons"
SHARE_OUT = ROOT / "frontend" / "public" / "share.png"

# --- Crop boxes on the source (left, top, right, bottom), in source pixels -----

# Search area of the wordmark, flourishes included. The mock poster on the board
# reaches into its lower right corner; that corner is cut away below.
WORDMARK_SEARCH = (140, 150, 1900, 815)
# Anything at or right of x and at or below y belongs to the mock poster.
WORDMARK_EXCLUDE_FROM = (1290, 745)
# Extra transparent margin around the tight crop, in source pixels.
WORDMARK_MARGIN = 6

# The green square with the M (its straight edges, found by measuring the board).
ICON_SQUARE = (2006, 152, 2507, 653)
# Corner radius of that square, as a fraction of its side.
ICON_CORNER = 0.19
# Inset that leaves out the square's drop shadow and soft painted edge.
ICON_INSET = 5
# The M alone (for the tiny favicons, where the frame would be noise), inside ICON_SQUARE.
ICON_M_ONLY = (92, 92, 409, 409)

# --- Colors and thresholds ---------------------------------------------------------

# The board's paper (cream), sampled around the wordmark.
PAPER = (248, 241, 222)
# Colour distance from the paper (sum of channel differences) at which a pixel
# starts to be ink, and at which it is fully ink. Between them: soft edge.
ALPHA_LOW = 28
ALPHA_HIGH = 150
# A pixel is ink for the tight crop when it is this far from the paper.
INK_DISTANCE = 90
# Closing radius that fills light brush streaks inside the strokes (never the
# counters of a, e, o, which are much larger).
FILL_STREAKS = 5
# Below this distance a pixel is bare paper and is never filled in.
PAINTED_DISTANCE = 45
# One-colour wordmark: how far (px) the black outline reaches from a letter's
# painted body, and how far a green shadow reaches from the letter.
OUTLINE_REACH = 7
SHADOW_REACH = 30
# Ink pieces smaller than this (px) are leftover specks, not part of a letter.
MIN_SPECK = 120

# The painted colours of the wordmark, sampled from the board's swatches.
INKS = {
    "orange": (228, 97, 53),
    "yellow": (237, 181, 68),
    "green": (50, 106, 81),
    "black": (24, 25, 20),
}
# The green square's paint, sampled as the median of its pixels.
ICON_GREEN = (48, 105, 80)
# Cream of the share image (the palette's "crema").
CREAM = (251, 246, 233)

# Web copies: the pages never show the wordmark wider than about 560 CSS px.
WEB_WORDMARK_WIDTH = 1120
WEB_QUALITY = 88
SHARE_SIZE = (1200, 630)
SHARE_WORDMARK_WIDTH = 900


def load_source() -> Image.Image:
    if not SOURCE.is_file():
        raise SystemExit(f"Missing source image: {SOURCE}")
    return Image.open(SOURCE).convert("RGB")


def paper_distance(img: Image.Image) -> Image.Image:
    """Per pixel: sum of |channel - paper|, clipped to 0..255 (mode L)."""
    paper = Image.new("RGB", img.size, PAPER)
    diff = ImageChops.difference(img, paper)
    r, g, b = diff.split()
    return ImageChops.add(ImageChops.add(r, g), b)


def ramp(lum: Image.Image, low: int, high: int) -> Image.Image:
    scale = 255 / (high - low)
    return lum.point(lambda v: 0 if v <= low else 255 if v >= high else round((v - low) * scale))


def wordmark_crop(src: Image.Image) -> tuple[Image.Image, Image.Image]:
    """The wordmark area and its alpha (soft edges, filled strokes, nothing else)."""
    area = src.crop(WORDMARK_SEARCH)
    dist = paper_distance(area)
    soft = ramp(dist, ALPHA_LOW, ALPHA_HIGH)
    hard = dist.point(lambda v: 255 if v >= INK_DISTANCE else 0)
    # Close the light streaks inside the strokes (dilate, then erode).
    size = FILL_STREAKS * 2 + 1
    closed = hard.filter(ImageFilter.MaxFilter(size)).filter(ImageFilter.MinFilter(size))
    # ...but only where there is paint: a narrow gap of bare paper between two
    # strokes stays transparent (otherwise it shows as a cream sliver on white).
    painted = dist.point(lambda v: 255 if v >= PAINTED_DISTANCE else 0)
    alpha = ImageChops.lighter(soft, ImageChops.multiply(closed, painted))
    # Remove the mock poster's corner.
    ex, ey = WORDMARK_EXCLUDE_FROM
    sx, sy = WORDMARK_SEARCH[:2]
    ImageDraw.Draw(alpha).rectangle((ex - sx, ey - sy, area.width, area.height), fill=0)
    # Drop specks (paper grain) that are not near real ink.
    near_ink = hard.filter(ImageFilter.MaxFilter(9))
    alpha = ImageChops.multiply(alpha, near_ink)
    return area, alpha


def decontaminate(area: Image.Image, alpha: Image.Image) -> Image.Image:
    """Undo the paper showing through the soft edge: colour = paper + (pixel - paper) / alpha."""
    px = area.load()
    ap = alpha.load()
    out = Image.new("RGBA", area.size, (0, 0, 0, 0))
    op = out.load()
    for y in range(area.height):
        for x in range(area.width):
            a = ap[x, y]
            if a == 0:
                continue
            k = 255 / a
            r, g, b = px[x, y]
            op[x, y] = (
                max(0, min(255, round(PAPER[0] + (r - PAPER[0]) * k))),
                max(0, min(255, round(PAPER[1] + (g - PAPER[1]) * k))),
                max(0, min(255, round(PAPER[2] + (b - PAPER[2]) * k))),
                a,
            )
    return out


def tight(img: Image.Image, margin: int) -> Image.Image:
    box = img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    assert box, "empty wordmark"
    left, top, right, bottom = box
    return img.crop((left - margin, top - margin, right + margin, bottom + margin))


def ink_labels(rgb: Image.Image) -> Image.Image:
    """Nearest painted colour per pixel: 0 orange, 1 yellow, 2 green, 3 black (mode L)."""
    palette_img = Image.new("P", (1, 1))
    flat: list[int] = []
    for colour in INKS.values():
        flat.extend(colour)
    # Unused entries repeat the first ink, so every pixel lands on one of the four.
    flat.extend(list(INKS["orange"]) * (256 - len(INKS)))
    palette_img.putpalette(flat)
    quantized = rgb.quantize(palette=palette_img, dither=Image.Dither.NONE)
    labels = Image.frombytes("L", quantized.size, quantized.tobytes())  # palette indices
    # Smooth the brush texture: a pixel takes the most common label around it.
    return labels.filter(ImageFilter.ModeFilter(5))


def one_colour(color_mark: Image.Image) -> Image.Image:
    """
    Solid black built from the letter shapes, not a threshold: each letter's
    painted body (orange and its yellow inline) plus the black outline that
    hugs it become black; the yellow inline stays open (paper), like the
    painted highlight; the green 3D shadow and the shadow's own outline are
    dropped, so the letters never melt into one blob. Green strokes far from
    any letter are flourishes and stay.
    """
    alpha = color_mark.getchannel("A")
    rgb = Image.new("RGB", color_mark.size, PAPER)
    rgb.paste(color_mark.convert("RGB"), mask=alpha)
    labels = ink_labels(rgb)
    solid = alpha.point(lambda v: 255 if v >= 128 else 0)

    def is_label(n: int) -> Image.Image:
        return ImageChops.multiply(labels.point(lambda v: 255 if v == n else 0), solid)

    def grow(mask: Image.Image, radius: int) -> Image.Image:
        return mask.filter(ImageFilter.MaxFilter(radius * 2 + 1))

    def shrink(mask: Image.Image, radius: int) -> Image.Image:
        return mask.filter(ImageFilter.MinFilter(radius * 2 + 1))

    orange, yellow, green, black = (is_label(n) for n in range(4))
    # The painted body, with brush specks closed.
    body = shrink(grow(ImageChops.lighter(orange, yellow), 2), 2)
    outline = ImageChops.multiply(black, grow(body, OUTLINE_REACH))
    letters = ImageChops.lighter(body, outline)
    flourish = ImageChops.subtract(green, grow(letters, SHADOW_REACH))
    ink = ImageChops.lighter(letters, flourish)
    # The yellow inline, without its specks, is an opening in the letter.
    inline = grow(shrink(ImageChops.multiply(yellow, shrink(body, 1)), 1), 1)
    ink = ImageChops.subtract(ink, inline)
    # Clean edges: drop noise and stray specks, then a light anti-aliasing blur.
    ink = drop_specks(ink.filter(ImageFilter.MedianFilter(5)), MIN_SPECK)
    ink = ink.filter(ImageFilter.GaussianBlur(0.8))
    out = Image.new("RGBA", color_mark.size, (0, 0, 0, 0))
    out.putalpha(ink)
    return out


def drop_specks(mask: Image.Image, min_pixels: int) -> Image.Image:
    """Clear every 8-connected piece of a 0/255 mask smaller than min_pixels."""
    width, height = mask.size
    data = bytearray(mask.point(lambda v: 255 if v >= 128 else 0).tobytes())
    seen = bytearray(len(data))
    for start in range(len(data)):
        if not data[start] or seen[start]:
            continue
        piece = [start]
        seen[start] = 1
        i = 0
        while i < len(piece):
            at = piece[i]
            i += 1
            y, x = divmod(at, width)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < height and 0 <= nx < width:
                        n = ny * width + nx
                        if data[n] and not seen[n]:
                            seen[n] = 1
                            piece.append(n)
        if len(piece) < min_pixels:
            for at in piece:
                data[at] = 0
    return Image.frombytes("L", mask.size, bytes(data))


def rounded_mask(size: int, radius: float, supersample: int = 4) -> Image.Image:
    big = Image.new("L", (size * supersample, size * supersample), 0)
    ImageDraw.Draw(big).rounded_rectangle(
        (0, 0, size * supersample - 1, size * supersample - 1), radius=round(radius * supersample), fill=255
    )
    return big.resize((size, size), Image.Resampling.LANCZOS)


def icon_art(src: Image.Image) -> Image.Image:
    """The green square, full bleed: its painted inside, with the rounded corners filled in green."""
    left, top, right, bottom = ICON_SQUARE
    side = right - left
    square = src.crop(ICON_SQUARE)
    inner = rounded_mask(side - 2 * ICON_INSET, side * ICON_CORNER - ICON_INSET)
    art = Image.new("RGB", (side, side), ICON_GREEN)
    art.paste(square.crop((ICON_INSET, ICON_INSET, side - ICON_INSET, side - ICON_INSET)), (ICON_INSET, ICON_INSET), inner)
    return art


def resize(img: Image.Image, size: tuple[int, int]) -> Image.Image:
    return img.resize(size, Image.Resampling.LANCZOS)


def any_icon(art: Image.Image, size: int) -> Image.Image:
    """Rounded square on transparency, like the board's app icon."""
    out = resize(art, (size, size)).convert("RGBA")
    out.putalpha(rounded_mask(size, size * ICON_CORNER))
    return out


def maskable_icon(art: Image.Image, size: int, scale: float = 0.86) -> Image.Image:
    """Green to the edges; the M well inside the central safe circle (80% of the side)."""
    inner = round(size * scale)
    out = Image.new("RGB", (size, size), ICON_GREEN)
    piece = resize(art, (inner, inner))
    # Feather the edge so the painted square blends into the flat green.
    feather = Image.new("L", (inner, inner), 0)
    ImageDraw.Draw(feather).rectangle((6, 6, inner - 7, inner - 7), fill=255)
    feather = feather.filter(ImageFilter.GaussianBlur(4))
    offset = (size - inner) // 2
    out.paste(piece, (offset, offset), feather)
    return out


def favicon(src: Image.Image, size: int) -> Image.Image:
    """The M alone on green, rounded: the frame would be noise at 16-32 px."""
    left, top, _, _ = ICON_SQUARE
    m_left, m_top, m_right, m_bottom = ICON_M_ONLY
    m = src.crop((left + m_left, top + m_top, left + m_right, top + m_bottom))
    out = resize(m, (size, size)).convert("RGBA")
    out.putalpha(rounded_mask(size, size * 0.2))
    return out


def share_image(color_mark: Image.Image) -> Image.Image:
    out = Image.new("RGB", SHARE_SIZE, CREAM)
    width = min(SHARE_WORDMARK_WIDTH, color_mark.width)  # never upscaled
    height = round(color_mark.height * width / color_mark.width)
    mark = resize(color_mark, (width, height))
    out.paste(mark, ((SHARE_SIZE[0] - width) // 2, (SHARE_SIZE[1] - height) // 2), mark)
    return out


def web_copy(img: Image.Image, width: int) -> Image.Image:
    if img.width <= width:
        return img
    return resize(img, (width, round(img.height * width / img.width)))


def save_png(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # No metadata, fixed settings: the same input always gives the same bytes.
    img.save(path, format="PNG", optimize=True)
    print(f"  {path.relative_to(ROOT)}  {img.width}x{img.height}")


def save_webp(img: Image.Image, path: Path, *, lossless: bool) -> None:
    """The pages' copies: WebP keeps the soft edges at a fraction of the PNG's weight."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if lossless:
        img.save(path, format="WEBP", lossless=True, method=6)
    else:
        img.save(path, format="WEBP", quality=WEB_QUALITY, alpha_quality=100, method=6)
    print(f"  {path.relative_to(ROOT)}  {img.width}x{img.height}")


def main() -> None:
    src = load_source()
    print(f"Source: {SOURCE.relative_to(ROOT)} {src.width}x{src.height}")

    area, alpha = wordmark_crop(src)
    color_mark = tight(decontaminate(area, alpha), WORDMARK_MARGIN)
    black_mark = one_colour(color_mark)
    art = icon_art(src)
    print(f"Wordmark crop: {color_mark.width}x{color_mark.height} (native)")
    print(f"Icon square: {art.width}x{art.height} (native); M alone: "
          f"{ICON_M_ONLY[2] - ICON_M_ONLY[0]}x{ICON_M_ONLY[3] - ICON_M_ONLY[1]}")

    print("Brand masters:")
    save_png(color_mark, BRAND_OUT / "wordmark-color.png")
    save_png(black_mark, BRAND_OUT / "wordmark-black.png")
    save_png(art, BRAND_OUT / "app-icon-source.png")

    print("Pages (bundled by Vite):")
    save_webp(web_copy(color_mark, WEB_WORDMARK_WIDTH), WEB_OUT / "wordmark.webp", lossless=False)
    save_webp(web_copy(black_mark, WEB_WORDMARK_WIDTH), WEB_OUT / "wordmark-black.webp", lossless=True)

    print("Icons:")
    for size in (192, 512):
        if size > art.width:
            print(f"  note: icon-{size} is upscaled from {art.width} px")
        save_png(any_icon(art, size), ICONS_OUT / f"icon-{size}.png")
    save_png(maskable_icon(art, 512), ICONS_OUT / "icon-maskable-512.png")
    save_png(resize(art, (180, 180)), ICONS_OUT / "apple-touch-icon.png")
    for size in (32, 16):
        save_png(favicon(src, size), ICONS_OUT / f"favicon-{size}.png")

    print("Share image:")
    save_png(share_image(color_mark), SHARE_OUT)


if __name__ == "__main__":
    main()
