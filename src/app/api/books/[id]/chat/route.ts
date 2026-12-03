import { fail, notFound, readJson, type IdParams } from "@/lib/api";
import { ask, clearChat, readChat } from "@/lib/ai/chat";
import { aiProblem, AiError } from "@/lib/ai/provider";
import { getBook } from "@/lib/store/books";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  return Response.json({ messages: readChat(id), problem: await aiProblem() });
}

export async function POST(req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  const body = await readJson(req);
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, 2000) : "";
  if (!question) return fail("Question vide", 400);
  const chapterId = typeof body?.chapterId === "number" ? body.chapterId : null;
  const problem = await aiProblem();
  if (problem) return fail(problem, 503);
  try {
    return Response.json({ messages: await ask(id, question, chapterId) });
  } catch (e) {
    return fail(e instanceof AiError ? e.message : "L'IA n'a pas pu répondre. Réessaie.", 502);
  }
}

export async function DELETE(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  clearChat(id);
  return Response.json({ ok: true });
}
