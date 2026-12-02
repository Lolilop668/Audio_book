import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir, MAX_SEGMENT_CHARS } from "@/lib/config";
import { extractPdf, isBackMatter, splitChapters } from "@/lib/pdf/extract";
import { getDb } from "@/lib/store/db";
import { cleanPages } from "@/lib/text/clean";
import { splitAtSentences } from "@/lib/text/sentences";

export class ImportError extends Error {}

export async function importBook(data: Uint8Array, filename: string): Promise<string> {
  const id = crypto.randomUUID();
  const dir = bookDir(id);
  const db = getDb();
  try {
    const { pages, outline } = await extractPdf(data);
    const bt = cleanPages(pages);
    if (bt.text.replace(/\s/g, "").length < 100) {
      throw new ImportError("Ce PDF ne contient pas de texte (PDF scanné) : il n'est pas pris en charge pour l'instant.");
    }
    const chapters = splitChapters(bt, outline);

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "source.pdf"), data);
    writeFileSync(join(dir, "text.txt"), bt.text);
    writeFileSync(join(dir, "pages.json"), JSON.stringify(bt.pageStarts));

    db.exec("BEGIN");
    try {
      db.prepare("INSERT INTO books (id, title, filename, num_pages, total_chars, created_at) VALUES (?,?,?,?,?,?)")
        .run(id, filename.replace(/\.pdf$/i, ""), filename, pages.length, bt.text.length, new Date().toISOString());
      const insCh = db.prepare("INSERT INTO chapters (book_id, idx, title, start, end, included) VALUES (?,?,?,?,?,?)");
      const insSeg = db.prepare("INSERT INTO segments (book_id, chapter_id, idx, start, end) VALUES (?,?,?,?,?)");
      let segIdx = 0;
      chapters.forEach((c, i) => {
        const r = insCh.run(id, i, c.title, c.start, c.end, isBackMatter(c.title) ? 0 : 1);
        const chapterId = Number(r.lastInsertRowid);
        for (const s of splitAtSentences(bt.text.slice(c.start, c.end), MAX_SEGMENT_CHARS, c.start)) {
          insSeg.run(id, chapterId, segIdx++, s.s, s.c);
        }
      });
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return id;
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    db.prepare("DELETE FROM books WHERE id = ?").run(id);
    throw e;
  }
}
