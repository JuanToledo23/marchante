"""CLABE checks (SPEC 10). The full CLABE lives only in memory, for one request:
it is never stored, logged or returned. Only `last4` and `mask` leave here.
"""

from app.banks import bank_name_for

CLABE_LENGTH = 18
_WEIGHTS = (3, 7, 1)

# Exact copy (SPEC 10).
ERR_CLABE_LENGTH = "Escribe los 18 números de tu CLABE."
ERR_CLABE_INVALID = "Esa CLABE no es correcta. Revísala con calma."


def clabe_digits(raw: str) -> str:
    """What was typed without spaces (the only thing ignored)."""
    return "".join(str(raw or "").split())


def check_digit(first_17: str) -> int:
    """Weights 3, 7, 1 repeating; each product mod 10; (10 - sum mod 10) mod 10."""
    total = sum((int(d) * _WEIGHTS[i % 3]) % 10 for i, d in enumerate(first_17))
    return (10 - total % 10) % 10


def clabe_error(raw: str) -> str | None:
    """None when `raw` is a valid CLABE, else the exact error to show."""
    digits = clabe_digits(raw)
    if len(digits) != CLABE_LENGTH or not digits.isascii() or not digits.isdigit():
        return ERR_CLABE_LENGTH
    if check_digit(digits[:17]) != int(digits[17]):
        return ERR_CLABE_INVALID
    return None


def bank_for_clabe(digits: str) -> str | None:
    """Bank name from the CLABE's first 3 digits (the bank table), or None."""
    return bank_name_for(digits[:3]) if len(digits) >= 3 and digits[:3].isdigit() else None


def last4(digits: str) -> str:
    return digits[-4:]


def mask(digits: str) -> str:
    """Safe for logs: only the last 4 digits."""
    return "***" + digits[-4:]
