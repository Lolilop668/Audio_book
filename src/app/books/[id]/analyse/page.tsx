"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Assistant from "@/components/assistant/Assistant";
import { IconArrowLeft, IconPlay } from "@/components/icons";
import { getJson } from "@/lib/format";
import s from "./page.module.css";

type Book = { id: string; title: string; author: string | null };

export default function AnalysePage() {
  const { id } = useParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getJson<{ book: Book }>(`/api/books/${id}?lite=1`).then((d) => setBook(d.book)).catch((e) => setError(e.message));
  }, [id]);

  if (error) return (
    <main className="page">
      <p className="error" role="alert">{error}</p>
      <Link className="btn" href="/">Retour à la bibliothèque</Link>
    </main>
  );
  return (
    <main className={s.wrap}>
      <header className={s.head}>
        <Link href="/" className="iconbtn" aria-label="Retour à la bibliothèque"><IconArrowLeft /></Link>
        {/* eslint-disable-next-line @next/next/no-img-element -- small local JPEG */}
        <img className={s.cover} src={`/api/books/${id}/cover`} alt="" width={48} height={67} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
        <div className={s.title}>
          <h1>{book?.title ?? "…"}</h1>
          {book?.author && <p>{book.author}</p>}
        </div>
        <Link href={`/books/${id}`} className={`btn primary ${s.listen}`}><IconPlay size={16} /> Écouter</Link>
      </header>
      <div className={s.panel}><Assistant bookId={id} /></div>
    </main>
  );
}
