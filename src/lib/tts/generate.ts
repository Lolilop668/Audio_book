import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CHAIN_THRESHOLD, MAX_CHUNK_CHARS, bookDir } from "../config";
import { canAutoChain, estimateCredits } from "../credits";
import { getBook, getChapters, getSegment, markSegmentReady, setSegmentStatus } from "../store/books";
import type { Segment } from "../store/books";
import { getSetting } from "../store/db";
import { splitAtSentences } from "../text/sentences";
import { buildTimeline } from "./alignment";
import type { TimelineChunk } from "./alignment";
import { getSubscription, synthesizeChunk } from "./elevenlabs";
import type { Fetch } from "./elevenlabs";
import { mp3Duration } from "./mp3";

export class GenerationRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GenerationRefused";
  }
}

const CONTEXT_CHARS = 300;
const inFlight = new Map<number, Promise<Segment>>();

export function resolveVoice(bookId: string): string | null {
  return getBook(bookId)?.voiceId ?? getSetting("defaultVoiceId") ?? null;
}

export function generateSegment(segmentId: number, opts: { auto: boolean }, f?: Fetch): Promise<Segment> {
  const seg = getSegment(segmentId);
  if (!seg) return Promise.reject(new GenerationRefused("segment introuvable"));
  if (seg.status === "ready") return Promise.resolve(seg);
  const existing = inFlight.get(segmentId);
  if (existing) return existing;
  // Registered synchronously (before any await) so same-tick callers share it.
  const p = run(seg, opts, f).finally(() => inFlight.delete(segmentId));
  inFlight.set(segmentId, p);
  return p;
}

async function guardAuto(seg: Segment, f?: Fetch): Promise<void> {
  if (getSetting("autoChain") === "false") throw new GenerationRefused("auto-chain désactivé");
  const chapter = getChapters(seg.bookId).find((c) => c.id === seg.chapterId);
  if (!chapter?.included) throw new GenerationRefused("chapitre exclu");
  const parsed = Number(getSetting("chainThreshold") ?? DEFAULT_CHAIN_THRESHOLD);
  const threshold = Number.isFinite(parsed) ? parsed : DEFAULT_CHAIN_THRESHOLD;
  const { remaining } = await getSubscription(f);
  if (!canAutoChain(remaining, estimateCredits(seg.end - seg.start), threshold)) {
    throw new GenerationRefused("seuil de crédits atteint");
  }
}

async function run(seg: Segment, opts: { auto: boolean }, f?: Fetch): Promise<Segment> {
  if (opts.auto) await guardAuto(seg, f);
  const voiceId = resolveVoice(seg.bookId);
  if (!voiceId) throw new GenerationRefused("Choisis une voix dans les réglages");

  const dir = join(bookDir(seg.bookId), "audio");
  const final = { mp3: join(dir, `${seg.id}.mp3`), json: join(dir, `${seg.id}.json`) };
  const tmp = { mp3: `${final.mp3}.tmp`, json: `${final.json}.tmp` };
  setSegmentStatus(seg.id, "generating");
  try {
    const text = readFileSync(join(bookDir(seg.bookId), "text.txt"), "utf8");
    const ranges = splitAtSentences(text.slice(seg.start, seg.end), MAX_CHUNK_CHARS, seg.start);
    const parts: Uint8Array[] = [];
    const chunks: TimelineChunk[] = [];
    let offset = 0;
    for (const r of ranges) {
      const chunkText = text.slice(r.s, r.c);
      const previousText = text.slice(Math.max(0, r.s - CONTEXT_CHARS), r.s);
      const nextText = text.slice(r.c, r.c + CONTEXT_CHARS);
      const { audio, alignment } = await synthesizeChunk(
        { text: chunkText, voiceId, previousText: previousText || undefined, nextText: nextText || undefined },
        f,
      );
      const duration = mp3Duration(audio);
      chunks.push({ text: chunkText, textStart: r.s, alignment, offset, duration });
      parts.push(audio);
      offset += duration;
    }
    const timeline = buildTimeline(chunks);
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp.mp3, Buffer.concat(parts));
    writeFileSync(tmp.json, JSON.stringify(timeline));
    renameSync(tmp.mp3, final.mp3);
    renameSync(tmp.json, final.json);
    markSegmentReady(seg.id, voiceId, timeline.duration);
    return getSegment(seg.id)!;
  } catch (e) {
    for (const p of [...Object.values(tmp), ...Object.values(final)]) rmSync(p, { force: true });
    setSegmentStatus(seg.id, "error", e instanceof Error ? e.message : String(e));
    throw e;
  }
}
