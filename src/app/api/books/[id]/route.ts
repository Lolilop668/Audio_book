import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bookDir } from "@/lib/config";
import { estimateCredits } from "@/lib/credits";
import { ESTIMATED_CHARS_PER_SECOND } from "@/lib/config";
import { fail, notFound, readJson, type IdParams } from "@/lib/api";
import { deleteBook, getBook, getBookmarks, getChapters, getProgress, getSegments, setBookTitle, setBookVoice } from "@/lib/store/books";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: IdParams) {
  const { id } = await params;
  const book = getBook(id);
  if (!book) return notFound();
  const segments = getSegments(id);
  const chapters = getChapters(id).map((c) => {
    let chars = 0;
    let est = 0;
    for (const s of segments) {
      if (s.chapterId !== c.id) continue;
      est += s.status === "ready" && s.duration ? s.duration : (s.end - s.start) / ESTIMATED_CHARS_PER_SECOND;
      if (s.status !== "ready") chars += s.end - s.start;
    }
    return { ...c, estCost: estimateCredits(chars), estSeconds: est };
  });
  const progress = getProgress(id);
  // ?lite=1: the player's periodic refresh only needs segments and progress, not the whole book text.
  if (new URL(req.url).searchParams.has("lite")) return Response.json({ book, chapters, segments, progress });
  const dir = bookDir(id);
  let text = "";
  let pageStarts: number[] = [];
  try { text = readFileSync(join(dir, "text.txt"), "utf8"); } catch {}
  try { pageStarts = JSON.parse(readFileSync(join(dir, "pages.json"), "utf8")); } catch {}
  return Response.json({ book, chapters, segments, progress, pageStarts, text, bookmarks: getBookmarks(id) });
}

export async function PATCH(req: Request, { params }: IdParams) {
  const { id } = await params;
  const book = getBook(id);
  if (!book) return notFound();
  const body = await readJson(req);
  if (body && "title" in body) {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
    if (!title) return fail("Titre vide", 400);
    const author = typeof body.author === "string" ? body.author.trim().slice(0, 120) || null : book.author;
    setBookTitle(id, title, author);
    return Response.json({ ok: true });
  }
  if (!body || !("voiceId" in body) || (body.voiceId !== null && typeof body.voiceId !== "string")) {
    return fail("voiceId invalide", 400);
  }
  setBookVoice(id, body.voiceId === "" ? null : (body.voiceId as string | null));
  return Response.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  deleteBook(id);
  return Response.json({ ok: true });
}
