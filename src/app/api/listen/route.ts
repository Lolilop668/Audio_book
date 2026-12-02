import { fail, readJson } from "@/lib/api";
import { addListening } from "@/lib/store/books";
import { localDay } from "@/lib/stats";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const b = await readJson(req);
  const s = b?.seconds;
  if (typeof s !== "number" || !Number.isFinite(s)) return fail("seconds invalide", 400);
  addListening(localDay(), Math.min(60, Math.max(0, s)));
  return Response.json({ ok: true });
}
