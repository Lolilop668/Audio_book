import { describe, it, expect } from "vitest";
import { buildTimeline } from "@/lib/tts/alignment";

const mk = (text: string, start: number, step: number) => ({
  characters: text.split(""),
  character_start_times_seconds: text.split("").map((_, i) => start + i * step),
  character_end_times_seconds: text.split("").map((_, i) => start + (i + 1) * step),
});

describe("buildTimeline", () => {
  it("builds words and sentences across chunks", () => {
    const t = buildTimeline([
      { text: "Il pleut. ", textStart: 1000, alignment: mk("Il pleut. ", 0, 0.12), offset: 0, duration: 1.2 },
      { text: "Oui !", textStart: 1010, alignment: mk("Oui !", 0, 0.16), offset: 1.2, duration: 0.8 },
    ]);
    expect(t.words.length).toBe(4);
    expect(t.words.map((w) => w.s)).toEqual([1000, 1003, 1010, 1014]);
    expect(t.words.map((w) => w.c)).toEqual([1002, 1009, 1013, 1015]);
    expect(t.words[2].t).toBeGreaterThanOrEqual(1.2);
    expect(t.sentences.length).toBe(2);
    expect(t.sentences[0]).toMatchObject({ s: 1000, c: 1009, t: 0 });
    expect(t.duration).toBe(2.0);
  });

  it("tolerates length mismatch", () => {
    const t = buildTimeline([{ text: "ab cd", textStart: 0, alignment: mk("ab", 0, 1), offset: 0, duration: 3 }]);
    expect(t.words.length).toBe(2);
    expect(t.words[1].e).toBe(2);
  });
});
