import type { ReactNode } from "react";
import { IconChevronDown } from "../icons";
import s from "./reader.module.css";

/** A pill that looks the same everywhere, with the native <select> laid over it (keyboard, screen readers and iOS picker for free). */
export default function Chip({ icon, label, active, children }: { icon: ReactNode; label: string; active?: boolean; children: ReactNode }) {
  return (
    <span className={`${s.chip} ${active ? s.chipOn : ""}`}>
      {icon}
      <span className={s.chipLabel}>{label}</span>
      <IconChevronDown size={14} className={s.chipCaret} />
      {children}
    </span>
  );
}
