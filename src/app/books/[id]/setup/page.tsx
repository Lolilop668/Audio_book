"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { estimateCredits } from "@/lib/credits";
import { fmtCredits, fmtMin, getJson, send, type Settings } from "@/lib/format";
import s from "./page.module.css";

type Chapter = { id: number; idx: number; title: string; included: boolean; estCost: number; estSeconds: number };
type Segment = { chapterId: number; start: number; end: number; status: string; voiceId: string | null };
type Detail = { book: { id: string; title: string; voiceId: string | null }; chapters: Chapter[]; segments: Segment[] };
type Voice = { id: string; name: string };

export default function Setup() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detail | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceHint, setVoiceHint] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () => getJson<Detail>(`/api/books/${id}`).then(setD).catch((e) => setError(e.message)),
    [id],
  );

  useEffect(() => {
    load();
    getJson<Settings>("/api/settings").then(setSettings).catch(() => {});
    getJson<Voice[]>("/api/voices").then(setVoices).catch(() => setVoiceHint("Ajoute ta clé ElevenLabs dans .env.local"));
  }, [load]);

  async function run(fn: () => Promise<void>) {
    setError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }

  function toggle(c: Chapter, included: boolean) {
    setError("");
    const set = (v: boolean) =>
      setD((cur) => cur && { ...cur, chapters: cur.chapters.map((x) => (x.id === c.id ? { ...x, included: v } : x)) });
    set(included);
    send(`/api/chapters/${c.id}`, "PATCH", { included }).catch((e) => {
      set(!included);
      setError(e instanceof Error ? e.message : "Erreur");
    });
  }

  if (!d) return (
    <main className="page">
      {error ? (
        <>
          <p className="error" role="alert">{error}</p>
          <Link className="btn" href="/" style={{ marginTop: 12 }}>Retour à la bibliothèque</Link>
        </>
      ) : <p className="muted">Chargement…</p>}
    </main>
  );

  const effective = d.book.voiceId ?? settings?.defaultVoiceId ?? null;
  const staleSegs = (c: Chapter) => d.segments.filter((g) => g.chapterId === c.id && g.status === "ready" && g.voiceId !== effective);

  function redo(c: Chapter) {
    const cost = d!.segments.filter((g) => g.chapterId === c.id).reduce((n, g) => n + estimateCredits(g.end - g.start), 0);
    if (confirm(`Refaire « ${c.title} » avec la nouvelle voix ? Cela coûtera environ ${fmtCredits(cost)} crédits.`)) {
      run(() => send(`/api/chapters/${c.id}/audio`, "DELETE"));
    }
  }

  return (
    <main className="page">
      <Link href="/" className="muted">← Bibliothèque</Link>
      <h1 style={{ marginTop: 8 }}>{d.book.title}</h1>
      <p className="muted">Coche les chapitres que tu veux écouter.</p>

      <label className="field" style={{ marginTop: 20 }}>
        Voix pour ce livre
        <select value={d.book.voiceId ?? ""} onChange={(e) => run(() => send(`/api/books/${id}`, "PATCH", { voiceId: e.target.value || null }))}>
          <option value="">Voix par défaut{settings?.defaultVoiceId ? ` (${voices.find((v) => v.id === settings.defaultVoiceId)?.name ?? "choisie"})` : ""}</option>
          {voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {voiceHint && <span className="muted">{voiceHint}</span>}
      </label>

      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}

      <ul className={s.chapters}>
        {d.chapters.map((c) => (
          <li key={c.id} className={s.chapter}>
            <label className={s.check}>
              <input type="checkbox" checked={c.included}
                onChange={(e) => toggle(c, e.target.checked)} />
              <span className={`${s.title} ${c.included ? "" : s.off}`}>
                {c.title}
                <span className="muted" style={{ display: "block" }}>
                  ≈ {fmtMin(c.estSeconds)} · {fmtCredits(c.estCost)} crédits
                </span>
              </span>
            </label>
            {effective !== null && staleSegs(c).length > 0 && (
              <button className={`btn ${s.redo}`} onClick={() => redo(c)}>Refaire avec la nouvelle voix</button>
            )}
          </li>
        ))}
      </ul>

      <div className={s.footer}>
        <Link className="btn primary block" href={`/books/${id}`}>C&apos;est parti</Link>
      </div>
    </main>
  );
}
