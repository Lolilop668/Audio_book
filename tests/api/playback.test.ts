import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures } from "../fixtures/make-fixtures";
import { getDb, resetDbForTests, setSetting } from "@/lib/store/db";
import { getSegments, markSegmentReady, setChapterIncluded } from "@/lib/store/books";
import { bookDir } from "@/lib/config";
import { localDay } from "@/lib/stats";
import * as books from "@/app/api/books/route";
import * as book from "@/app/api/books/[id]/route";
import * as segGen from "@/app/api/segments/[id]/generate/route";
import * as segAudio from "@/app/api/segments/[id]/audio/route";
import * as segTimeline from "@/app/api/segments/[id]/timeline/route";
import * as chGen from "@/app/api/chapters/[id]/generate/route";
import * as progress from "@/app/api/books/[id]/progress/route";
import * as bms from "@/app/api/books/[id]/bookmarks/route";
import * as bm from "@/app/api/bookmarks/[id]/route";
import * as listen from "@/app/api/listen/route";
import { listeningDays } from "@/lib/store/books";

let fx: Awaited<ReturnType<typeof makeFixtures>>;
let fxDir: string;
let dir: string;
const p = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const json = (method: string, body: unknown) =>
  new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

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
  const fd = new FormData();
  fd.append("file", new File([readFileSync(fx.outline)], "outline.pdf", { type: "application/pdf" }));
  const res = await books.POST(new Request("http://x/api/books", { method: "POST", body: fd }));
  return (await res.json()).id;
}
function readySegment(bookId: string) {
  const seg = getSegments(bookId)[0];
  const audio = join(bookDir(bookId), "audio");
  mkdirSync(audio, { recursive: true });
  writeFileSync(join(audio, `${seg.id}.mp3`), Buffer.alloc(1000, 7));
  writeFileSync(join(audio, `${seg.id}.json`), JSON.stringify({ words: [] }));
  markSegmentReady(seg.id, "v", 10);
  return seg;
}
const range = (r?: string) => new Request("http://x/a", r ? { headers: { range: r } } : {});

