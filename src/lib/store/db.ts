import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@/lib/config";

export type SettingKey = "defaultVoiceId" | "autoChain" | "chainThreshold";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  filename TEXT NOT NULL,
  author TEXT,
  num_pages INTEGER NOT NULL,
  total_chars INTEGER NOT NULL,
  voice_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chapters (
  id INTEGER PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  title TEXT NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  included INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS segments (
  id INTEGER PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'none',
  voice_id TEXT,
  duration REAL,
  error TEXT
);
CREATE TABLE IF NOT EXISTS progress (
  book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  segment_id INTEGER NOT NULL,
  position REAL NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS listening (
  day TEXT PRIMARY KEY,
  seconds REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const conn = new DatabaseSync(join(dir, "livre-audio.db"));
  conn.exec("PRAGMA foreign_keys = ON");
  conn.exec(SCHEMA);
  // Columns added after the first release.
  const cols = (conn.prepare("PRAGMA table_info(books)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!cols.includes("author")) conn.exec("ALTER TABLE books ADD COLUMN author TEXT");
  // A segment left "generating" by a previous process never finished.
  conn.exec("UPDATE segments SET status = 'none' WHERE status = 'generating'");
  db = conn;
  return conn;
}

export function getSetting(key: SettingKey): string | null {
  const row = getDb()
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: SettingKey, value: string): void {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

/** Closes the singleton so the next getDb() reopens at the current DATA_DIR. */
export function resetDbForTests(): void {
  db?.close();
  db = null;
}

export function clearSetting(key: SettingKey): void {
  getDb().prepare("DELETE FROM settings WHERE key = ?").run(key);
}
