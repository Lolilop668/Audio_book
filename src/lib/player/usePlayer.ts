"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { getJson } from "@/lib/format";
import type { Sentence, Timeline, Word } from "@/lib/types";
import { decideOnEnded, isLiveEvent, shouldAdoptServerProgress, shouldAutoChain, sleepDeadline, sleepDue } from "./decide";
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
  progress: { segmentId: number; position: number; updatedAt?: string } | null;
  pageStarts: number[];
  bookmarks: BookmarkItem[];
}
export interface BookmarkItem { id: number; bookId: string; start: number; end: number; text: string; createdAt: string }

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const RATE_KEY = "livre-audio:rate";
const SAVE_EVERY_MS = 10_000;
const LISTEN_EVERY_S = 15;
// A breath between two chapters, so the next one does not start mid-sentence of the last (screen on only).
export const CHAPTER_PAUSE_MS = 1800;
// 0.1 s of silence: played muted inside a tap to unlock an <audio> element on iOS.
const SILENT_WAV = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

export const PLAY_ERROR = "Impossible de lire l'audio. Le Mac est-il allumé ?";
export type SleepValue = "off" | "15" | "30" | "45" | "chapter";

const audioUrl = (id: number) => `/api/segments/${id}/audio`;

/** Network errors (iPhone locked, Mac asleep) surface as "Load failed" / "Failed to fetch": say it in French. */
const frenchError = (e: unknown): string =>
  e instanceof TypeError ? "Connexion perdue avec le Mac. Réessaie." : e instanceof Error ? e.message : "Erreur";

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
  const [playError, setPlayError] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [sleep, setSleepState] = useState<SleepValue>("off");
  const [interlude, setInterlude] = useState<number | null>(null); // chapter id we are pausing before
  const [hl, setHl] = useState<{ id: number | null; w: number; s: number }>({ id: null, w: -1, s: -1 });

  const seg = segments.find((s) => s.id === segId) ?? null;
  const chapter = seg ? chapters.find((c) => c.id === seg.chapterId) ?? null : null;
  const timeline = seg ? tls[seg.id] ?? null : null;

  // Refs: two audio elements, live state for event listeners.
  const els = useRef<HTMLAudioElement[]>([]);
  const activeIdx = useRef(0);
  const live = useRef({ seg, order, timeline, rate, isPlaying, timeShown: 0 });
  const handlers = useRef<{ leave(): void; ended(el: HTMLAudioElement): void; tick(el: HTMLAudioElement): void; refresh(): void }>(null!);
  const tlPromises = useRef(new Map<number, Promise<Timeline | null>>());
  const autoRequested = useRef(new Set<number>());
  const pendingAuto = useRef(new Set<number>()); // segments whose auto-chain request is in flight
  const autoplay = useRef<{ id: number; token: number } | null>(null); // start this segment as soon as it is ready
  const sleepRef = useRef<SleepValue>("off");
  const sleepAt = useRef<number | null>(null);
  const sleepTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const interludeRun = useRef<{ timer: ReturnType<typeof setTimeout>; start(): void } | null>(null);
  const knownStamp = useRef<string | null>(detail.progress?.updatedAt ?? null); // last server progress stamp we know of
  const checking = useRef(false); // a shared-progress check is running: no local saves meanwhile
  const alive = useRef(true);
  const navToken = useRef(0); // bumped by every navigation so a slow goToOffset can detect it was superseded
  const unlocked = useRef(new WeakSet<HTMLAudioElement>());
  const lastSave = useRef(0);
  const lastT = useRef<number | null>(null);
  const listenAcc = useRef(0);
  const lastShown = useRef(0);

  useEffect(() => {
    live.current = { seg, order, timeline, rate, isPlaying, timeShown: time };
  });

  const active = () => els.current[activeIdx.current];
  const other = () => els.current[1 - activeIdx.current];

  function setSrc(el: HTMLAudioElement, id: number) {
    delete el.dataset.pendingPos; // a seek meant for the previous source must never reach this one
    el.dataset.seg = String(id);
    el.src = audioUrl(id);
  }

  // One pending seek per element, overwritten by every load() and applied by the single permanent loadedmetadata listener.
  function load(el: HTMLAudioElement, s: PlayerSegment, pos?: number) {
    const fresh = el.dataset.seg !== String(s.id);
    const explicit = pos !== undefined;
    if (pos === undefined) pos = fresh && resume.current?.id === s.id ? resume.current.pos : 0;
    if (fresh) setSrc(el, s.id);
    delete el.dataset.pendingPos;
    if (pos > 0 || (explicit && !fresh)) {
      if (!fresh && el.readyState >= 1) el.currentTime = pos;
      else el.dataset.pendingPos = String(pos);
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
      a.addEventListener("loadedmetadata", () => {
        if (a.dataset.pendingPos !== undefined) {
          const pos = Number(a.dataset.pendingPos);
          delete a.dataset.pendingPos;
          if (Number.isFinite(pos)) a.currentTime = pos;
        }
        if (a === els.current[activeIdx.current]) setDuration(a.duration);
      });
      a.addEventListener("error", () => {
        if (a !== els.current[activeIdx.current] || a.muted || !a.dataset.seg) return;
        setIsPlaying(false);
        setPlayError(PLAY_ERROR);
      });
      a.addEventListener("playing", () => {
        if (a !== els.current[activeIdx.current] || a.muted) return;
        resume.current = null;
        setPlayError(null);
        setIsPlaying(true);
        setStarted(true);
      });
      a.addEventListener("pause", () => {
        if (a === els.current[activeIdx.current] && !a.ended && !a.muted) { setIsPlaying(false); handlers.current.refresh(); handlers.current.tick(a); }
      });
      return a;
    });
    els.current = made;
    alive.current = true;
    try {
      const r = Number(localStorage.getItem(RATE_KEY));
      if (RATES.includes(r)) setRateState(r);
    } catch {}
    const s = live.current.seg;
    if (s && s.status === "ready") load(made[0], s);
    return () => {
      // Leaving the page (in-app navigation fires neither visibilitychange nor pagehide): save first.
      handlers.current.leave();
      alive.current = false;
      clearTimeout(sleepTimeout.current);
      if (interludeRun.current) clearTimeout(interludeRun.current.timer);
      made.forEach((a) => { a.pause(); a.removeAttribute("src"); a.load(); });
      els.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (o && o.dataset.seg !== String(nextSeg.id)) setSrc(o, nextSeg.id);
    }
     
  }, [seg?.id, seg?.status, nextSeg?.id, nextSeg?.status]);

  // A segment still generating on the server (e.g. auto-chain started earlier): poll.
  useEffect(() => {
    if (generating || seg?.status !== "generating") return;
    const t = setInterval(() => {
      getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}?lite=1`).then((d) => setSegments(keepPending(d.segments))).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [generating, seg?.status, bookId]);

  // Autoplay: the segment the listener was waiting for (auto-chain at `ended`) is ready now.
  useEffect(() => {
    const a = autoplay.current;
    const el = els.current[activeIdx.current];
    if (!a || !el || !seg || a.id !== seg.id || seg.status !== "ready") return;
    autoplay.current = null;
    if (a.token !== navToken.current) return; // the user navigated or paused since
    load(el, seg, 0);
    el.play().catch(() => setPlayError(PLAY_ERROR));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg?.id, seg?.status]);

  useEffect(() => { setGenError(null); setPlayError(null); setDuration(els.current[activeIdx.current]?.duration || seg?.duration || 0); }, [seg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const merge = (patch: Array<Partial<PlayerSegment> & { id: number }>) =>
    setSegments((prev) => prev.map((s) => { const p = patch.find((x) => x.id === s.id); return p ? { ...s, ...p } : s; }));

  // A request we sent but the server has not started yet must not flicker back to "none" in a poll.
  const keepPending = (list: PlayerSegment[]) =>
    list.map((x) => (pendingAuto.current.has(x.id) && x.status === "none" ? { ...x, status: "generating" as const } : x));

  function putProgress(segmentId: number, position: number) {
    if (checking.current) return;
    fetch(`/api/books/${bookId}/progress`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ segmentId, position }), keepalive: true,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { updatedAt?: string } | null) => { if (j?.updatedAt) knownStamp.current = j.updatedAt; })
      .catch(() => {});
  }

  function save() {
    const s = live.current.seg;
    const el = els.current[activeIdx.current];
    if (!s || !el || el.dataset.seg !== String(s.id) || el.readyState < 1) return; // nothing loaded: keep the stored position
    lastSave.current = Date.now();
    putProgress(s.id, el.currentTime);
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
    pendingAuto.current.add(id);
    merge([{ id, status: "generating" }]);
    try {
      merge([await postGenerate<PlayerSegment>(`/api/segments/${id}/generate`, { auto: true })]);
    } catch {
      // 409 (below threshold, auto-chain off...) or network: show what the server really says
      pendingAuto.current.delete(id);
      await getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}?lite=1`).then((d) => setSegments(keepPending(d.segments))).catch(() => merge([{ id, status: "none" }]));
    } finally {
      pendingAuto.current.delete(id);
    }
  }

  function tick(el: HTMLAudioElement) {
    if (el !== els.current[activeIdx.current]) return;
    const { seg: s, rate: r } = live.current;
    if (!s || !isLiveEvent(el, s)) return; // silent unlock clip or an old src
    const t = el.currentTime;
    if (!el.paused && lastT.current !== null) {
      const d = t - lastT.current;
      if (d > 0 && d < 2) listenAcc.current += d / r;
    }
    lastT.current = t;
    if (listenAcc.current >= LISTEN_EVERY_S || el.paused) flushListen();
    if (el.paused || Date.now() - lastSave.current >= SAVE_EVERY_MS) save();
    // Auto-chain: at 50 %, ask for at most one next segment (server may refuse with 409).
    const n = nextOf(s);
    if (shouldAutoChain({ paused: el.paused, time: t, duration: el.duration, alreadyRequested: autoRequested.current.has(s.id), next: n })) {
      autoRequested.current.add(s.id);
      generateInBackground(n!.id);
    }
    // Minute timer: setTimeout is throttled when the phone is locked, so check the deadline here too.
    if (sleepDue(sleepAt.current, Date.now())) fireSleep();
  }

  function fireSleep() {
    active()?.pause();
    setSleep("off");
  }
  function setSleep(v: SleepValue) {
    sleepRef.current = v;
    setSleepState(v);
    clearTimeout(sleepTimeout.current);
    sleepAt.current = sleepDeadline(v, Date.now());
    if (sleepAt.current !== null) sleepTimeout.current = setTimeout(() => { if (alive.current && sleepRef.current === v) fireSleep(); }, sleepAt.current - Date.now());
  }

  function endInterlude() {
    if (interludeRun.current) clearTimeout(interludeRun.current.timer);
    interludeRun.current = null;
    setInterlude(null);
  }

  function moveTo(s: PlayerSegment, pos: number, autoplayNow: boolean, persist = true) {
    navToken.current++;
    endInterlude();
    const el = active();
    live.current.seg = s;
    if (s.status === "ready") {
      load(el, s, pos);
      if (autoplayNow) el.play().catch(() => {});
    } else {
      el.pause();
      setIsPlaying(false);
    }
    lastT.current = null;
    setSegId(s.id);
    setTime(pos);
    lastShown.current = pos;
    if (persist) putProgress(s.id, pos);
  }

  function onEnded(el: HTMLAudioElement) {
    if (el !== els.current[activeIdx.current]) return;
    const s = live.current.seg;
    if (!isLiveEvent(el, s)) return; // the silent unlock clip ended: not a real segment end
    flushListen();
    const n = nextOf(s);
    const d = decideOnEnded({ current: s, next: n, stopAtChapterEnd: sleepRef.current === "chapter" });
    if (d.kind === "end") {
      if (sleepRef.current === "chapter") setSleep("off");
      setIsPlaying(false);
    } else if (d.kind === "stop-chapter") {
      setSleep("off");
      setIsPlaying(false);
      moveTo(n!, 0, false);
    } else if (d.kind === "swap") {
      // Swap and start inside the same handler (no gap, allowed by iOS).
      const prev = activeIdx.current;
      activeIdx.current = 1 - prev;
      const nel = active();
      load(nel, n!, 0);
      const start = () => nel.play().catch(() => {
        // The other element was never unlocked (or the source failed): play the next segment on the one that just ended.
        if (live.current.seg?.id !== n!.id) return;
        activeIdx.current = prev;
        load(el, n!, 0);
        el.play().catch(() => { setIsPlaying(false); setPlayError(PLAY_ERROR); });
      });
      // New chapter with the screen on: a short pause first. Screen locked: start now (iOS only allows it inside this handler).
      if (n!.chapterId !== s!.chapterId && document.visibilityState === "visible") {
        endInterlude();
        const run = { start: () => { clearTimeout(run.timer); interludeRun.current = null; setInterlude(null); start(); }, timer: setTimeout(() => run.start(), CHAPTER_PAUSE_MS) };
        interludeRun.current = run;
        setInterlude(n!.chapterId);
      } else {
        start();
      }
      live.current.seg = n!;
      lastT.current = null;
      setSegId(n!.id);
      setTime(0);
      lastShown.current = 0;
      putProgress(n!.id, 0);
    } else {
      // Not ready: open it paused, start by itself when the audio arrives.
      setIsPlaying(false);
      moveTo(n!, 0, false);
      autoplay.current = { id: n!.id, token: navToken.current };
      if (d.generate) generateInBackground(n!.id);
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
    const onVis = () => {
      if (document.visibilityState !== "hidden") return;
      interludeRun.current?.start(); // locking the phone during the pause between chapters: start now, timers stop in the background
      save(); flushListen();
    };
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
    autoplay.current = null;
    if (interludeRun.current) return interludeRun.current.start(); // "Lecture" during the pause between chapters: go on now
    if (playError || el.error) { delete el.dataset.seg; el.removeAttribute("src"); } // retry from scratch after a failed load
    setPlayError(null);
    load(el, s);
    unlocked.current.add(el); // this very play() is the gesture
    el.play().catch(() => setPlayError(PLAY_ERROR));
    unlock(other());
  }
  function pause() {
    autoplay.current = null;
    if (interludeRun.current) { endInterlude(); setIsPlaying(false); return; }
    active()?.pause();
  }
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

  /** Generate the current segment and start playing it. Returns true when it is ready. */
  async function generate(run: () => Promise<PlayerSegment[]>): Promise<boolean> {
    const s = live.current.seg;
    if (!s) return false;
    // The request takes a while: keep the tap's permission to play, on both elements (the swap at `ended` needs the other).
    unlock(active());
    unlock(other());
    setGenerating(true);
    setGenError(null);
    try {
      const done = await run();
      merge(done);
      const cur = live.current.seg;
      if (cur && cur.id === s.id && done.some((d) => d.id === s.id && d.status === "ready")) {
        const el = active();
        load(el, { ...s, status: "ready" }, 0);
        el.play().catch(() => setPlayError(PLAY_ERROR));
      }
      return done.some((d) => d.id === s.id && d.status === "ready");
    } catch (e) {
      setGenError(frenchError(e));
      getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}?lite=1`).then((d) => setSegments(keepPending(d.segments))).catch(() => {});
      return false;
    } finally {
      setGenerating(false);
    }
  }
  const generateCurrent = () => {
    const s = live.current.seg;
    if (!s) return;
    if (pendingAuto.current.has(s.id)) {
      // Already being generated by the auto-chain: just wait for it, then play.
      autoplay.current = { id: s.id, token: navToken.current };
      return;
    }
    return generate(async () => [await postGenerate<PlayerSegment>(`/api/segments/${s.id}/generate`, { auto: false })]);
  };
  // Whole chapter: the current segment first (playback starts as soon as it is ready), then the rest one request at a time,
  // so a locked iPhone only ever loses one short request, never the whole chapter.
  const generateChapter = async () => {
    const s = live.current.seg;
    if (!s) return;
    const chapterId = s.chapterId;
    const ok = await generate(async () => [await postGenerate<PlayerSegment>(`/api/segments/${s.id}/generate`, { auto: false })]);
    if (!ok) return;
    const todo = live.current.order.filter((x) => x.chapterId === chapterId && x.status !== "ready" && x.id !== s.id).map((x) => x.id);
    if (!todo.length) return;
    setBulkError(null);
    for (let i = 0; i < todo.length; i++) {
      if (!alive.current) return;
      setBulk({ done: i, total: todo.length });
      const id = todo[i];
      if (live.current.order.find((x) => x.id === id)?.status === "ready") continue;
      merge([{ id, status: "generating" }]);
      try {
        merge([await postGenerate<PlayerSegment>(`/api/segments/${id}/generate`, { auto: false })]);
      } catch (e) {
        if (alive.current) {
          setBulkError(`La génération du chapitre s'est arrêtée : ${frenchError(e)}`);
          getJson<{ segments: PlayerSegment[] }>(`/api/books/${bookId}?lite=1`).then((d) => setSegments(keepPending(d.segments))).catch(() => merge([{ id, status: "none" }]));
        }
        break;
      }
    }
    if (alive.current) setBulk(null);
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

  // Shared progress: a tab left open (or a phone coming back) must not resume stale and overwrite a newer position.
  async function syncProgress() {
    if (checking.current || live.current.isPlaying) return;
    checking.current = true;
    const token = navToken.current;
    try {
      const d = await getJson<{ segments: PlayerSegment[]; progress: PlayerDetail["progress"] }>(`/api/books/${bookId}?lite=1`);
      if (!alive.current || token !== navToken.current || live.current.isPlaying) return;
      setSegments(keepPending(d.segments));
      const el = active();
      const cur = live.current.seg;
      const local = cur ? { segmentId: cur.id, position: el && el.dataset.seg === String(cur.id) && el.readyState >= 1 ? el.currentTime : live.current.timeShown } : null;
      if (shouldAdoptServerProgress({ local, server: d.progress, knownStamp: knownStamp.current }) && d.progress) {
        const target = d.segments.find((x) => x.id === d.progress!.segmentId);
        if (target) moveTo(target, d.progress.position, false, false);
      }
      if (d.progress?.updatedAt) knownStamp.current = d.progress.updatedAt;
    } catch {
      /* offline: keep what we have */
    } finally {
      checking.current = false;
    }
  }
  const sync = useRef(syncProgress);
  useEffect(() => { sync.current = syncProgress; });
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible") sync.current(); };
    const onFocus = () => sync.current();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onFocus);
    return () => { document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", onFocus); };
  }, []);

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
    generateCurrent, generateChapter, goToChapter, goToOffset,
    playError, bulk, bulkError, sleep, setSleep, interlude,
  };
}
export type Player = ReturnType<typeof usePlayer>;
