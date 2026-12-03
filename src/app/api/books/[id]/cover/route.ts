import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { notFound, type IdParams } from "@/lib/api";
import { renderCover } from "@/lib/pdf/cover";
import { getBook } from "@/lib/store/books";

export const runtime = "nodejs";

const send = (jpg: Buffer) =>
  new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });

export async function GET(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  const dir = bookDir(id);
  try { return send(readFileSync(join(dir, "cover.jpg"))); } catch {}
  // Books imported before covers existed: draw it once now.
  try {
    const jpg = await renderCover(new Uint8Array(readFileSync(join(dir, "source.pdf"))));
    writeFileSync(join(dir, "cover.jpg"), jpg);
    return send(jpg);
  } catch {
    return new Response(null, { status: 404 });
  }
}
