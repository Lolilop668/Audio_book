import type { ReactNode } from "react";

/** **bold** inside a line. */
function inline(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}

/** The small subset of Markdown the model is asked to use: paragraphs, "- " and "1. " lists, **bold**, "#" titles. */
export default function Rich({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.every((l) => /^[-*•]\s/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*•]\s+/, ""))}</li>)}</ul>;
        if (lines.every((l) => /^\d+[.)]\s/.test(l))) return <ol key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+[.)]\s+/, ""))}</li>)}</ol>;
        if (lines.length === 1 && /^#{1,4}\s/.test(lines[0])) return <h4 key={i}>{inline(lines[0].replace(/^#+\s+/, ""))}</h4>;
        return <p key={i}>{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l.replace(/^#+\s+/, ""))}</span>)}</p>;
      })}
    </>
  );
}
