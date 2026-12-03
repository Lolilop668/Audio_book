"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import CreditGauge from "@/components/CreditGauge";
import SettingsDialog from "@/components/SettingsDialog";
import UploadButton from "@/components/UploadButton";
import { IconBook, IconFlame, IconMore, IconPlay, IconSparkles } from "@/components/icons";
import { fmtCredits, fmtDate, getJson, send, type Credits, type Settings } from "@/lib/format";
import s from "./page.module.css";

type Book = {
  id: string; title: string; author: string | null; numPages: number; progressPercent: number;
  analysis: "running" | "ready" | "error" | null;
  currentChapter: { idx: number; title: string } | null; chapterCount: number;
};
type Stats = { streak: number; todaySeconds: number; weekSeconds: number };

function Cover({ id, title }: { id: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={s.cover}>
      {failed ? (
        <span className={s.coverFallback} aria-hidden="true"><IconBook size={20} /><span>{title.slice(0, 40)}</span></span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a local, already small JPEG; next/image adds nothing here
        <img src={`/api/books/${id}/cover`} alt="" loading="lazy" width={60} height={84} onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export default function Library() {
  const router = useRouter();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [creditsStatus, setCreditsStatus] = useState<"loading" | "ok" | "error">("loading");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsError, setSettingsError] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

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

  // An analysis is being written: refresh the badges now and then.
  const analysing = books?.some((b) => b.analysis === "running");
  useEffect(() => {
    if (!analysing) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [analysing, load]);

  // Close the ⋯ menu on a click outside it, or with Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menu]);

  async function act(fn: () => Promise<void>) {
    setMenu(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }

  function rename(b: Book) {
    const title = prompt("Titre du livre", b.title)?.trim();
    if (!title) return setMenu(null);
    const author = prompt("Auteur (laisser vide si inconnu)", b.author ?? "");
    act(() => send(`/api/books/${b.id}`, "PATCH", { title, author: author ?? b.author ?? "" }));
  }

  const low = credits && settings && credits.remaining < settings.chainThreshold;

  return (
    <main className={`page ${s.wide}`}>
      <header className={s.head}>
        <div className="row spread">
          <h1>Ma bibliothèque</h1>
          <SettingsDialog settings={settings} failed={settingsError} onRetry={loadSettings} onChange={setSettings} />
        </div>
        <div className={s.sub}>
          {stats && (
            <span className={s.streak}>
              <IconFlame size={16} /> {stats.streak} jour{stats.streak > 1 ? "s" : ""} d&apos;affilée · {Math.round(stats.todaySeconds / 60)} min aujourd&apos;hui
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

      {books?.length === 0 && <p className={`${s.empty} muted`}>Aucun livre pour l&apos;instant. Ajoute ton premier PDF.</p>}
      {!!books?.length && (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col" className={s.colCover}><span className="sr-only">Couverture</span></th>
                <th scope="col">Livre</th>
                <th scope="col" className={s.colProgress}>Progression</th>
                <th scope="col" className={s.colChapter}>Chapitre</th>
                <th scope="col" className={s.colActions}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {books.map((b) => (
                <tr key={b.id} className={s.row} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(`/books/${b.id}`); }}>
                  <td className={s.colCover}><Cover id={b.id} title={b.title} /></td>
                  <td className={s.colTitle}>
                    <Link href={`/books/${b.id}`} className={s.title}>{b.title}</Link>
                    {b.author && <span className={s.author}>{b.author}</span>}
                    <span className={s.badges}>
                      <span className={s.pages}>{b.numPages} pages</span>
                      {b.analysis === "ready" && <Link href={`/books/${b.id}/analyse`} className={`${s.badge} ${s.badgeOk}`}><IconSparkles size={13} /> Analyse prête</Link>}
                      {b.analysis === "running" && <span className={s.badge}><span className={s.pulse} /> Analyse en cours</span>}
                    </span>
                    {/* Phones: progress under the title (the column is hidden). */}
                    <span className={s.inlineProgress}>
                      <span className="bar" role="presentation"><i style={{ width: `${b.progressPercent}%` }} /></span>
                      <span>{b.progressPercent}%{b.currentChapter ? ` · ch. ${b.currentChapter.idx + 1}/${b.chapterCount}` : ""}</span>
                    </span>
                  </td>
                  <td className={s.colProgress}>
                    <span className={s.progress}>
                      <span className="bar" role="progressbar" aria-label={`Progression de ${b.title}`} aria-valuenow={b.progressPercent} aria-valuemin={0} aria-valuemax={100}>
                        <i style={{ width: `${b.progressPercent}%` }} />
                      </span>
                      <span className={s.pct}>{b.progressPercent}%</span>
                    </span>
                  </td>
                  <td className={s.colChapter}>
                    {b.currentChapter ? (
                      <span className={s.chapter}>
                        <strong>{b.currentChapter.idx + 1}<small>/{b.chapterCount}</small></strong>
                        <span title={b.currentChapter.title}>{b.currentChapter.title}</span>
                      </span>
                    ) : <span className="muted">Pas commencé</span>}
                  </td>
                  <td className={s.colActions}>
                    <div className={s.actions} ref={menu === b.id ? menuRef : undefined}>
                      <Link className={s.playBtn} href={`/books/${b.id}`} aria-label={`${b.progressPercent > 0 ? "Reprendre" : "Commencer"} ${b.title}`}>
                        <IconPlay size={16} /><span>{b.progressPercent > 0 ? "Reprendre" : "Écouter"}</span>
                      </Link>
                      <button className="iconbtn" aria-label={`Options pour ${b.title}`} aria-expanded={menu === b.id}
                        onClick={() => setMenu(menu === b.id ? null : b.id)}><IconMore size={20} /></button>
                      {menu === b.id && (
                        <div className={s.menu}>
                          <Link href={`/books/${b.id}/analyse`}>Analyse et questions</Link>
                          <Link href={`/books/${b.id}/setup`}>Choisir les chapitres</Link>
                          <button onClick={() => rename(b)}>Renommer</button>
                          <button onClick={() => confirm("Supprimer l'audio ? Ta progression est gardée.") && act(() => send(`/api/books/${b.id}/audio`, "DELETE"))}>
                            Supprimer l&apos;audio (garde ta progression)
                          </button>
                          <button className={s.danger} onClick={() => confirm(`Supprimer « ${b.title} » ?`) && act(() => send(`/api/books/${b.id}`, "DELETE"))}>
                            Supprimer le livre
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={s.upload}><UploadButton /></div>
    </main>
  );
}
