"use client";
import type { SleepValue } from "@/lib/player/usePlayer";
import s from "./reader.module.css";

const OPTIONS: Array<{ v: SleepValue; label: string }> = [
  { v: "off", label: "Minuteur : arrêt" },
  { v: "15", label: "Dans 15 min" },
  { v: "30", label: "Dans 30 min" },
  { v: "45", label: "Dans 45 min" },
  { v: "chapter", label: "Fin du chapitre" },
];

// State lives in usePlayer (survives Controls unmounting; reset there when it fires).
export default function SleepTimer({ value, onChange }: { value: SleepValue; onChange: (v: SleepValue) => void }) {
  return (
    <select className={s.select} value={value} onChange={(e) => onChange(e.target.value as SleepValue)} aria-label="Minuteur de sommeil">
      {OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
    </select>
  );
}
