import { TTS_LANGUAGE, TTS_MODEL, TTS_OUTPUT_FORMAT } from "../config";

export type Fetch = typeof fetch;

export interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

export class TtsError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "TtsError";
    this.status = status;
  }
}

const BASE = "https://api.elevenlabs.io/v1";

function apiKey(): string {
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new TtsError("Clé ElevenLabs manquante dans .env.local", 0);
  return k;
}

async function request(url: string, init: RequestInit, f: Fetch): Promise<Response> {
  let res: Response;
  try {
    res = await f(url, { ...init, signal: AbortSignal.timeout(90_000) });
  } catch {
    throw new TtsError("Erreur ElevenLabs (réseau)", 0);
  }
  if (res.ok) return res;
  let detailStatus: unknown;
  try {
    const body = await res.json();
    detailStatus = body?.detail?.status ?? body?.detail;
  } catch { /* non-JSON body */ }
  if (res.status === 401) throw new TtsError("Clé ElevenLabs invalide", 401);
  if (detailStatus === "quota_exceeded" || res.status === 402 || res.status === 429) {
    throw new TtsError("Crédits ElevenLabs épuisés ou limite atteinte", res.status);
  }
  throw new TtsError(`Erreur ElevenLabs (${res.status})`, res.status);
}

async function readJson(res: Response): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    return await res.json();
  } catch {
    throw new TtsError("Erreur ElevenLabs (réponse invalide)", res.status);
  }
}

export async function synthesizeChunk(
  args: { text: string; voiceId: string; previousText?: string; nextText?: string },
  f: Fetch = fetch,
): Promise<{ audio: Uint8Array; alignment: Alignment }> {
  const key = apiKey();
  const body: Record<string, string> = { text: args.text, model_id: TTS_MODEL, language_code: TTS_LANGUAGE };
  if (args.previousText !== undefined) body.previous_text = args.previousText;
  if (args.nextText !== undefined) body.next_text = args.nextText;
  const url = `${BASE}/text-to-speech/${encodeURIComponent(args.voiceId)}/with-timestamps?output_format=${TTS_OUTPUT_FORMAT}`;
  const res = await request(
    url,
    { method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify(body) },
    f,
  );
  const json = await readJson(res);
  if (typeof json?.audio_base64 !== "string" || !json.alignment || !Array.isArray(json.alignment.characters)) {
    throw new TtsError("Erreur ElevenLabs (réponse invalide)", res.status);
  }
  return { audio: new Uint8Array(Buffer.from(json.audio_base64, "base64")), alignment: json.alignment };
}

export async function getSubscription(
  f: Fetch = fetch,
): Promise<{ used: number; limit: number; remaining: number; resetsAt: string }> {
  const res = await request(`${BASE}/user/subscription`, { headers: { "xi-api-key": apiKey() } }, f);
  const j = await readJson(res);
  return {
    used: j.character_count,
    limit: j.character_limit,
    remaining: j.character_limit - j.character_count,
    resetsAt: new Date(j.next_character_count_reset_unix * 1000).toISOString(),
  };
}

export async function listVoices(f: Fetch = fetch): Promise<Array<{ id: string; name: string }>> {
  const res = await request(`${BASE}/voices`, { headers: { "xi-api-key": apiKey() } }, f);
  const j = await readJson(res);
  return (j.voices as Array<{ voice_id: string; name: string }>)
    .map((v) => ({ id: v.voice_id, name: v.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
