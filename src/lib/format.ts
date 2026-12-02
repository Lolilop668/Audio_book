export const fmtCredits = (n: number): string =>
  n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n));

export const fmtDate = (iso: string): string =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(iso));

export const fmtMin = (seconds: number): string => `${Math.max(1, Math.round(seconds / 60))} min`;

export type Credits = { used: number; limit: number; remaining: number; resetsAt: string };
export type Settings = { defaultVoiceId: string | null; autoChain: boolean; chainThreshold: number };

export async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? "Erreur");
  return j as T;
}

export async function send(url: string, method: string, body?: unknown): Promise<void> {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error((j as { error?: string }).error ?? "Erreur");
  }
}
