import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const WIDTH = 360;

type NodeCanvas = { toBuffer(mime: "image/jpeg", quality?: number): Buffer };
type CanvasFactory = { create(w: number, h: number): { canvas: unknown; context: unknown } };

/** JPEG of the first page, WIDTH px wide (pdf.js draws with @napi-rs/canvas under Node). */
export async function renderCover(data: Uint8Array): Promise<Buffer> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true, verbosity: 0 }).promise;
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
    const { canvas, context } = (pdf.canvasFactory as CanvasFactory).create(Math.round(viewport.width), Math.round(viewport.height));
    await page.render({ canvasContext: context as CanvasRenderingContext2D, viewport, canvas: canvas as HTMLCanvasElement }).promise;
    return (canvas as unknown as NodeCanvas).toBuffer("image/jpeg", 82);
  } finally {
    await pdf.destroy();
  }
}

export async function readPdfInfo(data: Uint8Array): Promise<{ title: string | null; author: string | null }> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  try {
    const { info } = (await pdf.getMetadata()) as { info: { Title?: unknown; Author?: unknown } };
    const s = (v: unknown) => (typeof v === "string" ? v : null);
    return { title: s(info.Title), author: s(info.Author) };
  } finally {
    await pdf.destroy();
  }
}
