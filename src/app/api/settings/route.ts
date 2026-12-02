import { DEFAULT_CHAIN_THRESHOLD } from "@/lib/config";
import { fail, readJson } from "@/lib/api";
import { clearSetting, getSetting, setSetting } from "@/lib/store/db";

export const runtime = "nodejs";

function current() {
  const thr = getSetting("chainThreshold");
  const n = thr === null ? NaN : Number(thr);
  return {
    defaultVoiceId: getSetting("defaultVoiceId") || null,
    autoChain: getSetting("autoChain") !== "false",
    chainThreshold: Number.isFinite(n) ? n : DEFAULT_CHAIN_THRESHOLD,
  };
}

export async function GET() {
  return Response.json(current());
}

export async function PATCH(req: Request) {
  const b = await readJson(req);
  if (!b) return fail("Corps invalide", 400);
  if ("defaultVoiceId" in b && b.defaultVoiceId !== null && typeof b.defaultVoiceId !== "string") return fail("defaultVoiceId invalide", 400);
  if ("autoChain" in b && typeof b.autoChain !== "boolean") return fail("autoChain invalide", 400);
  if ("chainThreshold" in b && (typeof b.chainThreshold !== "number" || !Number.isFinite(b.chainThreshold) || b.chainThreshold < 0)) {
    return fail("chainThreshold invalide", 400);
  }
  if ("defaultVoiceId" in b) {
    if (b.defaultVoiceId) setSetting("defaultVoiceId", b.defaultVoiceId as string);
    else clearSetting("defaultVoiceId");
  }
  if ("autoChain" in b) setSetting("autoChain", String(b.autoChain));
  if ("chainThreshold" in b) setSetting("chainThreshold", String(b.chainThreshold));
  return Response.json(current());
}
