# SPEC 05 — The Chalán voice (pre-generated voice bank)

Paste this whole document into a new Claude Code session opened at the repo root
(`/Users/juantoledo/Personal/hackathon/marchante`, branch `main`).

## 0. Context you need

Marchante is a live product (FastAPI + SQLAlchemy async + PostgreSQL; React 18 + TypeScript +
Vite PWA; one Docker image on Fly.io). A stall has a fixed CoDi QR. When a payment arrives, the
"Caja" page on a phone rings a bell and says it aloud, for example:
"Recibiste 187 pesos, de Banorte. Lleva tres de cinco." or "Le toca su pilón."

Today the Caja speaks with the phone's own voice (browser speech synthesis, es-MX), so it sounds
different, and sometimes poor, on each device. This stage gives Marchante one voice of its own,
the same on every phone. The helper is called **"el Chalán"**.

How: every phrase the Caja can say is generated once, offline, with ElevenLabs, stored as static
audio files in this repo, and stitched together by the Caja at runtime. Production never calls
ElevenLabs. If a clip is missing or slow, the Caja falls back to the phone's voice exactly as it
works today.

Before writing code, read `README.md`, `DECISIONS.md`, the existing `SPEC_0*.md` files, and the
Caja code that builds and speaks announcements (speech, bell, announcement queue, "Activar
sonido", "Repetir último", connection lost/recovered). Follow the repo's existing structure and
naming. Where this spec names a path and the repo convention differs, follow the repo and say so
in your final report. Do not stop to ask questions: decide, and report the decision.

## 1. Hard rules for this session

- Work directly on `main`. No branches.
- Do not commit until Juan has reviewed and approved. Never push.
- Never `git add -A` or `git add .`; always explicit paths.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no session links, in
  commits, docs or code.
- Never commit `.env`, `INVESTIGATION_*`, `HANDOFF_*`, raw audio, previews or test artifacts.
- Do not run any `fly` command that creates, changes or deploys.
- **Do not call the ElevenLabs API yourself, and do not run the generator against the real API.**
  Juan runs it. All your tests mock HTTP. Never print, log or write the API key.
- Do not delete or weaken any existing test.
- No new runbook files in the repo.
- Nothing in the deployed app may fabricate a payment or a pilón.
- No third-party requests at runtime (the CSP forbids it and must keep forbidding it).

## 2. Scope

In scope: everything the **Caja** says.
Out of scope: the owner page's "Escuchar resumen" (keeps the phone's voice, untouched); any
visual change; any change to the bell, the announcement queue logic, the on-screen text, wake
lock, the live stream, payments, pilón counting or the database. No migration.

## 3. Voice and generation parameters

- Provider: ElevenLabs Text to Speech, `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}`,
  header `xi-api-key`.
- `voice_id`: `cftB69sX0quoFhhTqNRA` (voice "JavierVite - Serious & Friendly").
- `model_id`: `eleven_v4` (1 credit per character through the API).
- Intended settings, matching what Juan heard in the web app: stability 0.5, similarity 0.75,
  language forced to Spanish, a fixed seed, MP3 44.1 kHz output.
- Before coding the request, read the current official API reference at
  `https://elevenlabs.io/docs/api-reference/text-to-speech/convert` and use the exact parameter
  names that `eleven_v4` accepts (voice settings, language code, seed, output format). If a
  parameter is not supported for this model, leave it out and list it in the final report. Do
  the same for the endpoint that returns remaining credits.
- Put voice id, model id and settings in one small config block at the top of the generator so
  they can be changed in one place. The API key is read only from the environment variable
  `ELEVENLABS_API_KEY`, or from the git-ignored `.env` at the repo root. Confirm `.env` is
  git-ignored. If the repo has an `.env.example`, add `ELEVENLABS_API_KEY=` (empty) to it.

## 4. The phrase catalog

Every clip is a **complete short sentence ending in a period**, generated on its own, never cut
out of a longer recording. An announcement is 1 to 5 clips played in order.

