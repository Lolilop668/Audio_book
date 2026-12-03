"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "@/lib/format";
import { IconClose, IconRefresh, IconSend, IconSparkles, IconTrash } from "../icons";
import Rich, { inline } from "./Rich";
import s from "./assistant.module.css";

type Result = {
  genre: string; contexte: string; pitch: string; resume: string;
  themes: Array<{ nom: string; explication: string }>;
  personnages: Array<{ nom: string; role: string }>;
  aRetenir: string[];
  citations: Array<{ texte: string; commentaire: string }>;
  style: string; avis: string; questions: string[];
};
type State =
  | { status: "running"; step?: string }
  | { status: "ready"; result: Result; model?: string; updatedAt: string }
  | { status: "error"; error: string }
  | { status: "unavailable"; error: string };
type Msg = { role: "user" | "assistant"; content: string; at: string };

const SUGGESTIONS = [
  "Résume-moi le chapitre en cours",
  "Quelles sont les idées principales du livre ?",
  "Explique-moi ce passage plus simplement",
  "Qu'est-ce que l'auteur veut nous faire comprendre ?",
];

export default function Assistant({ bookId, chapterId, onClose }: { bookId: string; chapterId?: number | null; onClose?: () => void }) {
  const [tab, setTab] = useState<"analyse" | "chat">("analyse");
  const [st, setSt] = useState<State | null>(null);
  const [loadError, setLoadError] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const [chatError, setChatError] = useState("");
  const listEnd = useRef<HTMLDivElement>(null);

  const loadAnalysis = useCallback(() => {
    getJson<State>(`/api/books/${bookId}/analysis`).then((d) => { setSt(d); setLoadError(""); }).catch((e) => setLoadError(e.message));
  }, [bookId]);

  useEffect(() => {
    loadAnalysis();
    getJson<{ messages: Msg[] }>(`/api/books/${bookId}/chat`).then((d) => setMsgs(d.messages)).catch(() => {});
  }, [bookId, loadAnalysis]);

  // While the model reads the book: check again every few seconds.
  useEffect(() => {
    if (st?.status !== "running") return;
    const t = setInterval(loadAnalysis, 4000);
    return () => clearInterval(t);
  }, [st?.status, loadAnalysis]);

  useEffect(() => { listEnd.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [msgs.length, asking, tab]);

  async function restart() {
    setSt({ status: "running", step: "Lecture du livre…" });
    try {
      const r = await fetch(`/api/books/${bookId}/analysis`, { method: "POST" });
      const j = await r.json();
      setSt(r.ok ? j : { status: "unavailable", error: j.error ?? "Erreur" });
    } catch { setSt({ status: "error", error: "Connexion perdue avec le Mac." }); }
  }

  async function ask(q: string) {
    const question = q.trim();
    if (!question || asking) return;
    setTab("chat");
    setDraft("");
    setChatError("");
    setAsking(true);
    setMsgs((m) => [...m, { role: "user", content: question, at: new Date().toISOString() }]);
    try {
      const r = await fetch(`/api/books/${bookId}/chat`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, chapterId: chapterId ?? null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Erreur");
      setMsgs(j.messages);
    } catch (e) {
      setMsgs((m) => m.slice(0, -1));
      setDraft(question);
      setChatError(e instanceof TypeError ? "Connexion perdue avec le Mac." : e instanceof Error ? e.message : "Erreur");
    } finally {
      setAsking(false);
    }
  }

  async function clear() {
    if (!confirm("Effacer toute la conversation ?")) return;
    await fetch(`/api/books/${bookId}/chat`, { method: "DELETE" }).catch(() => {});
    setMsgs([]);
  }

  return (
    <section className={s.box} aria-label="La prof de français">
      <header className={s.head}>
        <span className={s.badge} aria-hidden="true"><IconSparkles size={18} /></span>
        <div className={s.headText}>
          <h2>La prof de français</h2>
          <p>Analyse du livre et réponses à tes questions</p>
        </div>
        {onClose && <button className="iconbtn" onClick={onClose} aria-label="Fermer"><IconClose /></button>}
      </header>
      <div className={s.tabs} role="tablist">
        <button role="tab" aria-selected={tab === "analyse"} onClick={() => setTab("analyse")}>Analyse</button>
        <button role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>
          Questions{msgs.length > 0 && <span className={s.count}>{Math.ceil(msgs.length / 2)}</span>}
        </button>
      </div>

      {tab === "analyse" && (
        <div className={s.scroll}>
          {loadError && <p className="error" role="alert">{loadError}</p>}
          {!st && !loadError && <Skeleton />}
          {st?.status === "unavailable" && (
            <div className={s.notice}>
              <h3>L&apos;IA locale n&apos;est pas prête</h3>
              <p>{st.error}</p>
              <p className="muted">C&apos;est gratuit et tout reste sur ton Mac. Une fois prête, l&apos;analyse se fait toute seule.</p>
              <button className="btn" onClick={loadAnalysis}><IconRefresh size={18} /> Réessayer</button>
            </div>
          )}
          {st?.status === "error" && (
            <div className={s.notice}>
              <h3>L&apos;analyse n&apos;a pas abouti</h3>
              <p className="error">{st.error}</p>
              <button className="btn primary" onClick={restart}><IconRefresh size={18} /> Relancer l&apos;analyse</button>
            </div>
          )}
          {st?.status === "running" && (
            <div role="status">
              <p className={s.progress}><span className={s.dot} /> {st.step ?? "Lecture du livre…"}</p>
              <p className="muted">La prof lit tout le livre : quelques minutes avec un modèle local. Tu peux continuer à écouter.</p>
              <Skeleton />
            </div>
          )}
          {st?.status === "ready" && <Report r={st.result} model={st.model} onAsk={ask} onRestart={restart} />}
        </div>
      )}

      {tab === "chat" && (
        <>
          <div className={s.scroll} aria-live="polite">
            {msgs.length === 0 && !asking && (
              <div className={s.empty}>
                <p>Pose une question sur le livre : un passage pas clair, un personnage, une idée…</p>
                <div className={s.suggest}>
                  {SUGGESTIONS.map((q) => <button key={q} className={s.sugg} onClick={() => ask(q)}>{q}</button>)}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? s.me : s.prof}>
                {m.role === "user" ? m.content : <Rich text={m.content} />}
              </div>
            ))}
            {asking && <div className={`${s.prof} ${s.typing}`} role="status"><span /><span /><span /><em>La prof réfléchit…</em></div>}
            {chatError && <p className="error" role="alert">{chatError}</p>}
            <div ref={listEnd} />
          </div>
          <form className={s.composer} onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
            {msgs.length > 0 && <button type="button" className="iconbtn" onClick={clear} aria-label="Effacer la conversation" title="Effacer la conversation"><IconTrash size={18} /></button>}
            <textarea
              value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} placeholder="Ta question…" aria-label="Ta question"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(draft); } }}
            />
            <button type="submit" className={s.send} disabled={!draft.trim() || asking} aria-label="Envoyer"><IconSend size={18} /></button>
          </form>
        </>
      )}
    </section>
  );
}

