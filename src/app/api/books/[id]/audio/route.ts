import { notFound, type IdParams } from "@/lib/api";
import { deleteBookAudio, getBook } from "@/lib/store/books";

export const runtime = "nodejs";

export async function DELETE(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  deleteBookAudio(id);
  return Response.json({ ok: true });
}
