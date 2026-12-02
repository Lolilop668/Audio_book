import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { join } from "node:path";
import { fail } from "@/lib/api";
import type { IdParams } from "@/lib/api";
import { bookDir } from "@/lib/config";
import { getSegment } from "@/lib/store/books";

export const runtime = "nodejs";

function parseRange(header: string, size: number): [number, number] | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number, end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return null;
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start >= size || start > end ? null : [start, end];
}

export async function GET(req: Request, { params }: IdParams) {
  const seg = getSegment(Number((await params).id));
  if (!seg || seg.status !== "ready") return fail("Audio pas encore généré", 404);
  const file = join(bookDir(seg.bookId), "audio", `${seg.id}.mp3`);
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return fail("Audio pas encore généré", 404);
  }
  const base = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "no-cache" };
  const range = req.headers.get("range");
  if (!range) {
    const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
    return new Response(body, { status: 200, headers: { ...base, "Content-Length": String(size) } });
  }
  const r = parseRange(range, size);
  if (!r) return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  const [start, end] = r;
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  return new Response(body, {
    status: 206,
    headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
  });
}
