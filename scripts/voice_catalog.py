"""The Chalán's phrase catalog: every clip the Caja can play (SPEC 05 section 4).

This module is the single source of truth for clip ids and their texts. The
generator (`scripts/generate_voice_bank.py`) sends these texts to ElevenLabs;
the Caja (`frontend/src/lib/voiceClips.ts`) maps a payment to these ids with
the same composition rules, checked by a shared fixture
(`scripts/voice/composition_cases.json`) on both sides.

Every clip is a complete short sentence ending in a period, generated on its
own, except `rec-mil-*`, whose sentence continues in a `p-*` clip. Numbers are
written in words, never digits.
"""

import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for candidate in (ROOT / "backend", ROOT):  # repo checkout, or /app in the image
    if (candidate / "app" / "__init__.py").is_file():
        sys.path.insert(0, str(candidate))
        break

from app.banks import bank_name_for  # noqa: E402

BANKS_FILE = ROOT / "scripts" / "voice" / "banks.json"

GROUPS = ("amounts", "banks", "pilon", "fixed")

# --- Numbers in words ----------------------------------------------------------------

_UNITS = [
    "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
    "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete",
    "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés",
    "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
]  # fmt: skip
_TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"]
_HUNDREDS = [
    "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos",
    "seiscientos", "setecientos", "ochocientos", "novecientos",
]  # fmt: skip


def number_words(n: int, *, apocope: bool = False) -> str:
    """1..999 in Spanish words; 1000 is "mil" (never "un mil").

    With `apocope` (before "pesos", "centavos" or "mil") a final "uno" is
    shortened: "un", "veintiún", "treinta y un", "ciento un".
    """
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 1000:
        raise ValueError(f"number_words takes 1..1000, got {n!r}")
    if n == 1000:
        return "mil"
    if n == 100:
        return "cien"
    hundreds, rest = divmod(n, 100)
    parts = [_HUNDREDS[hundreds]] if hundreds else []
    if rest:
        if rest < 30:
            parts.append(_UNITS[rest])
        else:
            tens, unit = divmod(rest, 10)
            parts.append(f"{_TENS[tens]} y {_UNITS[unit]}" if unit else _TENS[tens])
    words = " ".join(parts)
    if apocope:
        if words.endswith("veintiuno"):
            words = words[: -len("veintiuno")] + "veintiún"
        elif words == "uno" or words.endswith(" uno"):
            words = words[:-1]
    return words


# Purchases ("compras") are feminine. Exactly what the Caja says today
# (frontend/src/lib/countToSpanish.ts, countToSpanishFeminine).
_FEMININE = [
    "", "una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
    "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho",
    "diecinueve", "veinte",
]  # fmt: skip

PILON_EVERY_MIN = 2
PILON_EVERY_MAX = 20

# --- Clips ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Clip:
    id: str
    text: str
    group: str


def _pesos(n: int) -> str:
    return "un peso" if n == 1 else f"{number_words(n, apocope=True)} pesos"


def _centavos(n: int) -> str:
    return "un centavo" if n == 1 else f"{number_words(n, apocope=True)} centavos"


def _thousands(t: int) -> str:
    return "mil" if t == 1 else f"{number_words(t, apocope=True)} mil"


def amount_clips() -> list[Clip]:
    clips: list[Clip] = []
    add = lambda id_, text: clips.append(Clip(id_, text, "amounts"))  # noqa: E731
    for p in range(1, 1000):
        add(f"rec-p-{p:03d}", f"Recibiste {_pesos(p)}.")
    for c in range(1, 100):
        add(f"rec-c-{c:02d}", f"Recibiste {_centavos(c)}.")
    for t in range(1, 100):
        add(f"rec-mil-pesos-{t:02d}", f"Recibiste {_thousands(t)} pesos.")
    for t in range(1, 100):
        add(f"rec-mil-{t:02d}", f"Recibiste {_thousands(t)}")  # continues in a p-* clip
    for r in range(1, 1000):
        # After "mil": "mil un pesos", so p-001 is "un pesos." on purpose.
        add(f"p-{r:03d}", f"{number_words(r, apocope=True)} pesos.")
    for c in range(1, 100):
        add(f"con-c-{c:02d}", f"Con {_centavos(c)}.")
    return clips


@dataclass(frozen=True)
class Bank:
    code: str
    display_name: str
    spoken_name: str
    codi_name: str
    # In Banco de México's table of CoDi participants (scripts/voice/banks.json "source").
    codi: bool


