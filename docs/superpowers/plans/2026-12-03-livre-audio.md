# Livre audio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local web app on the owner's Mac that turns a PDF into an audiobook segment by segment with ElevenLabs. It plays the audio with word-level highlighting, a PDF view, a focus view and motivation features, from the Mac or a phone on the home wifi.

**Architecture:** There is one Next.js process. API route handlers sit on top of plain TypeScript modules in `src/lib` (text, pdf, tts, store). State lives in SQLite (`node:sqlite`) plus files under `data/`. The browser plays one MP3 per segment and chains segments. A per-segment word alignment (absolute book character offsets) drives the highlighting, the page tracking and the bookmarks.

**Tech Stack:** Node 26, Next.js 16 (App Router, TypeScript), `node:sqlite`, `pdfjs-dist` 5 (legacy build server-side, normal build client-side), Vitest, `pdfkit` (dev, test fixtures only).

**Spec:** `docs/superpowers/specs/2026-12-02-livre-audio-design.md`

## Global Constraints

- UI text in French. Single user, no auth. Server listens on `0.0.0.0:3000`.
- `ELEVENLABS_API_KEY` is read from `.env.local` server-side only. Never send it to the client, never log it.
- TTS: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_64`, body `{ text, model_id: "eleven_flash_v2_5", language_code: "fr", previous_text?, next_text? }`, header `xi-api-key`. Use the response `alignment` (not `normalized_alignment`).
- Credits: `GET https://api.elevenlabs.io/v1/user/subscription` → `character_count`, `character_limit`, `next_character_count_reset_unix`. Voices: `GET https://api.elevenlabs.io/v1/voices` → `voices[].{voice_id,name}`.
- `CREDITS_PER_CHAR = 0.5`. Estimated cost = `Math.ceil(chars * 0.5)`.
- Segment ≤ 5 000 chars. API chunk ≤ 2 500 chars. Fallback chapter ≈ 20 000 chars. All cuts at sentence ends (paragraph ends preferred for chapters).
- Auto-chain: at 50 % of the current segment, generate at most **one** next segment, only if auto-chain is on (default on), the segment's chapter is included, and `remaining - cost >= threshold` (default threshold 10 000).
- No generation is ever triggered without either an explicit click or the auto-chain rule above.
- A segment is `ready` only when all its chunks succeeded. Partial audio is never written as ready.
- Changing voice never deletes existing audio. A segment records the `voice_id` it was generated with.
- Estimated listening speed for ungenerated audio: `ESTIMATED_CHARS_PER_SECOND = 14` (at 1×).
- A day counts toward the streak if ≥ 60 s were listened that day.
- Data root: `process.env.DATA_DIR ?? "<repo>/data"` (tests set a temp dir). `data/` is gitignored.

## Review Focus

1. **Scanned PDF (no extractable text)** → import refused with the message « Ce PDF ne contient pas de texte (PDF scanné) : il n'est pas pris en charge pour l'instant. », and no book row or folder is left behind. *Test: Task 3.*
2. **ElevenLabs fails on the 2nd chunk of a segment (quota/network)** → segment status `error` with a readable message, no `.mp3`/`.json` on disk, retry possible. *Test: Task 5.*
3. **iPhone Safari requests audio with `Range`** → `206` with correct `Content-Range`. Otherwise iOS won't play or seek. *Test: Task 7.*
4. **Phone and Mac both trigger generation of the same segment** → only one ElevenLabs call sequence, both requests get the same result (no double charge). *Test: Task 5.*
5. **PDF whose outline is useless** (0 or 1 top-level entry, entries out of order or pointing to the same page) → falls back to ~20 000-char chapters, and no chapter is empty. *Test: Task 3.*

---

## File Structure

```
package.json, next.config.ts, tsconfig.json, vitest.config.ts, .env.local.example, .gitignore
scripts/start.mjs                    # prints LAN URLs then runs `next start -H 0.0.0.0 -p 3000`
src/lib/config.ts                    # constants above + dataDir()
src/lib/store/db.ts                  # getDb(), schema, settings get/set
src/lib/store/books.ts               # book/chapter/segment/progress/bookmark/listening queries
src/lib/text/sentences.ts            # splitSentences, splitAtSentences
src/lib/text/clean.ts                # cleanPages → BookText
src/lib/text/pages.ts                # pageOfChar
src/lib/pdf/extract.ts               # extractPdf(buffer)
src/lib/import.ts                    # importBook, splitChapters, isBackMatter
src/lib/tts/elevenlabs.ts            # synthesizeChunk, getSubscription, listVoices
src/lib/tts/mp3.ts                   # mp3Duration
src/lib/tts/alignment.ts             # buildTimeline
src/lib/tts/generate.ts              # generateSegment (dedupe, guard, files)
src/lib/stats.ts                     # computeStreak, minutesLeft
src/app/api/...                      # route handlers (Tasks 6–7)
src/app/page.tsx                     # library
src/app/books/[id]/setup/page.tsx    # chapter checklist
src/app/books/[id]/page.tsx          # reader
src/components/...                   # UI (Tasks 8–10)
src/lib/player/timeline.ts           # wordAt, sentenceAt (client-safe, pure)
tests/**                             # vitest, mirrors src/lib
tests/fixtures/make-fixtures.ts      # builds PDFs with pdfkit
```

