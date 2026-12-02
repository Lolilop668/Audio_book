export type SegmentStatus = "none" | "generating" | "ready" | "error";
export interface Word { t: number; e: number; s: number; c: number }
export interface Sentence { t: number; e: number; s: number; c: number }
export interface Timeline { duration: number; words: Word[]; sentences: Sentence[] }
export interface BookText { text: string; pageStarts: number[] }
