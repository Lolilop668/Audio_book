"use client";
import type { SleepValue } from "@/lib/player/usePlayer";
import { IconMoon } from "../icons";
import Chip from "./Chip";
import s from "./reader.module.css";

const OPTIONS: Array<{ v: SleepValue; label: string; short: string }> = [
  { v: "off", label: "Minuteur : arrêt", short: "Minuteur" },
  { v: "15", label: "Arrêt dans 15 min", short: "15 min" },
  { v: "30", label: "Arrêt dans 30 min", short: "30 min" },
  { v: "45", label: "Arrêt dans 45 min", short: "45 min" },
  { v: "chapter", label: "Arrêt à la fin du chapitre", short: "Fin du chap." },
];

// State lives in usePlayer (survives Controls unmounting; reset there when it fires).
export default function SleepTimer({ value, onChange }: { value: SleepValue; onChange: (v: SleepValue) => void }) {
  const cur = OPTIONS.find((o) => o.v === value) ?? OPTIONS[0];
  return (
    <Chip icon={<IconMoon size={16} />} label={cur.short} active={value !== "off"}>
      <select className={s.chipSelect} value={value} onChange={(e) => onChange(e.target.value as SleepValue)} aria-label="Minuteur de sommeil">
        {OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </select>
    </Chip>
  );
}
