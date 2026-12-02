import type { Sentence, Timeline, Word } from "../types";
import { splitSentences } from "../text/sentences";
import type { Alignment } from "./elevenlabs";

export interface TimelineChunk {
  text: string;
  textStart: number;
  alignment: Alignment;
  offset: number;
  duration: number;
}

export function buildTimeline(chunks: TimelineChunk[]): Timeline {
  const words: Word[] = [];
  const sentences: Sentence[] = [];
  for (const ch of chunks) {
    const { text, alignment: al } = ch;
    const starts = al.character_start_times_seconds;
    const ends = al.character_end_times_seconds;
    const known = Math.min(text.length, al.characters.length, starts.length, ends.length);
    const lastEnd = known > 0 ? ends[known - 1] : 0;
    const st = (i: number) => ch.offset + (i < known ? starts[i] : lastEnd);
    const en = (i: number) => ch.offset + (i < known ? ends[i] : lastEnd);

    const local: Word[] = [];
    let i = 0;
    while (i < text.length) {
      if (/\s/.test(text[i])) { i++; continue; }
      const a = i;
      while (i < text.length && !/\s/.test(text[i])) i++;
      local.push({ t: st(a), e: en(i - 1), s: ch.textStart + a, c: ch.textStart + i });
    }
    words.push(...local);

    for (const r of splitSentences(text)) {
      const trimmed = text.slice(r.s, r.c).trimEnd();
      const s = ch.textStart + r.s;
      const c = s + trimmed.length;
      const inside = local.filter((w) => w.s >= s && w.c <= c);
      if (!inside.length) continue;
      sentences.push({ t: inside[0].t, e: inside[inside.length - 1].e, s, c });
    }
  }
  const last = chunks[chunks.length - 1];
  return { duration: last ? last.offset + last.duration : 0, words, sentences };
}
