#!/usr/bin/env python3
"""Generate the Chalán's voice bank with ElevenLabs (SPEC 05 section 5).

Run from the repo root on a machine with ffmpeg:

    uv run --project backend python scripts/generate_voice_bank.py              # plan (spends nothing)
    uv run --project backend python scripts/generate_voice_bank.py plan --texts banks
    uv run --project backend python scripts/generate_voice_bank.py check        # one 3-character request
    uv run --project backend python scripts/generate_voice_bank.py sample       # 14 clips + previews
    uv run --project backend python scripts/generate_voice_bank.py run          # everything pending
    uv run --project backend python scripts/generate_voice_bank.py redo rec-p-187 banco-40012
    uv run --project backend python scripts/generate_voice_bank.py reprocess    # no API calls

The API key is read from ELEVENLABS_API_KEY, or from the git-ignored `.env` at
the repo root. It is never printed, logged or written anywhere.

Files:
  audio_raw/      raw downloads, one per (text, voice, settings, seed); git-ignored.
                  Kept so clips can be reprocessed without spending credits.
  audio_preview/  stitched previews from `sample`; git-ignored.
  frontend/public/voz/{id}.{hash8}.mp3 and manifest.json: the product assets
                  the Caja plays (served at /voz/). Committed by hand.

Runs are resumable: a clip whose final file matches its hash is skipped, files
are written under a temporary name and renamed, and the manifest is saved after
every clip. A quota error stops the run cleanly (exit code 3); run it again
once there is credit and it continues where it stopped.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, TextIO

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice_catalog as vc  # noqa: E402

# --- Configuration: change the voice in one place --------------------------------------

API_BASE = "https://api.elevenlabs.io"
VOICE_ID = "cftB69sX0quoFhhTqNRA"  # "JavierVite - Serious & Friendly"
VOICE_NAME = "JavierVite - Serious & Friendly"
MODEL_ID = "eleven_v4"
BASE_SEED = 20261211
# Sent with every request. Parameter names from the API reference
# (POST /v1/text-to-speech/{voice_id}), read on 2026-12-11.
GENERATION = {
    "language_code": "es",
    "voice_settings": {"stability": 0.5, "similarity_boost": 0.75},
    "output_format": "mp3_44100_128",  # query parameter; the raw download
}
# Post-processing with ffmpeg (part of the file-name hash: a change re-renders
# every clip from audio_raw/ without calling the API).
PROCESSING = {
    "pad_seconds": 0.02,
    "silence_threshold_db": -50,
    "fade_seconds": 0.005,
    "target_rms_db": -18.0,
    "peak_ceiling_db": -1.0,
    "sample_rate": 44100,
    "bitrate": "64k",
}
# Silence between clips of one announcement: the same value as the Caja's
# CLIP_GAP_MS (frontend/src/lib/voiceBank.ts).
CLIP_GAP_SECONDS = 0.12

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "audio_raw"
PREVIEW_DIR = ROOT / "audio_preview"
VOZ_DIR = ROOT / "frontend" / "public" / "voz"

MAX_ATTEMPTS = 5  # per request, on 429 or a transient 5xx
PROGRESS_EVERY = 50

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_STOPPED = 3  # out of credit, or the API kept failing: run again later

# The sample: real catalog clips (they count toward the bank) and the previews.
SAMPLE_PREVIEWS: dict[str, list[str]] = {
    "1-187-banorte-3-de-5": ["rec-p-187", "banco-40072", "lleva-3-de-5"],
    "2-1250-50-bbva-pilon": ["rec-mil-01", "p-250", "con-c-50", "banco-40012", "pilon"],
    "3-centavo-azteca-1-de-5": ["rec-c-01", "banco-40127", "lleva-1-de-5"],
    "4-saludo": ["saludo"],
    "5-sin-conexion": ["sin-conexion"],
    "6-conexion-recuperada": ["conexion-recuperada"],
}
REFERENCE_TEXT = "Recibiste ciento ochenta y siete pesos, de Banorte. Lleva tres de cinco."
CHECK_TEXT = "Uno"  # 3 characters


# --- Errors ---------------------------------------------------------------------------


class StopRun(Exception):
    """Stop cleanly: progress is saved; running again continues."""


class QuotaExceeded(StopRun):
    pass


class ApiError(Exception):
    """A request the API refused for a reason that retrying will not fix."""


# --- API key --------------------------------------------------------------------------


def read_api_key(env: dict[str, str] | None = None, dotenv: Path = ROOT / ".env") -> str | None:
    env = os.environ if env is None else env
    key = env.get("ELEVENLABS_API_KEY", "").strip()
    if key:
        return key
    if dotenv.is_file():
        for line in dotenv.read_text(encoding="utf-8").splitlines():
            name, sep, value = line.strip().partition("=")
            if sep and name.strip() == "ELEVENLABS_API_KEY":
                return value.strip().strip("'\"") or None
    return None


# --- ElevenLabs client ----------------------------------------------------------------


def _error_detail(response: Any) -> tuple[str, str]:
    """(status code word, message) from an error response, without the request."""
    try:
        body = response.json()
    except ValueError:
        return "", ""
    detail = body.get("detail") if isinstance(body, dict) else None
    if isinstance(detail, dict):
        return str(detail.get("status") or detail.get("code") or ""), str(detail.get("message") or "")
    if isinstance(detail, list) and detail:
        first = detail[0] if isinstance(detail[0], dict) else {}
        return "validation", f"{'.'.join(map(str, first.get('loc', [])))}: {first.get('msg', '')}"
    return "", str(detail or "")


def _is_quota(status_code: int, word: str, message: str) -> bool:
    text = f"{word} {message}".lower()
    return status_code == 402 or "quota" in text or "credit" in text or "insufficient" in text


class ElevenLabs:
    def __init__(self, api_key: str, client: Any = None, sleep: Callable[[float], None] = time.sleep) -> None:
        import httpx

        self._key = api_key
        self._client = client or httpx.Client(base_url=API_BASE, timeout=60)
        self._sleep = sleep

    def _headers(self) -> dict[str, str]:
        return {"xi-api-key": self._key, "accept": "audio/mpeg"}

    def synthesize(self, text: str, seed: int) -> bytes:
        body = {
            "text": text,
            "model_id": MODEL_ID,
            "language_code": GENERATION["language_code"],
            "voice_settings": GENERATION["voice_settings"],
            "seed": seed,
        }
        params = {"output_format": GENERATION["output_format"]}
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                response = self._client.post(
                    f"/v1/text-to-speech/{VOICE_ID}", params=params, json=body, headers=self._headers()
                )
            except Exception as exc:  # network: transient
                reason = type(exc).__name__
            else:
                if response.status_code == 200 and response.content:
                    return response.content
                word, message = _error_detail(response)
                if _is_quota(response.status_code, word, message):
                    raise QuotaExceeded(f"ElevenLabs says the account is out of credit ({word or response.status_code}).")
                if response.status_code not in (429, 500, 502, 503, 504):
                    raise ApiError(f"HTTP {response.status_code} {word}: {message}".strip())
                reason = f"HTTP {response.status_code} {word}".strip()
            if attempt == MAX_ATTEMPTS:
                raise StopRun(f"ElevenLabs kept failing ({reason}) after {MAX_ATTEMPTS} attempts.")
            self._sleep(2**attempt)
        raise AssertionError("unreachable")

    def credits_remaining(self) -> int | None:
        """character_limit - character_count from GET /v1/user/subscription, or None."""
        try:
            response = self._client.get("/v1/user/subscription", headers={"xi-api-key": self._key})
            if response.status_code != 200:
                return None
            data = response.json()
            return int(data["character_limit"]) - int(data["character_count"])
        except Exception:
            return None


# --- Audio processing (ffmpeg) -------------------------------------------------------


def require_ffmpeg() -> None:
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is not installed or not on the PATH. Install it (macOS: `brew install ffmpeg`) and run again.")


def _trim_chain() -> str:
    p = PROCESSING
    trim = (
        f"silenceremove=start_periods=1:start_threshold={p['silence_threshold_db']}dB:"
        f"start_silence={p['pad_seconds']}:detection=peak"
    )
    fade = f"afade=t=in:d={p['fade_seconds']}"
    # Trim and fade the start, reverse, do the same to the (former) end, reverse back.
    return f"aformat=channel_layouts=mono,{trim},{fade},areverse,{trim},{fade},areverse"


def _run(args: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, text=True, check=True)


def measure(raw: Path) -> tuple[float, float]:
    """(RMS dB, peak dB) of the trimmed clip."""
    out = _run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(raw), "-af", f"{_trim_chain()},astats=measure_perchannel=none", "-f", "null", "-"]).stderr
    rms = re.findall(r"RMS level dB:\s*(-?[\d.]+|-inf)", out)
    peak = re.findall(r"Peak level dB:\s*(-?[\d.]+|-inf)", out)
    if not rms or not peak:
        raise RuntimeError(f"ffmpeg could not measure {raw.name}")
    return float(rms[-1]), float(peak[-1])


def gain_for(rms_db: float, peak_db: float) -> float:
    """Gain that brings the clip to the RMS target without its peak passing the ceiling."""
    if rms_db == float("-inf"):
        return 0.0
    return min(PROCESSING["target_rms_db"] - rms_db, PROCESSING["peak_ceiling_db"] - peak_db)


def process_clip(raw: Path, final_tmp: Path) -> None:
    """Trim silence (about 20 ms kept), 5 ms fades, RMS level with a -1 dB peak ceiling, mono MP3 64 kbps."""
    gain = gain_for(*measure(raw))
    _run([
        "ffmpeg", "-hide_banner", "-nostats", "-y", "-i", str(raw),
        "-af", f"{_trim_chain()},volume={gain:.2f}dB",
        "-ac", "1", "-ar", str(PROCESSING["sample_rate"]), "-c:a", "libmp3lame", "-b:a", PROCESSING["bitrate"],
        "-f", "mp3", str(final_tmp),
    ])  # fmt: skip


def stitch(clips: list[Path], out_tmp: Path) -> None:
    """Clips back to back with CLIP_GAP_SECONDS of silence, like the Caja plays them."""
    rate = PROCESSING["sample_rate"]
    gap = b"\x00\x00" * int(rate * CLIP_GAP_SECONDS)
    pcm = gap.join(
        _run_bytes(["ffmpeg", "-hide_banner", "-i", str(c), "-f", "s16le", "-ac", "1", "-ar", str(rate), "-"]) for c in clips
    )
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-y", "-f", "s16le", "-ac", "1", "-ar", str(rate), "-i", "-",
         "-c:a", "libmp3lame", "-b:a", PROCESSING["bitrate"], "-f", "mp3", str(out_tmp)],
        input=pcm, capture_output=True, check=True,
    )  # fmt: skip


def _run_bytes(args: list[str]) -> bytes:
    return subprocess.run(args, capture_output=True, check=True).stdout


# --- Files and hashes ---------------------------------------------------------------


def _digest(payload: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def raw_key(text: str, seed: int) -> str:
    """Identifies one API generation: text, voice, model, generation settings and seed."""
    return _digest({"text": text, "voice_id": VOICE_ID, "model_id": MODEL_ID, "generation": GENERATION, "seed": seed})[:16]


def hash8(text: str, seed: int) -> str:
    """The final file's hash: the generation plus the post-processing settings."""
    return _digest({"raw": raw_key(text, seed), "processing": PROCESSING})[:8]


