/**
 * The Chalán: Marchante's own voice, from pre-recorded clips (SPEC 05 section 6).
 *
 * `/voz/manifest.json` names every clip file. A payment's clips start loading
 * the moment it is queued and play back to back through the AudioContext that
 * "Activar sonido" unlocked (the chime's path). If any clip of an announcement
 * is not in the manifest, fails to load or decode, or is not ready within
 * CLIP_READY_TIMEOUT_MS, the whole announcement is said by the phone's voice
 * exactly as before: never silent, never two voices in one announcement.
 * Without a manifest the Caja behaves exactly as before.
 */

import type { Speaker, VoiceRequest } from "./announcementQueue";
import { browserSpeaker, unlockedAudioContext } from "./speech";
import { MESSAGE_CLIPS, paymentClips } from "./voiceClips";

/** Silence between the clips of one announcement (the generator's previews use the same). */
export const CLIP_GAP_MS = 120;
/** From the moment an announcement is queued: later than this, the phone's voice says it. */
export const CLIP_READY_TIMEOUT_MS = 1500;
export const MANIFEST_URL = "/voz/manifest.json";
const VOICE_DIR = "/voz/";
/** Decoded payment clips kept for "Repetir último" and repeated amounts (fixed clips are always kept). */
const DECODED_CACHE_MAX = 40;

export interface VoiceManifest {
  clips: Record<string, { file: string; group?: string }>;
  /** Bank display name (as payments carry it) -> bank clip id. */
  banks: Record<string, string>;
}

const SAFE_FILE = /^[a-z0-9-]+\.[0-9a-f]{8}\.mp3$/;

/** A manifest the player can trust, or null. Unknown fields are ignored. */
export function parseManifest(data: unknown): VoiceManifest | null {
  if (!data || typeof data !== "object") return null;
  const { clips, banks } = data as { clips?: unknown; banks?: unknown };
  if (!clips || typeof clips !== "object") return null;
  const out: VoiceManifest = { clips: {}, banks: {} };
  for (const [id, entry] of Object.entries(clips as Record<string, unknown>)) {
    const file = (entry as { file?: unknown } | null)?.file;
    if (typeof file !== "string" || !SAFE_FILE.test(file)) continue;
    const group = (entry as { group?: unknown }).group;
    out.clips[id] = { file, group: typeof group === "string" ? group : undefined };
  }
  if (banks && typeof banks === "object") {
    for (const [name, id] of Object.entries(banks as Record<string, unknown>)) {
      if (typeof id === "string" && id in out.clips) out.banks[name] = id;
    }
  }
  return Object.keys(out.clips).length > 0 ? out : null;
}

/** Where decoded clips play. The Web Audio version is `webAudioOutput`; tests use a fake. */
export interface ClipOutput<B = AudioBuffer> {
  decode(bytes: ArrayBuffer): Promise<B>;
  /** Plays the clips back to back with `gapMs` between them; resolves when done. */
  play(clips: B[], gapMs: number): Promise<void>;
}