function Skeleton() {
  return (
    <div className={s.skeleton} aria-hidden="true">
      <i style={{ width: "70%" }} /><i /><i /><i style={{ width: "85%" }} /><i style={{ width: "40%", marginTop: 20 }} /><i /><i style={{ width: "90%" }} />
    </div>
  );
}

function Report({ r, model, onAsk, onRestart }: { r: Result; model?: string; onAsk(q: string): void; onRestart(): void }) {
  return (
    <article className={s.report}>
      {r.pitch && <p className={s.pitch}>{inline(r.pitch)}</p>}
      {(r.genre || r.contexte) && (
        <div className={s.meta}>
          {r.genre && <span className={s.tag}>{inline(r.genre)}</span>}
          {r.contexte && <p className="muted">{inline(r.contexte)}</p>}
        </div>
      )}
      {r.resume && <section><h3>Résumé</h3><Rich text={r.resume} /></section>}
      {r.aRetenir.length > 0 && (
        <section>
          <h3>À retenir</h3>
          <ol className={s.keys}>{r.aRetenir.map((x, i) => <li key={i}>{inline(x)}</li>)}</ol>
        </section>
      )}
      {r.themes.length > 0 && (
        <section>
          <h3>Les grands thèmes</h3>
          <div className={s.cards}>{r.themes.map((t) => <div key={t.nom} className={s.card}><strong>{inline(t.nom)}</strong><p>{inline(t.explication)}</p></div>)}</div>
        </section>
      )}
      {r.personnages.length > 0 && (
        <section>
          <h3>Personnages et notions clés</h3>
          <dl className={s.dl}>{r.personnages.map((p) => <div key={p.nom}><dt>{inline(p.nom)}</dt><dd>{inline(p.role)}</dd></div>)}</dl>
        </section>
      )}
      {r.citations.length > 0 && (
        <section>
          <h3>Citations</h3>
          {r.citations.map((c, i) => (
            <figure key={i} className={s.quote}>
              <blockquote>« {c.texte.replace(/^[«"“\s]+|[»"”\s]+$/g, "")} »</blockquote>
              {c.commentaire && <figcaption>{inline(c.commentaire)}</figcaption>}
            </figure>
          ))}
        </section>
      )}
      {r.style && <section><h3>Style et construction</h3><Rich text={r.style} /></section>}
      {r.avis && <section className={s.avis}><h3>L&apos;avis de la prof</h3><Rich text={r.avis} /></section>}
      {r.questions.length > 0 && (
        <section>
          <h3>Pour aller plus loin</h3>
          <p className="muted">Touche une question pour en parler avec la prof.</p>
          <div className={s.suggest}>{r.questions.map((q) => <button key={q} className={s.sugg} onClick={() => onAsk(q.replace(/\*/g, ""))}>{inline(q)}</button>)}</div>
        </section>
      )}
      <footer className={s.foot}>
        <span>Analyse générée par une IA{model ? ` (${model})` : ""} : elle peut se tromper.</span>
        <button className={s.linkBtn} onClick={() => confirm("Refaire toute l'analyse ?") && onRestart()}>Refaire l&apos;analyse</button>
      </footer>
    </article>
  );
}
