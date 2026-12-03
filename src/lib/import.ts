import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir, MAX_SEGMENT_CHARS } from "@/lib/config";
import { renderCover } from "@/lib/pdf/cover";
import { extractPdf, isBackMatter, splitChapters } from "@/lib/pdf/extract";
import { getDb } from "@/lib/store/db";
import { cleanPages } from "@/lib/text/clean";
import { splitAtSentences } from "@/lib/text/sentences";
import { bookTitle } from "@/lib/title";

export class ImportError extends Error {}

/** A PDF starts with "%PDF-" (some tools put a little junk before it, hence the search in the first KiB). */
function looksLikePdf(data: Uint8Array): boolean {
  return Buffer.from(data.subarray(0, 1024)).includes("%PDF-");
}

export async function importBook(data: Uint8Array, filename: string): Promise<string> {
  if (!looksLikePdf(data)) throw new ImportError("Ce fichier n'est pas un PDF. Choisis un fichier .pdf.");
  const id = crypto.randomUUID();
  const dir = bookDir(id);
  const db = getDb();
  try {
    const { pages, outline, info } = await extractPdf(data).catch(() => {
      throw new ImportError("Impossible de lire ce PDF : il est peut-être abîmé ou protégé par un mot de passe.");
    });
    const bt = cleanPages(pages);
    if (bt.text.replace(/\s/g, "").length < 100) {
      throw new ImportError("Ce PDF ne contient pas de texte (PDF scanné) : il n'est pas pris en charge pour l'instant.");
    }
    const chapters = splitChapters(bt, outline);

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "source.pdf"), data);
    writeFileSync(join(dir, "text.txt"), bt.text);
    writeFileSync(join(dir, "pages.json"), JSON.stringify(bt.pageStarts));
    // The cover is a nicety: a PDF whose first page cannot be drawn still imports.
    await renderCover(data).then((jpg) => writeFileSync(join(dir, "cover.jpg"), jpg), () => {});
    const { title, author } = bookTitle(info, filename);

    db.exec("BEGIN");
    try {
      db.prepare("INSERT INTO books (id, title, author, filename, num_pages, total_chars, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, title, author, filename, pages.length, bt.text.length, new Date().toISOString());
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
