"""Mexican cell phone numbers (SPEC 09): 10 digits in, +52XXXXXXXXXX stored.

Spaces, dashes, dots and parentheses are ignored, and an optional leading +52
or 52 is accepted. Anything else is not a number. Logs only ever see the last
four digits (`mask`).
"""

import re

_IGNORED = re.compile(r"[\s\-.()]")
_DIGITS_10 = re.compile(r"[0-9]{10}")


def normalize_mx_phone(raw: str) -> str | None:
    """`+52` and the 10 digits, or None when `raw` is not a Mexican number."""
    if not isinstance(raw, str):
        return None
    text = _IGNORED.sub("", raw)
    if text.startswith("+52"):
        text = text[3:]
    elif text.startswith("52") and len(text) == 12:
        text = text[2:]
    if not _DIGITS_10.fullmatch(text):
        return None
    return "+52" + text


def national(phone_e164: str) -> str:
    """The 10 digits a person types: "+525512345678" -> "5512345678"."""
    return phone_e164.removeprefix("+52")


def mask(phone_e164: str) -> str:
    """Safe for logs: only the last four digits."""
    return "***" + phone_e164[-4:]