Shared types (`src/lib/types.ts`, created in Task 1, extended by later tasks):

```ts
export type SegmentStatus = "none" | "generating" | "ready" | "error";
export interface Word { t: number; e: number; s: number; c: number }      // seconds start/end, absolute book char start/end (end exclusive)
export interface Sentence { t: number; e: number; s: number; c: number }
export interface Timeline { duration: number; words: Word[]; sentences: Sentence[] }
export interface BookText { text: string; pageStarts: number[] }          // pageStarts[i] = char offset where page i (0-based) begins
```

---

### Task 1: Scaffold, config and database

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.local.example`, `src/lib/config.ts`, `src/lib/types.ts`, `src/lib/store/db.ts`
- Test: `tests/store/db.test.ts`

**Interfaces:**
- Produces: `dataDir(): string`, `bookDir(bookId: string): string`, constants from Global Constraints in `config.ts`. `getDb(): DatabaseSync` (singleton, creates schema). `getSetting(key: "defaultVoiceId" | "autoChain" | "chainThreshold"): string | null`, `setSetting(key, value: string): void`. `resetDbForTests(): void`.

Schema (exact):
```sql
books(id TEXT PRIMARY KEY, title TEXT NOT NULL, filename TEXT NOT NULL, num_pages INTEGER NOT NULL, total_chars INTEGER NOT NULL, voice_id TEXT, created_at TEXT NOT NULL)
chapters(id INTEGER PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, idx INTEGER NOT NULL, title TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, included INTEGER NOT NULL DEFAULT 1)
segments(id INTEGER PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, idx INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'none', voice_id TEXT, duration REAL, error TEXT)
progress(book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE, segment_id INTEGER NOT NULL, position REAL NOT NULL, updated_at TEXT NOT NULL)
bookmarks(id INTEGER PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, start INTEGER NOT NULL, end INTEGER NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)
listening(day TEXT PRIMARY KEY, seconds REAL NOT NULL)
settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)
```
`segments.idx` is the index within the book (global order). `PRAGMA foreign_keys = ON`. On startup, any segment left `generating` is reset to `none`.

- [ ] **Step 1:** `npx create-next-app@16 . --ts --app --src-dir --no-tailwind --eslint --import-alias "@/*" --use-npm` (answer no to Turbopack prompts if asked), then `npm i pdfjs-dist@5` and `npm i -D vitest@5 pdfkit @types/pdfkit tsx`. Add scripts `"test": "vitest run"`, `"start": "node scripts/start.mjs"` (the script is written in Task 11; until then keep `next start -H 0.0.0.0`). Set `serverExternalPackages: ["pdfjs-dist"]` in `next.config.ts`. Add `data/` and `.env.local` to `.gitignore`. `.env.local.example` contains `ELEVENLABS_API_KEY=`.
- [ ] **Step 2: Write failing tests** `tests/store/db.test.ts` (set `process.env.DATA_DIR` to a `mkdtemp` dir in `beforeEach`, call `resetDbForTests()`):
  - `creates all tables`: `sqlite_master` names include the 7 tables.
  - `settings default to null and round-trip`: `getSetting("chainThreshold")` is `null`. After `setSetting("chainThreshold","5000")` it returns `"5000"`.
  - `resets stuck generating segments on open`: insert a book+chapter+segment with status `generating`, `resetDbForTests()`, `getDb()` → status is `none`.
- [ ] **Step 3:** Run `npm test`. Expected: FAIL (modules missing).
- [ ] **Step 4:** Implement `config.ts`, `types.ts`, `db.ts`.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: tests PASS, build succeeds.
- [ ] **Step 6:** Commit `chore: scaffold Next app, config and SQLite schema`.

### Task 2: Text processing (sentences, cleaning, pages)

**Files:**
- Create: `src/lib/text/sentences.ts`, `src/lib/text/clean.ts`, `src/lib/text/pages.ts`
- Test: `tests/text/sentences.test.ts`, `tests/text/clean.test.ts`, `tests/text/pages.test.ts`

**Interfaces:**
- Produces:
  - `splitSentences(text: string): Array<{ s: number; c: number }>`: offsets into `text`, covering it fully, `c` exclusive.
  - `splitAtSentences(text: string, max: number, base = 0): Array<{ s: number; c: number }>`: contiguous ranges, each `c - s <= max`, cut at a sentence end when possible, else at the last `, ` / space before `max`. Offsets are `+ base`.
  - `cleanPages(pages: string[]): BookText`
  - `pageOfChar(pageStarts: number[], offset: number): number` (binary search, 0-based page).

Sentence end = `.`, `!`, `?`, `…` optionally followed by closing `»`, `"`, `)`, then whitespace. **Not** a sentence end after these abbreviations: `M.`, `Mme.`, `Mlle.`, `Dr.`, `St.`, `p.`, `cf.`, `etc.` when followed by a lowercase letter, or a single capital letter + `.` (initials).