def load_banks(path: Path = BANKS_FILE) -> list[Bank]:
    """Every bank with a clip: the app's whole catalog. The display name is the app's own name for the code."""
    data = json.loads(path.read_text(encoding="utf-8"))
    banks = []
    for entry in data["banks"]:
        code = str(entry["code"])
        display = bank_name_for(code)
        if display is None:
            raise ValueError(f"{path.name}: code {code} is not in backend/app/banks.py")
        spoken = (entry.get("spoken_name") or display).strip()
        banks.append(
            Bank(
                code=code,
                display_name=display,
                spoken_name=spoken,
                codi_name=entry.get("codi_name", ""),
                codi=bool(entry.get("codi", False)),
            )
        )
    return banks


def bank_clip_id(code: str) -> str:
    return f"banco-{code}"


def bank_clips(banks: list[Bank] | None = None) -> list[Clip]:
    return [Clip(bank_clip_id(b.code), f"De {b.spoken_name}.", "banks") for b in banks or load_banks()]


def pilon_progress_id(k: int, n: int) -> str:
    return f"lleva-{k}-de-{n}"


def pilon_progress_text(k: int, n: int) -> str:
    """Exactly the Caja's sentence: "Lleva tres de cinco." (frontend/src/lib/pilon.ts)."""
    return f"Lleva {_FEMININE[k]} de {_FEMININE[n]}."


def pilon_clips() -> list[Clip]:
    return [
        Clip(pilon_progress_id(k, n), pilon_progress_text(k, n), "pilon")
        for n in range(PILON_EVERY_MIN, PILON_EVERY_MAX + 1)
        for k in range(1, n)
    ]


# Every fixed phrase the Caja speaks (SPEC 05 section 4.4), with today's
# wording and a final period. "saludo" is new and, with the voice bank, takes
# the place of "Sonido activado" on "Activar sonido" (which therefore has no
# clip: without the bank the phone's voice says it, as before). The Caja says
# nothing else on its own: a purchase under the minimum is simply not counted,
# with no sentence of its own.
FIXED_TEXTS: dict[str, str] = {
    "pilon": "Le toca su pilón.",
    "sin-conexion": "Sin conexión.",
    "conexion-recuperada": "Conexión recuperada.",
    "saludo": "Ya llegó su Chalán. Yo le aviso cada pago.",
}


def fixed_clips() -> list[Clip]:
    return [Clip(id_, text, "fixed") for id_, text in FIXED_TEXTS.items()]


def catalog(banks: list[Bank] | None = None) -> list[Clip]:
    """Every clip, in a stable order: amounts, banks, pilón, fixed."""
    return amount_clips() + bank_clips(banks) + pilon_clips() + fixed_clips()


# --- Composition (mirrored by frontend/src/lib/voiceClips.ts) ----------------------------

MAX_PESOS_IN_CLIPS = 99_999


def compose_amount(amount_centavos: float) -> list[str] | None:
    """Clip ids that say an amount, or None when the phone's voice must say it."""
    if not isinstance(amount_centavos, (int, float)) or isinstance(amount_centavos, bool):
        return None
    if not math.isfinite(amount_centavos) or amount_centavos <= 0:
        return None
    # Same rounding as the Caja (Math.round: halves go up).
    total = math.floor(amount_centavos + 0.5)
    pesos, cents = divmod(total, 100)
    if total <= 0 or pesos > MAX_PESOS_IN_CLIPS:
        return None
    if pesos == 0:
        return [f"rec-c-{cents:02d}"]
    if pesos <= 999:
        ids = [f"rec-p-{pesos:03d}"]
    else:
        thousands, rest = divmod(pesos, 1000)
        ids = [f"rec-mil-pesos-{thousands:02d}"] if rest == 0 else [f"rec-mil-{thousands:02d}", f"p-{rest:03d}"]
    if cents:
        ids.append(f"con-c-{cents:02d}")
    return ids


def compose_pilon(position: int | None, every: int | None, reward: bool, say_progress: bool) -> list[str] | None:
    """The pilón sentence as clip ids: [] when nothing is said, None when no clip fits."""
    if position is None or every is None:
        return []
    if reward:
        return ["pilon"]
    if not say_progress:
        return []
    if PILON_EVERY_MIN <= every <= PILON_EVERY_MAX and 1 <= position < every:
        return [pilon_progress_id(position, every)]
    return None


def by_id(clips: list[Clip]) -> dict[str, Clip]:
    return {clip.id: clip for clip in clips}


def totals(clips: list[Clip]) -> dict[str, tuple[int, int]]:
    """Clips and characters per group, plus "total"."""
    out: dict[str, tuple[int, int]] = {}
    for group in GROUPS:
        in_group = [c for c in clips if c.group == group]
        out[group] = (len(in_group), sum(len(c.text) for c in in_group))
    out["total"] = (len(clips), sum(len(c.text) for c in clips))
    return out


if __name__ == "__main__":
    for name, (count, chars) in totals(catalog()).items():
        print(f"{name:8} {count:5} clips {chars:7} characters")
