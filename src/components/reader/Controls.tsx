"use client";
import { RATES, type Player } from "@/lib/player/usePlayer";
import SleepTimer from "./SleepTimer";
import s from "./reader.module.css";

const clock = (t: number) => {
  const n = Math.max(0, Math.floor(t));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};

export default function Controls({ p, minutesLeft }: { p: Player; minutesLeft: number | null }) {
  const playing = p.state === "playing";
  return (
    <div className={s.controls}>
      <div className={s.seek}>
        <input
          type="range" min={0} max={Math.max(1, Math.floor(p.duration))} step={1} value={Math.floor(p.time)}
          onChange={(e) => p.seekTo(Number(e.target.value))} aria-label="Position"
        />
        <span className="muted">{clock(p.time)} / {clock(p.duration)}</span>
      </div>
      {minutesLeft !== null && <p className="muted">encore {minutesLeft} min pour finir ce chapitre</p>}
      <div className={s.transport}>
        <button className="iconbtn" onClick={() => p.seekBy(-15)} aria-label="Reculer de 15 secondes">−15</button>
        <button className="iconbtn" onClick={p.prevSentence} aria-label="Phrase précédente">‹ phrase</button>
        <button className={`btn primary ${s.play}`} onClick={playing ? p.pause : p.play} aria-label={playing ? "Pause" : "Lecture"}>
          {playing ? "Pause" : "Lecture"}
        </button>
        <button className="iconbtn" onClick={p.nextSentence} aria-label="Phrase suivante">phrase ›</button>
        <button className="iconbtn" onClick={() => p.seekBy(15)} aria-label="Avancer de 15 secondes">+15</button>
      </div>
      <div className={s.extras}>
        <select className={s.select} value={p.rate} onChange={(e) => p.setRate(Number(e.target.value))} aria-label="Vitesse">
          {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
        </select>
        <SleepTimer pause={p.pause} setStopAtChapterEnd={p.setStopAtChapterEnd} />
      </div>
    </div>
  );
}
