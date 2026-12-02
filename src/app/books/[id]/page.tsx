"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Reader from "@/components/reader/Reader";
import { getJson } from "@/lib/format";
import type { PlayerDetail } from "@/lib/player/usePlayer";

type Loaded = { detail: PlayerDetail; text: string };

export default function BookPage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Loaded | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getJson<PlayerDetail & { text: string }>(`/api/books/${id}`)
      .then(({ text, ...detail }) => setD({ detail, text }))
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return (
    <div className="page">
      <p className="error" role="alert">{error}</p>
      <Link className="btn" href="/">Retour à la bibliothèque</Link>
    </div>
  );
  if (!d) return <div className="page"><p className="muted">Chargement…</p></div>;
  return <Reader detail={d.detail} text={d.text} />;
}
