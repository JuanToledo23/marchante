"""scripts/generate_voice_bank.py with the ElevenLabs API mocked (SPEC 05 section 5).

No test calls the real API: every request goes to respx, and ffmpeg is replaced
by a copy except in the one test that checks the real processing chain.
"""

import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys

import httpx
import pytest
import respx

from tests.conftest import BACKEND_DIR

ROOT = os.path.dirname(BACKEND_DIR)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
_spec = importlib.util.spec_from_file_location("generate_voice_bank", os.path.join(ROOT, "scripts", "generate_voice_bank.py"))
gen = importlib.util.module_from_spec(_spec)
sys.modules["generate_voice_bank"] = gen
_spec.loader.exec_module(gen)
vc = gen.vc

KEY = "sk_test_never_printed_0123456789abcdef"
TTS = f"{gen.API_BASE}/v1/text-to-speech/{gen.VOICE_ID}"
SUBSCRIPTION = f"{gen.API_BASE}/v1/user/subscription"

CLIPS = [
    vc.Clip("rec-p-001", "Recibiste un peso.", "amounts"),
    vc.Clip("rec-p-002", "Recibiste dos pesos.", "amounts"),
    vc.Clip("banco-40012", "De BBVA.", "banks"),
    vc.Clip("pilon", "Le toca su pilón.", "fixed"),
]
BANKS = [vc.Bank(code="40012", display_name="BBVA", spoken_name="BBVA", codi_name="BBVA MEXICO", codi=True)]


def copy_process(raw, tmp):
    shutil.copyfile(raw, tmp)


def audio_for(request: httpx.Request) -> httpx.Response:
    body = json.loads(request.content)
    return httpx.Response(200, content=f"MP3:{body['text']}:{body['seed']}".encode())


@pytest.fixture
def paths(tmp_path):
    return gen.Paths(raw=tmp_path / "audio_raw", preview=tmp_path / "audio_preview", voz=tmp_path / "voz")


@pytest.fixture
def api():
    with respx.mock(assert_all_called=False) as mock:
        client = httpx.Client(base_url=gen.API_BASE)
        yield gen.ElevenLabs(KEY, client=client, sleep=lambda s: None), mock


def make_bank(paths, api, out=None, process=copy_process):
    return gen.VoiceBank(CLIPS, paths, api=api, process=process, out=out or io.StringIO(), banks=BANKS)


def manifest(paths):
    return json.loads(paths.manifest.read_text())


def test_request_uses_the_configured_voice_model_and_settings(paths, api):
    client, mock = api
    route = mock.post(TTS).mock(side_effect=audio_for)
    make_bank(paths, client).run(CLIPS[:1])
    request = route.calls.last.request
    body = json.loads(request.content)
    assert request.headers["xi-api-key"] == KEY
    assert request.url.params["output_format"] == "mp3_44100_128"
    assert body == {
        "text": "Recibiste un peso.",
        "model_id": "eleven_v4",
        "language_code": "es",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.75},
        "seed": gen.BASE_SEED,
    }


def test_run_makes_every_clip_and_a_manifest_then_skips_them(paths, api):
    client, mock = api
    route = mock.post(TTS).mock(side_effect=audio_for)
    assert make_bank(paths, client).run(CLIPS) == gen.EXIT_OK
    assert route.call_count == 4
    data = manifest(paths)
    assert set(data["clips"]) == {c.id for c in CLIPS}
    assert data["voice_id"] == gen.VOICE_ID and data["model_id"] == "eleven_v4" and data["generated_at"]
    assert data["banks"] == {"BBVA": "banco-40012"}
    for clip in CLIPS:
        name = data["clips"][clip.id]["file"]
        assert name.startswith(clip.id + ".") and len(name.split(".")[1]) == 8
        assert (paths.voz / name).read_bytes() == f"MP3:{clip.text}:{gen.BASE_SEED}".encode()

    # Second run: nothing to do, no request.
    assert make_bank(paths, client).run(CLIPS) == gen.EXIT_OK
    assert route.call_count == 4


