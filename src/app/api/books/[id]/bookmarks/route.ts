import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fail, notFound, readJson, type IdParams } from "@/lib/api";
import { bookDir } from "@/lib/config";
import { addBookmark, getBook } from "@/lib/store/books";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  const b = await readJson(req);
  let text: string;
  try {
    text = readFileSync(join(bookDir(id), "text.txt"), "utf8");
  } catch {
    return fail("Texte du livre introuvable", 404);
  }
  const { start, end } = b ?? {};
  if (!Number.isInteger(start) || !Number.isInteger(end)) return fail("start/end invalides", 400);
  const s = start as number, e = end as number;
  if (s < 0 || s >= e || e > text.length) return fail("start/end hors limites", 400);
  return Response.json(addBookmark(id, s, e, text.slice(s, e)), { status: 201 });
}
