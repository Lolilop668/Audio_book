import { fail, notFound, type IdParams } from "@/lib/api";
import { analysisState, startAnalysis } from "@/lib/ai/analysis";
import { aiProblem } from "@/lib/ai/provider";
import { getBook } from "@/lib/store/books";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  return Response.json(await analysisState(id));
}

/** Start over (e.g. after an error or a model change). */
export async function POST(_req: Request, { params }: IdParams) {
  const { id } = await params;
  if (!getBook(id)) return notFound();
  const problem = await aiProblem();
  if (problem) return fail(problem, 503);
  startAnalysis(id);
  return Response.json(await analysisState(id));
}