Numbers are written out in Spanish words in the text sent to ElevenLabs (never digits). Implement
a small, tested number-to-words function for 1 to 999 (no new dependency needed) with the
apocope rule: before "pesos", "centavos" and "mil" use "un", "veintiún", "treinta y un",
"ciento un" (never "uno"/"veintiuno"). 1000 is "mil", never "un mil".

Let `P` = whole pesos and `C` = centavos (0 to 99) of the amount, taken from the same value the
current announcement uses, rounded to centavos.

### 4.1 Amount clips

| Clip id | Text | Count |
|---|---|---|
| `rec-p-001` … `rec-p-999` | "Recibiste {P} pesos." (`001`: "Recibiste un peso.") | 999 |
| `rec-c-01` … `rec-c-99` | "Recibiste {C} centavos." (`01`: "Recibiste un centavo.") | 99 |
| `rec-mil-pesos-01` … `-99` | "Recibiste {T} mil pesos." (`01`: "Recibiste mil pesos.") | 99 |
| `rec-mil-01` … `rec-mil-99` | "Recibiste {T} mil" — no final period, the sentence continues (`01`: "Recibiste mil") | 99 |
| `p-001` … `p-999` | "{R} pesos." used only after a `rec-mil-*` clip (`001`: "un pesos.", which is correct after "mil") | 999 |
| `con-c-01` … `con-c-99` | "Con {C} centavos." (`01`: "Con un centavo.") | 99 |

Composition:

- `P = 0`, `C > 0` → `rec-c-CC`
- `1 ≤ P ≤ 999` → `rec-p-PPP`, then `con-c-CC` if `C > 0`
- `1000 ≤ P ≤ 99999`, with `T = P // 1000`, `R = P % 1000`:
  - `R = 0` → `rec-mil-pesos-TT`
  - `R > 0` → `rec-mil-TT`, `p-RRR`
  - then `con-c-CC` if `C > 0`
- Anything else (zero, negative, not finite, `P ≥ 100000`) → no clips: phone voice.

### 4.2 Bank clips

`banco-{bankCode}` → "De {spoken bank name}." One clip per institution that participates in CoDi.

- Start from the bank-code → name catalog the app already uses for announcements.
- Try to complete it against Banco de México's official published list of CoDi participants.
  Record the source URL and the date in `DECISIONS.md`.
- **Do not invent institutions or codes.** If you cannot retrieve an official list, use only the
  app's existing catalog and say so under "Could not verify" in the final report.
- Each bank entry has a `spoken_name` (defaults to the display name) so pronunciation can be
  corrected without touching code.
- A payment whose bank has no clip keeps today's behavior for unknown banks (if today the bank
  part is simply omitted, omit it; the rest still plays from clips).

### 4.3 Pilón progress clips

`lleva-{k}-de-{N}` for every `N` from 2 to 20 and `k` from 1 to `N − 1` (190 clips). The text of
each must be exactly what the current code says for that `k` and `N`, with numbers written as
words (today, for 3 of 5: "Lleva tres de cinco.").

### 4.4 Fixed clips

- `pilon` → "Le toca su pilón."
- `sin-conexion` → "Sin conexión."
- `conexion-recuperada` → "Conexión recuperada."
- `saludo` → "Ya llegó su Chalán. Yo le aviso cada pago." (new; see 6.4)
- Plus one clip for **every other fixed phrase the Caja speaks today** that your inventory finds
  (for example anything said for the minimum-purchase rule). Keep their current wording. List
  them in the final report.

The catalog is defined once (Python) and is the single source of truth for ids and texts.

## 5. The generator script

`scripts/generate_voice_bank.py`, run by Juan on his Mac from the repo root. It needs `ffmpeg`
on the PATH; check for it at start and exit with a clear message if it is missing. Use an HTTP
client the backend already depends on, or the standard library.

Folders:

- Raw downloads: `audio_raw/` at the repo root, **git-ignored** (add it to `.gitignore`). Kept so
  clips can be reprocessed without spending credits.
