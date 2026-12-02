"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import CreditGauge from "@/components/CreditGauge";
import SettingsDialog from "@/components/SettingsDialog";
import UploadButton from "@/components/UploadButton";
import { fmtCredits, fmtDate, getJson, send, type Credits, type Settings } from "@/lib/format";
import s from "./page.module.css";

type Book = {
  id: string; title: string; numPages: number; progressPercent: number;
  currentChapter: { idx: number; title: string } | null; chapterCount: number;
};
type Stats = { streak: number; todaySeconds: number; weekSeconds: number };

export default function Library() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [creditsStatus, setCreditsStatus] = useState<"loading" | "ok" | "error">("loading");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsError, setSettingsError] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await getJson<{ books: Book[]; stats: Stats }>("/api/books");
      setBooks(d.books);
      setStats(d.stats);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }, []);

  const loadSettings = useCallback(() => {
    setSettingsError(false);
    getJson<Settings>("/api/settings").then(setSettings).catch(() => setSettingsError(true));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount; load() sets state only after the request resolves
    load();
    getJson<Credits>("/api/credits")
      .then((c) => { setCredits(c); setCreditsStatus("ok"); })
      .catch(() => setCreditsStatus("error"));
    loadSettings();
  }, [load, loadSettings]);

  async function act(fn: () => Promise<void>) {
    setMenu(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }

  const low = credits && settings && credits.remaining < settings.chainThreshold;

  return (
    <main className="page">
      <header className={s.head}>
        <div className="row spread">
          <h1>Ma bibliothèque</h1>
          <SettingsDialog settings={settings} failed={settingsError} onRetry={loadSettings} onChange={setSettings} />
        </div>
        <div className={s.sub}>
          {stats && (
            <span className="muted">
              🔥 {stats.streak} jour{stats.streak > 1 ? "s" : ""} d&apos;affilée · {Math.round(stats.todaySeconds / 60)} min aujourd&apos;hui
            </span>
          )}
          <CreditGauge credits={credits} status={creditsStatus} />
        </div>
      </header>

      {low && credits && (
        <p className="banner">
          Il te reste peu de crédits ce mois-ci ({fmtCredits(credits.remaining)}). L&apos;enchaînement automatique est en pause jusqu&apos;au {fmtDate(credits.resetsAt)}.
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <div className={s.list}>
        {books?.length === 0 && <p className={`${s.empty} muted`}>Aucun livre pour l&apos;instant. Ajoute ton premier PDF.</p>}
        {books?.map((b) => (
          <article key={b.id} className={`card ${s.card}`}>
            <div className="row spread">
              <h2>{b.title}</h2>
              <button className="iconbtn" aria-label={`Options pour ${b.title}`} aria-expanded={menu === b.id}
                onClick={() => setMenu(menu === b.id ? null : b.id)}>⋯</button>
            </div>
            {menu === b.id && (
              <div className={s.menu}>
                <Link href={`/books/${b.id}/setup`}>Choisir les chapitres</Link>
                <button onClick={() => confirm("Supprimer l'audio ? Ta progression est gardée.") && act(() => send(`/api/books/${b.id}/audio`, "DELETE"))}>
                  Supprimer l&apos;audio (garde ta progression)
                </button>
                <button className={s.danger} onClick={() => confirm(`Supprimer « ${b.title} » ?`) && act(() => send(`/api/books/${b.id}`, "DELETE"))}>
                  Supprimer le livre
                </button>
              </div>
            )}
            <div className="row">
              <div className="bar" style={{ flex: 1 }} role="progressbar" aria-valuenow={b.progressPercent} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ width: `${b.progressPercent}%` }} />
              </div>
              {b.currentChapter && <span className="muted">ch. {b.currentChapter.idx + 1}/{b.chapterCount}</span>}
            </div>
            <Link className="btn primary block" href={`/books/${b.id}`}>
              {b.progressPercent > 0 ? "▶ Reprendre" : "Commencer"}
            </Link>
          </article>
        ))}
      </div>
      <UploadButton />
    </main>
  );
}
