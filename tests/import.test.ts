import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures } from "./fixtures/make-fixtures";
import { importBook } from "@/lib/import";
import { isBackMatter } from "@/lib/pdf/extract";
import { deleteChapterAudio, getBook, getChapters, getSegments, listBooks } from "@/lib/store/books";
import { getDb, resetDbForTests } from "@/lib/store/db";
import { bookDir, dataDir } from "@/lib/config";

let fx: Awaited<ReturnType<typeof makeFixtures>>;
let fxDir: string;
let dir: string;
const load = (p: string) => new Uint8Array(readFileSync(p));

beforeAll(async () => {
  fxDir = mkdtempSync(join(tmpdir(), "livre-audio-fx-"));
  fx = await makeFixtures(fxDir);
});
afterAll(() => rmSync(fxDir, { recursive: true, force: true }));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "livre-audio-test-"));
  process.env.DATA_DIR = dir;
  resetDbForTests();
});
afterEach(() => {
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

describe("importBook", () => {
  it("imports outline chapters with back matter unchecked", async () => {
    const id = await importBook(load(fx.outline), "outline.pdf");
    expect(getBook(id)?.title).toBe("Outline");
    const chs = getChapters(id);
    expect(chs.map((c) => c.title)).toEqual(["Préface", "Chapitre 1", "Chapitre 2", "Notes"]);
    expect(chs.map((c) => c.included)).toEqual([false, true, true, false]);
    const text = readFileSync(join(bookDir(id), "text.txt"), "utf8");
    expect(text).not.toContain("MON LIVRE");
    expect(existsSync(join(bookDir(id), "source.pdf"))).toBe(true);
    expect(existsSync(join(bookDir(id), "pages.json"))).toBe(true);
  });

  it("segments cover each chapter exactly", async () => {
    const id = await importBook(load(fx.outline), "outline.pdf");
    const segs = getSegments(id);
    segs.forEach((s, i) => expect(s.idx).toBe(i));
    for (const ch of getChapters(id)) {
      const ss = segs.filter((s) => s.chapterId === ch.id);
      expect(ss.length).toBeGreaterThan(0);
      expect(ss[0].start).toBe(ch.start);
      expect(ss[ss.length - 1].end).toBe(ch.end);
      ss.forEach((s, i) => {
        expect(s.end - s.start).toBeLessThanOrEqual(5000);
        if (i > 0) expect(s.start).toBe(ss[i - 1].end);
      });
    }
  });

  it("falls back to size split without outline", async () => {
    const id = await importBook(load(fx.noOutline), "no-outline.pdf");
    const chs = getChapters(id);
    expect(Math.abs(chs.length - 3)).toBeLessThanOrEqual(1);
    chs.forEach((c, i) => {
      expect(c.title).toBe(`Partie ${i + 1}`);
      expect(c.end - c.start).toBeLessThanOrEqual(20000);
    });
  });

  it("falls back when outline is useless", async () => {
    const id = await importBook(load(fx.badOutline), "bad-outline.pdf");
    const chs = getChapters(id);
    expect(chs[0].title).toBe("Partie 1");
    chs.forEach((c) => expect(c.end).toBeGreaterThan(c.start));
  });

  it("rejects scanned PDF and leaves nothing behind", async () => {
    await expect(importBook(load(fx.scanned), "scanned.pdf")).rejects.toThrow(
      "Ce PDF ne contient pas de texte (PDF scanné) : il n'est pas pris en charge pour l'instant.",
    );
    expect(listBooks()).toEqual([]);
    const books = join(dataDir(), "books");
    expect(!existsSync(books) || readdirSync(books).length === 0).toBe(true);
  });
});

describe("isBackMatter", () => {
  it("matches accent-insensitively by prefix", () => {
    expect(isBackMatter("Table des matières")).toBe(true);
    expect(isBackMatter("Chapitre 1 : Notes de voyage")).toBe(false);
  });
});

describe("deleteChapterAudio", () => {
  it("removes mp3 and json and resets the segment", async () => {
    const id = await importBook(load(fx.outline), "outline.pdf");
    const [ch] = getChapters(id);
    const seg = getSegments(id).find((s) => s.chapterId === ch.id)!;
    const audio = join(bookDir(id), "audio");
    mkdirSync(audio, { recursive: true });
    const mp3 = join(audio, `${seg.id}.mp3`);
    const json = join(audio, `${seg.id}.json`);
    writeFileSync(mp3, "x");
    writeFileSync(json, "{}");
    getDb().prepare("UPDATE segments SET status='ready', voice_id='v', duration=3 WHERE id=?").run(seg.id);
    deleteChapterAudio(ch.id);
    expect(existsSync(mp3)).toBe(false);
    expect(existsSync(json)).toBe(false);
    const after = getSegments(id).find((s) => s.id === seg.id)!;
    expect(after.status).toBe("none");
    expect(after.voiceId).toBeNull();
    expect(after.duration).toBeNull();
  });
});