`cleanPages` rules, in order:
1. Per page, drop the first or last non-empty line if the same line (digits replaced by `#`, trimmed) is the first or last line of ≥ 30 % of pages (min 3 pages).
2. Drop lines that are only a page number (`^\s*\d{1,4}\s*$`).
3. Join `mot-\nsuite` → `motsuite` (hyphen at line end followed by a lowercase letter).
4. Inside a page, join line breaks into spaces, except after a sentence end followed by a line that starts with an uppercase letter or `—`/`-`/`«`, which becomes `\n` (paragraph).
5. Pages are joined with `\n` if the page ends with a sentence end, otherwise with a space. `pageStarts[i]` is the offset of page i's first char in the result. Collapse runs of spaces.

- [ ] **Step 1: Write failing tests:**
  - `splitSentences("Bonjour M. Dupont. Il pleut ! « Vraiment ? » Oui…")` → 4 ranges whose texts (trimmed) are `"Bonjour M. Dupont."`, `"Il pleut !"`, `"« Vraiment ? »"`, `"Oui…"`.
  - `splitAtSentences` on 12 sentences of 450 chars with `max=2500` → every range ≤ 2500, ranges contiguous, concatenation equals input, each cut lands right after a sentence end.
  - `splitAtSentences` on one 6 000-char sentence with commas, `max=2500` → all ranges ≤ 2500, cuts after `, `.
  - `cleanPages`: 4 pages each starting with `"SAPIENS"` and ending with page numbers `"12"`, `"13"`… → result contains no `"SAPIENS"` and no standalone numbers. `"exem-\nple"` → `"exemple"`. `pageStarts.length === 4`, `pageStarts[0] === 0`, and `text.slice(pageStarts[2])` starts with page 3's first kept word.
  - `pageOfChar([0, 100, 250], 0) === 0`, `(…, 99) === 0`, `(…, 100) === 1`, `(…, 9999) === 2`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the three modules.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: text cleaning, sentence splitting, page mapping`.

### Task 3: PDF extraction and book import

**Files:**
- Create: `src/lib/pdf/extract.ts`, `src/lib/store/books.ts` (insert/query functions needed here), `src/lib/import.ts`, `tests/fixtures/make-fixtures.ts`
- Test: `tests/import.test.ts`

**Interfaces:**
- Consumes: `cleanPages`, `splitAtSentences`, `getDb`, `bookDir`.
- Produces:
  - `extractPdf(data: Uint8Array): Promise<{ pages: string[]; outline: Array<{ title: string; pageIndex: number }> }>`: legacy pdfjs build. Page text joins items, newline on `hasEOL`. Outline = top-level items. If there is exactly one top-level item, use its children instead.
  - `isBackMatter(title: string): boolean`: case/accent-insensitive prefix match on: `notes`, `note`, `bibliographie`, `bibliography`, `index`, `table des matieres`, `sommaire`, `contents`, `remerciements`, `acknowledg`, `copyright`, `mentions legales`, `du meme auteur`, `a propos de l'auteur`, `about the author`, `references`.
  - `splitChapters(bt: BookText, outline): Array<{ title: string; start: number; end: number }>`: use the outline if it has ≥ 2 entries with strictly increasing distinct `pageIndex`. Sort by pageIndex and drop entries that don't increase. Each chapter starts at `pageStarts[pageIndex]`. Text before the first entry becomes a chapter `"Début"` if ≥ 200 chars. Otherwise fallback: ~20 000-char blocks cut at the last `\n` before 20 000 (else at a sentence end), titled `"Partie N"`. Drop chapters whose trimmed text is empty.
  - `importBook(data: Uint8Array, filename: string): Promise<string>`: returns bookId (`crypto.randomUUID()`). Writes `bookDir/source.pdf`, `text.txt`, `pages.json` (pageStarts), and rows. Title = filename without `.pdf`. Segments = `splitAtSentences(chapterText, 5000, chapter.start)` for each chapter. `included = !isBackMatter(title)`. Throws `ImportError` with the exact French message from Review Focus #1 when cleaned text has < 100 non-space chars. Cleans up the folder and rows on any failure.
  - `books.ts`: `listBooks()`, `getBook(id)`, `getChapters(bookId)`, `getSegments(bookId)`, `getSegment(id)`, `setChapterIncluded(chapterId, included: boolean)`, `deleteBookAudio(bookId)` (deletes `audio/` and sets all segments to `none`, `voice_id/duration` null), `deleteChapterAudio(chapterId)` (same, scoped). Row types are camelCase TS interfaces: `Book`, `Chapter`, `Segment`.