describe("playback API", () => {
  it("audio supports Range", async () => {
    const seg = readySegment(await addBook());
    const full = await segAudio.GET(range(), p(seg.id));
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect((await full.arrayBuffer()).byteLength).toBe(1000);
    const r = await segAudio.GET(range("bytes=0-1"), p(seg.id));
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 0-1/1000");
    expect(r.headers.get("content-length")).toBe("2");
    expect((await r.arrayBuffer()).byteLength).toBe(2);
    const open = await segAudio.GET(range("bytes=990-"), p(seg.id));
    expect(open.headers.get("content-range")).toBe("bytes 990-999/1000");
    const suffix = await segAudio.GET(range("bytes=-10"), p(seg.id));
    expect(suffix.headers.get("content-range")).toBe("bytes 990-999/1000");
    const bad = await segAudio.GET(range("bytes=2000-"), p(seg.id));
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe("bytes */1000");
    expect((await segTimeline.GET(range(), p(seg.id))).status).toBe(200);
  });

  it("audio and timeline 404 when not ready", async () => {
    const id = await addBook();
    const seg = getSegments(id)[0];
    for (const h of [segAudio.GET, segTimeline.GET]) {
      const res = await h(range(), p(seg.id));
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("Audio pas encore généré");
    }
  });

  it("generate maps refusals to 409", async () => {
    const id = await addBook();
    setSetting("autoChain", "false");
    const res = await segGen.POST(json("POST", { auto: true }), p(getSegments(id)[0].id));
    expect(res.status).toBe(409);
  });

  it("chapter generate refuses excluded chapters", async () => {
    const id = await addBook();
    const seg = getSegments(id)[0];
    const { getChapters, setChapterIncluded } = await import("@/lib/store/books");
    setChapterIncluded(seg.chapterId, false);
    expect(getChapters(id).find((c) => c.id === seg.chapterId)?.included).toBe(false);
    const res = await chGen.POST(json("POST", {}), p(seg.chapterId));
    expect(res.status).toBe(409);
  });

  it("segment generate refuses an excluded chapter even for a manual request", async () => {
    const id = await addBook();
    const seg = getSegments(id)[0];
    const { setChapterIncluded } = await import("@/lib/store/books");
    setChapterIncluded(seg.chapterId, false);
    const res = await segGen.POST(json("POST", { auto: false }), p(seg.id));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("chapitre exclu");
  });

  it("progress round-trips into book detail", async () => {
    const id = await addBook();
    const seg = getSegments(id)[0];
    const put = await progress.PUT(json("PUT", { segmentId: seg.id, position: 12.5 }), p(id));
    expect(put.status).toBe(200);
    const { updatedAt } = await put.json();
    expect((await (await book.GET(new Request("http://x"), p(id))).json()).progress).toEqual({ segmentId: seg.id, position: 12.5, updatedAt });
    expect((await progress.PUT(json("PUT", { segmentId: 99999, position: 1 }), p(id))).status).toBe(400);
    expect((await progress.PUT(json("PUT", { segmentId: seg.id, position: -1 }), p(id))).status).toBe(400);
  });

  it("bookmark stores the exact text slice", async () => {
    const id = await addBook();
    const text = readFileSync(join(bookDir(id), "text.txt"), "utf8");
    const res = await bms.POST(json("POST", { start: 3, end: 23 }), p(id));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.text).toBe(text.slice(3, 23));
    expect((await bms.POST(json("POST", { start: 5, end: 5 }), p(id))).status).toBe(400);
    expect((await bms.POST(json("POST", { start: 0, end: text.length + 1 }), p(id))).status).toBe(400);
    expect((await bm.DELETE(new Request("http://x"), p(created.id))).status).toBe(200);
    expect((await bm.DELETE(new Request("http://x"), p(created.id))).status).toBe(404);
  });

  it("book detail ?lite=1 leaves out the text but keeps segments and progress", async () => {
    const id = await addBook();
    const full = await (await book.GET(new Request("http://x"), p(id))).json();
    const lite = await (await book.GET(new Request("http://x?lite=1"), p(id))).json();
    expect(full.text.length).toBeGreaterThan(0);
    expect(lite.text).toBeUndefined();
    expect(lite.pageStarts).toBeUndefined();
    expect(lite.segments).toEqual(full.segments);
    expect(lite.progress).toEqual(full.progress);
  });

  describe("whole chapter generation", () => {
    // Fake ElevenLabs: valid MP3 frames and one timing per character; can fail on the n-th TTS call.
    function stubTts(failOnCall?: number) {
      let calls = 0;
      const frames = new Uint8Array(10 + 208 * 10);
      frames.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
      for (let i = 0; i < 10; i++) frames.set([0xff, 0xfb, 0x50, 0xc4], 10 + i * 208);
      vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
        calls++;
        if (calls === failOnCall) return new Response("{}", { status: 429 });
        const chars: string[] = JSON.parse(init.body as string).text.split("");
        return new Response(JSON.stringify({
          audio_base64: Buffer.from(frames).toString("base64"),
          alignment: {
            characters: chars,
            character_start_times_seconds: chars.map((_, i) => i * 0.01),
            character_end_times_seconds: chars.map((_, i) => (i + 1) * 0.01),
          },
        }));
      });
      return () => calls;
    }
    // Split the first included chapter into 3 segments so the route has several to do.
    async function chapterWith3Segments() {
      const id = await addBook();
      const seg = getSegments(id)[0];
      setChapterIncluded(seg.chapterId, true);
      setSetting("defaultVoiceId", "v");
      const db = getDb();
      const mine = getSegments(id).filter((x) => x.chapterId === seg.chapterId);
      const start = mine[0].start, end = mine[mine.length - 1].end;
      expect(end - start).toBeGreaterThan(30);
      db.prepare("DELETE FROM segments WHERE chapter_id = ?").run(seg.chapterId);
      const cut = [start, start + Math.floor((end - start) / 3), start + Math.floor(((end - start) * 2) / 3), end];
      const ins = db.prepare("INSERT INTO segments (book_id, chapter_id, idx, start, end) VALUES (?,?,?,?,?)");
      for (let i = 0; i < 3; i++) ins.run(id, seg.chapterId, -3 + i, cut[i], cut[i + 1]);
      return { id, chapterId: seg.chapterId };
    }
    const chapterSegs = (id: string, chapterId: number) => getSegments(id).filter((x) => x.chapterId === chapterId);

    it("generates every segment of the chapter, skips ready ones, and returns them all ready", async () => {
      const { id, chapterId } = await chapterWith3Segments();
      const [first] = chapterSegs(id, chapterId);
      markSegmentReady(first.id, "v", 5);
      const calls = stubTts();
      const res = await chGen.POST(json("POST", {}), p(chapterId));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toHaveLength(3);
      expect(body.every((x: { status: string }) => x.status === "ready")).toBe(true);
      expect(calls()).toBe(2); // the already-ready segment was not sent again
      for (const x of chapterSegs(id, chapterId).slice(1)) {
        expect(readFileSync(join(bookDir(id), "audio", `${x.id}.mp3`)).length).toBeGreaterThan(0);
      }
    });

    it("stops at the first failure: earlier segments stay ready, the failed one is in error, later ones untouched", async () => {
      const { id, chapterId } = await chapterWith3Segments();
      stubTts(2);
      const res = await chGen.POST(json("POST", {}), p(chapterId));
      expect(res.status).toBe(502);
      expect(chapterSegs(id, chapterId).map((x) => x.status)).toEqual(["ready", "error", "none"]);
    });
  });

  it("listen accumulates per day and clamps", async () => {
    await listen.POST(json("POST", { seconds: 30 }));
    await listen.POST(json("POST", { seconds: 500 }));
    expect((await listen.POST(json("POST", { seconds: "x" }))).status).toBe(400);
    expect(listeningDays()).toEqual([{ day: localDay(), seconds: 90 }]);
  });
});