def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


@dataclass
class Paths:
    raw: Path = RAW_DIR
    preview: Path = PREVIEW_DIR
    voz: Path = VOZ_DIR

    @property
    def manifest(self) -> Path:
        return self.voz / "manifest.json"


# --- The bank -----------------------------------------------------------------------


class VoiceBank:
    def __init__(
        self,
        clips: list[vc.Clip],
        paths: Paths,
        api: ElevenLabs | None = None,
        process: Callable[[Path, Path], None] = process_clip,
        out: TextIO = sys.stdout,
        banks: list[vc.Bank] | None = None,
    ) -> None:
        self.clips = clips
        self.by_id = vc.by_id(clips)
        self.paths = paths
        self.api = api
        self.process = process
        self.out = out
        self.banks = banks if banks is not None else []
        self.manifest = self._load_manifest()

    # Manifest ----------------------------------------------------------------

    def _load_manifest(self) -> dict[str, Any]:
        try:
            data = json.loads(self.paths.manifest.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("clips"), dict):
                return data
        except (OSError, ValueError):
            pass
        return {"clips": {}}

    def save_manifest(self) -> None:
        self.paths.voz.mkdir(parents=True, exist_ok=True)
        entries = {cid: e for cid, e in sorted(self.manifest["clips"].items()) if cid in self.by_id}
        names = {b.display_name: vc.bank_clip_id(b.code) for b in self.banks}
        self.manifest = {
            "version": 1,
            "voice_id": VOICE_ID,
            "voice_name": VOICE_NAME,
            "model_id": MODEL_ID,
            "generation": GENERATION,
            "processing": PROCESSING,
            "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
            "clips": entries,
            # The Caja knows a payment's bank by its display name.
            "banks": {name: cid for name, cid in sorted(names.items()) if cid in entries},
        }
        write_atomic(self.paths.manifest, (json.dumps(self.manifest, indent=1, ensure_ascii=False) + "\n").encode())

    # State -------------------------------------------------------------------

    def seed_of(self, clip: vc.Clip) -> int:
        entry = self.manifest["clips"].get(clip.id) or {}
        return int(entry.get("seed", BASE_SEED))

    def final_name(self, clip: vc.Clip, seed: int | None = None) -> str:
        return f"{clip.id}.{hash8(clip.text, self.seed_of(clip) if seed is None else seed)}.mp3"

    def raw_path(self, clip_or_text: vc.Clip | str, seed: int) -> Path:
        if isinstance(clip_or_text, vc.Clip):
            return self.paths.raw / f"{clip_or_text.id}.{raw_key(clip_or_text.text, seed)}.mp3"
        return self.paths.raw / f"reference.{raw_key(clip_or_text, seed)}.mp3"

    def is_done(self, clip: vc.Clip) -> bool:
        entry = self.manifest["clips"].get(clip.id)
        name = self.final_name(clip)
        return bool(entry) and entry.get("file") == name and (self.paths.voz / name).is_file()

    def pending(self, clips: Iterable[vc.Clip]) -> list[vc.Clip]:
        return [c for c in clips if not self.is_done(c)]

    def needs_api(self, clip: vc.Clip) -> bool:
        return not self.raw_path(clip, self.seed_of(clip)).is_file()

    # Work --------------------------------------------------------------------

    def fetch_raw(self, text: str, seed: int, path: Path) -> Path:
        if not path.is_file():
            if self.api is None:
                raise ApiError("No ElevenLabs API key: set ELEVENLABS_API_KEY or add it to .env.")
            audio = self.api.synthesize(text, seed)
            path.parent.mkdir(parents=True, exist_ok=True)
            write_atomic(path, audio)
        return path

    def render(self, clip: vc.Clip, seed: int) -> None:
        raw = self.fetch_raw(clip.text, seed, self.raw_path(clip, seed))
        name = self.final_name(clip, seed)
        self.paths.voz.mkdir(parents=True, exist_ok=True)
        final = self.paths.voz / name
        tmp = final.with_name(f".{name}.tmp")
        self.process(raw, tmp)
        tmp.replace(final)
        for old in self.paths.voz.glob(f"{clip.id}.*.mp3"):
            if old.name != name and old.name.split(".")[0] == clip.id:
                old.unlink()
        self.manifest["clips"][clip.id] = {
            "file": name,
            "group": clip.group,
            "seed": seed,
            "chars": len(clip.text),
            "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        }
        self.save_manifest()

    def run(self, clips: Iterable[vc.Clip], max_chars: int | None = None) -> int:
        todo = self.pending(clips)
        spent = done = 0
        try:
            for clip in todo:
                cost = len(clip.text) if self.needs_api(clip) else 0
                if max_chars is not None and spent + cost > max_chars:
                    self._say(f"Stopped at the --max-chars limit ({max_chars}).")
                    break
                self.render(clip, self.seed_of(clip))
                spent += cost
                done += 1
                if done % PROGRESS_EVERY == 0:
                    self._say(f"  {done}/{len(todo)} clips, {spent} characters sent")
        except StopRun as stop:
            self.save_manifest()
            left = self.pending(todo)
            self._say(f"STOPPED: {stop}")
            self._say(f"Progress is saved. Left: {len(left)} clips, {sum(len(c.text) for c in left if self.needs_api(c))} characters.")
            self._say("Run the same command again to continue.")
            return EXIT_STOPPED
        self.save_manifest()
        left = self.pending(todo)
        self._say(f"Done: {done} clips made, {spent} characters sent. Pending in this selection: {len(left)} clips.")
        return EXIT_OK

    def redo(self, ids: list[str]) -> int:
        unknown = [i for i in ids if i not in self.by_id]
        if unknown:
            self._say(f"Unknown clip ids: {', '.join(unknown)}")
            return EXIT_ERROR
        try:
            for cid in ids:
                clip = self.by_id[cid]
                seed = (self.seed_of(clip) + 1) % 4_294_967_296
                self.render(clip, seed)
                self._say(f"  {cid}: new take with seed {seed}")
        except StopRun as stop:
            self.save_manifest()
            self._say(f"STOPPED: {stop}")
            return EXIT_STOPPED
        return EXIT_OK

    def reprocess(self) -> int:
        """Rebuild final clips from audio_raw/ with the current processing; never calls the API."""
        made = missing = 0
        for clip in self.clips:
            seed = self.seed_of(clip)
            if not self.raw_path(clip, seed).is_file():
                missing += clip.id in self.manifest["clips"]
                continue
            self.render(clip, seed)
            made += 1
        self.save_manifest()
        self._say(f"Reprocessed {made} clips from audio_raw/. Clips in the manifest without a raw file: {missing}.")
        return EXIT_OK

    def _say(self, line: str) -> None:
        print(line, file=self.out, flush=True)


# --- Commands -----------------------------------------------------------------------


def select(clips: list[vc.Clip], group: str | None) -> list[vc.Clip]:
    return [c for c in clips if group in (None, c.group)]


def cmd_plan(bank: VoiceBank, group: str | None, texts: bool) -> int:
    say = bank._say
    chosen = select(bank.clips, group)
    pending = bank.pending(chosen)
    pending_chars = sum(len(c.text) for c in pending if bank.needs_api(c))
    say(f"Voice {VOICE_NAME} ({VOICE_ID}), model {MODEL_ID}")
    say(f"{'group':8} {'clips':>6} {'done':>6} {'pending':>8} {'pending chars':>14}")
    for name in (*vc.GROUPS, None):
        if group and name not in (group, None):
            continue
        part = select(bank.clips, name) if name else chosen
        left = bank.pending(part)
        chars = sum(len(c.text) for c in left if bank.needs_api(c))
        say(f"{name or 'total':8} {len(part):6} {len(part) - len(left):6} {len(left):8} {chars:14}")
    if bank.api is None:
        say("No API key found (ELEVENLABS_API_KEY or .env): credits not checked.")
    else:
        credits = bank.api.credits_remaining()
        if credits is None:
            say("Could not read the remaining credits.")
        else:
            say(f"Credits remaining: {credits}")
            if pending_chars > credits:
                say(f"WARNING: pending characters ({pending_chars}) exceed the remaining credits ({credits}).")
                say("A run will stop cleanly when the credit runs out; it can be continued later.")
    if texts:
        say("")
        for clip in chosen:
            say(f"{clip.id:22} {'done   ' if bank.is_done(clip) else 'pending'} {clip.text}")
    return EXIT_OK


def cmd_check(api: ElevenLabs | None, out: TextIO) -> int:
    if api is None:
        print("No API key found. Set ELEVENLABS_API_KEY or add ELEVENLABS_API_KEY=... to .env.", file=out)
        return EXIT_ERROR
    try:
        audio = api.synthesize(CHECK_TEXT, BASE_SEED)
    except QuotaExceeded:
        print("The key works, but the account has no credit left.", file=out)
        return EXIT_STOPPED
    except (ApiError, StopRun) as exc:
        print(f"The request was refused: {exc}", file=out)
        print("Check the key, that the account can use this voice, and the parameters at the top of the script.", file=out)
        return EXIT_ERROR
    credits = api.credits_remaining()
    print(f"OK: the key works, the voice answered and the parameters were accepted ({len(audio)} bytes, discarded).", file=out)
    if credits is not None:
        print(f"Credits remaining: {credits}", file=out)
    return EXIT_OK


def cmd_sample(bank: VoiceBank) -> int:
    ids = list(dict.fromkeys(cid for parts in SAMPLE_PREVIEWS.values() for cid in parts))
    code = bank.run([bank.by_id[i] for i in ids])
    if code != EXIT_OK:
        return code
    try:
        reference = bank.fetch_raw(REFERENCE_TEXT, BASE_SEED, bank.raw_path(REFERENCE_TEXT, BASE_SEED))
    except StopRun as stop:
        bank._say(f"STOPPED before the reference sentence: {stop}")
        return EXIT_STOPPED
    bank.paths.preview.mkdir(parents=True, exist_ok=True)
    for name, parts in SAMPLE_PREVIEWS.items():
        out = bank.paths.preview / f"{name}.mp3"
        files = [bank.paths.voz / bank.manifest["clips"][cid]["file"] for cid in parts]
        tmp = out.with_name(f".{out.name}.tmp")
        stitch(files, tmp)
        tmp.replace(out)
    out = bank.paths.preview / "7-referencia-una-sola-frase.mp3"
    tmp = out.with_name(f".{out.name}.tmp")
    bank.process(reference, tmp)
    tmp.replace(out)
    bank._say(f"Previews in {bank.paths.preview.relative_to(ROOT) if bank.paths.preview.is_relative_to(ROOT) else bank.paths.preview}/")
    bank._say("Compare 1-187-banorte-3-de-5.mp3 (stitched) with 7-referencia-una-sola-frase.mp3 (one sentence).")
    return EXIT_OK


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate the Chalán's voice bank with ElevenLabs. Without a command: plan (spends nothing).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Commands:\n"
            "  plan       totals, done, pending, pending characters and credits left (spends nothing)\n"
            "  check      one 3-character request: key, voice and parameters (audio discarded)\n"
            "  sample     14 real catalog clips + stitched previews in audio_preview/\n"
            "  run        generate everything pending (--group, --max-chars)\n"
            "  redo ID..  new take of the named clips with a different seed\n"
            "  reprocess  rebuild final clips from audio_raw/ without calling the API\n"
            "\nExit codes: 0 done, 1 error, 3 stopped cleanly (credit ran out or the API kept failing)."
        ),
    )
    sub = parser.add_subparsers(dest="command")
    plan = sub.add_parser("plan", help="show what is done and pending (spends nothing)")
    plan.add_argument("--group", choices=vc.GROUPS)
    plan.add_argument("--texts", nargs="?", const="all", choices=(*vc.GROUPS, "all"), metavar="GROUP",
                      help="also print each clip's text (all, or one group: amounts, banks, pilon, fixed)")  # fmt: skip
    sub.add_parser("check", help="one tiny real request to confirm key, voice and parameters")
    sub.add_parser("sample", help="generate the 14 sample clips and the previews")
    run = sub.add_parser("run", help="generate everything pending")
    run.add_argument("--group", choices=vc.GROUPS)
    run.add_argument("--max-chars", type=int, help="stop before sending more than this many characters")
    redo = sub.add_parser("redo", help="regenerate the named clips with a different seed")
    redo.add_argument("ids", nargs="+", metavar="ID")
    sub.add_parser("reprocess", help="rebuild final clips from audio_raw/ (no API calls)")
    return parser


