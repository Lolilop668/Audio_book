import { fail, notFound, readJson, type IdParams } from "@/lib/api";
import { getBook, getSegment, setProgress } from "@/lib/store/books";

export const runtime = "nodejs";

export async function PUT(req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  const b = await readJson(req);
  const segmentId = b?.segmentId;
  const position = b?.position;
  if (typeof segmentId !== "number" || getSegment(segmentId)?.bookId !== id) return fail("segmentId invalide", 400);
  if (typeof position !== "number" || !Number.isFinite(position) || position < 0) return fail("position invalide", 400);
  setProgress(id, segmentId, position);
  return new Response(null, { status: 204 });
}
