"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { estimateCredits } from "@/lib/credits";
import { fmtCredits, send } from "@/lib/format";
import { pageOfChar } from "@/lib/text/pages";
import { minutesLeftInChapter } from "@/lib/player/timeline";
import { RATES, usePlayer, type BookmarkItem, type PlayerDetail } from "@/lib/player/usePlayer";
import Bookmarks from "./Bookmarks";
import Controls from "./Controls";
import FocusView from "./FocusView";
import TextView from "./TextView";
import s from "./reader.module.css";

// pdf.js needs the browser: never render it on the server.
const PdfView = dynamic(() => import("./PdfView"), { ssr: false });

const TABS = [{ id: "text", label: "Texte" }, { id: "pdf", label: "PDF" }, { id: "focus", label: "Focus" }] as const;
type TabId = (typeof TABS)[number]["id"];
const TAB_KEY = "livre-audio:tab";

export default function Reader({ detail, text }: { detail: PlayerDetail; text: string }) {
  const p = usePlayer(detail);
  const { segment, chapter, state } = p;

  const bookId = detail.book.id;
  const [menu, setMenu] = useState(false);

  // Active tab, restored after mount (no hydration mismatch).
  const [tab, setTabState] = useState<TabId>("text");
  useEffect(() => {
    try {
      const v = localStorage.getItem(TAB_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
      if (TABS.some((x) => x.id === v)) setTabState(v as TabId);
    } catch {}
  }, []);
  const [pdfSeen, setPdfSeen] = useState(false);
  if (tab === "pdf" && !pdfSeen) setPdfSeen(true);
  const setTab = (id: TabId) => { setTabState(id); try { localStorage.setItem(TAB_KEY, id); } catch {} };

  // PDF page: follows the voice until the reader flips manually.
  const total = detail.pageStarts.length || 1;
  const [following, setFollowing] = useState(true);
  const [manualPage, setManualPage] = useState(0);
  const followPage = pageOfChar(detail.pageStarts, p.currentWord?.s ?? segment?.start ?? 0);
  const page = following ? followPage : manualPage;
  const flip = (d: number) => {
    setManualPage(Math.max(0, Math.min(total - 1, page + d)));
    setFollowing(false);
  };

  // Bookmarks.
  const [marks, setMarks] = useState<BookmarkItem[]>(detail.bookmarks);
  const [showMarks, setShowMarks] = useState(false);
  const [kept, setKept] = useState("");
  const keptTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = (m: string) => { setKept(m); clearTimeout(keptTimer.current); keptTimer.current = setTimeout(() => setKept(""), 2000); };
  useEffect(() => () => clearTimeout(keptTimer.current), []);
  const keep = async () => {
    const sn = p.currentSentence;
    if (!sn) return;
    if (marks.some((b) => b.start === sn.s && b.end === sn.c)) return flash("Déjà gardée");
    try {
      const r = await fetch(`/api/books/${bookId}/bookmarks`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start: sn.s, end: sn.c }),
      });
      if (!r.ok) throw new Error();
      const b = (await r.json()) as BookmarkItem;
      setMarks((m) => (m.some((x) => x.id === b.id) ? m : [...m, b]));
      flash("Phrase gardée");
    } catch { flash("Échec de l'enregistrement"); }
  };
  const removeMark = async (b: BookmarkItem) => {
    if (!confirm("Supprimer cette phrase gardée ?")) return;
    try { await send(`/api/bookmarks/${b.id}`, "DELETE"); } catch (e) { if (!(e instanceof Error && e.message === "Signet introuvable")) return; }
    setMarks((m) => m.filter((x) => x.id !== b.id));
  };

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
      if (tab === "pdf" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        flip(e.key === "ArrowLeft" ? -1 : 1);
        return;
      }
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
        <button className="iconbtn" onClick={() => setShowMarks(true)} aria-label="Phrases gardées">🔖</button>
        <div className={s.menuWrap}>
          <button className="iconbtn" onClick={() => setMenu((m) => !m)} aria-label="Plus d'options" aria-expanded={menu}>⋯</button>
          {menu && (
            <div className={s.menu}>
              <Link href={`/books/${bookId}/setup`} className={s.menuItem}>Choisir les chapitres</Link>
            </div>
          )}
        </div>
        <nav className={s.tabs} aria-label="Vue">
          {TABS.map((t) => (
            <button key={t.id} className={`${s.tab}`} aria-current={t.id === tab ? "page" : undefined} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {tab === "text" && <TextView text={chapterText} base={chapter.start} word={p.currentWord} sentence={p.currentSentence} />}
      {pdfSeen && (
        // Stay mounted once opened so the PDF document is loaded once per book, not on every tab switch.
        <div style={{ display: tab === "pdf" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
          <PdfView bookId={bookId} page={page} total={total} following={following} onFlip={flip} onFollow={() => setFollowing(true)} />
        </div>
      )}
      {tab === "focus" && <FocusView text={text} timeline={p.timeline} sentence={p.currentSentence} word={p.currentWord} />}

      <div className={s.keep}>
        <button className="btn" onClick={keep} disabled={!p.currentSentence}>🔖 Garder cette phrase</button>
        <span className="muted" role="status">{kept}</span>
      </div>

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
            <p className="muted">Environ une demi-minute. La lecture démarre dès que c&apos;est prêt.</p>
          </div>
        )}
        {state === "error" && (
          <div className={s.gen}>
            <p className="error" role="alert">{p.error ?? "Une erreur est survenue."}</p>
            <button className="btn primary block" onClick={p.generateCurrent}>Réessayer</button>
          </div>
        )}
        {p.bulk && <p className="muted" role="status">Le reste du chapitre se prépare : {p.bulk.done + 1} sur {p.bulk.total}…</p>}
        {p.bulkError && <p className="error" role="alert">{p.bulkError}</p>}
        {p.playError && <p className="error" role="alert">{p.playError} Touche « Lecture » pour réessayer.</p>}
        {(state === "idle" || state === "paused" || state === "playing") && <Controls p={p} minutesLeft={minutesLeft} />}
      </footer>
      {showMarks && (
        <Bookmarks items={marks} chapters={p.chapters} onGo={p.goToOffset} onDelete={removeMark} onClose={() => setShowMarks(false)} />
      )}
    </main>
  );
}
