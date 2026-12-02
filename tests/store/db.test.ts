import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb, getSetting, resetDbForTests, setSetting } from "@/lib/store/db";

let dir: string;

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

describe("db", () => {
  it("creates all tables", () => {
    const rows = getDb()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const names = rows.map((r) => r.name);
    for (const t of ["books", "chapters", "segments", "progress", "bookmarks", "listening", "settings"]) {
      expect(names).toContain(t);
    }
  });

  it("settings default to null and round-trip", () => {
    expect(getSetting("chainThreshold")).toBeNull();
    setSetting("chainThreshold", "5000");
    expect(getSetting("chainThreshold")).toBe("5000");
  });

  it("resets stuck generating segments on open", () => {
    const db = getDb();
    db.prepare("INSERT INTO books (id, title, filename, num_pages, total_chars, created_at) VALUES ('b1','T','t.pdf',1,10,'2026-01-01')").run();
    db.prepare("INSERT INTO chapters (id, book_id, idx, title, start, end) VALUES (1,'b1',0,'C',0,10)").run();
    db.prepare("INSERT INTO segments (id, book_id, chapter_id, idx, start, end, status) VALUES (1,'b1',1,0,0,10,'generating')").run();
    resetDbForTests();
    const row = getDb().prepare("SELECT status FROM segments WHERE id = 1").get() as { status: string };
    expect(row.status).toBe("none");
  });
});
