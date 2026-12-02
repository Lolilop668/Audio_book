"use client";
import { memo, useEffect, useMemo, useRef } from "react";
import type { Sentence, Word } from "@/lib/types";
import s from "./reader.module.css";

type Range = { s: number; c: number } | null;

const Paragraph = memo(function Paragraph({ text, start, sent, word }: { text: string; start: number; sent: Range; word: Range }) {
  if (!sent && !word) return <p>{text}</p>;
  const end = start + text.length;
  const cuts = new Set([start, end]);
  for (const r of [sent, word]) {
    if (!r) continue;
    for (const p of [r.s, r.c]) if (p > start && p < end) cuts.add(p);
  }
  const pts = [...cuts].sort((a, b) => a - b);
  const inR = (r: Range, a: number, b: number) => !!r && a >= r.s && b <= r.c;
  return (
    <p>
      {pts.slice(0, -1).map((a, i) => {
        const b = pts[i + 1];
        const piece = text.slice(a - start, b - start);
        if (inR(word, a, b)) return <mark key={a}>{piece}</mark>;
        if (inR(sent, a, b)) return <span key={a} className={s.sentence}>{piece}</span>;
        return piece;
      })}
    </p>
  );
});

const overlaps = (r: Range, a: number, b: number): Range => (r && r.s < b && r.c > a ? r : null);

export default function TextView({ text, base, word, sentence }: {
  text: string; base: number; word: Word | null; sentence: Sentence | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pausedUntil = useRef(0);

  const paras = useMemo(() => {
    const out: Array<{ t: string; start: number }> = [];
    let off = base;
    for (const t of text.split("\n")) {
      if (t.trim()) out.push({ t, start: off });
      off += t.length + 1;
    }
    return out;
  }, [text, base]);

  // Keep the current line in the upper third; leave the reader alone for 5 s after a manual scroll.
  const wordStart = word?.s;
  useEffect(() => {
    const el = box.current;
    const mark = el?.querySelector("mark");
    if (!el || !mark || Date.now() < pausedUntil.current) return;
    const top = mark.getBoundingClientRect().top - el.getBoundingClientRect().top;
    const h = el.clientHeight;
    if (top < h * 0.1 || top > h * 0.45) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ top: el.scrollTop + top - h / 3, behavior: smooth ? "smooth" : "auto" });
    }
  }, [wordStart, sentence?.s]);

  const manual = () => { pausedUntil.current = Date.now() + 5000; };
  return (
    <div ref={box} className={s.text} onWheel={manual} onTouchMove={manual} onKeyDown={manual} tabIndex={0} aria-label="Texte du chapitre">
      {paras.map((p) => (
        <Paragraph
          key={p.start}
          text={p.t}
          start={p.start}
          sent={overlaps(sentence, p.start, p.start + p.t.length)}
          word={overlaps(word, p.start, p.start + p.t.length)}
        />
      ))}
    </div>
  );
}
