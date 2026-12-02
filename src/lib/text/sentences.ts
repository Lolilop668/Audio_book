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

export function splitAtSentences(text: string, max: number, base = 0): Range[] {
  const out: Range[] = [];
  let start = 0;
  let end = 0; // end of accumulated sentences
  const flush = () => {
    if (end > start) out.push({ s: start, c: end });
    start = end;
  };
  for (const sen of splitSentences(text)) {
    if (sen.c - start <= max) { end = sen.c; continue; }
    flush();
    if (sen.c - sen.s <= max) { end = sen.c; continue; }
    hardSplit(text, sen.s, sen.c, max, out);
    start = end = sen.c;
  }
  flush();
  return out.map((r) => ({ s: r.s + base, c: r.c + base }));
}
