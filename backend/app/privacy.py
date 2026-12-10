"""Payer privacy: the CLABE is fingerprinted and redacted in memory, never stored or logged."""

import hashlib
import hmac
import re
from typing import Any

REDACTED = "[redacted]"
# Any standalone run of exactly 18 digits is treated as a CLABE and redacted, even
# when it is not the payer's (e.g. a merchant account echoed back by pey).
_CLABE_RUN = re.compile(r"(?<!\d)\d{18}(?!\d)")
# Keys whose value is always an account number, whatever its format.
_ACCOUNT_KEY = re.compile(r"clabe|account_?number|cuenta", re.IGNORECASE)


def clabe_digits(value: Any) -> str:
    """Digits of a CLABE as received (string or number); empty string if none."""
    if value is None or isinstance(value, bool):
        return ""
    if isinstance(value, float):
        if not value.is_integer():
            return ""
        value = int(value)
    if isinstance(value, int):
        # A CLABE sent as a JSON number loses its leading zero (bank codes 002..099).
        return str(value).zfill(18) if value >= 0 else ""
    return "".join(ch for ch in str(value) if ch.isdigit())


def payer_fingerprint(digits: str, pepper: str) -> str:
    """HMAC-SHA256(pepper, clabe_digits) as hex. Stable while the pepper never changes."""
    if not pepper:
        raise RuntimeError("PAYER_FINGERPRINT_PEPPER is not configured")
    return hmac.new(pepper.encode(), digits.encode(), hashlib.sha256).hexdigest()


def scrub_clabe(text: str | None, clabe: str) -> str | None:
    """Replace every occurrence of the payer CLABE digits in `text` with "[redacted]".

    Used on the tracking key before it is stored (SPEC 02 section 5.8): whether a
    real tracking key embeds the payer CLABE is unverified, so it is never trusted.
    """
    if text is None or not clabe:
        return text
    return text.replace(clabe, REDACTED)


def redact(value: Any, clabe: str = "") -> Any:
    """Deep copy of a JSON value with every CLABE occurrence replaced by "[redacted]".

    Covers: any value under a CLABE-like key, the payer CLABE as a substring or a
    number anywhere, and any standalone 18-digit run.
    """
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, item in value.items():
            if _ACCOUNT_KEY.search(str(key)) and item not in (None, ""):
                out[key] = REDACTED
            else:
                out[key] = redact(item, clabe)
        return out
    if isinstance(value, list):
        return [redact(item, clabe) for item in value]
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not value.is_integer():
            return value
        # 17 or 18 digits: a CLABE as a number (leading zero lost). No amount or
        # timestamp is that long.
        if len(str(abs(int(value)))) in (17, 18):
            return REDACTED
        return value
    if isinstance(value, str):
        text = value.replace(clabe, REDACTED) if clabe else value
        return _CLABE_RUN.sub(REDACTED, text)
    return value
