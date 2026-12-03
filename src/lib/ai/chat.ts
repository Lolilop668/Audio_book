import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { getBook, getChapter } from "@/lib/store/books";
import { PROF, readAnalysis } from "./analysis";
import { complete, provider, type AiMessage } from "./provider";

export interface ChatMessage { role: "user" | "assistant"; content: string; at: string }

const file = (id: string) => join(bookDir(id), "chat.json");

export function readChat(id: string): ChatMessage[] {
  try { return JSON.parse(readFileSync(file(id), "utf8")) as ChatMessage[]; } catch { return []; }
}
export function clearChat(id: string): void {
  writeFileSync(file(id), "[]");
}

/** What the model gets to read: the whole book when it fits, otherwise the reading notes plus the chapter being listened to. */
export function bookContext(id: string, chapterId: number | null, budget: number): string {
  const text = readFileSync(join(bookDir(id), "text.txt"), "utf8");
  const a = readAnalysis(id);
  const summary = a?.result
    ? `ANALYSE DÉJÀ FAITE :\n${a.result.pitch}\n\n${a.result.resume}\n\nThèmes : ${a.result.themes.map((t) => t.nom).join(", ")}`
    : "";
  if (text.length + summary.length <= budget) return `${summary}\n\nTEXTE COMPLET DU LIVRE :\n${text}`;
  const notes = a?.notes?.map((n, i) => `--- Partie ${i + 1} (${n.title}) ---\n${n.text}`).join("\n\n") ?? "";
  let out = `${summary}\n\n${notes ? `NOTES DE LECTURE :\n${notes}` : ""}`;
  const ch = chapterId ? getChapter(chapterId) : undefined;
  if (ch && ch.bookId === id) {
    const room = Math.max(0, budget - out.length - 200);
    out += `\n\nTEXTE DU CHAPITRE EN COURS D'ÉCOUTE (« ${ch.title} ») :\n${text.slice(ch.start, Math.min(ch.end, ch.start + room))}`;
  }
  return out;
}

export async function ask(id: string, question: string, chapterId: number | null): Promise<ChatMessage[]> {
  const book = getBook(id);
  if (!book) throw new Error("Livre introuvable");
  const history = readChat(id);
  const p = provider();
  const recent = history.slice(-6);
  const used = recent.reduce((n, m) => n + m.content.length, 0) + question.length + 3000;
  const ch = chapterId ? getChapter(chapterId) : undefined;
  const system = [
    PROF,
    `Le lecteur te pose des questions sur le livre « ${book.title} »${book.author ? ` de ${book.author}` : ""}.`,
    ch ? `Il en est au chapitre « ${ch.title} » : évite de dévoiler la suite sauf s'il le demande.` : "",
    "Réponds de façon vivante et précise, en quelques paragraphes courts. Tu peux utiliser des listes (lignes commençant par « - ») et du **gras**.",
    "Si la réponse n'est pas dans le livre, dis-le simplement.",
    "",
    bookContext(id, chapterId, p.budgetChars - used),
  ].join("\n");
  const messages: AiMessage[] = [
    { role: "system", content: system },
    ...recent.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: question },
  ];
  const answer = await complete(messages);
  const now = new Date().toISOString();
  const next = [...history, { role: "user" as const, content: question, at: now }, { role: "assistant" as const, content: answer || "(pas de réponse)", at: now }];
  writeFileSync(file(id), JSON.stringify(next));
  return next;
}
