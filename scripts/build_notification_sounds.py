#!/usr/bin/env python3
"""Build the Caja's two notification sounds from their source files (ADR-25).

Run from the repo root on a machine with ffmpeg (no network calls):

    uv run --project backend python scripts/build_notification_sounds.py

Reads the git-ignored sources in audio_raw/sonidos/ and writes the product
assets the Caja plays to frontend/src/sounds/. Vite bundles them with a content
hash in the file name (/assets/pago-<hash>.mp3), like the app's scripts and
styles, so a phone never keeps a stale sound.

Processing: trim leading and trailing silence (about 10 ms kept), 5 ms fades,
cut anything past the maximum length with a 150 ms fade out, then level to the
voice clips' RMS target without passing their peak ceiling (the same values
and the same gain rule as scripts/generate_voice_bank.py), mono MP3 44.1 kHz.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_voice_bank import PROCESSING as VOICE_PROCESSING  # noqa: E402
from generate_voice_bank import gain_for, require_ffmpeg  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SOURCE_DIR = ROOT / "audio_raw" / "sonidos"
OUT_DIR = ROOT / "frontend" / "src" / "sounds"

PROCESSING = {
    "pad_seconds": 0.01,
    "silence_threshold_db": VOICE_PROCESSING["silence_threshold_db"],
    "fade_seconds": 0.005,
    "cut_fade_seconds": 0.15,
    # Shared with the voice clips, so sound and voice sound like one product.
    "target_rms_db": VOICE_PROCESSING["target_rms_db"],
    "peak_ceiling_db": VOICE_PROCESSING["peak_ceiling_db"],
    "sample_rate": VOICE_PROCESSING["sample_rate"],
    "bitrate": "96k",
}


@dataclass(frozen=True)
class Sound:
    name: str
    max_seconds: float


SOUNDS = (Sound("pago", 1.2), Sound("pilon", 2.0))


@dataclass(frozen=True)
class Result:
    name: str
    seconds: float
    cut: bool
    rms_db: float
    peak_db: float


def _run(args: list[str]) -> str:
    return subprocess.run(args, capture_output=True, text=True, check=True).stderr


def trim_chain() -> str:
    """Trim and fade the start, reverse, the same for the (former) end, reverse back."""
    p = PROCESSING
    trim = (
        f"silenceremove=start_periods=1:start_threshold={p['silence_threshold_db']}dB:"
        f"start_silence={p['pad_seconds']}:detection=peak"
    )
    fade = f"afade=t=in:d={p['fade_seconds']}"
    return f"aformat=channel_layouts=mono,{trim},{fade},areverse,{trim},{fade},areverse"


def cut_chain(seconds: float, max_seconds: float) -> str:
    """Nothing when the sound fits; otherwise cut at the maximum with a fade out."""
    if seconds <= max_seconds:
        return ""
    fade = PROCESSING["cut_fade_seconds"]
    return f",atrim=end={max_seconds},afade=t=out:st={max_seconds - fade:.3f}:d={fade}"


def stats(path: Path) -> tuple[float, float, float]:
    """(seconds, RMS dB, peak dB) of an audio file."""
    out = _run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "astats=measure_perchannel=none", "-f", "null", "-"])
    rms = re.findall(r"RMS level dB:\s*(-?[\d.]+|-inf)", out)
    peak = re.findall(r"Peak level dB:\s*(-?[\d.]+|-inf)", out)
    samples = re.findall(r"Number of samples:\s*(\d+)", out)
    if not rms or not peak or not samples:
        raise RuntimeError(f"ffmpeg could not measure {path.name}")
    return int(samples[-1]) / PROCESSING["sample_rate"], float(rms[-1]), float(peak[-1])


def build(sound: Sound, source: Path, out: Path) -> Result:
    rate = str(PROCESSING["sample_rate"])
    with tempfile.TemporaryDirectory() as tmp:
        # 1. Trim to a lossless intermediate, to measure its length.
        trimmed = Path(tmp) / "trimmed.wav"
        _run(["ffmpeg", "-hide_banner", "-nostats", "-y", "-i", str(source), "-af", trim_chain(), "-ac", "1", "-ar", rate, str(trimmed)])
        seconds = stats(trimmed)[0]
        cut = cut_chain(seconds, sound.max_seconds)
        # 2. Cut if needed, then measure what will be heard and level it.
        shaped = Path(tmp) / "shaped.wav"
        _run(["ffmpeg", "-hide_banner", "-nostats", "-y", "-i", str(trimmed), "-af", f"anull{cut}", str(shaped)])
        _, rms, peak = stats(shaped)
        gain = gain_for(rms, peak)
        _run([
            "ffmpeg", "-hide_banner", "-nostats", "-y", "-i", str(shaped), "-af", f"volume={gain:.2f}dB",
            "-ac", "1", "-ar", rate, "-c:a", "libmp3lame", "-b:a", PROCESSING["bitrate"], "-map_metadata", "-1",
            "-f", "mp3", str(out),
        ])  # fmt: skip
    final_seconds, final_rms, final_peak = stats(out)
    return Result(sound.name, final_seconds, bool(cut), final_rms, final_peak)


def main(source_dir: Path = SOURCE_DIR, out_dir: Path = OUT_DIR) -> list[Result]:
    require_ffmpeg()
    missing = [s.name for s in SOUNDS if not (source_dir / f"{s.name}.mp3").is_file()]
    if missing:
        sys.exit(f"Missing source sounds in {source_dir}: {', '.join(m + '.mp3' for m in missing)}")
    out_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for sound in SOUNDS:
        tmp = out_dir / f".{sound.name}.mp3.tmp"
        result = build(sound, source_dir / f"{sound.name}.mp3", tmp)
        tmp.replace(out_dir / f"{sound.name}.mp3")
        results.append(result)
        print(
            f"{sound.name:6} {result.seconds:5.2f} s  RMS {result.rms_db:6.1f} dB  peak {result.peak_db:5.1f} dB"
            f"  {'cut at ' + str(sound.max_seconds) + ' s' if result.cut else 'not cut'}"
        )
    return results


if __name__ == "__main__":
    main()