- [ ] **Step 1:** Write `tests/fixtures/make-fixtures.ts` (pdfkit, run from `beforeAll` into a temp dir). It builds:
  - `outline.pdf`: 6 pages of French lorem sentences with repeated header `"MON LIVRE"`, page-number footers and an outline `Préface`(p0), `Chapitre 1`(p1), `Chapitre 2`(p3), `Notes`(p5);
  - `no-outline.pdf`: 30 pages, ~2 000 chars each, no outline;
  - `bad-outline.pdf`: 4 pages, outline with 2 entries pointing to the same page;
  - `scanned.pdf`: 2 pages containing only a drawn rectangle.
- [ ] **Step 2: Write failing tests:**
  - `imports outline chapters with back matter unchecked`: 4 chapters titled as above. `Notes.included === false`, others `true`. No chapter text contains `"MON LIVRE"`.
  - `segments cover each chapter exactly`: for each chapter, segments are contiguous from `start` to `end`, each `end - start <= 5000`.
  - `falls back to size split without outline`: `no-outline.pdf` gives chapters titled `Partie 1..N` with N=3 (±1), each ≤ 20 000 chars.
  - `falls back when outline is useless`: `bad-outline.pdf` gives `Partie 1` chapters, none empty.
  - `rejects scanned PDF and leaves nothing behind`: rejects with the exact message. `listBooks()` is empty and `dataDir()/books` has no entries.
  - `isBackMatter("Table des matières") === true`, `("Chapitre 1 : Notes de voyage") === false`.
- [ ] **Step 3:** Run `npm test -- tests/import.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement `extract.ts`, `books.ts`, `import.ts`.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: PDF import into chapters and segments`.

### Task 4: ElevenLabs client, MP3 duration, timeline

**Files:**
- Create: `src/lib/tts/elevenlabs.ts`, `src/lib/tts/mp3.ts`, `src/lib/tts/alignment.ts`
- Test: `tests/tts/elevenlabs.test.ts`, `tests/tts/mp3.test.ts`, `tests/tts/alignment.test.ts`

**Interfaces:**
- Produces:
  - `type Fetch = typeof fetch`. Every client function takes an optional `f: Fetch = fetch` as its last argument (tests inject).
  - `synthesizeChunk(args: { text: string; voiceId: string; previousText?: string; nextText?: string }, f?): Promise<{ audio: Uint8Array; alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } }>`. Throws `TtsError(message: string, status: number)`. For status 401 the message is « Clé ElevenLabs invalide », for `quota_exceeded`/402/429 « Crédits ElevenLabs épuisés ou limite atteinte », otherwise « Erreur ElevenLabs (status) ».
  - `getSubscription(f?): Promise<{ used: number; limit: number; remaining: number; resetsAt: string }>` (ISO).
  - `listVoices(f?): Promise<Array<{ id: string; name: string }>>`, sorted by name.
  - `mp3Duration(buf: Uint8Array): number`: skip an ID3v2 tag, walk MPEG-1 Layer III frame headers (bitrate/samplerate tables, padding bit), duration = frames × 1152 / sampleRate.
  - `buildTimeline(chunks: Array<{ text: string; textStart: number; alignment; offset: number; duration: number }>): Timeline`: `textStart` is the absolute book offset of the chunk's first char, `offset` the seconds at which the chunk's audio starts, `duration` that chunk's audio length. Words = maximal runs of non-whitespace chars. `t` = start time of the first char, `e` = end time of the last char, both + offset. `s`/`c` absolute. Sentences come from `splitSentences` over each chunk's text, with times taken from the first and last word inside them. `duration` = last chunk's `offset + duration`.

