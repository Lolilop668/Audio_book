// Free AI: a small local model served by llama.cpp (started by `npm run go`, nothing leaves the Mac),
// or Gemini's free tier when GEMINI_API_KEY is set. Both speak the OpenAI chat API.
import { LOCAL_AI_PORT } from "@/lib/constants";

export type AiMessage = { role: "system" | "user" | "assistant"; content: string };

export class AiError extends Error {}

export interface AiProvider {
  name: "local" | "gemini";
  url: string;
  model: string;
  /** How much book text (characters) one request can carry, prompt included. */
  budgetChars: number;
}

export function provider(): AiProvider {
  if (process.env.GEMINI_API_KEY) {
    return {
      name: "gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: process.env.AI_MODEL ?? "gemini-flash-latest", budgetChars: 2_000_000,
    };
  }
  // ~3 characters per token in French, minus room for the answer.
  const ctx = Number(process.env.AI_CONTEXT ?? 32768);
  return {
    name: "local", url: process.env.AI_URL ?? `http://127.0.0.1:${LOCAL_AI_PORT}/v1`,
    model: process.env.AI_MODEL ?? "gemma-3-4b", budgetChars: Math.floor(ctx * 3 * 0.7),
  };
}

/** null when ready, otherwise a French sentence telling what to do. */
export async function aiProblem(): Promise<string | null> {
  const p = provider();
  if (p.name === "gemini") return null;
  try {
    const r = await fetch(`${p.url.replace(/\/v1$/, "")}/health`, { signal: AbortSignal.timeout(2000) });
    if (r.status === 503) return "Le modèle local se charge (la première fois, il se télécharge : environ 2,5 Go). Réessaie dans un moment.";
    return r.ok ? null : "Le modèle local ne répond pas correctement. Relance l'appli (npm run go).";
  } catch {
    return "Le modèle local n'est pas lancé. Lance l'appli avec « npm run go » : il démarre tout seul (llama.cpp doit être installé : brew install llama.cpp).";
  }
}

const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

export async function complete(messages: AiMessage[], opts: { json?: boolean } = {}): Promise<string> {
  const p = provider();
  let r: Response;
  try {
    r = await fetch(`${p.url}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(p.name === "gemini" ? { Authorization: `Bearer ${process.env.GEMINI_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        model: p.model, messages, temperature: 0.4,
        ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(20 * 60_000),
    });
  } catch {
    throw new AiError(p.name === "gemini" ? "Impossible de joindre Gemini. Vérifie la connexion." : "Le modèle local ne répond pas. L'appli est-elle lancée avec « npm run go » ?");
  }
  if (r.status === 429) throw new AiError("Limite gratuite de Gemini atteinte. Réessaie dans une minute (ou demain).");
  const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } | string };
  if (!r.ok) {
    const msg = typeof j.error === "string" ? j.error : j.error?.message;
    throw new AiError(`${p.name === "gemini" ? "Gemini" : "Modèle local"} : ${msg ?? r.status}`);
  }
  return stripThink(j.choices?.[0]?.message?.content ?? "");
}

/** Models sometimes wrap JSON in ``` fences or add a sentence around it. */
export function parseJsonLoose<T>(s: string): T | null {
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)) as T; } catch { return null; }
}
