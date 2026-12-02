import { describe, expect, it } from "vitest";
import { minutesLeftInChapter, sentenceAt, wordAt, type PlayerSegment } from "@/lib/player/timeline";

const words = [
  { t: 1, e: 2, s: 0, c: 3 },
  { t: 2, e: 3, s: 4, c: 8 },
  { t: 3, e: 4, s: 9, c: 12 },
];

describe("wordAt", () => {
  it("returns -1 before the first word and for empty lists", () => {
    expect(wordAt(words, 0)).toBe(-1);
    expect(wordAt(words, 0.99)).toBe(-1);
    expect(wordAt([], 5)).toBe(-1);
  });
  it("hits exact boundaries", () => {
    expect(wordAt(words, 1)).toBe(0);
    expect(wordAt(words, 1.99)).toBe(0);
    expect(wordAt(words, 2)).toBe(1);
    expect(wordAt(words, 3)).toBe(2);
  });
  it("stays on the last word after it", () => {
    expect(wordAt(words, 99)).toBe(2);
  });
});

describe("sentenceAt", () => {
  const sentences = [{ t: 0, e: 5, s: 0, c: 20 }, { t: 5, e: 9, s: 21, c: 40 }];
  it("finds the sentence", () => {
    expect(sentenceAt(sentences, 0)).toBe(0);
    expect(sentenceAt(sentences, 4.9)).toBe(0);
    expect(sentenceAt(sentences, 5)).toBe(1);
    expect(sentenceAt(sentences, 50)).toBe(1);
  });
  it("returns -1 before the first", () => {
    expect(sentenceAt([{ t: 2, e: 3, s: 0, c: 1 }], 1)).toBe(-1);
  });
});

describe("minutesLeftInChapter", () => {
  const seg = (id: number, chapterId: number, len: number, ready: boolean, duration: number | null): PlayerSegment => ({
    id, chapterId, idx: id, start: 0, end: len, status: ready ? "ready" : "none", duration, error: null,
  });
  const segs = [
    seg(1, 1, 0, true, 600), // 10 min ready
    seg(2, 1, 8400, false, null), // 600 s estimated
    seg(3, 2, 99999, false, null), // other chapter
  ];
  it("counts the rest of the current segment plus later segments", () => {
    // at 0 of seg 1: 600 + 600 = 1200 s = 20 min
    expect(minutesLeftInChapter(segs, 1, 1, 0, 1)).toBe(20);
    // 60 s in: 1140 s = 19 min
    expect(minutesLeftInChapter(segs, 1, 1, 60, 1)).toBe(19);
  });
  it("divides by the rate and rounds up", () => {
    expect(minutesLeftInChapter(segs, 1, 1, 0, 2)).toBe(10);
    expect(minutesLeftInChapter(segs, 1, 1, 30, 2)).toBe(10); // 1170/2=585s -> 9.75 -> 10
  });
  it("ignores earlier segments", () => {
    expect(minutesLeftInChapter(segs, 1, 2, 0, 1)).toBe(10);
  });
  it("never goes negative", () => {
    expect(minutesLeftInChapter(segs, 1, 2, 5000, 1)).toBe(0);
  });
});