- [ ] **Step 1: Write failing tests:**
  - `synthesizeChunk sends the right request`: the mock fetch captures the URL `…/v1/text-to-speech/v1/with-timestamps?output_format=mp3_44100_64`, header `xi-api-key` from env, body JSON containing `model_id: "eleven_flash_v2_5"`, `language_code: "fr"`, `previous_text`. It returns decoded `audio_base64` bytes.
  - `synthesizeChunk maps 401 and 429 to French messages`.
  - `getSubscription computes remaining`: `{character_count: 30000, character_limit: 100000, next_character_count_reset_unix: 1767225600}` gives `remaining === 70000` and `resetsAt === "2026-01-01T00:00:00.000Z"`.
  - `mp3Duration`: build a synthetic buffer = 10-byte ID3 header (size 0) + 100 frames of a valid 64 kbps / 44.1 kHz MPEG-1 L3 header (`0xFF 0xFB 0x50 0xC4`), each frame 208 bytes, padded with zeros. Expect `100 * 1152 / 44100` (±1e-6).
  - `buildTimeline`: two chunks `"Il pleut. "` (textStart 1000, offset 0, duration 1.2) and `"Oui !"` (textStart 1010, offset 1.2, duration 0.8), with hand-made per-char alignments. Words `["Il","pleut.","Oui","!"]` have `s` `[1000,1003,1010,1014]`. The third word's `t` is ≥ 1.2. 2 sentences. `duration === 2.0`.
