"use client";
import { useEffect, useState } from "react";
import s from "./reader.module.css";

const OPTIONS = [
  { v: "off", label: "Minuteur : arrêt" },
  { v: "15", label: "Dans 15 min" },
  { v: "30", label: "Dans 30 min" },
  { v: "45", label: "Dans 45 min" },
  { v: "chapter", label: "Fin du chapitre" },
];

export default function SleepTimer({ pause, setStopAtChapterEnd }: {
  pause: () => void; setStopAtChapterEnd: (v: boolean) => void;
}) {
  const [v, setV] = useState("off");

  useEffect(() => {
    setStopAtChapterEnd(v === "chapter");
    const min = Number(v);
    if (!min) return;
    const t = setTimeout(() => { pause(); setV("off"); }, min * 60_000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);

  return (
    <select className={s.select} value={v} onChange={(e) => setV(e.target.value)} aria-label="Minuteur de sommeil">
      {OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
    </select>
  );
}
