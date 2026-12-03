import type { PlayerSegment } from "./timeline";

/** An audio event only counts if it comes from the current segment's real audio (not the silent unlock clip, not an old src). */
export function isLiveEvent(el: { muted: boolean; dataset: { seg?: string } }, current: { id: number } | null): boolean {
  return !!current && !el.muted && el.dataset.seg === String(current.id);
}

/** Auto-chain at 50 %: only while really playing (not on paused seeks or a restored position). */
export function shouldAutoChain(a: {
  paused: boolean; time: number; duration: number; alreadyRequested: boolean; next: PlayerSegment | null;
}): boolean {
  return !a.paused && a.duration > 0 && a.time >= a.duration * 0.5 && !a.alreadyRequested && a.next?.status === "none";
}

export type EndedDecision =
  | { kind: "end" }                                    // last segment of the book
  | { kind: "stop-chapter" }                           // sleep timer "end of chapter": open the next chapter, paused
  | { kind: "swap" }                                   // next is ready: play it seamlessly
  | { kind: "wait"; generate: boolean };               // next not ready: open it paused, autoplay once ready; ask for it if nothing is running

export function decideOnEnded(a: {
  current: PlayerSegment | null; next: PlayerSegment | null; stopAtChapterEnd: boolean;
}): EndedDecision {
  const { current, next } = a;
  if (!current || !next) return { kind: "end" };
  if (a.stopAtChapterEnd && next.chapterId !== current.chapterId) return { kind: "stop-chapter" };
  if (next.status === "ready") return { kind: "swap" };
  return { kind: "wait", generate: next.status === "none" };
}

export const SLEEP_MINUTES: Record<string, number> = { "15": 15, "30": 30, "45": 45 };

/** Deadline (ms epoch) of a minute-based sleep timer, or null. */
export function sleepDeadline(value: string, now: number): number | null {
  const m = SLEEP_MINUTES[value];
  return m ? now + m * 60_000 : null;
}

export const sleepDue = (deadline: number | null, now: number): boolean => deadline !== null && now >= deadline;

/**
 * Should a tab that just became visible adopt the position stored on the server?
 * Yes when another device wrote it (stamp differs from the last one we know of) and it points somewhere else.
 */
export function shouldAdoptServerProgress(a: {
  local: { segmentId: number; position: number } | null;
  server: { segmentId: number; position: number; updatedAt?: string } | null;
  knownStamp: string | null;
}): boolean {
  const { local, server } = a;
  if (!server) return false;
  if (server.updatedAt && server.updatedAt === a.knownStamp) return false;
  if (!local) return true;
  return server.segmentId !== local.segmentId || Math.abs(server.position - local.position) > 2;
}
