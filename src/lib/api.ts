export const fail = (error: string, status: number) => Response.json({ error }, { status });
export const notFound = () => fail("Livre introuvable", 404);
export type IdParams = { params: Promise<{ id: string }> };
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const j = await req.json();
    return j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

import { GenerationRefused } from "@/lib/tts/generate";
import { TtsError } from "@/lib/tts/elevenlabs";

export function generationFailure(e: unknown): Response {
  if (e instanceof GenerationRefused) return fail(e.message, 409);
  if (e instanceof TtsError) return fail(e.message, 502);
  return fail(e instanceof Error ? e.message : "Erreur de génération", 500);
}
