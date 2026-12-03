"use client";
import { useMemo } from "react";
import type { BookmarkItem, PlayerChapter } from "@/lib/player/usePlayer";
import { IconClose, IconTrash } from "../icons";
import s from "./reader.module.css";

export default function Bookmarks({ items, chapters, onGo, onDelete, onClose }: {
  items: BookmarkItem[]; chapters: PlayerChapter[];
  onGo(start: number): void; onDelete(b: BookmarkItem): void; onClose(): void;
}) {
  const groups = useMemo(() => {
    const out: Array<{ title: string; items: BookmarkItem[] }> = [];
    for (const b of [...items].sort((a, c) => a.start - c.start)) {
      const title = chapters.find((c) => b.start >= c.start && b.start < c.end)?.title ?? "Hors chapitre";
      const last = out.at(-1);
      if (last && last.title === title) last.items.push(b);
      else out.push({ title, items: [b] });
    }
    return out;
  }, [items, chapters]);

  return (
    <div className={s.backdrop} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={s.panel} role="dialog" aria-modal="true" aria-label="Phrases gardées">
        <div className={s.panelHead}>
          <h2>Phrases gardées</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Fermer" autoFocus><IconClose /></button>
        </div>
        {groups.length === 0 && <p className="muted">Rien pour l&apos;instant. Appuie sur « Garder cette phrase » pendant l&apos;écoute.</p>}
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className={s.groupTitle}>{g.title}</h3>
            <ul className={s.bmList}>
              {g.items.map((b) => (
                <li key={b.id} className={s.bmItem}>
                  <button className={s.bmGo} onClick={() => { onGo(b.start); onClose(); }}>{b.text}</button>
                  <button className="iconbtn" onClick={() => onDelete(b)} aria-label="Supprimer ce signet"><IconTrash size={18} /></button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
