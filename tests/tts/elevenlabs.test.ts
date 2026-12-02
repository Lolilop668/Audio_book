import { describe, it, expect, beforeEach } from "vitest";
import { synthesizeChunk, getSubscription, listVoices, TtsError } from "@/lib/tts/elevenlabs";

const al = { characters: ["a"], character_start_times_seconds: [0], character_end_times_seconds: [1] };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

beforeEach(() => { process.env.ELEVENLABS_API_KEY = "k123"; });

describe("elevenlabs", () => {
  it("synthesizeChunk sends the right request", async () => {
    let url = "", init: RequestInit = {};
    const f = (async (u: string, i: RequestInit) => {
      url = u; init = i;
      return json({ audio_base64: Buffer.from([1, 2, 3]).toString("base64"), alignment: al });
    }) as unknown as typeof fetch;
    const r = await synthesizeChunk({ text: "Bonjour", voiceId: "v1", previousText: "avant" }, f);
    expect(url).toBe("https://api.elevenlabs.io/v1/text-to-speech/v1/with-timestamps?output_format=mp3_44100_64");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("k123");
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({ text: "Bonjour", model_id: "eleven_flash_v2_5", language_code: "fr", previous_text: "avant" });
    expect(Array.from(r.audio)).toEqual([1, 2, 3]);
    expect(r.alignment).toEqual(al);
  });

  it("maps errors to French messages", async () => {
    const call = (res: Response) => synthesizeChunk({ text: "x", voiceId: "v" }, (async () => res) as unknown as typeof fetch);
    await expect(call(json({ detail: { status: "invalid_api_key" } }, 401))).rejects.toThrow("Clé ElevenLabs invalide");
    await expect(call(json({}, 429))).rejects.toThrow("Crédits ElevenLabs épuisés ou limite atteinte");
    await expect(call(json({ detail: { status: "quota_exceeded" } }, 400))).rejects.toThrow("Crédits ElevenLabs épuisés");
    await expect(call(json({ detail: "boom" }, 500))).rejects.toThrow("Erreur ElevenLabs (500)");
    const e = await call(json({}, 401)).catch((x) => x);
    expect(e).toBeInstanceOf(TtsError);
    expect(e.status).toBe(401);
  });

  it("network failure and missing key", async () => {
    const boom = (async () => { throw new Error("x"); }) as unknown as typeof fetch;
    const e = await synthesizeChunk({ text: "x", voiceId: "v" }, boom).catch((x) => x);
    expect(e.message).toBe("Erreur ElevenLabs (réseau)");
    expect(e.status).toBe(0);
    delete process.env.ELEVENLABS_API_KEY;
    let called = false;
    const f = (async () => { called = true; return json({}); }) as unknown as typeof fetch;
    await expect(synthesizeChunk({ text: "x", voiceId: "v" }, f)).rejects.toThrow("Clé ElevenLabs manquante dans .env.local");
    expect(called).toBe(false);
  });

  it("getSubscription computes remaining", async () => {
    const f = (async () => json({ character_count: 30000, character_limit: 100000, next_character_count_reset_unix: 1767225600 })) as unknown as typeof fetch;
    expect(await getSubscription(f)).toEqual({ used: 30000, limit: 100000, remaining: 70000, resetsAt: "2026-01-01T00:00:00.000Z" });
  });

  it("listVoices sorts by name", async () => {
    const f = (async () => json({ voices: [{ voice_id: "2", name: "Zoe" }, { voice_id: "1", name: "Adam", x: 1 }] })) as unknown as typeof fetch;
    expect(await listVoices(f)).toEqual([{ id: "1", name: "Adam" }, { id: "2", name: "Zoe" }]);
  });

  it("passes an abort signal to every request and maps a timeout to réseau", async () => {
    const signals: unknown[] = [];
    const f = (async (_u: string, i: RequestInit) => {
      signals.push(i.signal);
      return json({ audio_base64: "AQ==", alignment: al, character_count: 1, character_limit: 2, next_character_count_reset_unix: 0, voices: [] });
    }) as unknown as typeof fetch;
    await synthesizeChunk({ text: "x", voiceId: "v" }, f);
    await getSubscription(f);
    await listVoices(f);
    expect(signals).toHaveLength(3);
    signals.forEach((s) => expect(s).toBeInstanceOf(AbortSignal));
    const timeout = (async () => { throw new DOMException("t", "TimeoutError"); }) as unknown as typeof fetch;
    const e = await synthesizeChunk({ text: "x", voiceId: "v" }, timeout).catch((x) => x);
    expect(e).toBeInstanceOf(TtsError);
    expect(e.message).toBe("Erreur ElevenLabs (réseau)");
    expect(e.status).toBe(0);
  });

  it("invalid success body throws TtsError réponse invalide", async () => {
    const call = (res: Response) => synthesizeChunk({ text: "x", voiceId: "v" }, (async () => res) as unknown as typeof fetch);
    for (const res of [json({ alignment: al }), json({ audio_base64: "AQ==" }), new Response("not json", { status: 200 })]) {
      const e = await call(res).catch((x) => x);
      expect(e).toBeInstanceOf(TtsError);
      expect(e.message).toBe("Erreur ElevenLabs (réponse invalide)");
      expect(e.status).toBe(200);
    }
  });
});
