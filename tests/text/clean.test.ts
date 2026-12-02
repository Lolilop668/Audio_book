import { describe, it, expect } from "vitest";
import { cleanPages } from "@/lib/text/clean";

describe("cleanPages", () => {
  const pages = [0, 1, 2, 3].map(
    (i) => `SAPIENS\nPremier${i} mot de la page. Suite du texte\nqui continue ici.\n${12 + i}`,
  );
  it("removes headers and page numbers, maps pages", () => {
    const r = cleanPages(pages);
    expect(r.text).not.toContain("SAPIENS");
    expect(r.text).not.toMatch(/(^|\s)1[2-5](\s|$)/);
    expect(r.pageStarts.length).toBe(4);
    expect(r.pageStarts[0]).toBe(0);
    expect(r.text.slice(r.pageStarts[2]).startsWith("Premier2")).toBe(true);
    expect(r.text).toContain("Suite du texte qui continue ici.");
  });
  it("joins hyphenated words and keeps paragraphs", () => {
    const r = cleanPages(["Un exem-\nple simple.\nAutre paragraphe ici."]);
    expect(r.text).toBe("Un exemple simple.\nAutre paragraphe ici.");
  });
  it("joins pages with space unless sentence end", () => {
    const r = cleanPages(["Fin de phrase.", "Suite", "encore"]);
    expect(r.text).toBe("Fin de phrase.\nSuite encore");
    expect(r.pageStarts).toEqual([0, 15, 21]);
  });
  it("keeps a first line repeated on only 2 of 6 pages", () => {
    const ps = ["Titre\nA un.", "Titre\nB deux.", "C trois.", "D quatre.", "E cinq.", "F six."];
    expect(cleanPages(ps).text).toContain("Titre");
  });
  it("keeps paragraph break after NBSP/NNBSP before closing mark", () => {
    expect(cleanPages(["Il dit : « Viens ?\u00A0»\nPuis il part."]).text).toBe("Il dit : « Viens ?\u00A0»\nPuis il part.");
    expect(cleanPages(["Il dit : « Viens ?\u202F»\nPuis il part."]).text).toContain("\n");
    expect(cleanPages(["Il dit : « Viens ? »", "Puis il part."]).text).toBe("Il dit : « Viens ? »\nPuis il part.");
  });
  it("does not add a separator for empty pages", () => {
    const r = cleanPages(["Fin.", "", "Suite"]);
    expect(r.text).toBe("Fin.\nSuite");
    expect(r.pageStarts).toEqual([0, 4, 5]);
  });
});
