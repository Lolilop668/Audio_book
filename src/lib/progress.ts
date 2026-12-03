import type { Segment } from "@/lib/store/books";

type Span = { start: number; end: number };

/**
 * How much of the included chapters has been listened to, as a whole percent (0–100, rounded down).
 * The listening point is the segment's start, moved forward in proportion to the position when its audio is ready.
 * Text before the point that lies in excluded chapters does not count.
 */
export function progressPercent(
  included: Span[],
  seg: Pick<Segment, "start" | "end" | "status" | "duration">,
  position: number,
): number {
  const total = included.reduce((a, c) => a + (c.end - c.start), 0);
  if (total <= 0) return 0;
  let pos = seg.start;
  if (seg.status === "ready" && seg.duration) {
    pos += Math.min(1, Math.max(0, position / seg.duration)) * (seg.end - seg.start);
  }
  let before = 0;
  for (const c of included) before += Math.max(0, Math.min(c.end, pos) - c.start);
  return Math.min(100, Math.max(0, Math.floor((before / total) * 100)));
}
