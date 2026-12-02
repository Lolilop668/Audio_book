import { ESTIMATED_CHARS_PER_SECOND } from "@/lib/constants";
import type { Sentence, Word } from "@/lib/types";

export interface PlayerSegment {
  id: number; chapterId: number; idx: number; start: number; end: number;
  status: "none" | "generating" | "ready" | "error"; duration: number | null; error: string | null;
}

/** Index of the last item with t <= time, or -1 before the first. Binary search. */
function indexAt(items: Array<{ t: number }>, time: number): number {
  let lo = 0;
  let hi = items.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export const wordAt = (words: Word[], t: number): number => indexAt(words, t);
export const sentenceAt = (sentences: Sentence[], t: number): number => indexAt(sentences, t);

const segSeconds = (s: PlayerSegment): number =>
  s.status === "ready" && s.duration ? s.duration : (s.end - s.start) / ESTIMATED_CHARS_PER_SECOND;

/** Minutes (rounded up) left in the chapter from `position` seconds into the current segment. */
export function minutesLeftInChapter(
  segments: PlayerSegment[], chapterId: number, currentSegmentId: number, position: number, rate: number,
): number {
  const chapter = segments.filter((s) => s.chapterId === chapterId).sort((a, b) => a.idx - b.idx);
  const at = chapter.findIndex((s) => s.id === currentSegmentId);
  if (at < 0) return 0;
  let seconds = -position;
  for (let i = at; i < chapter.length; i++) seconds += segSeconds(chapter[i]);
  return Math.max(0, Math.ceil(seconds / rate / 60));
}
