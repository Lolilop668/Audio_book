export const fail = (error: string, status: number) => Response.json({ error }, { status });
export const notFound = () => fail("Livre introuvable", 404);
export type IdParams = { params: Promise<{ id: string }> };
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const j = await req.json();
    return j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
