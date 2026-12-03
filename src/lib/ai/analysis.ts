import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { isBackMatter } from "@/lib/pdf/extract";
import { getBook, getChapters } from "@/lib/store/books";
import { aiProblem, complete, parseJsonLoose, provider, type AiMessage } from "./provider";

export interface AnalysisResult {
  genre: string;
  contexte: string;
  pitch: string;
  resume: string;
  themes: Array<{ nom: string; explication: string }>;
  personnages: Array<{ nom: string; role: string }>;
  aRetenir: string[];
  citations: Array<{ texte: string; commentaire: string }>;
  style: string;
  avis: string;
  questions: string[];
}
export interface Analysis {
  status: "running" | "ready" | "error";
  step?: string;
  error?: string;
  updatedAt: string;
  model?: string;
  result?: AnalysisResult;
  /** Reading notes per part, kept when the book was too long for one request (used again by the chat). */
  notes?: Array<{ title: string; text: string }>;
}

export const PROF = [
  "Tu es une professeure de français passionnée, claire et bienveillante.",
  "Tu aides un lecteur adulte qui écoute ce livre en audio à le comprendre en profondeur.",
  "Tu écris toujours en français, sans jargon inutile. Tu ne cites que des phrases qui figurent vraiment dans le texte.",
].join(" ");

const file = (id: string) => join(bookDir(id), "analysis.json");
const running = new Set<string>();

export function readAnalysis(id: string): Analysis | null {
  try { return JSON.parse(readFileSync(file(id), "utf8")) as Analysis; } catch { return null; }
}
function write(id: string, a: Omit<Analysis, "updatedAt">) {
  if (!existsSync(bookDir(id))) return; // book deleted meanwhile
  writeFileSync(file(id), JSON.stringify({ ...a, updatedAt: new Date().toISOString() }));
}

/** Current state; starts the analysis when there is none yet (or a previous server stopped in the middle). */
export async function analysisState(id: string): Promise<Analysis | { status: "unavailable"; error: string }> {
  const a = readAnalysis(id);
  if (a && (a.status !== "running" || running.has(id))) return a;
  const problem = await aiProblem();
  if (problem) return { status: "unavailable", error: problem };
  startAnalysis(id);
  return readAnalysis(id) ?? { status: "running", updatedAt: new Date().toISOString() };
}

export function startAnalysis(id: string): void {
  if (running.has(id)) return;
  running.add(id);
  write(id, { status: "running", step: "Lecture du livre…" });
  analyze(id)
    .catch((e) => write(id, { status: "error", error: e instanceof Error ? e.message : "Erreur" }))
    .finally(() => running.delete(id));
}

/** Cuts the book into parts that each fit one request, on chapter boundaries when possible. */
export function splitParts(text: string, chapters: Array<{ title: string; start: number; end: number }>, budget: number) {
  const parts: Array<{ title: string; text: string }> = [];
  let cur: { titles: string[]; text: string } | null = null;
  const flush = () => { if (cur?.text.trim()) parts.push({ title: cur.titles.join(" · "), text: cur.text }); cur = null; };
  for (const c of chapters) {
    let body = text.slice(c.start, c.end);
    while (body.length > budget) {
      flush();
      const cut = Math.max(body.lastIndexOf("\n", budget), Math.floor(budget * 0.6));
      parts.push({ title: c.title, text: body.slice(0, cut) });
      body = body.slice(cut);
    }
    if (cur && cur.text.length + body.length > budget) flush();
    cur ??= { titles: [], text: "" };
    cur.titles.push(c.title);
    cur.text += body;
  }
  flush();
  return parts;
}

const SHAPE = `{
  "genre": "genre et forme du livre, en quelques mots",
  "contexte": "auteur, époque, contexte d'écriture (2 à 4 phrases)",
  "pitch": "le livre en une ou deux phrases",
  "resume": "résumé complet en 3 à 5 paragraphes séparés par une ligne vide",
  "themes": [{ "nom": "thème", "explication": "2 ou 3 phrases" }],
  "personnages": [{ "nom": "personnage (roman, récit) ou notion clé (essai)", "role": "1 ou 2 phrases" }],
  "aRetenir": ["idée essentielle à retenir, une phrase chacune (5 à 8)"],
  "citations": [{ "texte": "phrase recopiée exactement du livre", "commentaire": "pourquoi elle compte" }],
  "style": "analyse du style et de la construction (1 paragraphe)",
  "avis": "l'avis de la prof : intérêt, limites, à qui le conseiller (1 paragraphe)",
  "questions": ["question pour réfléchir ou en discuter (3 à 5)"]
}`;

