"use client";
import { useEffect, useRef, useState } from "react";
import { getJson, send, type Settings } from "@/lib/format";
import s from "./SettingsDialog.module.css";

type Voice = { id: string; name: string };

export default function SettingsDialog({ settings, failed, onRetry, onChange }: {
  settings: Settings | null; failed: boolean; onRetry: () => void; onChange: (s: Settings) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [voiceError, setVoiceError] = useState("");
  const [theme, setTheme] = useState("auto");
  const [saveError, setSaveError] = useState("");
  // null = untouched: the input shows the saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const threshold = draft ?? String(settings?.chainThreshold ?? "");
  const setThreshold = (v: string | null) => setDraft(v);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
    setTheme(localStorage.getItem("theme") ?? "auto");
  }, []);

  function open() {
    dlg.current?.showModal();
    if (!voices) {
      getJson<Voice[]>("/api/voices").then(setVoices).catch(() => setVoiceError("Ajoute ta clé ElevenLabs dans .env.local"));
    }
  }

  async function patch(p: Partial<Settings>) {
    if (!settings) return;
    setSaveError("");
    onChange({ ...settings, ...p });
    try {
      await send("/api/settings", "PATCH", p);
    } catch {
      onChange(settings);
      if (p.chainThreshold !== undefined) setThreshold(null);
      setSaveError("Impossible d'enregistrer, réessaie.");
    }
  }

  function commitThreshold() {
    const n = Number(threshold);
    if (threshold.trim() === "" || !Number.isFinite(n) || n < 0) {
      setThreshold(null);
      return;
    }
    setThreshold(null);
    if (n !== settings?.chainThreshold) patch({ chainThreshold: n });
  }

  function pickTheme(t: string) {
    setTheme(t);
    if (t === "auto") {
      localStorage.removeItem("theme");
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem("theme", t);
      document.documentElement.dataset.theme = t;
    }
  }

  return (
    <>
      <button className="iconbtn" aria-label="Réglages" onClick={open}>⚙</button>
      <dialog ref={dlg} className={s.dialog} onClick={(e) => {
        if (e.target !== dlg.current) return;
        const r = dlg.current.getBoundingClientRect();
        if (r && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dlg.current?.close();
      }}>
        <h2>Réglages</h2>
        {!settings && (
          <div className={s.body}>
            <p className="error" role="alert">{failed ? "Impossible de charger les réglages." : "Chargement…"}</p>
            {failed && <button className="btn" onClick={onRetry}>Réessayer</button>}
          </div>
        )}
        {settings && (
          <div className={s.body}>
            <label className="field">
              Voix par défaut
              <select value={settings.defaultVoiceId ?? ""} onChange={(e) => patch({ defaultVoiceId: e.target.value || null })}>
                <option value="">Aucune</option>
                {voices?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
              {voiceError && <span className="muted">{voiceError}</span>}
            </label>
            <label className="row">
              <input type="checkbox" checked={settings.autoChain} onChange={(e) => patch({ autoChain: e.target.checked })} />
              Enchaîner automatiquement les chapitres
            </label>
            <label className="field">
              Garder au moins ce nombre de crédits
              <input type="number" inputMode="numeric" min={0} step={1000} value={threshold}
                onChange={(e) => setThreshold(e.target.value)} onBlur={commitThreshold}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            </label>
            <label className="field">
              Thème
              <select value={theme} onChange={(e) => pickTheme(e.target.value)}>
                <option value="auto">Automatique</option>
                <option value="light">Clair</option>
                <option value="dark">Sombre</option>
              </select>
            </label>
            {saveError && <p className="error" role="alert">{saveError}</p>}
          </div>
        )}
        <button className="btn block" onClick={() => dlg.current?.close()}>Fermer</button>
      </dialog>
    </>
  );
}
