import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures } from "./fixtures/make-fixtures";
import { importBook } from "@/lib/import";
import { isBackMatter } from "@/lib/pdf/extract";
import { getBook, getChapters, getSegments, listBooks } from "@/lib/store/books";
import { resetDbForTests } from "@/lib/store/db";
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
    expect(getBook(id)?.title).toBe("outline");
    const chs = getChapters(id);
    expect(chs.map((c) => c.title)).toEqual(["Préface", "Chapitre 1", "Chapitre 2", "Notes"]);
    expect(chs.map((c) => c.included)).toEqual([true, true, true, false]);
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