- [ ] **Step 2:** Run `npm test -- tests/tts`. Expected: FAIL.
- [ ] **Step 3:** Implement the three modules.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: ElevenLabs client, mp3 duration, word timeline`.

### Task 5: Segment generation service

**Files:**
- Create: `src/lib/tts/generate.ts`, `src/lib/credits.ts`
- Test: `tests/tts/generate.test.ts`, `tests/credits.test.ts`

**Interfaces:**
- Consumes: `getSegment`, `getBook`, `bookDir`, `getSetting`, `splitAtSentences`, `synthesizeChunk`, `getSubscription`, `mp3Duration`, `buildTimeline`.
- Produces:
  - `estimateCredits(chars: number): number`
  - `canAutoChain(remaining: number, cost: number, threshold: number): boolean` → `remaining - cost >= threshold`
  - `resolveVoice(bookId: string): string | null`: book `voice_id` ?? setting `defaultVoiceId`.
  - `generateSegment(segmentId: number, opts: { auto: boolean }, f?: Fetch): Promise<Segment>`:
    1. If `ready` → return it (no API call).
    2. If an in-flight promise exists for this id → return it (module-level `Map<number, Promise<Segment>>`).
    3. If `opts.auto`: refuse with `GenerationRefused("auto-chain désactivé")` when the setting `autoChain === "false"`, with `GenerationRefused("chapitre exclu")` when the chapter isn't included, and with `GenerationRefused("seuil de crédits atteint")` when `!canAutoChain(remaining, cost, threshold ?? 10000)`.
    4. Voice missing → `GenerationRefused("Choisis une voix dans les réglages")`.
    5. Set `generating`. Chunk the segment text with `splitAtSentences(…, 2500, seg.start)`. Call sequentially, passing `previousText` = previous ≤ 300 chars and `nextText` = next ≤ 300 chars of book text. Concat audio bytes. Offsets come from cumulative `mp3Duration` of each chunk.
    6. Write `audio/<id>.mp3` and `audio/<id>.json` (Timeline) to temp names, then rename. Set `ready`, `voice_id`, `duration = timeline.duration`.
    7. On any error: delete temp files, set `error` + message, rethrow. Always remove the in-flight entry.

- [ ] **Step 1: Write failing tests** (import a small fixture book into a temp DATA_DIR, mock fetch returning the synthetic MP3 from Task 4 and an alignment matching the sent text):
  - `generates, writes files and marks ready`: status `ready`, `voice_id` set, `.mp3` and `.json` exist, `duration > 0`, the timeline's first word `s === seg.start`.
  - `second call on a ready segment makes no API call`.
  - `concurrent calls share one generation`: `Promise.all([gen(id), gen(id)])` gives the TTS endpoint called exactly `chunks` times (not 2×).
  - `failure on the 2nd chunk leaves no files and status error`: the mock returns 429 on the 2nd TTS call. It rejects with « Crédits ElevenLabs épuisés ou limite atteinte ». Status is `error`, no files in `audio/`, and a following successful call works.
  - `auto refuses below threshold`: subscription remaining 11 000, cost 2 500, threshold default → refused, no TTS call.
  - `auto refuses excluded chapter`.
  - `canAutoChain(12500, 2500, 10000) === true`, `(12499, 2500, 10000) === false`. `estimateCredits(4999) === 2500`.
- [ ] **Step 2:** Run `npm test -- tests/tts/generate.test.ts tests/credits.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: segment generation with dedupe, guard and atomic writes`.

### Task 6: Library API (books, chapters, settings, credits, voices)

**Files:**
- Create: `src/app/api/books/route.ts` (GET list, POST multipart upload field `file`), `src/app/api/books/[id]/route.ts` (GET detail, PATCH voice, DELETE book), `src/app/api/books/[id]/pdf/route.ts` (GET source.pdf), `src/app/api/books/[id]/audio/route.ts` (DELETE), `src/app/api/chapters/[id]/route.ts` (PATCH `{included}`), `src/app/api/chapters/[id]/audio/route.ts` (DELETE), `src/app/api/settings/route.ts` (GET, PATCH), `src/app/api/credits/route.ts`, `src/app/api/voices/route.ts`, `src/lib/stats.ts`
- Test: `tests/api/library.test.ts`, `tests/stats.test.ts`

All handlers: `export const runtime = "nodejs"`. In Next 16, params come as `{ params: Promise<{ id: string }> }`. Errors are returned as `{ error: string }` JSON with a 4xx/5xx status.

**Interfaces:**
- Produces JSON shapes (the UI relies on them):
  - `GET /api/books` → `{ books: Array<{ id, title, numPages, progressPercent: number, currentChapter: { idx, title } | null, chapterCount }>, stats: { streak: number, todaySeconds: number, weekSeconds: number } }`. `progressPercent` = chars before the current position over included chars. `weekSeconds` = last 7 days including today.
  - `PATCH /api/books/:id` accepts `{ voiceId: string | null }` (per-book voice; existing audio untouched).
  - `GET /api/books/:id` → `{ book: Book, chapters: Array<Chapter & { estCost: number; estSeconds: number }>, segments: Segment[], progress: { segmentId, position } | null, pageStarts: number[], text: string, bookmarks: Bookmark[] }`. `estCost` covers the chapter's segments that are not `ready`.
  - `PATCH /api/settings` accepts `{ defaultVoiceId?, autoChain?: boolean, chainThreshold?: number }`. `GET` returns the same with defaults `autoChain: true`, `chainThreshold: 10000`, `defaultVoiceId: null`.
  - `GET /api/credits` → `getSubscription()` result. On `TtsError` → 502 `{error}`.
  - `GET /api/voices` → `listVoices()`.
  - `computeStreak(days: Array<{ day: string; seconds: number }>, today: string): number`: consecutive days with `seconds >= 60` ending today, or yesterday if today has < 60 s.

- [ ] **Step 1: Write failing tests** (call the exported `GET`/`POST`/… with `new Request(...)` and a params promise; temp DATA_DIR; fetch mocked for credits/voices):
  - `upload then list`: POST `outline.pdf` as FormData gives 201 `{id}`. GET `/api/books` has `books.length === 1`, `progressPercent === 0`.
  - `upload scanned PDF returns 422 with the French message`.
  - `PATCH chapter included false changes detail`.
  - `settings defaults and update`.
  - `DELETE book audio resets segments to none`.
  - `PATCH book voiceId keeps ready segments ready`.
  - `computeStreak`: days today−2..today all ≥ 60 → 3. Today 10 s and yesterday + day before ≥ 60 → 2. Gap → counts only after the gap.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the handlers and `stats.ts`, adding any query helpers they need to `books.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: library API`.

### Task 7: Playback API (generate, audio with Range, timeline, progress, bookmarks, listening)

**Files:**
- Create: `src/app/api/segments/[id]/generate/route.ts` (POST `{auto?: boolean}`), `src/app/api/segments/[id]/audio/route.ts` (GET), `src/app/api/segments/[id]/timeline/route.ts` (GET), `src/app/api/chapters/[id]/generate/route.ts` (POST, sequential, included segments not ready), `src/app/api/books/[id]/progress/route.ts` (PUT `{segmentId, position}`), `src/app/api/books/[id]/bookmarks/route.ts` (POST `{start,end}` → text taken from the book text server-side), `src/app/api/bookmarks/[id]/route.ts` (DELETE), `src/app/api/listen/route.ts` (POST `{seconds}`, `seconds` clamped to 0..60)
- Test: `tests/api/playback.test.ts`

**Interfaces:**
- Consumes: `generateSegment`, `GenerationRefused`, `TtsError`.
- Produces: `POST generate` → 200 `Segment`, 409 `{error}` for `GenerationRefused`, 502 for `TtsError`. `GET audio` → `audio/mpeg`, `Accept-Ranges: bytes`. With `Range: bytes=a-b` → 206 + `Content-Range: bytes a-b/size`. 404 if not ready. `GET timeline` → `Timeline` JSON. `PUT progress` → 204. Listening day key = local date `YYYY-MM-DD` on the server.

- [ ] **Step 1: Write failing tests:**
  - `audio supports Range`: with a ready segment (write a fake 1 000-byte mp3 + set status in DB), `Range: bytes=0-1` gives 206, `Content-Range: bytes 0-1/1000` and a body of length 2. No Range → 200, length 1000.
  - `audio 404 when not ready`.
  - `generate maps refusals to 409` (auto true, autoChain setting false).
  - `progress round-trips into book detail`.
  - `bookmark stores the exact text slice`: POST `{start: s, end: s+20}` → the bookmark's `text === bookText.slice(s, s+20)`.
  - `listen accumulates per day and clamps`: two POSTs `{seconds: 30}` and `{seconds: 500}` → today = 90.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: playback API`.

