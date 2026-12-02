import { fail, readJson, type IdParams } from "@/lib/api";
import { getChapter, setChapterIncluded } from "@/lib/store/books";

export const runtime = "nodejs";

export async function PATCH(req: Request, { params }: IdParams) {
  const { id } = await params;
  const ch = getChapter(Number(id));
  if (!ch) return fail("Chapitre introuvable", 404);
  const body = await readJson(req);
  if (!body || typeof body.included !== "boolean") return fail("included invalide", 400);
  setChapterIncluded(ch.id, body.included);
  return Response.json({ ok: true });
}
