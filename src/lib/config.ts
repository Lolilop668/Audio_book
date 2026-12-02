import { join } from "node:path";

export const CREDITS_PER_CHAR = 0.5;
export const MAX_SEGMENT_CHARS = 5000;
export const MAX_CHUNK_CHARS = 2500;
export const FALLBACK_CHAPTER_CHARS = 20000;
export const DEFAULT_CHAIN_THRESHOLD = 10000;
export const ESTIMATED_CHARS_PER_SECOND = 14;
export const STREAK_MIN_SECONDS = 60;
export const TTS_MODEL = "eleven_flash_v2_5";
export const TTS_OUTPUT_FORMAT = "mp3_44100_64";
export const TTS_LANGUAGE = "fr";

export function dataDir(): string {
  return process.env.DATA_DIR ?? join(process.cwd(), "data");
}

export function bookDir(bookId: string): string {
  return join(dataDir(), "books", bookId);
}