def test_resumes_after_an_interruption_without_paying_twice(paths, api):
    client, mock = api
    route = mock.post(TTS).mock(side_effect=audio_for)
    calls = {"n": 0}

    def dies_on_third(raw, tmp):
        calls["n"] += 1
        if calls["n"] == 3:
            tmp.write_bytes(b"half a file")
            raise KeyboardInterrupt
        copy_process(raw, tmp)

    with pytest.raises(KeyboardInterrupt):
        make_bank(paths, client, process=dies_on_third).run(CLIPS)
    assert set(manifest(paths)["clips"]) == {"rec-p-001", "rec-p-002"}
    assert not any(p.name.startswith("banco-40012") for p in paths.voz.glob("*.mp3"))  # no half file
    assert route.call_count == 3

    assert make_bank(paths, client).run(CLIPS) == gen.EXIT_OK
    # Only the last clip was requested: the third one's raw download was kept.
    assert route.call_count == 4
    assert set(manifest(paths)["clips"]) == {c.id for c in CLIPS}


def test_stops_cleanly_when_the_credit_runs_out(paths, api):
    client, mock = api
    quota = httpx.Response(401, json={"detail": {"status": "quota_exceeded", "message": "This request exceeds your quota."}})
    out = io.StringIO()
    route = mock.post(TTS)
    responses = iter([None, None, quota])  # two clips made, then the quota error

    def respond(request):
        nxt = next(responses)
        return audio_for(request) if nxt is None else nxt

    route.mock(side_effect=respond)
    code = make_bank(paths, client, out=out).run(CLIPS)
    assert code == gen.EXIT_STOPPED
    text = out.getvalue()
    assert "out of credit" in text
    left_chars = len("De BBVA.") + len("Le toca su pilón.")
    assert f"Left: 2 clips, {left_chars} characters." in text
    assert set(manifest(paths)["clips"]) == {"rec-p-001", "rec-p-002"}

    # Credit is back: the next run continues where it stopped.
    route.mock(side_effect=audio_for)
    assert make_bank(paths, client).run(CLIPS) == gen.EXIT_OK
    assert set(manifest(paths)["clips"]) == {c.id for c in CLIPS}


def test_retries_a_rate_limit_then_stops_on_a_persistent_5xx(paths, api):
    client, mock = api
    route = mock.post(TTS)
    responses = iter([httpx.Response(429, json={"detail": {"status": "too_many_concurrent_requests"}})])

    def respond(request):
        return next(responses, None) or audio_for(request)

    route.mock(side_effect=respond)
    assert make_bank(paths, client).run(CLIPS[:1]) == gen.EXIT_OK
    assert route.call_count == 2

    route.mock(return_value=httpx.Response(503))
    out = io.StringIO()
    assert make_bank(paths, client, out=out).run(CLIPS) == gen.EXIT_STOPPED
    assert "kept failing" in out.getvalue()
    assert route.call_count == 2 + gen.MAX_ATTEMPTS


def test_redo_changes_only_the_named_clips(paths, api):
    client, mock = api
    route = mock.post(TTS).mock(side_effect=audio_for)
    make_bank(paths, client).run(CLIPS)
    before = manifest(paths)["clips"]

    assert make_bank(paths, client).redo(["rec-p-002"]) == gen.EXIT_OK
    after = manifest(paths)["clips"]
    assert route.call_count == 5
    assert after["rec-p-002"]["seed"] == gen.BASE_SEED + 1
    assert after["rec-p-002"]["file"] != before["rec-p-002"]["file"]
    assert (paths.voz / after["rec-p-002"]["file"]).read_bytes().endswith(f":{gen.BASE_SEED + 1}".encode())
    assert not (paths.voz / before["rec-p-002"]["file"]).exists()  # the old take is gone
    for cid in ("rec-p-001", "banco-40012", "pilon"):
        assert after[cid]["file"] == before[cid]["file"]
    # The new take is kept by later runs.
    make_bank(paths, client).run(CLIPS)
    assert route.call_count == 5
    assert make_bank(paths, client).redo(["no-such-clip"]) == gen.EXIT_ERROR


def test_reprocess_uses_only_raw_files(paths, api):
    client, mock = api
    route = mock.post(TTS).mock(side_effect=audio_for)
    make_bank(paths, client).run(CLIPS)
    for p in paths.voz.glob("*.mp3"):
        p.unlink()
    assert make_bank(paths, None).reprocess() == gen.EXIT_OK
    assert route.call_count == 4
    assert all((paths.voz / e["file"]).is_file() for e in manifest(paths)["clips"].values())


def test_plan_reports_pending_and_warns_about_credits(paths, api):
    client, mock = api
    mock.get(SUBSCRIPTION).mock(return_value=httpx.Response(200, json={"character_count": 990, "character_limit": 1000}))
    out = io.StringIO()
    gen.cmd_plan(make_bank(paths, client, out=out), None, texts=True)
    text = out.getvalue()
    total_chars = sum(len(c.text) for c in CLIPS)
    assert f"{'total':8} {4:6} {0:6} {4:8} {total_chars:14}" in text
    assert "Credits remaining: 10" in text
    assert "WARNING" in text
    assert "De BBVA." in text


