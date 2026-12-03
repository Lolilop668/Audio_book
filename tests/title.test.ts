import { describe, expect, it } from "vitest";
import { bookTitle, nameCase, titleFromFilename } from "@/lib/title";

describe("book title", () => {
  it("cleans a z-library filename and finds the author", () => {
    expect(titleFromFilename("Lart-daimer-_Erich-FROMM_-_z-library.sk_-1lib.sk_-z-lib.sk_.pdf"))
      .toEqual({ title: "Lart daimer", author: "Erich Fromm" });
  });
  it("drops brackets and site names", () => {
    expect(titleFromFilename("Le Petit Prince (z-lib.org).pdf").title).toBe("Le Petit Prince");
    expect(titleFromFilename("sapiens_[libgen].pdf").title).toBe("Sapiens");
  });
  it("prefers the PDF metadata", () => {
    expect(bookTitle({ title: "L'art d'aimer", author: "Erich FROMM" }, "Lart-daimer-_Erich-FROMM_-_z-library.sk_.pdf"))
      .toEqual({ title: "L'art d'aimer", author: "Erich Fromm" });
  });
  it("ignores placeholder metadata", () => {
    expect(bookTitle({ title: "Microsoft Word - memoire.docx", author: "admin" }, "Mon livre.pdf"))
      .toEqual({ title: "Mon livre", author: null });
  });
  it("only lowercases words in capitals", () => {
    expect(nameCase("Victor HUGO")).toBe("Victor Hugo");
    expect(nameCase("Jean-Paul Sartre")).toBe("Jean-Paul Sartre");
  });
});
