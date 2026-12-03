"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import s from "./reader.module.css";

export default function PdfView({ bookId, page, total, following, onFlip, onFollow }: {
  bookId: string; page: number; total: number; following: boolean;
  onFlip(d: number): void; onFollow(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState("");
  const task = useRef<RenderTask | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Load the document once per book.
  useEffect(() => {
    let dead = false;
    let loaded: PDFDocumentProxy | null = null;
    (async () => {
      // Legacy build: the modern one needs Safari 18.2+ (Promise.try).
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const d = await pdfjs.getDocument({ url: `/api/books/${bookId}/pdf` }).promise;
      if (dead) { d.destroy(); return; }
      loaded = d;
      setDoc(d);
    })().catch(() => { if (!dead) setError("Impossible d'afficher le PDF."); });
    return () => { dead = true; loaded?.destroy(); };
  }, [bookId]);

  // Container width, debounced.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => setWidth(el.clientWidth), 150); });
    ro.observe(el);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, []);

  // A new page starts at its top, not where the previous one was scrolled to.
  useEffect(() => { if (box.current) box.current.scrollTop = 0; }, [page]);

  // Render the current page only.
  useEffect(() => {
    const cv = canvas.current;
    if (!doc || !cv || !width) return;
    let dead = false;
    const prev = task.current;
    (async () => {
      if (prev) { prev.cancel(); await prev.promise.catch(() => {}); }
      if (dead) return;
      const pg = await doc.getPage(Math.min(Math.max(page, 0), doc.numPages - 1) + 1);
      if (dead) return;
      const base = pg.getViewport({ scale: 1 });
      const dpr = window.devicePixelRatio || 1;
      const vp = pg.getViewport({ scale: (width / base.width) * dpr });
      cv.width = Math.floor(vp.width);
      cv.height = Math.floor(vp.height);
      cv.style.width = `${width}px`;
      cv.style.height = `${Math.floor(vp.height / dpr)}px`;
      const t = pg.render({ canvas: cv, viewport: vp });
      task.current = t;
      await t.promise;
    })().catch((e) => { if (e?.name !== "RenderingCancelledException") console.error(e); });
    return () => { dead = true; task.current?.cancel(); };
  }, [doc, page, width]);

  const onTouchEnd = (e: React.TouchEvent) => {
    const a = touch.current;
    touch.current = null;
    const b = e.changedTouches[0];
    if (!a || !b) return;
    const dx = b.clientX - a.x;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(b.clientY - a.y)) onFlip(dx < 0 ? 1 : -1);
  };

  return (
    <div className={s.pdf}>
      <div className={s.pdfBar}>
        <button className="iconbtn" onClick={() => onFlip(-1)} disabled={page <= 0} aria-label="Page précédente">‹</button>
        <span className={s.pageNo}>p. {page + 1} / {total}</span>
        <button className="iconbtn" onClick={() => onFlip(1)} disabled={page >= total - 1} aria-label="Page suivante">›</button>
        {!following && <button className="btn primary" onClick={onFollow}>Revenir à la lecture</button>}
      </div>
      <div
        ref={box} className={s.pdfPage}
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={onTouchEnd}
      >
        {error ? <p className="error" role="alert">{error}</p> : <canvas ref={canvas} aria-label={`Page ${page + 1} du PDF`} />}
        {!doc && !error && <p className="muted">Chargement du PDF…</p>}
      </div>
    </div>
  );
}
