import { fail } from "@/lib/api";
import { importBook, ImportError } from "@/lib/import";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aiProblem } from "@/lib/ai/provider";
import { readAnalysis, startAnalysis } from "@/lib/ai/analysis";
import { bookDir } from "@/lib/config";
import { readPdfInfo } from "@/lib/pdf/cover";
import { getChapters, getProgress, getSegment, listBooks, setBookTitle, type Book } from "@/lib/store/books";
import { bookTitle } from "@/lib/title";
import { getStats } from "@/lib/stats";
import { progressPercent } from "@/lib/progress";

export const runtime = "nodejs";

/** Books imported before titles were cleaned up still carry the raw filename: fix them once. */
async function fixLegacyTitle(b: Book): Promise<Book> {
  if (b.author !== null || b.title !== b.filename.replace(/\.pdf$/i, "")) return b;
  const info = await readPdfInfo(new Uint8Array(readFileSync(join(bookDir(b.id), "source.pdf")))).catch(() => ({ title: null, author: null }));
  const t = bookTitle(info, b.filename);
  if (t.title === b.title && !t.author) return b;
  setBookTitle(b.id, t.title, t.author);
  return { ...b, ...t };
}

export async function GET() {
  const list = await Promise.all(listBooks().map(fixLegacyTitle));
  const books = list.map((b) => {
    const chapters = getChapters(b.id);
    const included = chapters.filter((c) => c.included);
    const prog = getProgress(b.id);
    const seg = prog ? getSegment(prog.segmentId) : undefined;
    let pct = 0;
    let current: { idx: number; title: string } | null = null;
    if (prog && seg) {
      const ch = chapters.find((c) => c.id === seg.chapterId);
      // Numbered like the reader does: among the chapters that are kept.
      const pos = included.findIndex((c) => c.id === seg.chapterId);
      if (ch) current = { idx: pos >= 0 ? pos : ch.idx, title: ch.title };
      pct = progressPercent(included, seg, prog.position);
    }
    return { id: b.id, title: b.title, author: b.author, analysis: readAnalysis(b.id)?.status ?? null, numPages: b.numPages, progressPercent: pct, currentChapter: current, chapterCount: included.length || chapters.length };
  });
  return Response.json({ books, stats: getStats() });
}

export async function POST(req: Request) {
  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return fail("Fichier manquant", 400);
  }
  if (!(file instanceof File)) return fail("Fichier manquant", 400);
  try {
    const id = await importBook(new Uint8Array(await file.arrayBuffer()), file.name);
    // The teacher's analysis starts on its own (local model: a few minutes, in the background).
    aiProblem().then((problem) => { if (!problem) startAnalysis(id); }, () => {});
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    if (e instanceof ImportError) return fail(e.message, 422);
    return fail(e instanceof Error ? e.message : "Erreur d'import", 500);
  }
}
