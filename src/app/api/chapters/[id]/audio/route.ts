import { fail, type IdParams } from "@/lib/api";
import { deleteChapterAudio, getChapter } from "@/lib/store/books";

export const runtime = "nodejs";

export async function DELETE(_req: Request, { params }: IdParams) {
  const { id } = await params;
  const ch = getChapter(Number(id));
  if (!ch) return fail("Chapitre introuvable", 404);
  deleteChapterAudio(ch.id);
  return Response.json({ ok: true });
}