async function analyze(id: string) {
  const book = getBook(id);
  if (!book) return;
  const text = readFileSync(join(bookDir(id), "text.txt"), "utf8");
  // The whole book, whatever was ticked for audio; only notes, copyright and the like are left out.
  const all = getChapters(id);
  const kept = all.filter((c) => !isBackMatter(c.title));
  const chapters = kept.length ? kept : all;
  const p = provider();
  const label = `« ${book.title} »${book.author ? ` de ${book.author}` : ""}`;
  const budget = p.budgetChars - 6000;

  let material: string;
  let notes: Analysis["notes"];
  if (text.length <= budget) {
    material = `TEXTE COMPLET DU LIVRE :\n${text}`;
  } else {
    // Too long for one request: notes part by part, then a synthesis of the notes.
    const parts = splitParts(text, chapters.length ? chapters : [{ title: "Texte", start: 0, end: text.length }], budget);
    notes = [];
    for (const [i, part] of parts.entries()) {
      write(id, { status: "running", step: `Lecture : partie ${i + 1} sur ${parts.length}`, notes });
      const out = await complete([
        { role: "system", content: PROF },
        {
          role: "user",
          content: `Voici la partie ${i + 1} sur ${parts.length} du livre ${label} (${part.title}).\n\n${part.text}\n\n` +
            "Rédige des notes de lecture de 250 à 400 mots : ce qui se passe ou ce qui est expliqué, les idées importantes, " +
            "les personnages ou notions qui apparaissent, et une ou deux phrases marquantes recopiées exactement entre guillemets.",
        },
      ]);
      notes.push({ title: part.title, text: out });
    }
    material = `NOTES DE LECTURE, PARTIE PAR PARTIE :\n${notes.map((n, i) => `--- Partie ${i + 1} (${n.title}) ---\n${n.text}`).join("\n\n")}`;
  }

  write(id, { status: "running", step: "Rédaction de l'analyse…", notes });
  const messages: AiMessage[] = [
    { role: "system", content: PROF },
    {
      role: "user",
      content: `Livre : ${label}.\n\n${material}\n\n` +
        "Fais l'analyse de ce livre comme pour un cours de français. Réponds uniquement avec un objet JSON valide, " +
        `sans texte autour, de cette forme exacte :\n${SHAPE}`,
    },
  ];
  let result: AnalysisResult | null = null;
  for (let attempt = 0; attempt < 2 && !result; attempt++) result = normalize(parseJsonLoose(await complete(messages, { json: true })));
  if (!result) throw new Error("L'IA n'a pas rendu une analyse lisible. Relance l'analyse.");
  write(id, { status: "ready", result, notes, model: p.model });
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** Small models skip or rename fields: keep what is usable, refuse only an empty answer. */
export function normalize(raw: Record<string, unknown> | null): AnalysisResult | null {
  if (!raw) return null;
  const r: AnalysisResult = {
    genre: str(raw.genre),
    contexte: str(raw.contexte),
    pitch: str(raw.pitch),
    resume: str(raw.resume),
    themes: arr(raw.themes).map((t) => ({ nom: str(t?.nom), explication: str(t?.explication) })).filter((t) => t.nom),
    personnages: arr(raw.personnages).map((t) => ({ nom: str(t?.nom), role: str(t?.role) })).filter((t) => t.nom),
    aRetenir: arr(raw.aRetenir).map(str).filter(Boolean),
    citations: arr(raw.citations).map((t) => ({ texte: str(t?.texte), commentaire: str(t?.commentaire) })).filter((t) => t.texte),
    style: str(raw.style),
    avis: str(raw.avis),
    questions: arr(raw.questions).map(str).filter(Boolean),
  };
  return r.resume || r.pitch ? r : null;
}
