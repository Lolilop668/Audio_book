import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { FALLBACK_CHAPTER_CHARS } from "@/lib/config";
import type { BookText } from "@/lib/types";
import { splitSentences } from "@/lib/text/sentences";

export interface OutlineEntry { title: string; pageIndex: number }

interface RawOutline { title: string; dest: unknown; items?: RawOutline[] }

export async function extractPdf(data: Uint8Array): Promise<{ pages: string[]; outline: OutlineEntry[]; info: { title: string | null; author: string | null } }> {
  // pdfjs detaches the buffer it is given: pass a copy.
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(data),
    useSystemFonts: true,
    verbosity: 0,
  }).promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str;
        if (item.hasEOL) text += "\n";
      }
      pages.push(text);
    }

    const outline: OutlineEntry[] = [];
    const raw = (await pdf.getOutline()) as RawOutline[] | null;
    if (raw && raw.length > 0) {
      const top = raw.length === 1 && raw[0].items?.length ? raw[0].items : raw;
      for (const it of top) {
        try {
          const dest = typeof it.dest === "string" ? await pdf.getDestination(it.dest) : (it.dest as unknown[] | null);
          if (!dest) continue;
          const ref = dest[0];
          const pageIndex = typeof ref === "number" ? ref : await pdf.getPageIndex(ref as never);
          outline.push({ title: it.title.trim(), pageIndex });
        } catch {
          // unresolvable destination: skip the entry
        }
      }
    }
    const meta = (await pdf.getMetadata().catch(() => null)) as { info?: { Title?: unknown; Author?: unknown } } | null;
    const str = (v: unknown) => (typeof v === "string" ? v : null);
    return { pages, outline, info: { title: str(meta?.info?.Title), author: str(meta?.info?.Author) } };
  } finally {
    await pdf.destroy();
  }
}

const BACK_MATTER = [
  "notes", "note", "bibliographie", "bibliography", "index", "table des matieres", "sommaire",
  "contents", "remerciements", "acknowledg", "copyright", "mentions legales", "du meme auteur",
  "a propos de l'auteur", "about the author", "references",
  "preface", "avant-propos", "avant propos", "postface", "glossaire", "annexe", "annexes", "foreword",
];

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").toLowerCase().trim();

export function isBackMatter(title: string): boolean {
  const t = fold(title);
  return BACK_MATTER.some((p) => t.startsWith(p));
}

export interface ChapterSpan { title: string; start: number; end: number }

export function splitChapters(bt: BookText, outline: OutlineEntry[]): ChapterSpan[] {
  const { text, pageStarts } = bt;
  const sorted = outline
    .filter((o) => o.pageIndex >= 0 && o.pageIndex < pageStarts.length)
    .sort((a, b) => a.pageIndex - b.pageIndex);
  const entries: OutlineEntry[] = [];
  for (const o of sorted) {
    if (entries.length === 0 || o.pageIndex > entries[entries.length - 1].pageIndex) entries.push(o);
  }

  const chapters: ChapterSpan[] = [];
  if (entries.length >= 2) {
    const first = pageStarts[entries[0].pageIndex];
    if (text.slice(0, first).trim().length >= 200) chapters.push({ title: "Début", start: 0, end: first });
    entries.forEach((o, i) => {
      const start = pageStarts[o.pageIndex];
      const end = i + 1 < entries.length ? pageStarts[entries[i + 1].pageIndex] : text.length;
      chapters.push({ title: o.title, start, end });
    });
  } else {
    const sentences = splitSentences(text);
    let start = 0;
    let n = 1;
    while (start < text.length) {
      let end = text.length;
      if (end - start > FALLBACK_CHAPTER_CHARS) {
        const limit = start + FALLBACK_CHAPTER_CHARS;
        const nl = text.lastIndexOf("\n", limit);
        if (nl > start) end = nl + 1;
        else {
          const ends = sentences.map((s) => s.c).filter((c) => c > start && c <= limit);
          end = ends.length ? ends[ends.length - 1] : limit;
        }
      }
      chapters.push({ title: `Partie ${n++}`, start, end });
      start = end;
    }
  }
  return chapters.filter((c) => text.slice(c.start, c.end).trim() !== "");
}
