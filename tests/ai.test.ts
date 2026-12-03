import { describe, expect, it } from "vitest";
import { normalize, splitParts } from "@/lib/ai/analysis";
import { parseJsonLoose } from "@/lib/ai/provider";

describe("AI helpers", () => {
  it("reads JSON wrapped in fences or text", () => {
    expect(parseJsonLoose<{ a: number }>("Voici :\n```json\n{\"a\": 1}\n```")).toEqual({ a: 1 });
    expect(parseJsonLoose("pas de json")).toBeNull();
  });

  it("keeps what a small model got right and refuses an empty analysis", () => {
    const r = normalize({ pitch: "Un livre.", themes: [{ nom: "Amour", explication: "x" }, { explication: "sans nom" }], aRetenir: ["a", 3, ""] });
    expect(r?.themes).toEqual([{ nom: "Amour", explication: "x" }]);
    expect(r?.aRetenir).toEqual(["a"]);
    expect(r?.citations).toEqual([]);
    expect(normalize({ genre: "roman" })).toBeNull();
    expect(normalize(null)).toBeNull();
  });

  it("groups chapters into parts that fit, and cuts a chapter that is too long", () => {
    const text = "a".repeat(30) + "b".repeat(30) + ("c".repeat(9) + "\n").repeat(10);
    const parts = splitParts(text, [
      { title: "1", start: 0, end: 30 },
      { title: "2", start: 30, end: 60 },
      { title: "3", start: 60, end: 160 },
    ], 70);
    expect(parts[0]).toEqual({ title: "1 · 2", text: text.slice(0, 60) });
    expect(parts.slice(1).every((p) => p.title === "3" && p.text.length <= 70)).toBe(true);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });
});
