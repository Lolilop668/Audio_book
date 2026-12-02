"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export default function UploadButton() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/books", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "L'import a échoué");
      router.push(`/books/${j.id}/setup`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "L'import a échoué");
      setBusy(false);
    }
    if (input.current) input.current.value = "";
  }

  return (
    <div className="field">
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      <button className="btn primary block" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Import en cours… (quelques instants)" : "+ Ajouter un PDF"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
