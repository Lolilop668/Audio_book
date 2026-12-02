import { describe, it, expect } from "vitest";
import { splitSentences, splitAtSentences } from "@/lib/text/sentences";

describe("splitSentences", () => {
  it("splits French text with abbreviations and quotes", () => {
    const t = "Bonjour M. Dupont. Il pleut ! « Vraiment ? » Oui…";
    const r = splitSentences(t);
    expect(r.map((x) => t.slice(x.s, x.c).trim())).toEqual([
      "Bonjour M. Dupont.",
      "Il pleut !",
      "« Vraiment ? »",
      "Oui…",
    ]);
    expect(r[0].s).toBe(0);
    expect(r[r.length - 1].c).toBe(t.length);
    for (let i = 1; i < r.length; i++) expect(r[i].s).toBe(r[i - 1].c);
  });
  it("handles NBSP before closing guillemet and initials", () => {
    const t = "Il dit : « Viens ?\u00A0» Puis « Non !\u202F» Puis J. Dupont partit. Voir p. suivante et cf. ci-dessous.";
    const r = splitSentences(t).map((x) => t.slice(x.s, x.c).trim());
    expect(r).toEqual([
      "Il dit : « Viens ?\u00A0»",
      "Puis « Non !\u202F»",
      "Puis J. Dupont partit.",
      "Voir p. suivante et cf. ci-dessous.",
    ]);
  });
});

describe("splitAtSentences", () => {
  it("cuts at sentence ends", () => {
    const sentence = "a".repeat(448) + ". ";
    const t = sentence.repeat(12);
    const r = splitAtSentences(t, 2500);
    expect(r.length).toBeGreaterThan(1);
    let pos = 0;
    for (const x of r) {
      expect(x.c - x.s).toBeLessThanOrEqual(2500);
      expect(x.s).toBe(pos);
      pos = x.c;
      expect(t.slice(0, x.c).trimEnd().endsWith(".")).toBe(true);
    }
    expect(pos).toBe(t.length);
  });
  it("cuts a long sentence after ', '", () => {
    const t = ("mot ".repeat(20) + "fin, ").repeat(70) + "fin.";
    expect(t.length).toBeGreaterThan(5000);
    const r = splitAtSentences(t, 2500, 10);
    expect(r[0].s).toBe(10);
    r.slice(0, -1).forEach((x) => {
      expect(x.c - x.s).toBeLessThanOrEqual(2500);
      expect(t.slice(0, x.c - 10).endsWith(", ")).toBe(true);
    });
    expect(r[r.length - 1].c).toBe(10 + t.length);
  });
  it("balances chunks: 4975 chars of ~100-char sentences with max 2500 gives 2 chunks", () => {
    const t = ("a".repeat(97) + ". ").repeat(50).slice(0, 4975);
    const r = splitAtSentences(t, 2500);
    expect(r.length).toBe(2);
    expect(r[r.length - 1].c).toBe(t.length);
  });
  it("does not leave a tiny tail", () => {
    const t = ("a".repeat(488) + ". ").repeat(10) + "b".repeat(73) + ".";
    const r = splitAtSentences(t, 2500);
    expect(r.length).toBe(3);
    r.forEach((x) => { expect(x.c - x.s).toBeLessThanOrEqual(2500); expect(x.c - x.s).toBeGreaterThan(1000); });
    expect(r[0].s).toBe(0);
    expect(r[2].c).toBe(t.length);
    r.slice(1).forEach((x, i) => expect(x.s).toBe(r[i].c));
  });
});
