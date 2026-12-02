import { fail } from "@/lib/api";
import { importBook, ImportError } from "@/lib/import";
import { getChapters, getProgress, getSegment, listBooks } from "@/lib/store/books";
import { getStats } from "@/lib/stats";

export const runtime = "nodejs";

export async function GET() {
  const books = listBooks().map((b) => {
    const chapters = getChapters(b.id);
    const included = chapters.filter((c) => c.included);
    const total = included.reduce((a, c) => a + (c.end - c.start), 0);
    const prog = getProgress(b.id);
    const seg = prog ? getSegment(prog.segmentId) : undefined;
    let pct = 0;
    let current: { idx: number; title: string } | null = null;
    if (prog && seg) {
      const ch = chapters.find((c) => c.id === seg.chapterId);
      if (ch) current = { idx: ch.idx, title: ch.title };
      let pos = seg.start;
      if (seg.status === "ready" && seg.duration) {
        pos += Math.min(1, Math.max(0, prog.position / seg.duration)) * (seg.end - seg.start);
      }
      let before = 0;
      for (const c of included) before += Math.max(0, Math.min(c.end, pos) - c.start);
      pct = total > 0 ? Math.min(100, Math.max(0, Math.floor((before / total) * 100))) : 0;
    }
    return { id: b.id, title: b.title, numPages: b.numPages, progressPercent: pct, currentChapter: current, chapterCount: chapters.length };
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
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    if (e instanceof ImportError) return fail(e.message, 422);
    return fail(e instanceof Error ? e.message : "Erreur d'import", 500);
  }
}
