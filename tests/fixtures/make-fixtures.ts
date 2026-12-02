import PDFDocument from "pdfkit";
import { createWriteStream, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WORDS = "le vent souffle doucement sur la vallée où les enfants jouent près de la rivière pendant que le soleil se couche derrière les collines".split(" ");

function sentence(i: number): string {
  const n = 8 + (i % 7);
  const w = Array.from({ length: n }, (_, k) => WORDS[(i * 3 + k * 5) % WORDS.length]);
  w[0] = w[0][0].toUpperCase() + w[0].slice(1);
  return w.join(" ") + ".";
}

function paragraph(seed: number, chars: number): string {
  let s = "";
  for (let i = seed; s.length < chars; i++) s += (s ? " " : "") + sentence(i);
  return s;
}

type Build = (doc: PDFKit.PDFDocument) => void;

function write(path: string, build: Build): Promise<string> {
  return new Promise((res, rej) => {
    const doc = new PDFDocument({ margin: 50 });
    const out = createWriteStream(path);
    out.on("finish", () => res(path));
    out.on("error", rej);
    doc.pipe(out);
    build(doc);
    doc.end();
  });
}

export async function makeFixtures(dir: string) {
  const d = resolve(dir);
  mkdirSync(d, { recursive: true });

  const outline = await write(join(d, "outline.pdf"), (doc) => {
    const titles = ["Préface", null, "Chapitre 1", null, "Chapitre 2", "Notes"];
    // outline entries: Préface p0, Chapitre 1 p1, Chapitre 2 p3, Notes p5
    const at: Record<number, string> = { 0: "Préface", 1: "Chapitre 1", 3: "Chapitre 2", 5: "Notes" };
    for (let p = 0; p < titles.length; p++) {
      if (p > 0) doc.addPage();
      if (at[p]) doc.outline.addItem(at[p]);
      doc.fontSize(10).text("MON LIVRE", { align: "center" });
      doc.moveDown();
      doc.fontSize(12).text(paragraph(p * 10, 900), { align: "left" });
      doc.text(String(p + 1), 50, 740, { align: "center" });
    }
  });

  const noOutline = await write(join(d, "no-outline.pdf"), (doc) => {
    for (let p = 0; p < 30; p++) {
      if (p > 0) doc.addPage();
      doc.fontSize(11).text(paragraph(p * 17, 2000));
    }
  });

  const badOutline = await write(join(d, "bad-outline.pdf"), (doc) => {
    for (let p = 0; p < 4; p++) {
      if (p > 0) doc.addPage();
      if (p === 1) {
        doc.outline.addItem("Un");
        doc.outline.addItem("Deux");
      }
      doc.fontSize(12).text(paragraph(p * 11, 900));
    }
  });

  const scanned = await write(join(d, "scanned.pdf"), (doc) => {
    doc.rect(50, 50, 300, 300).fill("#888");
    doc.addPage();
    doc.rect(50, 50, 300, 300).fill("#888");
  });

  return { outline, noOutline, badOutline, scanned };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: tsx tests/fixtures/make-fixtures.ts <dir>");
    process.exit(1);
  }
  makeFixtures(dir).then((r) => console.log(JSON.stringify(r, null, 2)));
}