### Task 8: Library and setup screens

**Files:**
- Create: `src/app/layout.tsx` (replace), `src/app/globals.css` (replace), `src/app/page.tsx`, `src/app/books/[id]/setup/page.tsx`, `src/components/CreditGauge.tsx`, `src/components/SettingsDialog.tsx`, `src/components/UploadButton.tsx`

**Interfaces:**
- Consumes: the Task 6 JSON shapes.

Design: calm, low-clutter, one obvious action per screen (spec anti-goal). Large type (base 18 px, reading text 22 px+), readable serif for book text (`Literata` via `next/font/google`), sans for UI. Light and dark themes via `prefers-color-scheme` plus a toggle stored in `localStorage`. Mobile-first, touch targets ≥ 44 px. Before styling, run the `ui-ux-pro-max` skill for palette and type choices that fit a calm reading app.

- Library (`/`): streak line « 🔥 N jours d'affilée · X min aujourd'hui », credit gauge (« ⚡ 84k crédits · renouvelés le 1 janv. »), book cards (title, progress bar, « ch. 5/20 », main button « ▶ Reprendre » or « Commencer »), « + Ajouter un PDF ». Upload shows a progress state. On success, go to `/books/:id/setup`. On 422, show the message.
- When credits remaining < threshold, show a calm banner on the library: « Il te reste peu de crédits ce mois-ci (N). L'enchaînement automatique est en pause jusqu'au <date>. »
- Book card menu (⋯): « Choisir les chapitres », « Supprimer l'audio (garde ta progression) » with confirm, « Supprimer le livre » with confirm.
- Settings dialog (gear icon): default voice select (`/api/voices`), auto-chain toggle, threshold number.
- Setup (`/books/:id/setup`): chapter list with checkbox « à lire », title, estimated duration and cost. A voice select for this book (default = global voice). When a chapter has ready audio in a voice other than the book's current one, it shows « Refaire avec la nouvelle voix » → DELETE `/api/chapters/:id/audio`, after a confirm showing the cost. A button « C'est parti » goes to the reader. Reachable later from the reader menu.

- [ ] **Step 1:** Invoke `ui-ux-pro-max`, decide on the palette and fonts, and record them as CSS variables in `globals.css`.
- [ ] **Step 2:** Implement the screens.
- [ ] **Step 3:** Verify: `npm run build` succeeds. Then `npm run dev`, upload `tests/fixtures` `outline.pdf` (generate it with `npx tsx tests/fixtures/make-fixtures.ts <dir>`), confirm `Notes` is unchecked on the setup screen and that toggling a checkbox persists after reload. Check at 375 px width and at desktop width.
- [ ] **Step 4:** Commit `feat: library and setup screens`.

### Task 9: Player core and text view

**Files:**
- Create: `src/lib/player/timeline.ts`, `src/lib/player/usePlayer.ts`, `src/components/reader/Reader.tsx`, `src/components/reader/Controls.tsx`, `src/components/reader/TextView.tsx`, `src/components/reader/SleepTimer.tsx`, `src/app/books/[id]/page.tsx`
- Test: `tests/player/timeline.test.ts`

**Interfaces:**
- Produces:
  - `wordAt(words: Word[], t: number): number` (index of the word with `t ≤ time < next.t`, -1 before the first word, binary search). `sentenceAt(sentences, t): number`. `minutesLeftInChapter(segments: Segment[], chapterId, currentSegmentId, position, rate): number`: ready segments use `duration`, others `(end-start)/ESTIMATED_CHARS_PER_SECOND`. Subtract `position`, divide by rate, round up to minutes.
  - `usePlayer(detail)` returns `{ state: "idle"|"needs-generation"|"generating"|"playing"|"paused"|"error", segment, chapter, timeline, time, rate, currentWord, currentSentence, error, play(), pause(), seekBy(sec), prevSentence(), nextSentence(), setRate(r), generateCurrent(), generateChapter(), goToChapter(chapterId) }`.

