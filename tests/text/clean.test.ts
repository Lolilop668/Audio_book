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
});
