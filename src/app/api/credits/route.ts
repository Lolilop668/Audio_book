import { fail } from "@/lib/api";
import { getSubscription, TtsError } from "@/lib/tts/elevenlabs";

export const runtime = "nodejs";

export async function GET() {
  try {
    return Response.json(await getSubscription());
  } catch (e) {
    if (e instanceof TtsError) return fail(e.message, 502);
    return fail(e instanceof Error ? e.message : "Erreur", 500);
  }
}
