import { describe, expect, it } from "vitest";
import { progressPercent } from "@/lib/progress";

const seg = (start: number, end: number, ready = true, duration: number | null = 100) =>
  ({ start, end, status: ready ? ("ready" as const) : ("none" as const), duration });

describe("progressPercent", () => {
  const book = [{ start: 0, end: 1000 }];

  it("is 0 at the very start and 100 at the very end", () => {
    expect(progressPercent(book, seg(0, 500), 0)).toBe(0);
    expect(progressPercent(book, seg(500, 1000), 100)).toBe(100);
  });

  it("moves inside a ready segment in proportion to the position", () => {
    // 500 + 25% of 500 = 625 / 1000
    expect(progressPercent(book, seg(500, 1000), 25)).toBe(62);
  });

  it("uses the segment start when the audio is not ready", () => {
    expect(progressPercent(book, seg(500, 1000, false), 80)).toBe(50);
    expect(progressPercent(book, seg(500, 1000, true, null), 80)).toBe(50);
  });

  it("clamps a position past the end or below zero", () => {
    expect(progressPercent(book, seg(0, 500), 500)).toBe(50);
    expect(progressPercent(book, seg(0, 500), -10)).toBe(0);
  });

  it("ignores excluded chapters: only included text counts, before and after", () => {
    // Included: 0–100 and 900–1000 (excluded middle). Listening at 950.
    const included = [{ start: 0, end: 100 }, { start: 900, end: 1000 }];
    expect(progressPercent(included, seg(900, 1000), 50)).toBe(75);
    // A point in the excluded middle counts only the first chapter.
    expect(progressPercent(included, seg(400, 500, false), 0)).toBe(50);
  });

  it("is 0 when nothing is included", () => {
    expect(progressPercent([], seg(0, 10), 5)).toBe(0);
  });
});
