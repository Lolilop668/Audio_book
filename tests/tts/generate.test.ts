import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures } from "../fixtures/make-fixtures";
import { importBook } from "@/lib/import";
import { deleteBook, deleteChapterAudio, getSegment, getSegments, setChapterIncluded } from "@/lib/store/books";
import { getDb, resetDbForTests, setSetting } from "@/lib/store/db";
import { bookDir } from "@/lib/config";
import { GenerationRefused, generateSegment, resolveVoice } from "@/lib/tts/generate";
import { mp3Duration } from "@/lib/tts/mp3";
import type { Timeline } from "@/lib/types";

let fxDir: string;
let dir: string;
let fx: Awaited<ReturnType<typeof makeFixtures>>;

beforeAll(async () => {
  fxDir = mkdtempSync(join(tmpdir(), "livre-audio-fx-"));
  fx = await makeFixtures(fxDir);
});
afterAll(() => rmSync(fxDir, { recursive: true, force: true }));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "livre-audio-test-"));
  process.env.DATA_DIR = dir;
  process.env.ELEVENLABS_API_KEY = "k";
  resetDbForTests();
});
afterEach(() => {
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

function mp3(frames: number): Uint8Array {
  const buf = new Uint8Array(10 + 208 * frames);
  buf.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
  for (let i = 0; i < frames; i++) buf.set([0xff, 0xfb, 0x50, 0xc4], 10 + i * 208);
  return buf;
}

interface Mock { f: typeof fetch; tts: Array<{ text: string; previous_text?: string; next_text?: string; voice: string }>; subs: number }
function mockFetch(opts: { remaining?: number; failTtsCall?: number } = {}): Mock {
  const m: Mock = { tts: [], subs: 0, f: undefined as unknown as typeof fetch };
  m.f = (async (url: string, init: RequestInit) => {
    if (url.includes("/user/subscription")) {
      m.subs++;
      const remaining = opts.remaining ?? 100000;
      return new Response(JSON.stringify({ character_count: 200000 - remaining, character_limit: 200000, next_character_count_reset_unix: 0 }));
    }
    const body = JSON.parse(init.body as string);
    m.tts.push({ ...body, voice: decodeURIComponent(url.split("/text-to-speech/")[1].split("/")[0]) });
    if (opts.failTtsCall === m.tts.length) return new Response("{}", { status: 429 });
    const chars: string[] = body.text.split("");
    return new Response(JSON.stringify({
      audio_base64: Buffer.from(mp3(10)).toString("base64"),
      alignment: {
        characters: chars,
        character_start_times_seconds: chars.map((_, i) => i * 0.01),
        character_end_times_seconds: chars.map((_, i) => (i + 1) * 0.01),
      },
    }));
  }) as unknown as typeof fetch;
  return m;
}

// Import a book, then make segment 0 a 4800-char range of synthetic text (2 chunks).
async function setup(opts: { voice?: boolean } = {}) {
  const id = await importBook(new Uint8Array(readFileSync(fx.outline)), "outline.pdf");
  const sentence = "Ceci est la phrase numéro un. ";
  writeFileSync(join(bookDir(id), "text.txt"), sentence.repeat(Math.ceil(6000 / sentence.length)));
  const seg = getSegments(id)[0];
  getDb().prepare("UPDATE segments SET start = 0, end = 4800 WHERE id = ?").run(seg.id);
  setChapterIncluded(seg.chapterId, true); // the first fixture chapter (Préface) is unchecked by default
  if (opts.voice !== false) setSetting("defaultVoiceId", "voiceA");
  return { id, segId: seg.id, chapterId: seg.chapterId };
}
const audioFiles = (id: string) => {
  const d = join(bookDir(id), "audio");
  return existsSync(d) ? readdirSync(d) : [];
};

describe("resolveVoice", () => {
  it("falls back from book voice to default setting", async () => {
    const { id } = await setup({ voice: false });
    expect(resolveVoice(id)).toBeNull();
    setSetting("defaultVoiceId", "d");
    expect(resolveVoice(id)).toBe("d");
    getDb().prepare("UPDATE books SET voice_id = 'b' WHERE id = ?").run(id);
    expect(resolveVoice(id)).toBe("b");
  });
});

describe("generateSegment", () => {
  it("generates, writes files and marks ready", async () => {
    const { id, segId } = await setup();
    const m = mockFetch();
    const seg = await generateSegment(segId, { auto: false }, m.f);
    expect(m.tts.length).toBeGreaterThanOrEqual(2);
    expect(m.tts[0].previous_text).toBeUndefined();
    expect(m.tts[1].previous_text!.length).toBeLessThanOrEqual(300);
    expect(m.tts[0].next_text!.length).toBeLessThanOrEqual(300);
    expect(m.tts[0].voice).toBe("voiceA");
    expect(seg.status).toBe("ready");
    expect(seg.voiceId).toBe("voiceA");
    expect(seg.duration).toBeGreaterThan(0);
    expect(getSegment(segId)!.status).toBe("ready");
    const mp3Path = join(bookDir(id), "audio", `${segId}.mp3`);
    expect(audioFiles(id).sort()).toEqual([`${segId}.json`, `${segId}.mp3`]);
    expect(mp3Duration(new Uint8Array(readFileSync(mp3Path)))).toBeCloseTo(seg.duration!, 3);
    const tl = JSON.parse(readFileSync(join(bookDir(id), "audio", `${segId}.json`), "utf8")) as Timeline;
    expect(tl.words[0].s).toBe(getSegment(segId)!.start);
    expect(tl.duration).toBeCloseTo(seg.duration!, 6);
    // second chunk starts after the first chunk's audio
    expect(tl.words[tl.words.length - 1].t).toBeGreaterThan(mp3Duration(mp3(10)));
  });

  it("second call on a ready segment makes no API call", async () => {
    const { segId } = await setup();
    const m = mockFetch();
    await generateSegment(segId, { auto: false }, m.f);
    const n = m.tts.length;
    await generateSegment(segId, { auto: true }, m.f);
    expect(m.tts.length).toBe(n);
    expect(m.subs).toBe(0);
  });

  it("concurrent calls share one generation", async () => {
    const { segId } = await setup();
    const single = mockFetch();
    await generateSegment(segId, { auto: false }, single.f);
    getDb().prepare("UPDATE segments SET status='none' WHERE id=?").run(segId);
    const m = mockFetch();
    const [a, b] = await Promise.all([generateSegment(segId, { auto: false }, m.f), generateSegment(segId, { auto: false }, m.f)]);
    expect(m.tts.length).toBe(single.tts.length);
    expect(a.status).toBe("ready");
    expect(b.id).toBe(a.id);
  });

  it("failure on the 2nd chunk leaves no files and status error", async () => {
    const { id, segId } = await setup();
    const bad = mockFetch({ failTtsCall: 2 });
    await expect(generateSegment(segId, { auto: false }, bad.f)).rejects.toThrow("Crédits ElevenLabs épuisés ou limite atteinte");
    const s = getSegment(segId)!;
    expect(s.status).toBe("error");
    expect(s.error).toBe("Crédits ElevenLabs épuisés ou limite atteinte");
    expect(audioFiles(id)).toEqual([]);
    const ok = mockFetch();
    expect((await generateSegment(segId, { auto: false }, ok.f)).status).toBe("ready");
    expect(getSegment(segId)!.error).toBeNull();
  });

  it("refuses an unknown segment and a missing voice", async () => {
    await expect(generateSegment(99999, { auto: false }, mockFetch().f)).rejects.toThrow(GenerationRefused);
    await expect(generateSegment(99999, { auto: false }, mockFetch().f)).rejects.toThrow("segment introuvable");
    const { segId } = await setup({ voice: false });
    const m = mockFetch();
    await expect(generateSegment(segId, { auto: false }, m.f)).rejects.toThrow("Choisis une voix dans les réglages");
    expect(m.tts.length).toBe(0);
    expect(getSegment(segId)!.status).toBe("none");
  });

  it("auto refuses below threshold", async () => {
    const { segId } = await setup();
    const m = mockFetch({ remaining: 11000 });
    await expect(generateSegment(segId, { auto: true }, m.f)).rejects.toThrow("seuil de crédits atteint");
    expect(m.tts.length).toBe(0);
    expect(getSegment(segId)!.status).toBe("none");
  });

  it("auto generates when above threshold and honours a custom threshold", async () => {
    const { segId } = await setup();
    setSetting("chainThreshold", "20000");
    await expect(generateSegment(segId, { auto: true }, mockFetch({ remaining: 22000 }).f)).rejects.toThrow(GenerationRefused);
    setSetting("chainThreshold", "100");
    const m = mockFetch({ remaining: 22000 });
    expect((await generateSegment(segId, { auto: true }, m.f)).status).toBe("ready");
  });

  it("auto refuses excluded chapter and disabled auto-chain, without calling the API", async () => {
    const { segId, chapterId } = await setup();
    const m = mockFetch();
    setChapterIncluded(chapterId, false);
    await expect(generateSegment(segId, { auto: true }, m.f)).rejects.toThrow("chapitre exclu");
    setChapterIncluded(chapterId, true);
    setSetting("autoChain", "false");
    await expect(generateSegment(segId, { auto: true }, m.f)).rejects.toThrow("auto-chain désactivé");
    expect(m.tts.length).toBe(0);
    expect(m.subs).toBe(0);
    // manual generation skips the credit guards but never an excluded chapter
    setSetting("autoChain", "true");
    setChapterIncluded(chapterId, false);
    await expect(generateSegment(segId, { auto: false }, m.f)).rejects.toThrow("chapitre exclu");
    expect(m.tts.length).toBe(0);
    setChapterIncluded(chapterId, true);
    setSetting("autoChain", "false");
    expect((await generateSegment(segId, { auto: false }, m.f)).status).toBe("ready");
  });

  it("deleting the book mid-generation writes nothing and does not mark ready", async () => {
    const { id, segId } = await setup();
    const m = mockFetch();
    const slow = (async (url: string, init: RequestInit) => {
      if (m.tts.length === 1 && !url.includes("subscription")) deleteBook(id);
      return m.f(url, init);
    }) as unknown as typeof fetch;
    await expect(generateSegment(segId, { auto: false }, slow)).rejects.toThrow(GenerationRefused);
    expect(getSegment(segId)).toBeUndefined();
    expect(existsSync(join(bookDir(id), "audio"))).toBe(false);
  });

  it("deleting the chapter audio mid-generation discards the result", async () => {
    const { id, segId, chapterId } = await setup();
    const m = mockFetch();
    const slow = (async (url: string, init: RequestInit) => {
      if (m.tts.length === 1) deleteChapterAudio(chapterId);
      return m.f(url, init);
    }) as unknown as typeof fetch;
    await expect(generateSegment(segId, { auto: false }, slow)).rejects.toThrow(GenerationRefused);
    expect(getSegment(segId)!.status).toBe("none");
    expect(audioFiles(id)).toEqual([]);
  });
});
