"""Web app manifests of the private pages (SPEC 06 section 4.1).

`/caja/{token}` and `/dueno/{token}` each get their own manifest, so the phone
installs that very page: `start_url` and `scope` are the private page itself.
They are served under /api/ (no-store, noindex, never touched by the service
worker) and only for a valid link; anything else is 404.

The HTML of those pages points at them: `private_page_html` rewrites the
manifest link (and adds the iOS home-screen title) in the HTML the server
returns, so no script is needed for it.
"""

import html
import re
from typing import Any
from urllib.parse import quote

from fastapi.responses import JSONResponse

# Same icons and colors as frontend/public/manifest.webmanifest: the green M
# square and the palette's crema and verde profundo (SPEC 07).
ICONS = [
    {"src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png"},
    {"src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
    {"src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
]
BACKGROUND_COLOR = "#f8f1df"
THEME_COLOR = "#326a51"

# page prefix -> (manifest URL template, name, short_name)
PAGES = {
    "caja": ("/api/caja/{token}/manifest.webmanifest", "Marchante — Caja", "Caja"),
    "dueno": ("/api/owner/{token}/manifest.webmanifest", "Marchante — Mi puesto", "Mi puesto"),
    # SPEC 09: the owner's panel behind the session; "token" is the stall's public id.
    "mi-puesto": ("/api/mi-puesto/{token}/manifest.webmanifest", "Marchante — Mi puesto", "Mi puesto"),
}

_MANIFEST_LINK = re.compile(r'<link\s+rel="manifest"[^>]*>')
_PRIVATE_PATH = re.compile(r"^(caja|dueno|mi-puesto)/([^/]+)")


def manifest_response(page: str, token: str) -> JSONResponse:
    _, name, short_name = PAGES[page]
    path = f"/{page}/{quote(token, safe='')}"
    body: dict[str, Any] = {
        "id": path,
        "name": name,
        "short_name": short_name,
        "lang": "es-MX",
        "dir": "ltr",
        "start_url": path,
        "scope": path,
        "display": "standalone",
        "orientation": "portrait",
        "background_color": BACKGROUND_COLOR,
        "theme_color": THEME_COLOR,
        "icons": ICONS,
    }
    return JSONResponse(body, media_type="application/manifest+json")


def private_page_html(index_html: str, path: str) -> str:
    """The app's HTML for /caja/{token} or /dueno/{token}, pointing at that page's
    manifest and titled for the iPhone home screen. Other paths: unchanged."""
    match = _PRIVATE_PATH.match(path)
    if not match:
        return index_html
    page, token = match.groups()
    template, _, short_name = PAGES[page]
    href = html.escape(template.format(token=quote(token, safe="")), quote=True)
    tags = (
        f'<link rel="manifest" href="{href}" />\n    '
        f'<meta name="apple-mobile-web-app-title" content="{html.escape(short_name)}" />'
    )
    if _MANIFEST_LINK.search(index_html):
        return _MANIFEST_LINK.sub(lambda _: tags, index_html, count=1)
    return index_html.replace("</head>", f"    {tags}\n  </head>", 1)
