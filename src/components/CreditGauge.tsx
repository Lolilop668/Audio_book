import { fmtCredits, fmtDate, type Credits } from "@/lib/format";

export default function CreditGauge({ credits }: { credits: Credits | null }) {
  if (!credits) return <span className="muted">Ajoute ta clé ElevenLabs dans .env.local</span>;
  return (
    <span className="muted">
      ⚡ {fmtCredits(credits.remaining)} crédits · renouvelés le {fmtDate(credits.resetsAt)}
    </span>
  );
}