Behaviour (decisions the implementer can't infer):
- Two `<audio>` elements, active and next. When the active one ends, swap and start the next ready segment of the same or the next included chapter. Skip excluded chapters.
- When `time ≥ 50 %` of the segment and the next segment isn't ready, POST `generate {auto:true}` once per segment. Ignore 409.
- If the segment to play isn't ready: state `needs-generation`. The big button becomes « Générer ce chapitre (≈ N crédits) » (cost of this segment only), with a secondary link « tout le chapitre (≈ M crédits) ».
- Rate presets 0.5–3 in steps of 0.25. Apply `playbackRate` and `preservesPitch = true` to both audio elements. Persist the rate in `localStorage`.
- Save progress (PUT) every 10 s while playing, plus on pause and `visibilitychange`. POST `/api/listen` every 15 s of actual playback with the seconds played.
- Media Session: metadata (book title, chapter title), handlers for play/pause/seekbackward(15)/seekforward(15)/previoustrack(prevSentence)/nexttrack(nextSentence).
- Sleep timer: off / 15 / 30 / 45 min / « fin du chapitre ». It pauses when reached.
- Keyboard (desktop): space play/pause, ←/→ ±15 s, ↑/↓ previous/next sentence, `+`/`-` rate.
- TextView: shows the current chapter text split into paragraphs on `\n`. Current word wrapped in `<mark>`, current sentence lightly tinted, auto-scroll that keeps the current line in the upper third, paused for 5 s after a manual scroll.

- [ ] **Step 1: Write failing tests** for `wordAt` (before first → -1, exact boundaries, last word), `sentenceAt`, `minutesLeftInChapter` (mix of ready and not ready segments, rate 2 halves the value).
- [ ] **Step 2:** Run `npm test -- tests/player`. Expected: FAIL.
- [ ] **Step 3:** Implement `timeline.ts`. Run tests. Expected: PASS.
- [ ] **Step 4:** Implement the hook, Reader, Controls, TextView, SleepTimer.
- [ ] **Step 5:** Verify with a real key (`.env.local`): `npm run dev`, open the fixture book, generate the first segment, check that the highlight follows the voice, rate 2× keeps the sync, the chain moves into segment 2 without a gap, and progress survives a reload. Note the credits spent (should be ≈ estimate).
- [ ] **Step 6:** Commit `feat: player with word highlighting`.

### Task 10: PDF view, focus view, bookmarks

**Files:**
- Create: `src/components/reader/PdfView.tsx`, `src/components/reader/FocusView.tsx`, `src/components/reader/Bookmarks.tsx`
- Modify: `src/components/reader/Reader.tsx` (tabs « Texte | PDF | Focus », bookmark button)

**Interfaces:**
- Consumes: `usePlayer`, `pageOfChar`, `/api/books/:id/pdf`, bookmark endpoints.

Behaviour:
- PdfView: pdfjs-dist client build. The worker comes from `new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url)`. Render one page canvas at device pixel ratio, fitted to width. Follow mode: page = `pageOfChar(pageStarts, currentWord.s)`. Manual navigation (buttons, swipe, ←/→ when this tab is active, overriding seek) leaves follow mode and shows « Revenir à la lecture ». Page indicator « p. 34 / 312 ».
- FocusView: only the current sentence, centered, ~32 px+, current word emphasized, previous and next sentences faintly above and below.
- Bookmark button « 🔖 Garder cette phrase » POSTs the current sentence `{start: s, end: c}`. The Bookmarks panel lists them with their chapter. Tapping one seeks there if the segment is ready, otherwise opens the chapter. Delete works too.

- [ ] **Step 1:** Implement the three components and the tab wiring.
- [ ] **Step 2:** Verify in `npm run dev`: the PDF page turns automatically when the voice crosses a page break. Manual flip then « Revenir à la lecture » works. Focus view updates per sentence. A bookmark survives a reload and appears on the phone too (same server).
- [ ] **Step 3:** Run `npm test && npm run build`. Expected: PASS and the build succeeds.
- [ ] **Step 4:** Commit `feat: PDF view, focus mode, bookmarks`.

### Task 11: LAN start script and README

**Files:**
- Create: `scripts/start.mjs`, `README.md`
- Modify: `package.json` scripts (`"start": "node scripts/start.mjs"`, `"go": "next build && node scripts/start.mjs"`)

`start.mjs`: prints

```
📚 Livre audio est lancé
  Sur ce Mac :      http://localhost:3000
  Sur ton téléphone (même wifi) : http://<LocalHostName>.local:3000  ou  http://<IPv4 LAN>:3000
```

`LocalHostName` comes from `scutil --get LocalHostName`, the IPv4 from `os.networkInterfaces()` (first non-internal IPv4). Then spawn `next start -H 0.0.0.0 -p 3000` with inherited stdio. If `.env.local` lacks `ELEVENLABS_API_KEY`, print « Ajoute ta clé ElevenLabs dans .env.local » and still start.

README (French, short): install (`npm install`), key setup, `npm run go`, open on the phone, « Ajouter à l'écran d'accueil » on iPhone, keeping the Mac awake (`caffeinate -dis` while listening), and the 1st-launch macOS firewall prompt (allow incoming connections for node).

- [ ] **Step 1:** Implement the script and README.
- [ ] **Step 2:** Verify: `npm run go` prints both URLs. `curl -sI http://<ip>:3000` from the Mac returns 200.
- [ ] **Step 3:** Commit `feat: LAN start script and README`.