export function webAudioOutput(context: () => AudioContext | null = unlockedAudioContext): ClipOutput<AudioBuffer> {
  return {
    async decode(bytes) {
      const ctx = context();
      if (!ctx) throw new Error("audio is not unlocked");
      return ctx.decodeAudioData(bytes);
    },
    async play(clips, gapMs) {
      const ctx = context();
      if (!ctx) throw new Error("audio is not unlocked");
      if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
      let at = ctx.currentTime + 0.02;
      let last: AudioBufferSourceNode | null = null;
      for (const buffer of clips) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(at);
        at += buffer.duration + gapMs / 1000;
        last = source;
      }
      const totalMs = Math.max(0, (at - ctx.currentTime) * 1000 - gapMs);
      await new Promise<void>((resolve) => {
        // `ended` can be missed on a suspended context: the timer is the safety net.
        const timer = window.setTimeout(resolve, totalMs + 250);
        if (last) {
          last.onended = () => {
            window.clearTimeout(timer);
            resolve();
          };
        }
      });
    },
  };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class VoiceBank<B = AudioBuffer> {
  private manifest: VoiceManifest | null = null;
  private loading: Promise<boolean> | null = null;
  private readonly decoded = new Map<string, Promise<B>>();
  private readonly pinned = new Set<string>();

  constructor(
    private readonly output: ClipOutput<B>,
    private readonly fetchFn: Fetch = (url, init) => fetch(url, init),
    private readonly timeoutMs = CLIP_READY_TIMEOUT_MS,
  ) {}

  /** Fetch the manifest (once). Missing or invalid: not ready, and nothing is shown. */
  load(): Promise<boolean> {
    this.loading ??= (async () => {
      try {
        const response = await this.fetchFn(MANIFEST_URL, { cache: "no-cache" });
        this.manifest = response.ok ? parseManifest(await response.json()) : null;
      } catch {
        this.manifest = null;
      }
      return this.ready;
    })();
    return this.loading;
  }

  get ready(): boolean {
    return this.manifest !== null;
  }

  /** The clip ids that say this, or null when the phone's voice must say it. */
  clipsFor(voice: VoiceRequest): string[] | null {
    const manifest = this.manifest;
    if (!manifest) return null;
    const ids =
      voice.kind === "clip"
        ? [voice.clip]
        : paymentClips(voice.amountCentavos, voice.bankName, voice.pilon, (name) => manifest.banks[name] ?? null);
    return ids && ids.length > 0 && ids.every((id) => id in manifest.clips) ? ids : null;
  }

  /**
   * "Activar sonido": decode the fixed phrases now (or as soon as the manifest
   * arrives), so "Sin conexión" plays even offline.
   */
  preloadFixed(): void {
    void this.load().then(() => {
      for (const [id, entry] of Object.entries(this.manifest?.clips ?? {})) {
        if (entry.group !== "fixed") continue;
        this.pinned.add(id);
        void this.clip(id).catch(() => undefined);
      }
    });
  }

  /**
   * All clips decoded, or null if one fails or they are not all ready within
   * the timeout (counted from this call: the moment the payment arrived).
   */
  async prepare(ids: string[]): Promise<B[] | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.timeoutMs);
    });
    try {
      return await Promise.race([Promise.all(ids.map((id) => this.clip(id))), timeout]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  play(clips: B[]): Promise<void> {
    return this.output.play(clips, CLIP_GAP_MS);
  }

  private clip(id: string): Promise<B> {
    const cached = this.decoded.get(id);
    if (cached) {
      // Most recently used goes last; the oldest unpinned clip is dropped first.
      this.decoded.delete(id);
      this.decoded.set(id, cached);
      return cached;
    }
    const entry = this.manifest?.clips[id];
    if (!entry) return Promise.reject(new Error(`no clip ${id}`));
    const loading = this.fetchFn(VOICE_DIR + entry.file)
      .then((response) => {
        if (!response.ok) throw new Error(`clip ${id}: HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((bytes) => this.output.decode(bytes));
    // A failure is not cached: a later announcement tries again.
    loading.catch(() => {
      if (this.decoded.get(id) === loading) this.decoded.delete(id);
    });
    this.decoded.set(id, loading);
    this.evict();
    return loading;
  }

  private evict(): void {
    let unpinned = [...this.decoded.keys()].filter((id) => !this.pinned.has(id));
    while (unpinned.length > DECODED_CACHE_MAX) {
      this.decoded.delete(unpinned[0]);
      unpinned = unpinned.slice(1);
    }
  }
}

/**
 * The Caja's speaker: the chime as before, then the Chalán's clips, or the
 * phone's voice for the whole announcement when they cannot play.
 */
export function chalanSpeaker<B>(bank: VoiceBank<B>, phone: Speaker = browserSpeaker): Speaker {
  const ready = new WeakMap<VoiceRequest, Promise<B[] | null>>();
  const start = (voice: VoiceRequest): Promise<B[] | null> => {
    let pending = ready.get(voice);
    if (!pending) {
      const ids = bank.clipsFor(voice);
      pending = ids ? bank.prepare(ids) : Promise.resolve(null);
      ready.set(voice, pending);
    }
    return pending;
  };
  return {
    chime: (kind) => phone.chime(kind),
    prepare(voice) {
      void start(voice);
    },
    async speak(text, voice) {
      if (voice) {
        const clips = await start(voice);
        if (clips) {
          try {
            await bank.play(clips);
            return;
          } catch {
            // Nothing was heard (scheduling failed): fall back to the phone's voice.
          }
        }
      }
      await phone.speak(text);
    },
  };
}

export { MESSAGE_CLIPS };
