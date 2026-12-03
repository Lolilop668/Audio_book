// Turns PDF metadata, or failing that a download-site filename, into a readable title and author.

const JUNK = /\b(z-?library|z-?lib|1lib|libgen|annas?-archive|b-ok|epub|ebook|pdf)\b(\.[a-z]{2,4})?/gi;

/** Metadata values that are not real titles or names. */
const BAD_META = /^(untitled|sans titre|document\d*|microsoft word.*|unknown|inconnu|admin|user|\d+)$|\.(docx?|indd|pdf|txt)$/i;

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s\-–_.,:;]+|[\s\-–_.,:;]+$/g, "").trim();

/** "Erich FROMM" → "Erich Fromm" (only words written fully in capitals). */
export function nameCase(s: string): string {
  return s.replace(/\p{Lu}{2,}/gu, (w) => w[0] + w.slice(1).toLowerCase());
}

export function titleFromFilename(filename: string): { title: string; author: string | null } {
  let s = filename.replace(/\.pdf$/i, "");
  // "Title-_AUTHOR_-_site_" style: an underscore-wrapped part with a word in capitals is the author.
  let author: string | null = null;
  const m = s.match(/_([^_]*\p{Lu}{2,}[^_]*)_/u);
  if (m && m.index! > 0) {
    author = tidy(nameCase(m[1].replace(/[-.]/g, " "))) || null;
    s = s.slice(0, m.index);
  }
  s = s.replace(/\(.*?\)|\[.*?\]/g, " ").replace(JUNK, " ").replace(/_+/g, " ").replace(/(\p{L})-(?=\p{L})/gu, "$1 ");
  s = tidy(s) || tidy(filename.replace(/\.pdf$/i, ""));
  return { title: s.charAt(0).toUpperCase() + s.slice(1), author };
}

export function bookTitle(meta: { title?: string | null; author?: string | null }, filename: string): { title: string; author: string | null } {
  const fromFile = titleFromFilename(filename);
  const t = tidy(meta.title ?? "");
  const a = tidy(meta.author ?? "");
  return {
    title: t && !BAD_META.test(t) && t.length <= 200 ? t : fromFile.title,
    author: a && !BAD_META.test(a) && a.length <= 120 ? nameCase(a) : fromFile.author,
  };
}
