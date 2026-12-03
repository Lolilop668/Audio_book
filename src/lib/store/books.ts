import { rmSync } from "node:fs";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { getDb } from "@/lib/store/db";
import type { SegmentStatus } from "@/lib/types";

export interface Book {
  id: string;
  title: string;
  author: string | null;
  filename: string;
  numPages: number;
  totalChars: number;
  voiceId: string | null;
  createdAt: string;
}
export interface Chapter {
  id: number;
  bookId: string;
  idx: number;
  title: string;
  start: number;
  end: number;
  included: boolean;
}
export interface Segment {
  id: number;
  bookId: string;
  chapterId: number;
  idx: number;
  start: number;
  end: number;
  status: SegmentStatus;
  voiceId: string | null;
  duration: number | null;
  error: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const toBook = (r: any): Book => ({
  id: r.id, title: r.title, author: r.author ?? null, filename: r.filename, numPages: r.num_pages,
  totalChars: r.total_chars, voiceId: r.voice_id, createdAt: r.created_at,
});
const toChapter = (r: any): Chapter => ({
  id: r.id, bookId: r.book_id, idx: r.idx, title: r.title, start: r.start, end: r.end,
  included: r.included === 1,
});
const toSegment = (r: any): Segment => ({
  id: r.id, bookId: r.book_id, chapterId: r.chapter_id, idx: r.idx, start: r.start, end: r.end,
  status: r.status, voiceId: r.voice_id, duration: r.duration, error: r.error,
});

export function listBooks(): Book[] {
  return getDb().prepare("SELECT * FROM books ORDER BY created_at DESC").all().map(toBook);
}
export function getBook(id: string): Book | undefined {
  const r = getDb().prepare("SELECT * FROM books WHERE id = ?").get(id);
  return r ? toBook(r) : undefined;
}
export function getChapters(bookId: string): Chapter[] {
  return getDb().prepare("SELECT * FROM chapters WHERE book_id = ? ORDER BY idx").all(bookId).map(toChapter);
}
export function getSegments(bookId: string): Segment[] {
  return getDb().prepare("SELECT * FROM segments WHERE book_id = ? ORDER BY idx").all(bookId).map(toSegment);
}
export function getSegment(id: number): Segment | undefined {
  const r = getDb().prepare("SELECT * FROM segments WHERE id = ?").get(id);
  return r ? toSegment(r) : undefined;
}
export function setChapterIncluded(chapterId: number, included: boolean): void {
  getDb().prepare("UPDATE chapters SET included = ? WHERE id = ?").run(included ? 1 : 0, chapterId);
}

const RESET = "status = 'none', voice_id = NULL, duration = NULL, error = NULL";

export function deleteBookAudio(bookId: string): void {
  rmSync(join(bookDir(bookId), "audio"), { recursive: true, force: true });
  getDb().prepare(`UPDATE segments SET ${RESET} WHERE book_id = ?`).run(bookId);
}

export function deleteChapterAudio(chapterId: number): void {
  const db = getDb();
  const segs = db.prepare("SELECT id, book_id FROM segments WHERE chapter_id = ?").all(chapterId) as { id: number; book_id: string }[];
  for (const s of segs) {
    for (const ext of ["mp3", "json"]) {
      rmSync(join(bookDir(s.book_id), "audio", `${s.id}.${ext}`), { force: true });
    }
  }
  db.prepare(`UPDATE segments SET ${RESET} WHERE chapter_id = ?`).run(chapterId);
}

export function setSegmentStatus(id: number, status: SegmentStatus, error: string | null = null): void {
  getDb().prepare("UPDATE segments SET status = ?, error = ? WHERE id = ?").run(status, error, id);
}

export function markSegmentReady(id: number, voiceId: string, duration: number): void {
  getDb()
    .prepare("UPDATE segments SET status = 'ready', voice_id = ?, duration = ?, error = NULL WHERE id = ?")
    .run(voiceId, duration, id);
}

export interface Bookmark {
  id: number;
  bookId: string;
  start: number;
  end: number;
  text: string;
  createdAt: string;
}

export function getProgress(bookId: string): { segmentId: number; position: number; updatedAt: string } | null {
  const r = getDb().prepare("SELECT segment_id, position, updated_at FROM progress WHERE book_id = ?").get(bookId) as any;
  return r ? { segmentId: r.segment_id, position: r.position, updatedAt: r.updated_at } : null;
}
export function getBookmarks(bookId: string): Bookmark[] {
  return getDb().prepare("SELECT * FROM bookmarks WHERE book_id = ? ORDER BY start").all(bookId).map((r: any) => ({
    id: r.id, bookId: r.book_id, start: r.start, end: r.end, text: r.text, createdAt: r.created_at,
  }));
}
export function getChapter(id: number): Chapter | undefined {
  const r = getDb().prepare("SELECT * FROM chapters WHERE id = ?").get(id);
  return r ? toChapter(r) : undefined;
}
export function listeningDays(): Array<{ day: string; seconds: number }> {
  return getDb().prepare("SELECT day, seconds FROM listening ORDER BY day").all() as Array<{ day: string; seconds: number }>;
}
export function setBookVoice(bookId: string, voiceId: string | null): void {
  getDb().prepare("UPDATE books SET voice_id = ? WHERE id = ?").run(voiceId, bookId);
}
export function setBookTitle(bookId: string, title: string, author: string | null): void {
  getDb().prepare("UPDATE books SET title = ?, author = ? WHERE id = ?").run(title, author, bookId);
}
export function deleteBook(bookId: string): void {
  getDb().prepare("DELETE FROM books WHERE id = ?").run(bookId);
  rmSync(bookDir(bookId), { recursive: true, force: true });
}

export function setProgress(bookId: string, segmentId: number, position: number): string {
  const now = new Date().toISOString();
  getDb()
    .prepare(
      "INSERT INTO progress (book_id, segment_id, position, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(book_id) DO UPDATE SET segment_id = excluded.segment_id, position = excluded.position, updated_at = excluded.updated_at",
    )
    .run(bookId, segmentId, position, now);
  return now;
}
export function addBookmark(bookId: string, start: number, end: number, text: string): Bookmark {
  const createdAt = new Date().toISOString();
  const r = getDb()
    .prepare("INSERT INTO bookmarks (book_id, start, end, text, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(bookId, start, end, text, createdAt);
  return { id: Number(r.lastInsertRowid), bookId, start, end, text, createdAt };
}
export function deleteBookmark(id: number): boolean {
  return Number(getDb().prepare("DELETE FROM bookmarks WHERE id = ?").run(id).changes) > 0;
}
export function addListening(day: string, seconds: number): void {
  getDb()
    .prepare("INSERT INTO listening (day, seconds) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET seconds = seconds + excluded.seconds")
    .run(day, seconds);
}