def test_the_key_never_appears_in_output_or_files(paths, api, tmp_path, capsys):
    client, mock = api
    mock.get(SUBSCRIPTION).mock(return_value=httpx.Response(200, json={"character_count": 0, "character_limit": 100}))
    route = mock.post(TTS).mock(side_effect=audio_for)
    out = io.StringIO()
    bank = make_bank(paths, client, out=out)
    gen.cmd_plan(bank, None, texts=False)
    assert gen.cmd_check(client, out) == gen.EXIT_OK
    bank.run(CLIPS)
    route.mock(return_value=httpx.Response(401, json={"detail": {"status": "invalid_api_key", "message": "Invalid API key"}}))
    assert gen.cmd_check(client, out) == gen.EXIT_ERROR
    route.mock(return_value=httpx.Response(401, json={"detail": {"status": "quota_exceeded", "message": "quota"}}))
    bank.redo(["pilon"])
    captured = capsys.readouterr()
    everything = out.getvalue() + captured.out + captured.err
    everything += "".join(p.read_bytes().decode("latin-1") for p in tmp_path.rglob("*") if p.is_file())
    assert KEY not in everything
    assert "OK: the key works" in out.getvalue()


def test_plan_is_the_default_and_spends_nothing(paths, api):
    client, mock = api
    mock.get(SUBSCRIPTION).mock(return_value=httpx.Response(200, json={"character_count": 0, "character_limit": 10**6}))
    tts = mock.post(TTS)
    out = io.StringIO()
    assert gen.main([], out=out, api=client, paths=paths) == gen.EXIT_OK
    assert gen.main(["plan", "--texts", "banks"], out=out, api=client, paths=paths) == gen.EXIT_OK
    assert tts.call_count == 0
    assert f"{'total':8} {len(vc.catalog()):6}" in out.getvalue()
    assert "banco-40072            pending De Banorte." in out.getvalue()


def test_reads_the_key_from_env_or_dotenv(tmp_path):
    dotenv = tmp_path / ".env"
    dotenv.write_text("OTHER=1\nELEVENLABS_API_KEY='from-dotenv'\n")
    assert gen.read_api_key({}, dotenv) == "from-dotenv"
    assert gen.read_api_key({"ELEVENLABS_API_KEY": "from-env"}, dotenv) == "from-env"
    assert gen.read_api_key({}, tmp_path / "missing") is None


def test_hash_changes_with_text_seed_and_settings(monkeypatch):
    base = gen.hash8("Recibiste un peso.", 1)
    assert len(base) == 8
    assert gen.hash8("Recibiste un peso.", 1) == base
    assert gen.hash8("Recibiste dos pesos.", 1) != base
    assert gen.hash8("Recibiste un peso.", 2) != base
    monkeypatch.setitem(gen.GENERATION, "voice_settings", {"stability": 0.6, "similarity_boost": 0.75})
    assert gen.hash8("Recibiste un peso.", 1) != base


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg not installed")
def test_processing_trims_levels_and_encodes_mono_mp3(tmp_path):
    raw = tmp_path / "raw.mp3"
    # 0.4 s silence, 0.8 s quiet tone, 0.5 s silence.
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y",
         "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=0.4",
         "-f", "lavfi", "-i", "sine=f=440:r=44100:d=0.8",
         "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=0.5",
         "-filter_complex", "[1]volume=-20dB[s];[0][s][2]concat=n=3:v=0:a=1", "-c:a", "libmp3lame", str(raw)],
        check=True,
    )  # fmt: skip
    out = tmp_path / "out.mp3"
    gen.process_clip(raw, out)
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=channels,sample_rate", "-of", "json", str(out)],
        capture_output=True, text=True, check=True,
    )  # fmt: skip
    info = json.loads(probe.stdout)
    assert info["streams"][0]["channels"] == 1 and info["streams"][0]["sample_rate"] == "44100"
    assert 0.8 <= float(info["format"]["duration"]) <= 0.95  # silence trimmed, ~20 ms kept each side
    rms, peak = gen.measure(out)
    assert abs(rms - gen.PROCESSING["target_rms_db"]) < 1.5
    assert peak <= gen.PROCESSING["peak_ceiling_db"] + 0.5
