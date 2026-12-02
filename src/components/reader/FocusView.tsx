"use client";
import type { Sentence, Timeline, Word } from "@/lib/types";
import s from "./reader.module.css";

export default function FocusView({ text, timeline, sentence, word }: {
  text: string; timeline: Timeline | null; sentence: Sentence | null; word: Word | null;
}) {
  if (!timeline) {
    return <div className={s.focus}><p className="muted">Génère ce chapitre pour suivre les phrases une à une.</p></div>;
  }
  const sents = timeline.sentences;
  const i = sentence ? sents.findIndex((x) => x.s === sentence.s) : -1;
  const piece = (x: Sentence | undefined) => (x ? text.slice(x.s, x.c).trim() : "");
  const w = sentence && word && word.s >= sentence.s && word.c <= sentence.c ? word : null;
  return (
    <div className={s.focus} aria-live="off">
      <p className={s.focusSide}>{i > 0 ? piece(sents[i - 1]) : ""}</p>
      <p className={s.focusNow}>
        {!sentence ? <span className="muted">Appuie sur Lecture.</span> : w ? (
          <>
            {text.slice(sentence.s, w.s)}
            <mark>{text.slice(w.s, w.c)}</mark>
            {text.slice(w.c, sentence.c)}
          </>
        ) : text.slice(sentence.s, sentence.c)}
      </p>
      <p className={s.focusSide}>{i >= 0 ? piece(sents[i + 1]) : ""}</p>
    </div>
  );
}
