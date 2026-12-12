"""The share image of the public page (SPEC 07 section 5).

Every page is the same `index.html`, so the server adds the Open Graph image
tags to the HTML it returns for `/` only: a shared link to the public page
shows the wordmark on cream; no other page (Caja, owner, admin, QR, poster,
privacy notice) carries them. The image is a static file built by
`scripts/build_brand_assets.py` and served from this site.
"""

import html

from app.config import get_settings

SHARE_IMAGE_PATH = "/share.png"
SHARE_IMAGE_WIDTH = 1200
SHARE_IMAGE_HEIGHT = 630
SHARE_IMAGE_ALT = "Marchante, escrito en letras de rótulo de mercado"


def public_page_html(index_html: str, path: str, base_url: str | None = None) -> str:
    """The app's HTML for `/` with the share image tags; other paths unchanged.
    The image's absolute address uses APP_BASE_URL (Open Graph needs one)."""
    if path != "":
        return index_html
    base = (base_url if base_url is not None else get_settings().app_base_url).rstrip("/")
    values = (
        ("property", "og:url", f"{base}/"),
        ("property", "og:image", f"{base}{SHARE_IMAGE_PATH}"),
        ("property", "og:image:type", "image/png"),
        ("property", "og:image:width", str(SHARE_IMAGE_WIDTH)),
        ("property", "og:image:height", str(SHARE_IMAGE_HEIGHT)),
        ("property", "og:image:alt", SHARE_IMAGE_ALT),
        ("name", "twitter:card", "summary_large_image"),
    )
    tags = "".join(
        f'    <meta {attr}="{html.escape(key, quote=True)}" content="{html.escape(value, quote=True)}" />\n'
        for attr, key, value in values
    )
    return index_html.replace("</head>", f"{tags}  </head>", 1)