def main(argv: list[str] | None = None, out: TextIO = sys.stdout, api: ElevenLabs | None = None, paths: Paths | None = None) -> int:
    args = build_parser().parse_args(argv)
    command = args.command or "plan"
    if command in ("sample", "run", "redo", "reprocess"):
        require_ffmpeg()
    if api is None:
        key = read_api_key()
        api = ElevenLabs(key) if key else None
    if command == "check":
        return cmd_check(api, out)
    banks = vc.load_banks()
    bank = VoiceBank(vc.catalog(banks), paths or Paths(), api=api, out=out, banks=banks)
    if command == "plan":
        texts = getattr(args, "texts", None)
        group = getattr(args, "group", None) or (None if texts in (None, "all") else texts)
        return cmd_plan(bank, group, texts is not None)
    if command == "sample":
        return cmd_sample(bank)
    if command == "run":
        if bank.api is None:
            print("No API key found. Set ELEVENLABS_API_KEY or add it to .env.", file=out)
            return EXIT_ERROR
        return bank.run(select(bank.clips, args.group), max_chars=args.max_chars)
    if command == "redo":
        return bank.redo(args.ids)
    return bank.reprocess()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ApiError as exc:
        sys.exit(f"ElevenLabs refused the request: {exc}")
    except KeyboardInterrupt:
        sys.exit("Interrupted. Progress is saved; run the same command again to continue.")
