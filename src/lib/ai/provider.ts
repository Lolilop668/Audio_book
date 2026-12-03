// Free AI: a local Ollama model by default (nothing leaves the Mac), or Gemini's free tier when GEMINI_API_KEY is set.
export type AiMessage = { role: "system" | "user" | "assistant"; content: string };

export class AiError extends Error {}

export interface AiProvider {
  name: "ollama" | "gemini";
  model: string;
  /** How much book text (characters) one request can carry, prompt included. */
  budgetChars: number;
}

const OLLAMA_URL = () => process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
const OLLAMA_CTX = () => Number(process.env.OLLAMA_CONTEXT ?? 16384);

export function provider(): AiProvider {
  const useGemini = process.env.AI_PROVIDER === "gemini" || (!process.env.AI_PROVIDER && !!process.env.GEMINI_API_KEY);
  if (useGemini) return { name: "gemini", model: process.env.AI_MODEL ?? "gemini-flash-latest", budgetChars: 2_000_000 };
  // ~3 characters per token in French, minus room for the answer.
  return { name: "ollama", model: process.env.AI_MODEL ?? "gemma3:12b", budgetChars: Math.floor(OLLAMA_CTX() * 3 * 0.7) };
}

/** null when ready, otherwise a French sentence telling what to do. */
export async function aiProblem(): Promise<string | null> {
  const p = provider();
  if (p.name === "gemini") return process.env.GEMINI_API_KEY ? null : "Ajoute GEMINI_API_KEY dans .env.local.";
  try {
    const r = await fetch(`${OLLAMA_URL()}/api/tags`, { signal: AbortSignal.timeout(2000) });
    const j = (await r.json()) as { models?: Array<{ name: string }> };
    const names = (j.models ?? []).map((m) => m.name);
    const want = p.model.includes(":") ? p.model : `${p.model}:latest`;
    if (!names.includes(want)) return `Le modèle « ${p.model} » n'est pas installé. Dans un terminal : ollama pull ${p.model}`;
    return null;
  } catch {
    return "Ollama n'est pas lancé. Installe-le (brew install ollama), lance « ollama serve », puis « ollama pull " + p.model + " ».";
  }
}

const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

export async function complete(messages: AiMessage[], opts: { json?: boolean } = {}): Promise<string> {
  const p = provider();
  return p.name === "gemini" ? gemini(p, messages, opts) : ollama(p, messages, opts);
}

async function ollama(p: AiProvider, messages: AiMessage[], opts: { json?: boolean }): Promise<string> {
  let r: Response;
  try {
    r = await fetch(`${OLLAMA_URL()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: p.model, messages, stream: false,
        ...(opts.json ? { format: "json" } : {}),
        options: { num_ctx: OLLAMA_CTX(), temperature: 0.4 },
        keep_alive: "10m",
      }),
      signal: AbortSignal.timeout(15 * 60_000),
    });
  } catch {
    throw new AiError("Ollama ne répond pas. Est-il lancé (ollama serve) ?");
  }
  const j = (await r.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
  if (!r.ok) throw new AiError(`Ollama : ${j.error ?? r.status}`);
  return stripThink(j.message?.content ?? "");
}

async function gemini(p: AiProvider, messages: AiMessage[], opts: { json?: boolean }): Promise<string> {
  let r: Response;
  try {
    r = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GEMINI_API_KEY}` },
      body: JSON.stringify({
        model: p.model, messages,
        ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(10 * 60_000),
    });
  } catch {
    throw new AiError("Impossible de joindre Gemini. Vérifie la connexion.");
  }
  if (r.status === 429) throw new AiError("Limite gratuite de Gemini atteinte. Réessaie dans une minute (ou demain).");
  const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
  if (!r.ok) throw new AiError(`Gemini : ${j.error?.message ?? r.status}`);
  return stripThink(j.choices?.[0]?.message?.content ?? "");
}

/** Models sometimes wrap JSON in ``` fences or add a sentence around it. */
export function parseJsonLoose<T>(s: string): T | null {
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)) as T; } catch { return null; }
}
