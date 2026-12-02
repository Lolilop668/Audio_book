import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fail } from "@/lib/api";
import type { IdParams } from "@/lib/api";
import { bookDir } from "@/lib/config";
import { getSegment } from "@/lib/store/books";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: IdParams) {
  const seg = getSegment(Number((await params).id));
  if (!seg || seg.status !== "ready") return fail("Audio pas encore généré", 404);
  try {
    const body = readFileSync(join(bookDir(seg.bookId), "audio", `${seg.id}.json`), "utf8");
    return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-cache" } });
  } catch {
    return fail("Audio pas encore généré", 404);
  }
}
