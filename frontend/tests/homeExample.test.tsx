import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BEATS,
  EXAMPLE_ANNOUNCEMENT,
  EXAMPLE_REWARD_ANNOUNCEMENT,
  ExampleVoice,
  FINAL_STEP,
  isPilonLoop,
  listenStep,
  nextStep,
  phrases,
} from "../src/lib/homeExample";
import { CLIP_GAP_MS } from "../src/lib/voiceBank";
import { HomeView } from "../src/pages/Home";

const IDS = ["rec-p-187", "banco-40012", "lleva-3-de-5", "saludo"];
const MANIFEST = {
  clips: Object.fromEntries(IDS.map((id) => [id, { file: `${id}.0123abcd.mp3`, group: "amounts" }])),
  banks: { BBVA: "banco-40012" },
};

/** A fake network and audio output: a clip's bytes are its id, playing logs the ids in order. */
function setup(opts: { manifest?: unknown; failing?: string[] } = {}) {
  const played: string[][] = [];
  const fetched: string[] = [];
  const fetchFn = async (url: string) => {
    fetched.push(url);
    if (url === "/voz/manifest.json") {
      if (opts.manifest === null) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(opts.manifest ?? MANIFEST));
    }
    const id = url.replace("/voz/", "").split(".")[0];
    if (opts.failing?.includes(id)) return new Response("gone", { status: 404 });
    return new Response(id);
  };
  const output = {
    async decode(bytes: ArrayBuffer) {
      return new TextDecoder().decode(bytes);
    },
    async play(clips: string[], gapMs: number) {
      expect(gapMs).toBe(CLIP_GAP_MS);
      played.push(clips);
    },
  };
  return { voice: new ExampleVoice<string>(output, fetchFn), played, fetched };
}

describe("the example's voice", () => {
  it("plays the amount, the bank and the progress clips, in that order", async () => {
    const { voice, played } = setup();
    expect(await voice.available()).toBe(true);
    expect(await voice.play()).toBe(true);
    expect(played).toEqual([["rec-p-187", "banco-40012", "lleva-3-de-5"]]);
  });

  it("is not available without a manifest, or when a clip is not listed", async () => {
    expect(await setup({ manifest: null }).voice.available()).toBe(false);
    const noBank = { ...MANIFEST, banks: {} };
    expect(await setup({ manifest: noBank }).voice.available()).toBe(false);
  });

  it("says it failed when a clip cannot load, and plays nothing", async () => {
    const { voice, played } = setup({ failing: ["banco-40012"] });
    expect(await voice.play()).toBe(false);
    expect(played).toEqual([]);
  });
});

describe("the example's story", () => {
  it("splits the sentence into its spoken phrases", () => {
    expect(phrases(EXAMPLE_ANNOUNCEMENT)).toEqual(["Recibiste ciento ochenta y siete pesos,", "de BBVA.", "Lleva tres de cinco."]);
    expect(EXAMPLE_REWARD_ANNOUNCEMENT).toBe("Recibiste ciento ochenta y siete pesos, de BBVA. Le toca su pilón.");
  });

  it("loops scan, pay, Caja in 8 to 10 seconds, with the pilón every third loop", () => {
    const total = BEATS.reduce((sum, b) => sum + b.ms, 0);
    expect(total).toBeGreaterThanOrEqual(8000);
    expect(total).toBeLessThanOrEqual(10000);
    expect(BEATS.map((b) => b.beat)).toEqual(["scan", "pay", "caja"]);
    let step = { beat: 0, loop: 0 };
    const seen: string[] = [];
    for (let i = 0; i < 9; i++) {
      seen.push(`${BEATS[step.beat].beat}${isPilonLoop(step.loop) ? "*" : ""}`);
      step = nextStep(step);
    }
    expect(seen).toEqual(["scan", "pay", "caja", "scan", "pay", "caja", "scan*", "pay*", "caja*"]);
    // "Escuchar el ejemplo" always lands on a loop that says "Lleva tres de cinco".
    expect(isPilonLoop(listenStep({ beat: 0, loop: 2 }).loop)).toBe(false);
  });

  it("without motion (and before any script) shows the final Caja card, labelled as an example", () => {
    const html = renderToStaticMarkup(<HomeView demo={null} />);
    expect(FINAL_STEP).toEqual({ beat: 2, loop: 0 });
    expect(html).toContain('data-beat="caja"');
    expect(html).toContain('data-variant="pago"');
    expect(html).toContain('data-motion="off"');
    expect(html).toContain("Ejemplo de la pantalla de la Caja");
    expect(html).toContain("$187.00");
    // No button until the voice manifest says the clips exist.
    expect(html).not.toContain("Escuchar el ejemplo");
  });
});
