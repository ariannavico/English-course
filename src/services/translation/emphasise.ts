/**
 * Find the word inside an Italian translation that carries the entry's meaning.
 *
 * The example sentence is translated as a whole, which is the only way to get
 * the right sense ("book" in "I booked a room" is prenotare, not libro). But a
 * translated sentence does not tell the learner WHICH word was theirs — so we
 * look for it, using the entry's own Italian gloss as the anchor.
 *
 * Matching is by stem, because the gloss is a dictionary form ("viaggiare")
 * and the sentence has it conjugated ("Viaggiamo"). When the translator picks
 * a different word altogether — "salire a bordo" rendered as "imbarcarsi" —
 * nothing matches and nothing is emphasised, which is the honest outcome.
 */

export interface Emphasis {
  before: string;
  /** The word to stand out. */
  match: string;
  after: string;
}

/** Italian grammar words: never the carrier of an entry's meaning. */
const SKIP = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "di", "a", "da", "in",
  "con", "su", "per", "tra", "fra", "e", "o", "che", "non", "si", "al", "del",
  "qualcosa", "qualcuno", "essere", "avere",
]);

/** Verb and plural endings that separate a dictionary form from its stem. */
const ENDINGS = ["arsi", "ersi", "irsi", "are", "ere", "ire", "ato", "ito", "uto", "e", "i", "o", "a"];

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'");
}

/** The stem of one Italian word: enough of it to recognise another form. */
export function stemOf(word: string): string {
  const w = fold(word).replace(/[^a-z']/g, "");
  for (const end of ENDINGS) {
    if (w.length - end.length >= 4 && w.endsWith(end)) return w.slice(0, -end.length);
  }
  return w;
}

/** The stems worth looking for, from a gloss like "partire/lasciare". */
export function anchorsFrom(gloss: string): string[] {
  const out: string[] = [];
  for (const part of gloss.split(/[/;,]/)) {
    for (const word of part.trim().split(/\s+/)) {
      const clean = fold(word).replace(/[^a-z']/g, "");
      if (clean.length < 3 || SKIP.has(clean)) continue;
      const stem = stemOf(clean);
      if (stem.length >= 3) out.push(stem);
    }
  }
  return [...new Set(out)];
}

/**
 * Split `translation` around the word that matches the gloss, or return null
 * when no word does. The longest stem wins, so "prenotare" beats a short stem
 * that happens to fit somewhere earlier.
 */
export function emphasise(translation: string, gloss: string): Emphasis | null {
  const anchors = anchorsFrom(gloss).sort((a, b) => b.length - a.length);
  if (anchors.length === 0) return null;

  // Walk the words of the translation, keeping their place in the original.
  const re = /[\p{L}'’]+/gu;
  let best: { start: number; end: number; score: number } | null = null;

  for (const m of translation.matchAll(re)) {
    const word = fold(m[0]);
    for (const anchor of anchors) {
      // The word must begin with the stem: "viaggi" → "viaggiamo".
      if (!word.startsWith(anchor)) continue;
      // …and not be far longer, which would be a different word entirely.
      if (word.length > anchor.length + 5) continue;
      const score = anchor.length;
      if (!best || score > best.score) {
        best = { start: m.index, end: m.index + m[0].length, score };
      }
      break;
    }
  }

  if (!best) return null;
  return {
    before: translation.slice(0, best.start),
    match: translation.slice(best.start, best.end),
    after: translation.slice(best.end),
  };
}
