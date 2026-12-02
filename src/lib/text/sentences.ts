export interface Range { s: number; c: number }

const NEVER_END = new Set(["M", "Mme", "Mlle", "Dr", "St"]);
const END_IF_UPPER_ONLY = new Set(["p", "cf", "etc"]);
const WS = /\s/; // \s covers NBSP and U+202F

function isAbbreviation(text: string, dot: number): boolean {
  let i = dot;
  while (i > 0 && /\p{L}/u.test(text[i - 1])) i--;
  const word = text.slice(i, dot);
  if (!word) return false;
  if (NEVER_END.has(word)) return true;
  if (/^\p{Lu}$/u.test(word)) return true;
  if (END_IF_UPPER_ONLY.has(word)) {
    let j = dot + 1;
    while (j < text.length && WS.test(text[j])) j++;
    return j < text.length && /\p{Ll}/u.test(text[j]);
  }
  return false;
}

/** Ranges covering `text` fully; trailing whitespace belongs to the preceding range. */
export function splitSentences(text: string): Range[] {
  const out: Range[] = [];
  const n = text.length;
  let start = 0;
  let i = 0;
  while (i < n) {
    if (!".!?…".includes(text[i])) { i++; continue; }
    let j = i;
    while (j + 1 < n && ".!?…".includes(text[j + 1])) j++;
    // optional spaces then closing marks
    let k = j + 1;
    let w = k;
    while (w < n && WS.test(text[w])) w++;
    if (w < n && "»\")".includes(text[w])) {
      k = w;
      while (k < n && "»\")".includes(text[k])) k++;
    }
    const atEnd = k >= n || WS.test(text[k]);
    const abbrev = text[j] === "." && j === i && k === j + 1 && isAbbreviation(text, i);
    if (atEnd && !abbrev) {
      while (k < n && WS.test(text[k])) k++;
      out.push({ s: start, c: k });
      start = k;
      i = k;
    } else {
      i = j + 1;
    }
  }
  if (start < n) out.push({ s: start, c: n });
  return out;
}

function hardSplit(text: string, a: number, b: number, max: number, out: Range[]) {
  while (b - a > max) {
    const win = text.slice(a, a + max);
    let cut = win.lastIndexOf(", ") + 2;
    if (cut <= 2) cut = win.lastIndexOf(" ") + 1;
    if (cut <= 1) cut = max;
    out.push({ s: a, c: a + cut });
    a += cut;
  }
  if (b > a) out.push({ s: a, c: b });
}

function pack(units: Range[], limit: number): Range[] {
  const out: Range[] = [];
  let cur: Range | null = null;
  for (const u of units) {
    if (cur && u.c - cur.s <= limit) cur.c = u.c;
    else { if (cur) out.push(cur); cur = { s: u.s, c: u.c }; }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Chunks of at most `max` chars, cut at sentence ends (long sentences are cut after ", " or a space).
 * Uses the fewest chunks possible, then evens them out so no tiny tail is left.
 */
export function splitAtSentences(text: string, max: number, base = 0): Range[] {
  const units: Range[] = [];
  for (const sen of splitSentences(text)) {
    if (sen.c - sen.s <= max) units.push(sen);
    else hardSplit(text, sen.s, sen.c, max, units);
  }
  const k = pack(units, max).length;
  let lo = Math.ceil((units.length ? units[units.length - 1].c - units[0].s : 0) / Math.max(k, 1));
  let hi = max;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pack(units, mid).length <= k) hi = mid; else lo = mid + 1;
  }
  return pack(units, hi).map((r) => ({ s: r.s + base, c: r.c + base }));
}
