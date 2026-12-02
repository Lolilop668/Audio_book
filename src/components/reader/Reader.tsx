"use client";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { estimateCredits } from "@/lib/credits";
import { fmtCredits } from "@/lib/format";
import { minutesLeftInChapter } from "@/lib/player/timeline";
import { RATES, usePlayer, type PlayerDetail } from "@/lib/player/usePlayer";
import Controls from "./Controls";
import TextView from "./TextView";
import s from "./reader.module.css";

// Task 10 adds PDF and focus views here.
const TABS = [{ id: "text", label: "Texte" }] as const;

export default function Reader({ detail, text }: { detail: PlayerDetail; text: string }) {
  const p = usePlayer(detail);
  const { segment, chapter, state } = p;

  const chapterText = useMemo(() => (chapter ? text.slice(chapter.start, chapter.end) : ""), [text, chapter]);
  const minutesLeft = segment && chapter && segment.status === "ready"
    ? minutesLeftInChapter(p.segments, chapter.id, segment.id, p.time, p.rate)
    : null;

  // Desktop shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " " && t.tagName === "BUTTON") return;
      const step = (d: number) => {
        const i = Math.max(0, RATES.indexOf(p.rate));
        p.setRate(RATES[Math.max(0, Math.min(RATES.length - 1, i + d))]);
      };
      const run: Record<string, () => void> = {
        " ": () => (state === "playing" ? p.pause() : p.play()),
        ArrowLeft: () => p.seekBy(-15),
        ArrowRight: () => p.seekBy(15),
        ArrowUp: () => p.prevSentence(),
        ArrowDown: () => p.nextSentence(),
        "+": () => step(1),
        "=": () => step(1),
        "-": () => step(-1),
      };
      const f = run[e.key];
      if (f && state !== "needs-generation" && state !== "generating") { e.preventDefault(); f(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!segment || !chapter) {
    return (
      <main className={s.reader}>
        <header className={s.head}><Link href="/" className="iconbtn" aria-label="Retour à la bibliothèque">←</Link></header>
        <div className={s.center}>
          <p>Aucun chapitre à lire.</p>
          <Link className="btn" href={`/books/${detail.book.id}/setup`}>Choisir les chapitres</Link>
        </div>
      </main>
    );
  }

  const chapterSegs = p.segments.filter((x) => x.chapterId === chapter.id);
  const chapterCost = estimateCredits(chapterSegs.filter((x) => x.status !== "ready").reduce((n, x) => n + x.end - x.start, 0));
  const segCost = estimateCredits(segment.end - segment.start);

  return (
    <main className={s.reader}>
      <header className={s.head}>
        <Link href="/" className="iconbtn" aria-label="Retour à la bibliothèque">←</Link>
        <select
          className={s.chapters} value={chapter.id} aria-label="Chapitre"
          onChange={(e) => p.goToChapter(Number(e.target.value))}
        >
          {p.chapters.filter((c) => c.included).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <nav className={s.tabs} aria-label="Vue">
          {TABS.map((t) => <span key={t.id} className={s.tab} aria-current="page">{t.label}</span>)}
        </nav>
      </header>

      <TextView text={chapterText} base={chapter.start} word={p.currentWord} sentence={p.currentSentence} />

      <footer className={s.foot}>
        {state === "needs-generation" && (
          <div className={s.gen}>
            <button className="btn primary block" onClick={p.generateCurrent}>
              Générer ce chapitre (≈ {fmtCredits(segCost)} crédits)
            </button>
            {chapterSegs.filter((x) => x.status !== "ready").length > 1 && (
              <button className={s.link} onClick={p.generateChapter}>
                tout le chapitre (≈ {fmtCredits(chapterCost)} crédits)
              </button>
            )}
          </div>
        )}
        {state === "generating" && (
          <div className={s.gen}>
            <button className="btn primary block" disabled>Génération en cours…</button>
            <p className="muted">Cela peut prendre une demi-minute.</p>
          </div>
        )}
        {state === "error" && (
          <div className={s.gen}>
            <p className="error" role="alert">{p.error ?? "Une erreur est survenue."}</p>
            <button className="btn primary block" onClick={p.generateCurrent}>Réessayer</button>
          </div>
        )}
        {(state === "idle" || state === "paused" || state === "playing") && <Controls p={p} minutesLeft={minutesLeft} />}
      </footer>
    </main>
  );
}
