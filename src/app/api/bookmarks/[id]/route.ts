import { fail, type IdParams } from "@/lib/api";
import { deleteBookmark } from "@/lib/store/books";

export const runtime = "nodejs";

export async function DELETE(_req: Request, { params }: IdParams) {
  if (!deleteBookmark(Number((await params).id))) return fail("Signet introuvable", 404);
  return Response.json({ ok: true });
}
