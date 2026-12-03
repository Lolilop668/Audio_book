import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures } from "../fixtures/make-fixtures";
import { resetDbForTests } from "@/lib/store/db";
import { getSegments, markSegmentReady, getBook } from "@/lib/store/books";
import { bookDir } from "@/lib/config";
import * as books from "@/app/api/books/route";
import * as book from "@/app/api/books/[id]/route";
import * as pdf from "@/app/api/books/[id]/pdf/route";
import * as bookAudio from "@/app/api/books/[id]/audio/route";
import * as chapter from "@/app/api/chapters/[id]/route";
import * as settings from "@/app/api/settings/route";
import * as credits from "@/app/api/credits/route";
import * as voices from "@/app/api/voices/route";

let fx: Awaited<ReturnType<typeof makeFixtures>>;
let fxDir: string;
let dir: string;
const p = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const json = (method: string, body: unknown) =>
  new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const upload = (path: string, name: string) => {
  const fd = new FormData();
  fd.append("file", new File([readFileSync(path)], name, { type: "application/pdf" }));
  return new Request("http://x/api/books", { method: "POST", body: fd });
};

beforeAll(async () => {
  fxDir = mkdtempSync(join(tmpdir(), "livre-audio-fx-"));
  fx = await makeFixtures(fxDir);
});
afterAll(() => rmSync(fxDir, { recursive: true, force: true }));
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "livre-audio-test-"));
  process.env.DATA_DIR = dir;
  process.env.ELEVENLABS_API_KEY = "test";
  resetDbForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

async function addBook(): Promise<string> {
  const res = await books.POST(upload(fx.outline, "outline.pdf"));
  expect(res.status).toBe(201);
  return (await res.json()).id;
}

describe("library API", () => {
  it("upload then list", async () => {
    const id = await addBook();
    const j = await (await books.GET()).json();
    expect(j.books).toHaveLength(1);
    expect(j.books[0]).toMatchObject({ id, progressPercent: 0, currentChapter: null });
    expect(j.books[0].chapterCount).toBeGreaterThan(0);
    expect(j.stats).toEqual({ streak: 0, todaySeconds: 0, weekSeconds: 0 });
  });

  it("upload scanned PDF returns 422 with the French message", async () => {
    const res = await books.POST(upload(fx.scanned, "scanned.pdf"));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/\S/);
  });

  it("upload of a non-PDF or broken PDF returns 422 with a clear message and leaves nothing behind", async () => {
    const send = (bytes: string, name: string) => {
      const fd = new FormData();
      fd.append("file", new File([bytes], name));
      return books.POST(new Request("http://x/api/books", { method: "POST", body: fd }));
    };
    const notPdf = await send("Bonjour, je suis un fichier texte.", "notes.txt");
    expect(notPdf.status).toBe(422);
    expect((await notPdf.json()).error).toMatch(/pas un PDF/);
    const broken = await send("%PDF-1.7\nnimporte quoi", "abime.pdf");
    expect(broken.status).toBe(422);
    expect((await broken.json()).error).toMatch(/Impossible de lire ce PDF/);
    expect((await (await books.GET()).json()).books).toHaveLength(0);
  });

  it("PATCH chapter included false changes detail", async () => {
    const id = await addBook();
    const d1 = await (await book.GET(new Request("http://x"), p(id))).json();
    const ch = d1.chapters[1];
    expect(ch.included).toBe(true);
    expect(typeof ch.estCost).toBe("number");
    const r = await chapter.PATCH(json("PATCH", { included: false }), p(ch.id));
    expect(r.status).toBe(200);
    const d2 = await (await book.GET(new Request("http://x"), p(id))).json();
    expect(d2.chapters[1].included).toBe(false);
    expect(d2.progress).toBeNull();
    expect(typeof d2.text).toBe("string");
    expect(Array.isArray(d2.pageStarts)).toBe(true);
    expect(d2.bookmarks).toEqual([]);
  });

  it("settings defaults and update", async () => {
    expect(await (await settings.GET()).json()).toEqual({ defaultVoiceId: null, autoChain: true, chainThreshold: 10000 });
    await settings.PATCH(json("PATCH", { defaultVoiceId: "v1", autoChain: false, chainThreshold: 500 }));
    expect(await (await settings.GET()).json()).toEqual({ defaultVoiceId: "v1", autoChain: false, chainThreshold: 500 });
    await settings.PATCH(json("PATCH", { defaultVoiceId: "" }));
    expect((await (await settings.GET()).json()).defaultVoiceId).toBeNull();
    expect((await settings.PATCH(json("PATCH", { chainThreshold: -1 }))).status).toBe(400);
  });

  it("DELETE book audio resets segments to none", async () => {
    const id = await addBook();
    const seg = getSegments(id)[0];
    markSegmentReady(seg.id, "v", 12);
    const r = await bookAudio.DELETE(new Request("http://x", { method: "DELETE" }), p(id));
    expect(r.status).toBe(200);
    expect(getSegments(id).every((s) => s.status === "none")).toBe(true);
  });

  it("PATCH book voiceId keeps ready segments ready", async () => {
    const id = await addBook();
    markSegmentReady(getSegments(id)[0].id, "v", 12);
    const r = await book.PATCH(json("PATCH", { voiceId: "other" }), p(id));
    expect(r.status).toBe(200);
    expect(getBook(id)?.voiceId).toBe("other");
    expect(getSegments(id)[0].status).toBe("ready");
    await book.PATCH(json("PATCH", { voiceId: "" }), p(id));
    expect(getBook(id)?.voiceId).toBeNull();
  });

  it("DELETE book removes it and its folder; pdf streams; unknown is 404", async () => {
    const id = await addBook();
    const r = await pdf.GET(new Request("http://x"), p(id));
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect((await r.arrayBuffer()).byteLength).toBeGreaterThan(0);
    expect((await book.DELETE(new Request("http://x", { method: "DELETE" }), p(id))).status).toBe(200);
    expect(getBook(id)).toBeUndefined();
    expect(existsSync(bookDir(id))).toBe(false);
    expect((await book.GET(new Request("http://x"), p(id))).status).toBe(404);
    expect((await pdf.GET(new Request("http://x"), p(id))).status).toBe(404);
  });

  it("credits and voices proxy ElevenLabs, 502 on failure", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      String(url).includes("subscription")
        ? new Response(JSON.stringify({ character_count: 10, character_limit: 100, next_character_count_reset_unix: 0 }))
        : new Response(JSON.stringify({ voices: [{ voice_id: "a", name: "Zed" }, { voice_id: "b", name: "Amy" }] })),
    );
    expect((await (await credits.GET()).json()).remaining).toBe(90);
    expect((await (await voices.GET()).json()).map((v: { id: string }) => v.id)).toEqual(["b", "a"]);
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    expect((await credits.GET()).status).toBe(502);
  });
});
