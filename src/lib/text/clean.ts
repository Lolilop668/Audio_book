import type { BookText } from "@/lib/types";

const SENTENCE_END = /[.!?…](?:[\s\u00A0\u202F]*[»")])*$/;
const norm = (l: string) => l.replace(/\d/g, "#").trim();

function firstIdx(lines: string[]): number {
  return lines.findIndex((l) => l.trim() !== "");
}
function lastIdx(lines: string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() !== "") return i;
  return -1;
}

export function cleanPages(pages: string[]): BookText {
  const lines = pages.map((p) => p.split(/\r?\n/));
  const heads = new Map<string, number>();
  const foots = new Map<string, number>();
  for (const ls of lines) {
    const f = firstIdx(ls);
    if (f < 0) continue;
    const h = norm(ls[f]);
    heads.set(h, (heads.get(h) ?? 0) + 1);
    const t = norm(ls[lastIdx(ls)]);
    foots.set(t, (foots.get(t) ?? 0) + 1);
  }
  const enough = pages.length >= 3;
  const isRepeated = (m: Map<string, number>, k: string) =>
    enough && k !== "" && (m.get(k) ?? 0) >= 3 && (m.get(k) ?? 0) / pages.length >= 0.3;

  const cleaned = lines.map((ls) => {
    ls = ls.slice();
    const f = firstIdx(ls);
    if (f >= 0 && isRepeated(heads, norm(ls[f]))) ls.splice(f, 1);
    const l = lastIdx(ls);
    if (l >= 0 && isRepeated(foots, norm(ls[l]))) ls.splice(l, 1);
    ls = ls.filter((x) => !/^\s*\d{1,4}\s*$/.test(x));
    const txt = ls.join("\n").replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2");
    const rows = txt.split("\n").map((x) => x.trim()).filter(Boolean);
    let out = "";
    rows.forEach((row, i) => {
      if (i > 0) out += SENTENCE_END.test(out) && /^[\p{Lu}—\-«]/u.test(row) ? "\n" : " ";
      out += row;
    });
    return out.replace(/[ \t]+/g, " ").trim();
  });

  let text = "";
  const pageStarts: number[] = [];
  cleaned.forEach((p, i) => {
    if (i > 0 && text && p) text += SENTENCE_END.test(text) ? "\n" : " ";
    pageStarts.push(text.length);
    text += p;
  });
  return { text, pageStarts };
}
