"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { getJson, send } from "@/lib/format";
import type { Sentence, Timeline, Word } from "@/lib/types";
import { sentenceAt, wordAt, type PlayerSegment } from "./timeline";

export type PlayerState = "idle" | "needs-generation" | "generating" | "playing" | "paused" | "error";
export interface PlayerChapter {
  id: number; idx: number; title: string; start: number; end: number;
  included: boolean; estCost: number; estSeconds: number;
}
export interface PlayerDetail {
  book: { id: string; title: string };
  chapters: PlayerChapter[];
  segments: PlayerSegment[];
  progress: { segmentId: number; position: number } | null;
  pageStarts: number[];
  bookmarks: BookmarkItem[];
}
export interface BookmarkItem { id: number; bookId: string; start: number; end: number; text: string; createdAt: string }

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const RATE_KEY = "livre-audio:rate";
const SAVE_EVERY_MS = 10_000;
const LISTEN_EVERY_S = 15;
// 0.1 s of silence: played muted inside a tap to unlock an <audio> element on iOS.
const SILENT_WAV = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

const audioUrl = (id: number) => `/api/segments/${id}/audio`;

function beacon(url: string, method: string, body: unknown) {
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

async function postGenerate<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? "Erreur");
  return j as T;
}

export function usePlayer(detail: PlayerDetail) {
  const bookId = detail.book.id;
  const [segments, setSegments] = useState<PlayerSegment[]>(detail.segments);
  const chapters = detail.chapters;

  // Playback order: by idx, skipping excluded chapters.
  const order = useMemo(() => {
    const ok = new Set(chapters.filter((c) => c.included).map((c) => c.id));
    return segments.filter((s) => ok.has(s.chapterId)).sort((a, b) => a.idx - b.idx);
  }, [segments, chapters]);

  const [segId, setSegId] = useState<number | null>(() => {
    const p = detail.progress;
    const ok = new Set(detail.chapters.filter((c) => c.included).map((c) => c.id));
    const ordered = detail.segments.filter((s) => ok.has(s.chapterId)).sort((a, b) => a.idx - b.idx);
    if (p && ordered.some((s) => s.id === p.segmentId)) return p.segmentId;
    return ordered[0]?.id ?? null;
  });
  const resume = useRef<{ id: number; pos: number } | null>(
    detail.progress && segId === detail.progress.segmentId ? { id: detail.progress.segmentId, pos: detail.progress.position } : null,
  );
  const [time, setTime] = useState(resume.current?.pos ?? 0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [tls, setTls] = useState<Record<number, Timeline>>({});
  const [hl, setHl] = useState<{ id: number | null; w: number; s: number }>({ id: null, w: -1, s: -1 });

  const seg = segments.find((s) => s.id === segId) ?? null;
  const chapter = seg ? chapters.find((c) => c.id === seg.chapterId) ?? null : null;
  const timeline = seg ? tls[seg.id] ?? null : null;

  // Refs: two audio elements, live state for event listeners.
  const els = useRef<HTMLAudioElement[]>([]);
  const activeIdx = useRef(0);
  const live = useRef({ seg, order, timeline, rate, isPlaying });
  const handlers = useRef<{ leave(): void; ended(el: HTMLAudioElement): void; tick(el: HTMLAudioElement): void; refresh(): void }>(null!);
  const tlPromises = useRef(new Map<number, Promise<Timeline | null>>());
  const autoRequested = useRef(new Set<number>());
  const stopAtChapterEnd = useRef(false);
  const navToken = useRef(0); // bumped by every navigation so a slow goToOffset can detect it was superseded
  const unlocked = useRef(new WeakSet<HTMLAudioElement>());
  const lastSave = useRef(0);
  const lastT = useRef<number | null>(null);
  const listenAcc = useRef(0);
  const lastShown = useRef(0);

  useEffect(() => {
    live.current = { seg, order, timeline, rate, isPlaying };
  });

  const active = () => els.current[activeIdx.current];
  const other = () => els.current[1 - activeIdx.current];

  function load(el: HTMLAudioElement, s: PlayerSegment, pos?: number) {
    const fresh = el.dataset.seg !== String(s.id);
    const explicit = pos !== undefined;
    if (pos === undefined) pos = fresh && resume.current?.id === s.id ? resume.current.pos : 0;
    if (fresh) { el.dataset.seg = String(s.id); el.src = audioUrl(s.id); }
    if (pos > 0 || (explicit && !fresh)) {
      if (el.readyState >= 1) el.currentTime = pos;
      else el.addEventListener("loadedmetadata", () => { el.currentTime = pos; }, { once: true });
    }
  }

  // iOS: an element must be started from a tap once. Play it muted on a silent clip inside the gesture.
  function unlock(el: HTMLAudioElement | undefined) {
    if (!el || unlocked.current.has(el)) return;
    unlocked.current.add(el);
    const hasSrc = !!el.dataset.seg;
    el.muted = true;
    if (!hasSrc) el.src = SILENT_WAV;
    el.play().then(
      () => { el.pause(); if (hasSrc) el.currentTime = 0; el.muted = false; },
      () => { el.muted = false; },
    );
  }

  // Setup: create the two audio elements.
  useEffect(() => {
    const made = [0, 1].map(() => {
      const a = new Audio();
      a.preload = "auto";
      a.setAttribute("playsinline", "");
      a.addEventListener("ended", () => handlers.current.ended(a));
      a.addEventListener("timeupdate", () => handlers.current.tick(a));
      a.addEventListener("seeked", () => handlers.current.refresh());
      a.addEventListener("loadedmetadata", () => { if (a === els.current[activeIdx.current]) setDuration(a.duration); });
      a.addEventListener("playing", () => {
        if (a !== els.current[activeIdx.current] || a.muted) return;
        resume.current = null;
        setIsPlaying(true);
        setStarted(true);
      });
      a.addEventListener("pause", () => {
        if (a === els.current[activeIdx.current] && !a.ended && !a.muted) { setIsPlaying(false); handlers.current.refresh(); handlers.current.tick(a); }
      });
      return a;
    });
    els.current = made;
    try {
      const r = Number(localStorage.getItem(RATE_KEY));
      if (RATES.includes(r)) setRateState(r);
    } catch {}
    const s = live.current.seg;
    if (s && s.status === "ready") load(made[0], s);
    return () => {
      // Leaving the page (in-app navigation fires neither visibilitychange nor pagehide): save first.
      handlers.current.leave();
      made.forEach((a) => { a.pause(); a.removeAttribute("src"); a.load(); });
      els.current = [];
    };
     
  }, []);

  // Rate on both elements.
  useEffect(() => {
    els.current.forEach((a) => {
      a.defaultPlaybackRate = rate;
      a.playbackRate = rate;
      a.preservesPitch = true;
    });
  }, [rate]);

  // Safety net: current segment became ready (after generation / polling): load it.
  useEffect(() => {
    const el = els.current[activeIdx.current];
    if (el && seg && seg.status === "ready" && el.dataset.seg !== String(seg.id)) load(el, seg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg?.id, seg?.status]);

  const nextOf = (s: PlayerSegment | null) => (s ? live.current.order[live.current.order.findIndex((x) => x.id === s.id) + 1] ?? null : null);
  const prevOf = (s: PlayerSegment | null) => {
    const i = s ? live.current.order.findIndex((x) => x.id === s.id) : -1;
    return i > 0 ? live.current.order[i - 1] : null;
  };

  function getTl(id: number): Promise<Timeline | null> {
    let p = tlPromises.current.get(id);
    if (!p) {
      p = getJson<Timeline>(`/api/segments/${id}/timeline`).then(
        (tl) => { setTls((m) => ({ ...m, [id]: tl })); return tl; },
        () => { tlPromises.current.delete(id); return null; },
      );
      tlPromises.current.set(id, p);
    }
    return p;
  }

  // Timeline of the current segment, plus the next one (so a swap has no gap), and preload of the next audio.
  const nextSeg = nextOf(seg);
  useEffect(() => {
    if (seg?.status === "ready") getTl(seg.id);
    if (nextSeg?.status === "ready") {
      getTl(nextSeg.id);
      const o = els.current[1 - activeIdx.current];
      if (o && o.dataset.seg !== String(nextSeg.id)) { o.dataset.seg = String(nextSeg.id); o.src = audioUrl(nextSeg.id); }
    }
     
  }, [seg?.id, seg?.status, nextSeg?.id, nextSeg?.status]);

  // A segment still generating on the server (e.g. auto-chain started earlier): poll.
  useEffect(() => {
    if (generating || seg?.status !== "generating") return;
    const t = setInterval(() => {
      getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}`).then((d) => setSegments(d.segments)).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [generating, seg?.status, bookId]);

  useEffect(() => { setGenError(null); setDuration(els.current[activeIdx.current]?.duration || seg?.duration || 0); }, [seg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const merge = (patch: Array<Partial<PlayerSegment> & { id: number }>) =>
    setSegments((prev) => prev.map((s) => { const p = patch.find((x) => x.id === s.id); return p ? { ...s, ...p } : s; }));

  function save() {
    const s = live.current.seg;
    const el = els.current[activeIdx.current];
    if (!s || !el || el.dataset.seg !== String(s.id) || el.readyState < 1) return; // nothing loaded: keep the stored position
    lastSave.current = Date.now();
    beacon(`/api/books/${bookId}/progress`, "PUT", { segmentId: s.id, position: el.currentTime });
  }

  function flushListen() {
    const seconds = Math.round(listenAcc.current);
    if (seconds >= 1) beacon("/api/listen", "POST", { seconds });
    listenAcc.current = 0;
  }

  function refresh() {
    const el = els.current[activeIdx.current];
    const { seg: s, timeline: tl } = live.current;
    if (!el || !s || el.dataset.seg !== String(s.id)) return;
    const t = el.currentTime;
    const w = tl ? wordAt(tl.words, t) : -1;
    const si = tl ? sentenceAt(tl.sentences, t) : -1;
    setHl((h) => (h.id === s.id && h.w === w && h.s === si ? h : { id: s.id, w, s: si }));
    if (Math.abs(t - lastShown.current) >= 0.25 || el.paused) { lastShown.current = t; setTime(t); }
  }

  async function generateInBackground(id: number) {
    try { merge([await postGenerate<PlayerSegment>(`/api/segments/${id}/generate`, { auto: true })]); } catch { /* 409 etc: ignored */ }
  }

  function tick(el: HTMLAudioElement) {
    if (el !== els.current[activeIdx.current]) return;
    const { seg: s, rate: r } = live.current;
    if (!s) return;
    const t = el.currentTime;
    if (!el.paused && lastT.current !== null) {
      const d = t - lastT.current;
      if (d > 0 && d < 2) listenAcc.current += d / r;
    }
    lastT.current = t;
    if (listenAcc.current >= LISTEN_EVERY_S || el.paused) flushListen();
    if (el.paused || Date.now() - lastSave.current >= SAVE_EVERY_MS) save();
    // Auto-chain: at 50 %, ask for at most one next segment (server may refuse with 409).
    const dur = el.duration;
    if (dur > 0 && t >= dur * 0.5 && !autoRequested.current.has(s.id)) {
      autoRequested.current.add(s.id);
      const n = nextOf(s);
      if (n && n.status === "none") generateInBackground(n.id);
    }
  }

  function moveTo(s: PlayerSegment, pos: number, autoplay: boolean) {
    navToken.current++;
    const el = active();
    live.current.seg = s;
    if (s.status === "ready") {
      load(el, s, pos);
      if (autoplay) el.play().catch(() => {});
    } else {
      el.pause();
      setIsPlaying(false);
    }
    lastT.current = null;
    setSegId(s.id);
    setTime(pos);
    lastShown.current = pos;
    send(`/api/books/${bookId}/progress`, "PUT", { segmentId: s.id, position: pos }).catch(() => {});
  }

  function onEnded(el: HTMLAudioElement) {
    if (el !== els.current[activeIdx.current]) return;
    flushListen();
    const s = live.current.seg;
    const n = nextOf(s);
    if (!s || !n) { setIsPlaying(false); return; }
    if (stopAtChapterEnd.current && n.chapterId !== s.chapterId) {
      stopAtChapterEnd.current = false;
      setIsPlaying(false);
      moveTo(n, 0, false);
      return;
    }
    if (n.status === "ready") {
      // Swap and start inside the same handler (no gap, allowed by iOS).
      activeIdx.current = 1 - activeIdx.current;
      const nel = active();
      load(nel, n, 0);
      nel.play().catch(() => setIsPlaying(false));
      live.current.seg = n;
      lastT.current = null;
      setSegId(n.id);
      setTime(0);
      lastShown.current = 0;
      send(`/api/books/${bookId}/progress`, "PUT", { segmentId: n.id, position: 0 }).catch(() => {});
    } else {
      setIsPlaying(false);
      moveTo(n, 0, false);
    }
  }

  handlers.current = { leave: () => { save(); flushListen(); }, ended: onEnded, tick, refresh };

  // Highlight loop while playing.
  useEffect(() => {
    if (!isPlaying) { refresh(); return; }
    let raf = requestAnimationFrame(function loop() { refresh(); raf = requestAnimationFrame(loop); });
    return () => cancelAnimationFrame(raf);
     
  }, [isPlaying]);
  useEffect(() => { refresh(); }, [timeline]);  

  // Save on tab hide / page leave.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "hidden") { save(); flushListen(); } };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pagehide", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Public actions ----
  function play() {
    const s = live.current.seg;
    if (!s || s.status !== "ready") return;
    const el = active();
    load(el, s);
    unlocked.current.add(el); // this very play() is the gesture
    el.play().catch(() => {});
    unlock(other());
  }
  function pause() { active()?.pause(); }
  function seekTo(t: number) {
    const el = active();
    if (!el) return;
    navToken.current++;
    el.currentTime = Math.max(0, Math.min(t, el.duration || t));
    refresh();
  }
  const seekBy = (sec: number) => { const el = active(); if (el) seekTo(el.currentTime + sec); };

  async function prevSentence() {
    const s = live.current.seg;
    const el = active();
    if (!s || s.status !== "ready" || !el) return;
    const sents = live.current.timeline?.sentences ?? [];
    if (!sents.length) return seekBy(-15);
    const t = el.currentTime;
    const i = sentenceAt(sents, t);
    if (i >= 0 && t - sents[i].t > 1.5) return seekTo(sents[i].t);
    if (i > 0) return seekTo(sents[i - 1].t);
    const p = prevOf(s);
    if (p && p.status === "ready") {
      const ptl = await getTl(p.id);
      return moveTo(p, ptl?.sentences.at(-1)?.t ?? 0, !el.paused);
    }
    seekTo(0);
  }
  function nextSentence() {
    const s = live.current.seg;
    const el = active();
    if (!s || s.status !== "ready" || !el) return;
    const sents = live.current.timeline?.sentences ?? [];
    if (!sents.length) return seekBy(15);
    const i = sentenceAt(sents, el.currentTime);
    if (i + 1 < sents.length) return seekTo(sents[i + 1].t);
    const n = nextOf(s);
    if (n && n.status === "ready") moveTo(n, 0, !el.paused);
  }
  function setRate(r: number) {
    const v = Math.max(RATES[0], Math.min(RATES[RATES.length - 1], r));
    setRateState(v);
    try { localStorage.setItem(RATE_KEY, String(v)); } catch {}
  }

  async function generate(run: () => Promise<PlayerSegment[]>) {
    const s = live.current.seg;
    if (!s) return;
    unlock(active()); // the request takes a while: keep the tap's permission to play
    setGenerating(true);
    setGenError(null);
    try {
      const done = await run();
      merge(done);
      const cur = live.current.seg;
      if (cur && cur.id === s.id && done.some((d) => d.id === s.id && d.status === "ready")) {
        const el = active();
        load(el, { ...s, status: "ready" }, 0);
        el.play().catch(() => {});
      }
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "Erreur");
      getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}`).then((d) => setSegments(d.segments)).catch(() => {});
    } finally {
      setGenerating(false);
    }
  }
  const generateCurrent = () => {
    const s = live.current.seg;
    if (s) return generate(async () => [await postGenerate<PlayerSegment>(`/api/segments/${s.id}/generate`, { auto: false })]);
  };
  const generateChapter = () => {
    const s = live.current.seg;
    if (s) return generate(() => postGenerate<PlayerSegment[]>(`/api/chapters/${s.chapterId}/generate`));
  };
  function goToChapter(chapterId: number) {
    const s = live.current.order.find((x) => x.chapterId === chapterId);
    if (s) moveTo(s, 0, !!active() && !active().paused);
  }
  // Jump to a book char offset: seek there if its segment is ready, otherwise open that segment (needs generation).
  async function goToOffset(offset: number) {
    const s = live.current.order.find((x) => offset >= x.start && offset < x.end);
    if (!s) return;
    if (s.status !== "ready") return moveTo(s, 0, false);
    const token = ++navToken.current;
    const tl = await getTl(s.id);
    if (token !== navToken.current) return; // another navigation happened meanwhile
    const w = tl?.words.find((x) => x.s >= offset) ?? tl?.words.at(-1);
    moveTo(s, w?.t ?? 0, !!active() && !active().paused);
  }
  const setStopAtChapterEnd = (v: boolean) => { stopAtChapterEnd.current = v; };

  // Media Session (lock screen controls).
  const bookTitle = detail.book.title;
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: chapter?.title ?? bookTitle, artist: bookTitle });
  }, [chapter?.title, bookTitle]);
  useEffect(() => {
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
  }, [isPlaying]);
  const actions = useRef({ play, pause, seekBy, prevSentence, nextSentence });
  useEffect(() => { actions.current = { play, pause, seekBy, prevSentence, nextSentence }; });
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler) => { try { ms.setActionHandler(a, h); } catch {} };
    set("play", () => actions.current.play());
    set("pause", () => actions.current.pause());
    set("seekbackward", () => actions.current.seekBy(-15));
    set("seekforward", () => actions.current.seekBy(15));
    set("previoustrack", () => actions.current.prevSentence());
    set("nexttrack", () => actions.current.nextSentence());
    return () => {
      (["play", "pause", "seekbackward", "seekforward", "previoustrack", "nexttrack"] as MediaSessionAction[])
        .forEach((a) => { try { ms.setActionHandler(a, null); } catch {} });
      ms.metadata = null;
      ms.playbackState = "none";
    };
  }, []);

  // ---- Derived ----
  let state: PlayerState;
  if (!seg) state = "idle";
  else if (generating || seg.status === "generating") state = "generating";
  else if (genError || seg.status === "error") state = "error";
  else if (seg.status === "none") state = "needs-generation";
  else state = isPlaying ? "playing" : started ? "paused" : "idle";

  const cur = (list: Array<Word | Sentence>, i: number) => (hl.id === seg?.id && i >= 0 ? list[i] ?? null : null);
  return {
    state, segment: seg, chapter, timeline, time, duration: duration || seg?.duration || 0, rate,
    currentWord: timeline ? (cur(timeline.words, hl.w) as Word | null) : null,
    currentSentence: timeline ? (cur(timeline.sentences, hl.s) as Sentence | null) : null,
    error: genError ?? seg?.error ?? null,
    segments, chapters,
    play, pause, seekBy, seekTo, prevSentence, nextSentence, setRate,
    generateCurrent, generateChapter, goToChapter, goToOffset, setStopAtChapterEnd,
  };
}
export type Player = ReturnType<typeof usePlayer>;
