/**
 * Five new words a day: three phrasal verbs and two other words.
 *
 * Deterministic from the date, so the same day always shows the same five —
 * reopening the page is not a reroll, and the five she met this morning are
 * still there tonight. Words already learned are not offered again while
 * unseen ones remain. Pure: no DOM, no storage, no clock of its own.
 */

import { phrasalFamilies } from "@/data/phrasalComplete";
import { phrasalItalian } from "@/data/phrasalComplete/italian";
import { curatedMeta } from "@/data/phrasalComplete/curatedMeta";
import { coreVocabulary } from "@/data/vocabulary/core";
import { thematicVocabulary } from "@/data/vocabulary/thematic";
import { thematicVocabulary2 } from "@/data/vocabulary/thematic2";
import { adjectiveItems } from "@/data/lexis/adjectives";
import { adverbItems } from "@/data/lexis/adverbs";
import { verbItems } from "@/data/lexis/verbs";
import { vocabularyItems } from "@/data/lexis/vocabulary";

export type DailyKind = "phrasal" | "word";

export interface DailyWord {
  id: string;
  /** The phrase or word itself, as she should say it. */
  word: string;
  kind: DailyKind;
  /** What it means in Italian. */
  it: string;
  /** The English definition, where the dataset gives one. */
  en?: string;
  /** A sentence that uses it. */
  example: string;
  /** The Italian of that sentence, when we already know it ourselves. */
  exampleIt?: string;
  /**
   * 1 for the everyday ones, 2 for the rest of the reference. Five words a
   * morning is a small budget, and it should be spent on "give up" and "take
   * off" long before "rack out" — which is what the raw A–Z handed her first.
   */
  tier?: 1 | 2;
  /** The level, where the curated set records one. */
  cefr?: string;
}

/** The day she is studying, as a plain local date — not UTC, which can be yesterday. */
export function dayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The printed source writes "tired- I'm", which is a typesetting scar. */
export function tidySentence(sentence: string): string {
  return sentence.replace(/(\p{L})-\s+(\p{L})/gu, "$1 — $2").replace(/\s{2,}/g, " ").trim();
}

/**
 * The reference writes the phrasal verb in capitals inside its example. That
 * is a printing convention, not how the sentence is said, and left alone it
 * makes her read a shout.
 */
export function softenCaps(sentence: string): string {
  return sentence.replace(/\b[A-Z]{2,}\b/g, (shout) => shout.toLowerCase());
}

/** A small, stable random so one date always yields the same five. */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every phrasal verb we can teach in Italian, with a sentence that uses it. */
export function phrasalPool(): DailyWord[] {
  const out: DailyWord[] = [];
  for (const family of phrasalFamilies) {
    for (const entry of family.phrases) {
      const sense = entry.senses[0];
      const it = phrasalItalian[entry.phrase];
      // Without an Italian meaning the card would teach her a shape and no
      // sense, so those phrases wait for a gloss rather than filling a slot.
      if (!sense || !it || !sense.example) continue;
      const curated = curatedMeta[entry.phrase];
      out.push({
        id: `phrasal:${entry.phrase}`,
        word: entry.phrase,
        kind: "phrasal",
        it,
        en: sense.meaning,
        example: tidySentence(softenCaps(sense.example)),
        tier: curated ? 1 : 2,
        cefr: curated?.cefr,
      });
    }
  }
  return out;
}

/**
 * Ordinary words: the whole studied lexicon, not just the handful that ship
 * with a written Italian sentence. Eight hundred odd words are enough that she
 * will not meet the same one twice in a year of mornings.
 */
export function wordPool(): DailyWord[] {
  const out: DailyWord[] = [];
  const taken = new Set<string>();
  const add = (w: DailyWord) => {
    if (taken.has(w.id)) return;
    taken.add(w.id);
    out.push(w);
  };

  for (const item of [...vocabularyItems, ...adjectiveItems, ...adverbItems, ...verbItems]) {
    if (!item.example || !item.it) continue;
    add({
      id: `word:${item.id}`,
      word: item.word,
      kind: "word",
      it: item.it,
      example: item.example,
    });
  }

  // These few carry an Italian sentence written by hand, which spares both the
  // translator and her a round trip.
  for (const item of [...coreVocabulary, ...thematicVocabulary, ...thematicVocabulary2]) {
    const example = item.examples?.[0];
    if (!example) continue;
    add({
      id: `word:${item.id}`,
      word: item.word,
      kind: "word",
      it: item.italianMeaning,
      en: item.englishDefinition,
      example: example.english,
      exampleIt: example.italian,
    });
  }
  return out;
}

/**
 * The day's candidates for one kind, in the order they will be offered: the
 * everyday ones first, then the rest of the reference, both settled by the
 * date so the order holds all day.
 */
export function inOrder(
  day: string,
  pool: DailyWord[],
  salt: string,
  skip: Set<string> | string[] = [],
): DailyWord[] {
  const away = skip instanceof Set ? skip : new Set(skip);
  const rand = seeded(`${day}:${salt}`);
  const left = pool.filter((w) => !away.has(w.id));
  return [
    ...shuffled(left.filter((w) => (w.tier ?? 1) === 1), rand),
    ...shuffled(left.filter((w) => (w.tier ?? 1) !== 1), rand),
  ];
}

/**
 * The next word to put in a freed slot, when she says she already knows one.
 * Same kind, same day's order, and nothing already in front of her.
 */
export function nextSpare(opts: {
  day: string;
  pool: DailyWord[];
  salt: string;
  away: string[];
}): DailyWord | null {
  return inOrder(opts.day, opts.pool, opts.salt, opts.away)[0] ?? null;
}

export interface DailyPick {
  day: string;
  words: DailyWord[];
}

/**
 * The five for a given day. Learned ones step aside while unlearned ones are
 * left; when a pool runs dry it starts offering them again rather than handing
 * her a short day.
 */
export function pickDaily(opts: {
  day: string;
  phrasal: DailyWord[];
  words: DailyWord[];
  learned?: string[];
  phrasalCount?: number;
  wordCount?: number;
}): DailyPick {
  const wantPhrasal = opts.phrasalCount ?? 3;
  const wantWords = opts.wordCount ?? 2;
  const learned = new Set(opts.learned ?? []);

  const take = (pool: DailyWord[], want: number, salt: string): DailyWord[] => {
    const rand = seeded(`${opts.day}:${salt}`);
    const fresh = inOrder(opts.day, pool, salt, learned);
    if (fresh.length >= want) return fresh.slice(0, want);
    // Nothing new left: rather than a short day, bring old ones back round.
    const rest = shuffled(
      pool.filter((w) => learned.has(w.id)),
      rand,
    );
    return [...fresh, ...rest].slice(0, want);
  };

  const chosen = [
    ...take(opts.phrasal, wantPhrasal, "phrasal"),
    ...take(opts.words, wantWords, "word"),
  ];
  return { day: opts.day, words: shuffled(chosen, seeded(`${opts.day}:order`)) };
}