- Previews: `audio_preview/`, **git-ignored**.
- Final clips: under the frontend's static/public folder so they are served at `/voz/`, as
  `{id}.{hash8}.mp3`, plus `/voz/manifest.json`. These are product assets and will be committed
  by Juan after he generates them.

`hash8` = first 8 hex chars of a hash of (text, voice id, model id, settings, seed). The manifest
maps each clip id to its file name and records voice id, model id and generation date. It never
contains the API key.

Commands (exact flag names are yours to choose; document them in the script's `--help`):

1. **Plan** (default when no action is given; spends nothing): prints total clips, clips already
   done, clips pending, pending characters, and, if the key is present, credits remaining. Warns
   clearly if pending characters exceed remaining credits. Can filter by group (amounts, banks,
   pilón, fixed) and can print the texts of a group so Juan can review bank names before paying
   for them.
2. **Check**: one tiny real request (a 3-character text) to confirm the key, access to the voice
   and that the request parameters are accepted. Prints a plain-language result. The clip is
   discarded.
3. **Sample**: generates about 14 real catalog clips (they count toward the bank and are not
   regenerated later) and writes these stitched previews to `audio_preview/`, using the same
   gaps as the Caja player:
   - `rec-p-187` + `banco-40072` (Banorte) + `lleva-3-de-5`
   - `rec-mil-01` + `p-250` + `con-c-50` + the BBVA bank clip + `pilon`
   - `rec-c-01` + the Banco Azteca bank clip + `lleva-1-de-5`
   - `saludo`, `sin-conexion`, `conexion-recuperada` on their own
   - one reference file generated as a single sentence, "Recibiste ciento ochenta y siete pesos,
     de Banorte. Lleva tres de cinco.", so Juan can compare stitched against natural.
4. **Run**: generates everything pending, optionally limited to a group or to a maximum number
   of characters.
5. **Redo** given clip ids: regenerates those clips with a different seed and updates the
   manifest.
6. **Reprocess**: rebuilds final clips from `audio_raw/` without calling the API.

Behavior:

- **Resumable and idempotent.** A clip whose final file and manifest entry already match its
  hash is skipped. Files are written to a temporary name and renamed, so an interrupted run
  never leaves a half file. The manifest is saved as the run progresses.
- **Stops cleanly when credit runs out** (quota error): saves progress, prints how many clips
  and characters remain, exits with a non-zero code. Running it again continues where it
  stopped.
- Requests are sequential or at most 2 at a time. On rate limit or a transient 5xx, retry with
  backoff a few times, then stop cleanly as above.
- Prints a short progress line every 50 clips and a final summary. Never prints the key.

Post-processing of each clip with ffmpeg:

- Trim leading and trailing silence, leaving about 20 ms of padding; 5 ms fade in and out.
- Bring every clip to the same loudness using a mean-level (RMS) target with a peak ceiling of
  −1 dB. Do not rely on single-pass EBU loudnorm: these clips are shorter than it can measure
  reliably.
- Output mono MP3, 44.1 kHz, about 64 kbps.

## 6. The Caja player

### 6.1 Loading

- On Caja load, fetch `/voz/manifest.json`. If it is missing or invalid, the Caja behaves exactly
  as today (phone voice) with no error shown.
- When the user taps "Activar sonido", load and decode the fixed clips into memory
  (`sin-conexion` must be playable while offline).
- For a payment, fetch its clips in parallel when the payment arrives.

### 6.2 Playing

- Use the same unlocked audio path the bell uses today, so playback works wherever the bell
  works. Play the clips of one announcement back to back with a fixed gap of about 120 ms
  (one named constant, shared in spirit with the generator's previews).
- Order within an announcement is unchanged from today: bell first, then amount, bank, progress
  or pilón, exactly as the current announcement is built. Only the voice changes.
- "Repetir último" replays through the same path.

### 6.3 Fallback (never silent, never mixed)

- If any clip of an announcement is not in the manifest, fails to load or decode, or all clips
  are not ready within 1.5 s, the **whole** announcement is spoken with the phone's voice using
  the existing code path. Never mix the two voices inside one announcement.
- A failure never blocks or reorders the announcement queue.

### 6.4 Greeting

After a successful "Activar sonido", play `saludo` once. If it is unavailable, do nothing extra
(today's behavior).

### 6.5 Serving and caching

- `/voz/*.mp3`: `Cache-Control: public, max-age=31536000, immutable` (file names carry a hash).
- `/voz/manifest.json`: `Cache-Control: no-cache`.
- CSP: allow audio and fetch from `'self'` only if not already allowed. No other loosening.
- **Service worker: the `/voz/` folder must not be part of the precache list** (it is about
  2,700 files). Add a runtime cache-first rule for `/voz/*.mp3` with a sensible entry cap.
- Make sure the Docker build includes the `/voz/` folder and that `audio_raw/` and
  `audio_preview/` are excluded from the image.

The frontend never converts numbers to words; it only maps an amount, bank code and pilón state
to clip ids using the rules in section 4.

## 7. Tests (focused; no exhaustive matrices, no performance tests)

Run only the unit tests and the files you touch while developing, and the full existing suites
once at the end. All existing tests must still pass.

- **Number words:** a compact table of the tricky cases (1, 16, 21, 22, 30, 31, 100, 101, 121,
  500, 700, 900, 999) including the apocope rule.
- **Composition parity:** one shared fixture file of cases → expected clip ids, checked by both
  the Python catalog and the TypeScript mapper. Include: 0.01, 0.50, 1, 1.01, 187, 187.50, 999,
  1000, 1001, 1187.50, 2000, 21000, 99999.99, and the out-of-range cases (0, negative, 100000).
- **Catalog:** ids are unique; every id the mapper can return for an in-range amount exists in
  the catalog; pilón clips cover N 2..20.
- **Generator (HTTP mocked):** skips clips already done; resumes after an interruption; stops
  cleanly on a quota error with progress saved; redo changes only the named clips; the key never
  appears in output.
- **Caja player:** plays clips in the right order after the bell; falls back to the phone voice
  for the whole announcement when a clip is missing, fails, or exceeds the timeout; missing
  manifest equals today's behavior; "Repetir último" works.
- **One end-to-end walkthrough** using a handful of tiny synthetic fixture clips and a fixture
  manifest (not real voice audio): a payment arrives and the Caja requests and plays the expected
  clips; with a clip removed it speaks with the fallback.
- **Headers:** one test for the cache headers of `/voz/` and that the manifest is not cached.

## 8. Documentation

- Save this spec in the repo following the naming pattern of the existing `SPEC_0*` files.
- `DECISIONS.md`: new ADRs, continuing the existing numbering, for: own voice from a
  pre-generated bank instead of device speech or runtime TTS; whole-sentence clips and the
  composition rules; whole-announcement fallback; hashed file names and caching; the bank list
  source.
- `README.md`: a short section on the voice bank (what it is, where the files live, how to run
  the generator) and, in the declaration of third-party and prior components, one line stating
  that the Chalán's voice was generated with ElevenLabs text to speech (AI-generated voice),
  with the voice name and model.
- No new runbooks.

## 9. Commits (only after Juan approves)

Clear history, by feature, in the order someone would read it; tests in the same commit as their
code; subject in the imperative, 72 characters or fewer; body of 2 to 5 lines; explicit paths.
Suggested:

1. Voice catalog and number-to-words, with tests.
2. Voice bank generator script, with tests.
3. Caja clip player with phone-voice fallback, serving and caching, with tests.
4. Docs (spec, decisions, README).

Do not commit any audio. Juan generates the bank and commits `/voz/` himself.

## 10. Final report (in the chat, short)

- What you built and where (paths).
- Decisions you took where the repo differed from this spec.
- Catalog totals: clips and characters per group and overall.
- The full list of fixed phrases found in the inventory.
- The bank list source and how many banks; anything under "Could not verify".
- ElevenLabs parameters you could not confirm for `eleven_v4`.
- Test results (counts, all passing).
- The exact commands Juan should run, in order: plan, check, sample, run.
