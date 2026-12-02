import { fail, generationFailure, type IdParams } from "@/lib/api";
import { getChapter, getSegments } from "@/lib/store/books";
import { generateSegment } from "@/lib/tts/generate";

export const runtime = "nodejs";

export async function POST(_req: Request, { params }: IdParams) {
  const chapter = getChapter(Number((await params).id));
  if (!chapter) return fail("Chapitre introuvable", 404);
  if (!chapter.included) return fail("chapitre exclu", 409);
  const ids = getSegments(chapter.bookId).filter((s) => s.chapterId === chapter.id && s.status !== "ready").map((s) => s.id);
  try {
    for (const id of ids) await generateSegment(id, { auto: false });
  } catch (e) {
    return generationFailure(e);
  }
  return Response.json(getSegments(chapter.bookId).filter((s) => s.chapterId === chapter.id));
}
