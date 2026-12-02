import { STREAK_MIN_SECONDS } from "@/lib/config";
import { listeningDays } from "@/lib/store/books";

export function localDay(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function shift(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d + delta));
}

export function computeStreak(days: Array<{ day: string; seconds: number }>, today: string): number {
  const ok = new Set(days.filter((d) => d.seconds >= STREAK_MIN_SECONDS).map((d) => d.day));
  let cur = ok.has(today) ? today : shift(today, -1);
  let n = 0;
  while (ok.has(cur)) {
    n++;
    cur = shift(cur, -1);
  }
  return n;
}

export function getStats(now: Date = new Date()): { streak: number; todaySeconds: number; weekSeconds: number } {
  const days = listeningDays();
  const today = localDay(now);
  const first = shift(today, -6);
  const secs = (d: string) => days.find((x) => x.day === d)?.seconds ?? 0;
  return {
    streak: computeStreak(days, today),
    todaySeconds: secs(today),
    weekSeconds: days.filter((d) => d.day >= first && d.day <= today).reduce((a, d) => a + d.seconds, 0),
  };
}
