import { fail, generationFailure, readJson, type IdParams } from "@/lib/api";
import { getSegment } from "@/lib/store/books";
import { generateSegment } from "@/lib/tts/generate";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: IdParams) {
  const id = Number((await params).id);
  if (!getSegment(id)) return fail("Segment introuvable", 404);
  const b = await readJson(req);
  try {
    return Response.json(await generateSegment(id, { auto: b?.auto === true }));
  } catch (e) {
    return generationFailure(e);
  }
}
