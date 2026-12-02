import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { notFound, type IdParams } from "@/lib/api";
import { getBook } from "@/lib/store/books";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  try {
    const data = await readFile(join(bookDir(id), "source.pdf"));
    return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/pdf" } });
  } catch {
    return notFound();
  }
}
