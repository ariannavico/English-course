/**
 * Turns a pasted text — prose, a transcript or song lyrics — into the short
 * chunks the shadowing loop plays one at a time. Pure, so it is fully testable
 * and reusable for any future "feed me a text" feature.
 */

/** Abbreviations whose full stop must NOT end a sentence. */
const ABBREVIATIONS = [
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "st",
  "jr",
  "sr",
  "vs",
  "etc",
  "e.g",
  "i.e",
  "a.m",
  "p.m",
  "u.s",
  "u.k",
];

/** Has this line already closed a sentence, closing quote or bracket and all? */
const FINISHED = /[.!?…]["'’)\]]?$/;

/** A line that is only a lyrics marker — [Chorus], (Verse 2), {Bridge}. */
const MARKER = /^[[({][^\])}]*[\])}]$/;

/** Timestamps a transcript often carries: "00:12", "[00:01:23]", "1:02 - ". */
const TIMESTAMP = /^\[?\(?\d{1,2}:\d{2}(:\d{2})?\)?\]?\s*[-–—]?\s*/;

/** A speaker label at the start of a transcript line: "ANNA:", "Narrator —". */
const SPEAKER = /^[A-Z][A-Za-z .'-]{0,24}:\s+/;

/**
 * Copying from YouTube's transcript panel brings along how long each caption
 * lasts, written out in the language of the interface and glued to the words:
 * "0:088 secondiIf in rush-hour traffic...". It is only ever dropped straight
 * after a timestamp, so a line that really opens "30 seconds later..." is safe.
 */
const TIME_UNIT =
  "(?:secondi|secondo|seconds|second|segundos|segundo|secondes|seconde|sekunden|sekunde|minuti|minuto|minutes|minute|minuten|ore|ora|hours|hour|stunden|sec|min)";

/**
 * One duration, or several joined up as the interface writes them: "8 secondi",
 * "1 minuto e 8 secondi", "1 hour and 2 minutes". The joining word is only
 * swallowed when another number follows it, so "5 seconds and a half" keeps
 * its tail.
 */
const DURATION = new RegExp(
  `^(?:\\d+\\s*${TIME_UNIT}(?:\\s*(?:e|ed|and|y|et|und|,)\\s*(?=\\d))?)+`,
  "i",
);

/**
 * What a transcriber adds but nobody says: "(Laughter)", "(Applause)", and
 * names in brackets. Only stripped from transcripts — in a song those same
 * brackets hold the backing vocals, which are very much sung.
 */
const ANNOTATION = /^\([^\s()]+(?:\s[^\s()]+)?\)\s*/;

/** A line of the paste, once everything the panel adds has been stripped. */
interface CleanLine {
  text: string;
  /** Did it carry a timestamp? In a transcript, only those lines are speech. */
  timed: boolean;
}

/** Strip everything the panel adds, leaving only what was actually said. */
function clean(rawLine: string, captions: boolean): CleanLine {
  const trimmed = rawLine.trim();
  const withoutTime = trimmed.replace(TIMESTAMP, "");
  const timed = withoutTime !== trimmed;
  // A duration belongs to a timestamp; without one, those digits are speech.
  const bare = timed ? withoutTime.replace(DURATION, "") : withoutTime;
  const spoken = captions ? bare.replace(ANNOTATION, "") : bare;
  return { text: spoken.replace(SPEAKER, "").trim(), timed };
}

/**
 * How far past `maxChars` a line may run before it is cut between two words.
 * Below this, a line with nowhere good to breathe is left whole: a clumsy cut
 * mid-phrase is worse to shadow than a line a little over length.
 */
const HARD_LIMIT = 1.8;

export interface SegmentOptions {
  /**
   * The longest a line should be to stay repeatable in one breath — about a
   * dozen words. Longer ones are cut at a comma, semicolon or dash. Set high
   * to keep whole sentences.
   */
  maxChars?: number;
  /** Chunks shorter than this merge into the previous one ("Oh.", "Yeah!"). */
  minChars?: number;
}

/**
 * Does this text come from captions? Subtitles break every couple of seconds,
 * mid-sentence, so their line breaks mean nothing — unlike a song's, which
 * mean everything. A handful of clock times is what tells the two apart.
 */
function looksLikeCaptions(rawLines: readonly string[]): boolean {
  const timed = rawLines.filter((l) => TIMESTAMP.test(l.trim())).length;
  return timed >= 3;
}

/**
 * Put sentences back together across caption breaks: a line joins the one
 * before it unless that one already ended a sentence. The join is capped, so
 * captions with no punctuation at all — common in automatic subtitles — come
 * out as breath-sized pieces instead of one unreadable block.
 */
function unwrap(lines: readonly CleanLine[], limit: number): string[] {
  const out: string[] = [];
  // A line with no time of its own is not speech but structure — a chapter
  // title YouTube shows in among the captions. It stands alone, and the talk
  // picks up after it rather than running into it.
  let joinable = false;

  for (const line of lines) {
    const previous = out[out.length - 1];
    const finished = previous != null && FINISHED.test(previous);
    const fits = previous != null && previous.length + 1 + line.text.length <= limit;
    if (joinable && line.timed && previous != null && !finished && fits) {
      out[out.length - 1] = `${previous} ${line.text}`;
    } else {
      out.push(line.text);
    }
    joinable = line.timed;
  }
  return out;
}

/** Does this piece end mid-abbreviation rather than at a real sentence end? */
function endsWithAbbreviation(piece: string): boolean {
  const lastWord = piece.trim().split(/\s+/).pop() ?? "";
  const bare = lastWord.replace(/[.]$/, "").toLowerCase();
  if (ABBREVIATIONS.includes(bare)) return true;
  // A single initial: "J." in "J. R. Tolkien".
  return /^[a-z]$/.test(bare);
}

/** Split one line into sentences at . ! ? … followed by whitespace. */
function splitSentences(line: string): string[] {
  const out: string[] = [];
  let current = "";
  const chars = [...line];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    current += ch;
    if (!/[.!?…]/.test(ch)) continue;
    // Swallow a run of terminators plus any closing quote/bracket.
    while (i + 1 < chars.length && /[.!?…"')\]]/.test(chars[i + 1])) {
      current += chars[++i];
    }
    const next = chars[i + 1];
    // A sentence ends only before whitespace (or at the very end of the line).
    if (next != null && !/\s/.test(next)) continue;
    if (endsWithAbbreviation(current)) continue;
    out.push(current.trim());
    current = "";
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** Break an over-long chunk at its most central comma/semicolon/dash. */
function breakLong(chunk: string, maxChars: number): string[] {
  if (chunk.length <= maxChars) return [chunk];

  const breaks: number[] = [];
  const re = /[,;:]\s|\s[-–—]\s/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(chunk)) != null) breaks.push(m.index + m[0].length);

  // Automatic subtitles often arrive with no punctuation at all. Rather than
  // hand back something too long to repeat, fall back to the gaps between
  // words — a worse place to breathe than a comma, but a possible one. Only
  // once the line is well past length, so ordinary prose is not chopped up.
  if (breaks.length === 0) {
    if (chunk.length <= maxChars * HARD_LIMIT) return [chunk];
    const spaces: number[] = [];
    const ws = /\s+/g;
    while ((m = ws.exec(chunk)) != null) spaces.push(m.index + m[0].length);
    if (spaces.length === 0) return [chunk];
    breaks.push(...spaces);
  }

  // Cut nearest the middle so neither half is tiny, then recurse on both.
  const middle = chunk.length / 2;
  const cut = breaks.reduce((best, b) =>
    Math.abs(b - middle) < Math.abs(best - middle) ? b : best,
  );
  const head = chunk.slice(0, cut).trim();
  const tail = chunk.slice(cut).trim();
  if (!head || !tail) return [chunk];
  return [...breakLong(head, maxChars), ...breakLong(tail, maxChars)];
}

/**
 * Split `text` into repeatable chunks. Blank lines, lyrics markers, timestamps
 * and speaker labels are stripped; each remaining line is split into sentences,
 * over-long ones are broken at a natural pause, and stray fragments are merged
 * back into the line before them.
 */
export function segment(text: string, options: SegmentOptions = {}): string[] {
  const maxChars = options.maxChars ?? 80;
  const minChars = options.minChars ?? 12;

  const rawLines = text.split(/\r?\n/);
  const captions = looksLikeCaptions(rawLines);

  const cleaned: CleanLine[] = [];
  // Depending on how the transcript is selected, a timestamp comes glued to the
  // words or sits on a line of its own. On its own, it belongs to what follows.
  let timeAbove = false;
  for (const rawLine of rawLines) {
    const line = clean(rawLine, captions);
    if (!line.text) {
      if (line.timed) timeAbove = true;
      continue;
    }
    // Section markers and rules like "---" carry nothing to say.
    if (MARKER.test(line.text) || !/[a-z]/i.test(line.text)) continue;
    cleaned.push({ text: line.text, timed: line.timed || timeAbove });
    timeAbove = false;
  }

  // Captions are rejoined; a song's own line breaks are left exactly as they are.
  const lines = captions ? unwrap(cleaned, maxChars * 2) : cleaned.map((l) => l.text);

  const chunks: string[] = [];
  for (const line of lines) {
    for (const sentence of splitSentences(line)) {
      chunks.push(...breakLong(sentence, maxChars));
    }
  }

  // Merge fragments that are too short to be worth repeating on their own —
  // but only into a line still in mid-sentence. A short line after a full stop
  // is its own utterance ("Right?", "Exactly."), not a leftover piece.
  const merged: string[] = [];
  for (const chunk of chunks) {
    const previous = merged[merged.length - 1];
    const openEnded = previous != null && !FINISHED.test(previous);
    if (openEnded && chunk.length < minChars && previous.length + chunk.length <= maxChars) {
      merged[merged.length - 1] = `${previous} ${chunk}`;
    } else {
      merged.push(chunk);
    }
  }
  // A leading fragment has no previous line to join, so pull the next one up —
  // unless it is already a whole sentence, which stands on its own like any
  // other short utterance.
  if (merged.length > 1 && merged[0].length < minChars && !FINISHED.test(merged[0])) {
    merged.splice(0, 2, `${merged[0]} ${merged[1]}`);
  }
  return merged.filter((c) => /[a-z]/i.test(c));
}

/** Rough spoken length, used to show how long a text will take to get through. */
export function estimateMinutes(chunks: readonly string[]): number {
  const words = chunks.reduce((n, c) => n + c.split(/\s+/).filter(Boolean).length, 0);
  // ~130 wpm spoken, and shadowing means hearing it and saying it back.
  return Math.max(1, Math.round((words / 130) * 2));
}
