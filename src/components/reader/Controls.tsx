"use client";
import { RATES, type Player } from "@/lib/player/usePlayer";
import { IconBack15, IconFwd15, IconGauge, IconNextSentence, IconPause, IconPlay, IconPrevSentence } from "../icons";
import Chip from "./Chip";
import SleepTimer from "./SleepTimer";
import s from "./reader.module.css";

export const clock = (t: number) => {
  const n = Math.max(0, Math.floor(t));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};

export default function Controls({ p, info }: { p: Player; info: string }) {
  const playing = p.state === "playing";
  const max = Math.max(1, Math.floor(p.duration));
  const pct = Math.min(100, (Math.floor(p.time) / max) * 100);
  return (
    <div className={s.controls}>
      <div className={s.seek}>
        <input
          type="range" min={0} max={max} step={1} value={Math.floor(p.time)}
          style={{ ["--pct" as string]: `${pct}%` }}
          onChange={(e) => p.seekTo(Number(e.target.value))} aria-label="Position dans le passage"
          aria-valuetext={`${clock(p.time)} sur ${clock(p.duration)}`}
        />
        <div className={s.times}>
          <span>{clock(p.time)}</span>
          <span className={s.timesInfo}>{info}</span>
          <span>−{clock(p.duration - p.time)}</span>
        </div>
      </div>

      <div className={s.transport}>
        <button className={s.tbtn} onClick={() => p.seekBy(-15)} aria-label="Reculer de 15 secondes" title="Reculer de 15 s"><IconBack15 size={26} /></button>
        <button className={s.tbtn} onClick={p.prevSentence} aria-label="Phrase précédente" title="Phrase précédente"><IconPrevSentence size={22} /></button>
        <button className={s.play} onClick={playing ? p.pause : p.play} aria-label={playing ? "Pause" : "Lecture"}>
          {playing ? <IconPause size={28} /> : <IconPlay size={28} className={s.playIcon} />}
        </button>
        <button className={s.tbtn} onClick={p.nextSentence} aria-label="Phrase suivante" title="Phrase suivante"><IconNextSentence size={22} /></button>
        <button className={s.tbtn} onClick={() => p.seekBy(15)} aria-label="Avancer de 15 secondes" title="Avancer de 15 s"><IconFwd15 size={26} /></button>
      </div>

      <div className={s.extras}>
        <Chip icon={<IconGauge size={16} />} label={`${p.rate}×`} active={p.rate !== 1}>
          <select className={s.chipSelect} value={p.rate} onChange={(e) => p.setRate(Number(e.target.value))} aria-label="Vitesse de lecture">
            {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
          </select>
        </Chip>
        <SleepTimer value={p.sleep} onChange={p.setSleep} />
      </div>
    </div>
  );
}
